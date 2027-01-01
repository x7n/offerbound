import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import JSZip from "jszip";

const key = "offerbound.plan.v2";
const generation = key + ".generation";
const workspaceWriterLock = "offerbound-plan-writers";
const name = "Juniper Migration Labs";

function inventory(page: Page) {
  return page.evaluate(key => {
    const generation = localStorage.getItem(key + ".generation");
    const plan = localStorage.getItem(generation ? key + "." + generation : key);
    return JSON.parse(plan ?? "null")?.companies ?? [];
  }, key);
}

async function addTarget(page: Page, company: string) {
  await page.goto("/targets");
  await page.getByRole("button", { name: "Add target" }).click();
  await page.getByLabel("Company name").fill(company);
  await page.getByRole("button", { name: "Save target" }).click();
  await expect(page.getByRole("heading", { name: company })).toBeVisible();
}

async function source(page: Page) {
  await addTarget(page, name);
  for (const [title, level, location] of [
    ["Platform engineer", "Senior", "Remote"],
    ["Product engineer", "Staff", "Seattle"],
  ]) {
    await page.getByRole("button", { name: "Add role" }).click();
    await page.getByLabel("Role title").fill(title);
    await page.getByLabel("Level (optional)").fill(level);
    await page.getByLabel("Location (optional)").fill(location);
    await page.getByRole("button", { name: "Save role" }).click();
    await expect(page.locator(".scopes [aria-current]")).toContainText(title);
  }
  await page.getByRole("button", { name: "Set a goal" }).click();
  await page.getByLabel("Ready by").fill("2035-08-19");
  await page.getByLabel("Hours per week").fill("4.5");
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.locator("time")).toHaveAttribute("datetime", "2035-08-19");
  await page.goto("/agents");
  const before = await page.evaluate(async () => ({
    storage: { ...localStorage }, databases: await indexedDB.databases(),
  }));
  const requested = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download target archive" }).click();
  const download = await requested;
  expect(download.suggestedFilename()).toBe("offerbound-targets.offerbound-export");
  const after = await page.evaluate(async () => ({
    storage: { ...localStorage }, databases: await indexedDB.databases(),
  }));
  expect(after).toEqual(before);
  return readFile((await download.path())!);
}

async function pick(page: Page, buffer: Buffer) {
  await page.getByLabel("Target archive file").setInputFiles({
    name: "synthetic.offerbound-export", mimeType: "application/zip", buffer,
  });
}

async function preview(page: Page, archive: Buffer) {
  await pick(page, archive);
  await expect(page.getByText("Preview ready. The workspace has not changed.")).toBeVisible();
  await expect(page.getByText("1 company, 2 roles, 1 goal")).toBeVisible();
}



async function openOverlapSettings(page: Page) {
  await page.goto("/agents");
  const panel = page.getByRole("region", { name: "Mac target migration test" });
  await expect(panel).toHaveAttribute("aria-busy", "false");
  await expect(panel.getByRole("alert")).toHaveCount(0);
}

async function holdNextWorkspaceWrite(page: Page, appearanceOnly: boolean) {
  await page.evaluate(({ name, appearanceOnly }) => {
    const request = navigator.locks.request.bind(navigator.locks);
    const state = { scheduled: false, held: false, released: false, completed: false, trigger: "", release: () => {} };
    let changingAppearance = false;
    document.addEventListener("change", event => {
      if (event.target instanceof HTMLSelectElement &&
          event.target.getAttribute("aria-labelledby") === "appearance-label") {
        changingAppearance = true;
        queueMicrotask(() => { changingAppearance = false; });
      }
    }, { capture: true });
    Reflect.set(window, "migrationWriterBarrier", state);
    Object.defineProperty(navigator.locks, "request", {
      configurable: true,
      value(lockName: string, options: LockOptions | LockGrantedCallback<unknown>, callback?: LockGrantedCallback<unknown>) {
        const settings = typeof options === "function" ? {} : options;
        const granted = typeof options === "function" ? options : callback!;
        if (lockName !== name || state.scheduled || (appearanceOnly && !changingAppearance))
          return request(lockName, settings, granted);
        state.scheduled = true;
        state.trigger = changingAppearance ? "appearance-change" : "workspace-write";
        return request(lockName, settings, async lock => {
          await new Promise<void>(resolve => {
            state.release = () => { state.released = true; resolve(); };
            state.held = true;
          });
          try {
            return await granted(lock);
          } finally {
            state.completed = true;
          }
        });
      },
    });
  }, { name: workspaceWriterLock, appearanceOnly });
}

async function waitForHeldWrite(page: Page) {
  await expect.poll(() => page.evaluate(() => !!Reflect.get(window, "migrationWriterBarrier")?.held)).toBe(true);
}

async function waitForQueuedWrite(page: Page) {
  await expect.poll(() => page.evaluate(async name =>
    (await navigator.locks.query()).pending?.some(lock => lock.name === name), workspaceWriterLock)).toBe(true);
}

async function releaseWrite(page: Page) {
  await page.evaluate(() => Reflect.get(window, "migrationWriterBarrier")?.release());
}

const enabled = process.env.NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST === "1";
test("the regular Settings build omits target migration", async ({ page }) => {
  test.skip(enabled, "The gated build is tested below.");
  await page.goto("/agents");
  await expect(page.getByRole("heading", { name: "Backup and restore" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mac target migration test" })).toHaveCount(0);
});

test("regular General saves and notifies during the change event", async ({ page }) => {
  test.skip(enabled, "The regular Settings build uses synchronous preference writes.");
  await page.goto("/agents");
  await expect(page.getByLabel("Appearance")).toBeVisible();
  const result = await page.getByLabel("Appearance").evaluate((field: HTMLSelectElement) => {
    let observed: string | null = null;
    window.addEventListener("preferenceschange", () => {
      observed = localStorage.getItem("offerbound.preferences.v1");
    }, { once: true });
    field.value = "dark";
    field.dispatchEvent(new Event("change", { bubbles: true }));
    return observed && JSON.parse(observed).appearance;
  });
  expect(result).toBe("dark");
});

test.describe("test-gated target migration", () => {
  test.skip(!enabled, "Requires a migration test build.");

  test("Settings round trip preserves saved fields, stable IDs, order, and goal links", async ({ page, browser }, info) => {
    const archive = await source(page);
    const expected = await inventory(page);
    await writeFile(info.outputPath("synthetic.offerbound-export"), archive);
    const mac = await browser.newContext();
    try {
      const destination = await mac.newPage();
      await destination.goto(new URL("/agents", page.url()).href);
      await preview(destination, archive);
      expect(await inventory(destination)).toEqual([]);
      await destination.getByRole("button", { name: "Import targets" }).click();
      await expect(destination.getByText("Target import complete.")).toBeVisible();
      expect(await inventory(destination)).toEqual(expected);
      await destination.getByRole("link", { name: "Open imported targets" }).click();
      await destination.getByRole("link", { name }).click();
      await destination.getByRole("link", { name: /^Role: Product engineer/ }).click();
      await expect(destination.locator("time")).toHaveAttribute("datetime", "2035-08-19");
      await expect(destination.locator(".goal-status").getByText(/4\.5 hours per week/)).toBeVisible();
      await destination.screenshot({ path: info.outputPath("restored-goal.png") });
      await destination.reload();
      expect(await inventory(destination)).toEqual(expected);
      await destination.goto(new URL("/agents", page.url()).href);
      await pick(destination, archive);
      await expect(destination.getByText("Choose an empty workspace before importing.")).toBeVisible();
    } finally {
      await mac.close();
    }
  });

  for (const edit of ["target", "preferences"]) {
    test(`a concurrent ${edit} edit after preview blocks publication`, async ({ page, browser }) => {
      const archive = await source(page);
      const destination = await browser.newContext({ baseURL: new URL(page.url()).origin });
      try {
        const restorePage = await destination.newPage();
        await restorePage.goto("/agents");
        await preview(restorePage, archive);
        const writer = await destination.newPage();
        if (edit === "target") await addTarget(writer, "Late Synthetic Edit");
        else {
          await writer.goto("/agents");
          await writer.getByLabel("Appearance").selectOption("dark");
        }
        const before = await inventory(restorePage);
        await restorePage.getByRole("button", { name: "Import targets" }).click();
        await expect(restorePage.getByText("Choose an empty workspace before importing.")).toBeVisible();
        expect(await inventory(restorePage)).toEqual(before);
        await pick(restorePage, archive);
        await expect(restorePage.getByText("Choose an empty workspace before importing.")).toBeVisible();
      } finally {
        await destination.close();
      }
    });
  }

  for (const edit of ["target", "preferences"]) {
    for (const first of ["writer", "import"]) {
      test(`an overlapping ${edit} edit is serialized when the ${first} holds the writer lock first`, async ({ page, browser }, info) => {
        const archive = await source(page);
        const destination = await browser.newContext({ baseURL: new URL(page.url()).origin });
        try {
          const restorePage = await destination.newPage();
          await openOverlapSettings(restorePage);
          await preview(restorePage, archive);
          const writer = await destination.newPage();
          if (edit === "preferences") await openOverlapSettings(writer);
          else await writer.goto("/targets");
          if (edit === "target") {
            await writer.getByRole("button", { name: "Add target" }).click();
            await writer.getByLabel("Company name").fill("Overlapping Synthetic Edit");
          }
          const write = () => edit === "target"
            ? writer.getByRole("button", { name: "Save target" }).click()
            : writer.getByLabel("Appearance").selectOption("dark");
          const restore = () => restorePage.getByRole("button", { name: "Import targets" }).click();
          const holder = first === "writer" ? writer : restorePage;
          const measureAppearance = first === "writer" && edit === "preferences";
          await holdNextWorkspaceWrite(holder, measureAppearance);
          await (first === "writer" ? write() : restore());
          await waitForHeldWrite(holder);
          if (measureAppearance) {
            expect(await holder.evaluate(() => {
              const { trigger, released } = Reflect.get(window, "migrationWriterBarrier");
              return { trigger, released };
            })).toEqual({ trigger: "appearance-change", released: false });
          }
          await (first === "writer" ? restore() : write());
          await waitForQueuedWrite(holder);
          const contents = () => restorePage.evaluate(({ key, generation }) => ({
            plan: localStorage.getItem(key), generation: localStorage.getItem(generation),
            preferences: localStorage.getItem("offerbound.preferences.v1"),
          }), { key, generation });
          expect(await contents()).toEqual({ plan: null, generation: null, preferences: null });
          await expect(writer.getByText(/Could not save/)).toHaveCount(0);
          await releaseWrite(holder);
          if (measureAppearance) {
            const evidence = () => holder.evaluate(() => {
              const { trigger, held, released, completed } = Reflect.get(window, "migrationWriterBarrier");
              return { trigger, held, released, completed };
            });
            await expect.poll(evidence).toEqual({
              trigger: "appearance-change", held: true, released: true, completed: true,
            });
            await info.attach("general-writer-barrier", {
              body: JSON.stringify(await evidence()), contentType: "application/json",
            });
          }
          if (first === "writer") {
            await expect(restorePage.getByText("Choose an empty workspace before importing.")).toBeVisible();
            if (edit === "target")
              await expect(writer.getByRole("heading", { name: "Overlapping Synthetic Edit" })).toBeVisible();
            else await expect(writer.getByLabel("Appearance")).toHaveValue("dark");
            const persisted = await contents();
            expect(persisted.generation).toBeNull();
            expect(edit === "target" ? persisted.plan : persisted.preferences)
              .toContain(edit === "target" ? "Overlapping Synthetic Edit" : "dark");
          } else {
            await expect(restorePage.getByText("Target import complete.")).toBeVisible();
            await expect(writer.getByText(/Could not save/)).toBeVisible();
            expect(await inventory(restorePage)).toEqual(await inventory(page));
            expect(await contents()).toMatchObject({ plan: null, preferences: null });
          }
        } finally {
          await destination.close();
        }
      });
    }
  }

  test("an edit interrupted before its journal commits leaves the destination eligible", async ({ page, browser }) => {
    const archive = await source(page);
    const destination = await browser.newContext({ baseURL: new URL(page.url()).origin });
    try {
      let writer = await destination.newPage();
      await writer.goto("/agents");
      await writer.evaluate(() => {
        const transaction = IDBDatabase.prototype.transaction;
        IDBDatabase.prototype.transaction = function(...args) {
          if (this.name === "offerbound-target-migration") throw Error("Renderer interrupted");
          return transaction.apply(this, args);
        };
      });
      await writer.getByLabel("Appearance").selectOption("dark");
      await expect(writer.getByText(/Could not save/)).toBeVisible();
      await writer.close();
      writer = await destination.newPage();
      await writer.goto("/agents");
      await expect(writer.getByLabel("Appearance")).toHaveValue("light");
      await preview(writer, archive);
      await writer.getByRole("button", { name: "Import targets" }).click();
      await expect(writer.getByText("Target import complete.")).toBeVisible();
    } finally {
      await destination.close();
    }
  });

  for (const edit of ["target", "preferences"]) {
    test(`relaunch replays an interrupted ${edit} edit before checking eligibility`, async ({ page, browser }) => {
      const archive = await source(page);
      const destination = await browser.newContext({ baseURL: new URL(page.url()).origin });
      try {
        let writer = await destination.newPage();
        await writer.goto(edit === "target" ? "/targets" : "/agents");
        if (edit === "target") {
          await writer.getByRole("button", { name: "Add target" }).click();
          await writer.getByLabel("Company name").fill("Interrupted Synthetic Edit");
        }
        const storageKey = edit === "target" ? key : "offerbound.preferences.v1";
        await writer.evaluate(storageKey => {
          const write = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key, value) {
            if (key === storageKey) {
              // The durable edit exists. Simulate the renderer dying before
              // applying it or being able to remove its journal.
              IDBDatabase.prototype.transaction = () => { throw Error("Renderer interrupted"); };
              throw Error("Renderer interrupted");
            }
            write.call(this, key, value);
          };
        }, storageKey);
        if (edit === "target") await writer.getByRole("button", { name: "Save target" }).click();
        else await writer.getByLabel("Appearance").selectOption("dark");
        await expect(writer.getByText(/Could not save/)).toBeVisible();
        expect(await writer.evaluate(key => localStorage.getItem(key), storageKey)).toBeNull();
        await writer.close();

        writer = await destination.newPage();
        await writer.goto("/agents");
        await expect.poll(() => writer.evaluate(key => localStorage.getItem(key), storageKey))
          .toContain(edit === "target" ? "Interrupted Synthetic Edit" : "dark");
        if (edit === "target")
          expect(await inventory(writer)).toMatchObject([{ name: "Interrupted Synthetic Edit" }]);
        else await expect(writer.getByLabel("Appearance")).toHaveValue("dark");
        await pick(writer, archive);
        await expect(writer.getByText("Choose an empty workspace before importing.")).toBeVisible();
      } finally {
        await destination.close();
      }
    });
  }

  test("a projection error after writing the watch tenant retains the committed Plan", async ({ page }) => {
    await addTarget(page, "Projection Failure Labs");
    await page.getByRole("button", { name: "Add role" }).click();
    await page.getByLabel("Role title").fill("Platform engineer");
    await page.getByRole("button", { name: "Save role" }).click();
    await expect(page.locator(".scopes [aria-current]")).toContainText("Platform engineer");
    const [company] = await inventory(page);
    await page.route("**/local-watches", route => route.fulfill({ status: 204 }));
    await page.goto("/targets?company=" + company.id + "&view=Openings");
    await page.getByRole("checkbox", { name: "Role: Platform engineer" }).click();
    await expect(page.getByRole("checkbox", { name: "Role: Platform engineer" })).toBeChecked();
    await page.getByLabel("Official Greenhouse board URL").fill("https://job-boards.greenhouse.io/projection-fixture");
    await page.evaluate(planKey => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === planKey) throw Error("Plan projection failed");
        write.call(this, key, value);
      };
    }, key);
    await page.getByRole("button", { name: "Start watch" }).click();
    await expect(page.getByText(/Could not save/)).toBeVisible();
    const before = await page.evaluate(key => ({
      tenant: localStorage.getItem("offerbound.watch.tenant"),
      monitor: JSON.parse(localStorage.getItem(key)!).companies[0].monitor,
    }), key);
    expect(before.tenant).toBeTruthy();
    expect(before.monitor).toBeUndefined();

    // IndexedDB remained available to the failed writer and to recovery.
    const relaunched = await page.context().newPage();
    await relaunched.goto(new URL("/agents", page.url()).href);
    await expect.poll(() => inventory(relaunched)).toMatchObject([{
      id: company.id, monitor: { board: "projection-fixture" },
    }]);
    const recovered = await relaunched.evaluate(key => JSON.parse(localStorage.getItem(key)!).monitor.token, key);
    expect(recovered).toBe(before.tenant);
  });

  for (const edit of ["target", "preferences"]) {
    test(`a stale same-generation ${edit} writer cannot overwrite an accepted edit`, async ({ page, browser }) => {
      const archive = await source(page);
      const destination = await browser.newContext({ baseURL: new URL(page.url()).origin });
      try {
        const accepted = await destination.newPage();
        await accepted.goto("/agents");
        await preview(accepted, archive);
        await accepted.getByRole("button", { name: "Import targets" }).click();
        await expect(accepted.getByText("Target import complete.")).toBeVisible();
        const stale = await destination.newPage();
        await stale.goto(edit === "target" ? "/targets" : "/agents");
        const generationId = await accepted.evaluate(key => localStorage.getItem(key), generation);
        await stale.evaluate(storageKey => {
          const get = Storage.prototype.getItem;
          const snapshot = localStorage.getItem(storageKey);
          Storage.prototype.getItem = function(key) {
            return this === localStorage && key === storageKey ? snapshot : get.call(this, key);
          };
        }, edit === "target" ? key + "." + generationId : "offerbound.preferences.v1");

        if (edit === "target") {
          await addTarget(accepted, "Accepted Target Edit");
          await stale.getByRole("button", { name: "Add target" }).click();
          await stale.getByLabel("Company name").fill("Stale Target Edit");
          await stale.getByRole("button", { name: "Save target" }).click();
          await expect(stale.getByText(/Could not save/)).toBeVisible();
          expect(await inventory(accepted)).toMatchObject([{ name }, { name: "Accepted Target Edit" }]);
        } else {
          await accepted.getByLabel("Appearance").selectOption("dark");
          await expect(accepted.getByLabel("Appearance")).toHaveValue("dark");
          await stale.getByLabel("Default frequency for new watches").selectOption("Weekly");
          await expect(stale.getByText(/Could not save/)).toBeVisible();
          await expect(accepted.getByLabel("Appearance")).toHaveValue("dark");
          await expect(accepted.getByLabel("Default frequency for new watches")).toHaveValue("Daily");
        }
        expect(await accepted.evaluate(key => localStorage.getItem(key), generation)).toBe(generationId);
      } finally {
        await destination.close();
      }
    });
  }

  test("malformed ZIPs and records are rejected before preview", async ({ page, browser }) => {
    const archive = await source(page);
    const destination = await browser.newContext();
    try {
      const restorePage = await destination.newPage();
      await restorePage.goto(new URL("/agents", page.url()).href);
      for (const variant of [
        "format", "version", "manifest schema", "duplicate key", "utf8", "missing", "manifest path", "physical path", "duplicate", "oversized",
        "compression", "count", "size", "digest", "record schema", "dangling role", "dangling goal",
      ]) {
        const zip = await JSZip.loadAsync(archive);
        const header = JSON.parse(await zip.file("manifest.json")!.async("string"));
        const roles = JSON.parse(await zip.file("records/roles.json")!.async("string"));
        const goals = JSON.parse(await zip.file("records/goals.json")!.async("string"));
        function replace(collection: string, rows: unknown[]) {
          const contents = JSON.stringify(rows);
          const entry = header.records.find((row: { collection: string }) => row.collection === collection);
          entry.bytes = Buffer.byteLength(contents);
          entry.sha256 = createHash("sha256").update(contents).digest("hex");
          zip.file(entry.path, contents, { createFolders: false });
        }
        switch (variant) {
          case "format": header.format = "wrong"; break;
          case "version": header.version = 2; break;
          case "manifest schema": header.extra = true; break;
          case "missing": zip.remove("records/goals.json"); break;
          case "manifest path": header.records[0].path = "../companies.json"; break;
          case "physical path":
            zip.remove("records/companies.json");
            zip.file("../companies.json", "[]", { createFolders: false });
            break;
          case "oversized":
            zip.file("records/companies.json", " ".repeat(256 * 1024 + 1), { createFolders: false });
            break;
          case "duplicate": header.records[1] = header.records[0]; break;
          case "count": header.records[0].count++; break;
          case "size": header.records[0].bytes++; break;
          case "digest": header.records[0].sha256 = "0".repeat(64); break;
          case "record schema":
            roles[0].extra = true;
            replace("roles", roles);
            break;
          case "dangling role":
            roles[0].companyId = crypto.randomUUID();
            replace("roles", roles);
            break;
          case "dangling goal":
            goals[0].roleId = crypto.randomUUID();
            replace("goals", goals);
            break;
        }
        const json = JSON.stringify(header);
        zip.file("manifest.json", variant === "utf8" ? Buffer.from([0xff])
          : variant === "duplicate key" ? '{"version":1,' + json.slice(1) : json);
        await pick(restorePage, await zip.generateAsync({
          type: "nodebuffer", compression: variant === "compression" ? "DEFLATE" : "STORE",
        }));
        await expect(restorePage.getByText("Invalid or unsupported target archive."), variant).toBeVisible();
        await expect(restorePage.getByRole("button", { name: "Import targets" }), variant).toHaveCount(0);
        expect(await inventory(restorePage), variant).toEqual([]);
      }
    } finally {
      await destination.close();
    }
  });

  for (const boundary of ["staged", "committed", "published"] as const) {
    test(`relaunch recovers the ${boundary} generation`, async ({ page, browser }) => {
      const archive = await source(page);
      const destination = await browser.newContext();
      try {
        let restorePage = await destination.newPage();
        const settings = new URL("/agents", page.url()).href;
        await restorePage.goto(settings);
        await preview(restorePage, archive);
        await restorePage.evaluate(({ generation, boundary }) => {
          const write = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key, value) {
            if (boundary === "committed" && key === generation) {
              IDBDatabase.prototype.transaction = () => { throw Error("Cleanup interrupted"); };
              throw Error("Projection interrupted");
            }
            write.call(this, key, value);
            const beforeCommit = boundary === "staged" && key.startsWith(generation.replace(/generation$/, "")) &&
              key !== generation && key !== generation.replace(/generation$/, "pending");
            if (beforeCommit || (boundary === "published" && key === generation)) {
              IDBDatabase.prototype.transaction = () => { throw Error("Cleanup interrupted"); };
              if (beforeCommit) throw Error("Publication interrupted");
            }
          };
        }, { generation, boundary });
        await restorePage.getByRole("button", { name: "Import targets" }).click();
        const expected = await inventory(page);
        await expect(restorePage.getByText(boundary === "published" ? "Target import complete." : /Could not finish importing/)).toBeVisible();
        expect(await inventory(restorePage)).toEqual(boundary === "published" ? expected : []);
        expect(await restorePage.evaluate(key => localStorage.getItem(key + ".pending"), key)).toBeTruthy();
        await restorePage.close();
        restorePage = await destination.newPage();
        await restorePage.goto(settings);
        await expect.poll(() => restorePage.evaluate(key => localStorage.getItem(key + ".pending"), key)).toBeNull();
        expect(await inventory(restorePage)).toEqual(boundary === "staged" ? [] : expected);
        if (boundary === "staged") {
          await preview(restorePage, archive);
          await restorePage.getByRole("button", { name: "Import targets" }).click();
          await expect(restorePage.getByText("Target import complete.")).toBeVisible();
        }
      } finally {
        await destination.close();
      }
    });
  }
});
