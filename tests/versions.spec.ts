import { expect, test, type Page } from "@playwright/test";

const source = [
  "Riley Chen",
  "riley@example.test",
  "Skills",
  "TypeScript, Python",
  "Experience",
  "Cedar Labs",
  "Software Engineer",
  "2020 - Present",
  "- Built a dashboard for 12 teams.",
  "Education",
  "Pacific College",
].join("\n");

async function create(page: Page, text = source) {
  await page.goto("/experience");
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  await page.getByLabel("Paste resume").fill(text);
  await page.getByText("Scan text").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toBeVisible();
}

async function keys(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string[][]>((resolve, reject) => {
        const req = indexedDB.open("offerbound-resumes");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const rows = db
            .transaction("versions")
            .objectStore("versions")
            .getAllKeys();
          rows.onsuccess = () => resolve(rows.result as string[][]);
          rows.onerror = () => reject(rows.error);
          db.close();
        };
      }),
  );
}

test("versions stay independent across edits, close, reopen and delete", async ({
  page,
  context,
}) => {
  await create(page);
  const plan = await page.evaluate(() => JSON.stringify(localStorage));
  await page.getByRole("button", { name: "Save as a resume" }).click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  const [first] = await keys(page);
  await expect(page.getByText("Save version", { exact: true })).toBeDisabled();
  await page.getByLabel("Resume name").fill("Temporary");
  await page.getByLabel("Resume name").fill("Pasted resume");
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Save version", { exact: true })).toBeDisabled();
  await page.getByLabel("Resume name").fill("Platform engineer");
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("Riley Taylor");
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toBeVisible();
  await page.close();
  const tab = await context.newPage();
  await tab.goto("/experience");
  await expect(tab.getByText(/Draft edited/)).toBeVisible();
  await tab.getByText("Open resume").click();
  await tab.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(tab.getByText("Riley Taylor", { exact: true })).toBeVisible();
  await tab.getByText("Save version", { exact: true }).click();
  await tab.getByText("Open resume").click();
  await tab.getByRole("button", { name: "Resume tools", exact: true }).click();
  const all = await keys(tab);
  expect(all).toHaveLength(2);
  expect(all).toContainEqual(first);
  expect(all.every(([id]) => id === first[0])).toBeTruthy();
  await tab.getByRole("button", { name: /^Version 1 ·/ }).click();
  const preview = tab.getByRole("article", { name: "Version 1" });
  await expect(preview).toContainText("Riley Chen");
  await expect(preview).toContainText("Pacific College");
  await expect(preview).toContainText("Built a dashboard");
  await expect(preview).not.toContainText("Riley Taylor");
  await expect(preview.locator("input, textarea, select")).toHaveCount(0);
  await tab.getByRole("button", { name: /^Version 2 ·/ }).click();
  await expect(tab.getByRole("article", { name: "Version 2" })).toContainText(
    "Riley Taylor",
  );
  await tab.getByText(/Show original resume/).click();
  await expect(tab.locator(".intro .source")).toHaveText(source);
  expect(await tab.evaluate(() => JSON.stringify(localStorage))).toEqual(plan);
  expect(await keys(tab)).toEqual(all);
  expect(
    await tab.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await tab.getByText("Delete resume").click();
  await tab.getByText("Delete permanently").click();
  await expect(
    tab.getByText("Resume deleted from this browser."),
  ).toBeVisible();
  expect(await keys(tab)).toEqual([]);
});

test("local and broadcast deletion open the latest surviving version", async ({
  page,
  context,
}) => {
  await create(page);
  await page.getByText("Save as a resume").click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.getByText("Import another resume").click();
  await page.getByText("Start a blank resume").click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Delete resume")).toBeVisible();
  await expect(page.getByText("Blank draft", { exact: true })).toBeVisible();

  const observer = await context.newPage();
  await observer.goto("/experience");
  await observer.getByRole("article").filter({ hasText: "Untitled resume" })
    .getByText("Open and edit").click();
  await expect(observer.getByText("Blank draft", { exact: true })).toBeVisible();

  const editor = await context.newPage();
  await editor.goto("/experience");
  await editor.getByRole("article").filter({ hasText: "Pasted resume" })
    .getByText("Open resume").click();
  await editor.getByRole("button", { name: "Resume tools", exact: true }).click();
  await editor.getByLabel("Resume name").fill("Updated resume");
  await editor.getByText("Save version", { exact: true }).click();
  await expect(editor.getByRole("heading", { name: "Updated resume" })).toBeVisible();

  await page.getByText("Delete resume").click();
  await page.getByText("Delete permanently").click();
  await expect(page.getByText("Resume deleted from this browser.")).toBeVisible();
  await expect(observer.getByText("A resume was deleted in another tab.")).toBeVisible();
  for (const tab of [page, observer]) {
    await tab.getByRole("button", { name: "Resume tools", exact: true }).click();
    await expect(tab.getByLabel("Resume name")).toHaveValue("Updated resume");
    await expect(tab.getByText("Draft matches version 2")).toBeVisible();
    await expect(tab.getByRole("button", { name: /^Version 2 ·/ })).toBeVisible();
  }
  await observer.getByLabel("Resume name").fill("Next draft");
  await observer.getByText("Save version", { exact: true }).click();
  await expect(observer.getByText("Version 3 saved in this browser.")).toBeVisible();
});

test("reverting imported role and story edits keeps version 1 current", async ({ page }) => {
  await create(page);
  await page.getByRole("button", { name: "Save as a resume" }).click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  const history = await keys(page);
  expect(history).toHaveLength(1);
  const save = page.getByRole("button", { name: "Save version" });
  await page.locator(".company-head").click();
  await page.getByText("Edit role").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByText("Remove company").click();
  await expect(save).toBeEnabled();
  await page.getByText("Find roles in saved text").click();
  await expect(page.locator(".company-head")).toContainText("Cedar Labs");
  await expect(page.getByText("Draft matches version 1")).toBeVisible();
  await expect(save).toBeDisabled();
  await page.locator(".company-head").click();
  await page.getByText("Edit role").click();
  async function revert(label: string, temporary: string, original: string) {
    const field = page.getByLabel(label, { exact: true });
    await expect(field).toHaveValue(original);
    await field.fill(temporary);
    await expect(save).toBeEnabled();
    await field.fill(original);
    await expect(page.getByText("Draft matches version 1")).toBeVisible();
    await expect(save).toBeDisabled();
  }
  await revert("Start date", "2021", "2020");
  await revert("Role location", "Remote", "");
  const present = page.getByLabel("Present", { exact: true });
  await present.uncheck();
  await page.getByLabel("End date").fill("2024");
  await expect(save).toBeEnabled();
  await present.check();
  await expect(page.getByText("Draft matches version 1")).toBeVisible();
  await page.getByText("Done editing").click();
  await page.getByText("Edit story").click();
  await revert("Story title", "Dashboard", "");
  await page.getByRole("button", { name: "Saved resumes" }).click();
  await expect(page.getByText("Open resume")).toBeVisible();
  await expect(page.getByText(/Draft edited/)).toHaveCount(0);
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(save).toBeDisabled();
  expect(await keys(page)).toEqual(history);
});

test("reverting compact dates and ongoing roles preserves the saved version", async ({ page }) => {
  await create(page, [
    "Experience",
    "Acme | Engineer | 01/2020–03/2024",
    "Built tests.",
    "Acme | Manager | 2024-Now",
    "Led hiring.",
    "Acme | Director | 2025–Current",
    "Led reviews.",
  ].join("\n"));
  await page.getByRole("button", { name: "Save as a resume" }).click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.locator(".company-head").click();
  const save = page.getByRole("button", { name: "Save version" });
  for (const [index, original] of ["03/2024", "2024", "2025"].entries()) {
    await page.getByText("Edit role").nth(index).click();
    const field = page.getByLabel(index === 0 ? "End date" : "Start date");
    await expect(field).toHaveValue(original);
    await field.fill(index === 0 ? "04/2024" : "2023");
    await expect(save).toBeEnabled();
    await field.fill(original);
    await expect(page.getByText("Draft matches version 1")).toBeVisible();
    await expect(save).toBeDisabled();
    await page.getByText("Done editing").click();
  }
  await page.getByRole("button", { name: "Saved resumes" }).click();
  await expect(page.getByText("Open resume")).toBeVisible();
  await expect(page.getByText(/Draft edited/)).toHaveCount(0);
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  const preview = page.getByRole("article", { name: "Version 1" });
  for (const dates of ["01/2020–03/2024", "2024-Now", "2025–Current"])
    await expect(preview).toContainText(dates);
});

test("failed version transaction can retry once and stale tabs cannot duplicate it", async ({
  page,
  context,
}) => {
  await create(page);
  const other = await context.newPage();
  await other.goto("/experience");
  await other.getByRole("button", { name: "Resume tools", exact: true }).click();
  const save = (p: Page) => p.getByRole("button", { name: "Save as a resume" });
  await expect(save(other)).toBeEnabled();
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args);
      if (this.name === "versions") {
        IDBObjectStore.prototype.add = add;
        request.addEventListener("success", () => this.transaction.abort());
      }
      return request;
    };
  });
  await save(page).click();
  await expect(page.getByText(/Could not save a version/)).toBeVisible();
  expect(await keys(page)).toHaveLength(0);
  await save(page).click();
  await expect(page.getByText("Open resume")).toBeVisible();
  await save(other).click();
  await expect(other.getByText(/Could not save a version/)).toBeVisible();
  expect(await keys(page)).toHaveLength(1);
});

test("a v1 library retains its original, legacy contact and export when versioned", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("offerbound-resumes", 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore("originals").add(
            { name: "Early.txt", text: "Early source" },
            "early",
          );
          db.createObjectStore("drafts").add(
            {
              revision: 4,
              contact: "early@example.test",
              companies: [],
              receipts: [],
              findings: [],
            },
            "early",
          );
          const copies = db.createObjectStore("copies", {
            autoIncrement: true,
          });
          copies.createIndex("resume", "id");
          copies.add({
            id: "early",
            text: "Earlier approved text",
            date: new Date(),
          });
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
      }),
  );
  await page.goto("/experience");
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.getByText("Save as a resume").click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  await expect(page.locator(".snapshot")).toContainText("early@example.test");
  await page.getByText(/Show original resume/).click();
  await expect(page.locator(".intro .source")).toHaveText("Early source");
  await page.getByText("Approved text history (1)").click();
  await expect(page.getByText("Earlier approved text")).toBeVisible();
  expect((await keys(page))[0][0]).toBe("early");
});

test("saving and naming a local import preserves scan access and another tab opens the latest draft", async ({
  page,
  context,
}) => {
  await create(page);
  await page.getByLabel("Resume name").fill("Local resume");
  await page.getByText("Save as a resume").click();
  await expect(page.getByText("Open resume")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/experience");
  await other.getByText("Open resume").click();
  await other.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(other.getByText("Scan saved original")).toBeVisible();
  await other.getByLabel("Resume name").fill("Renamed resume");
  await other.getByText("Save version", { exact: true }).click();
  await expect(other.getByText("Open resume")).toBeVisible();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(page.getByLabel("Resume name")).toHaveValue("Renamed resume");
  await expect(
    page.getByRole("button", { name: /^Version 2 ·/ }),
  ).toBeVisible();
  await expect(page.getByText("Scan saved original")).toBeVisible();
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("Riley Taylor");
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Scan saved original")).toHaveCount(0);
});

test("a closed application protects its exact earlier version through archive and restore", async ({ page }) => {
  await create(page);
  await page.getByText("Save as a resume").click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  const [[resumeId, versionId]] = await keys(page);
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("New Name");
  await page.getByText("Save version", {exact:true}).click();
  await expect(page.getByText("Open resume")).toBeVisible();
  const before = await keys(page);
  const role = { id: crypto.randomUUID(), title: "Engineer", level: "", location: "" };
  const company = {
    id: crypto.randomUUID(), name: "Cedar", roles: [role], applications: [{
      id: crypto.randomUUID(), role: role.id, title: "Core", status: "Closed",
      schedule: [], next: "", notes: "",
      submitted: { resumeId, versionId, number: 1, label: "Pasted resume" },
    }],
  };
  await page.evaluate((company) => {
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({
      companies: [company], selected: company.id, attempts: [],
    }));
  }, company);
  await page.goto("/targets?company="+company.id+"&role="+role.id+"&view=Applications");
  await page.getByText("Edit application").click();
  await page.getByLabel("Application title").fill("Updated application");
  await page.getByText("Save application").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto("/experience");
  await expect(page.getByText("Submitted · Version 1")).toBeVisible();
  await page.getByText("Archive",{exact:true}).click();
  await page.getByText(/Archived resumes/).click();
  await page.getByText("Delete resume").click();
  await expect(page.getByText("Delete permanently")).toHaveCount(0);
  await page.getByText("Restore resume").click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.getByRole("button",{name:/^Version 1 ·.*Submitted/}).click();
  await expect(page.locator(".snapshot")).toContainText("Riley Chen");
  await expect(page.locator(".snapshot")).not.toContainText("New Name");
  await page.getByText("Delete resume").click();
  await expect(page.getByText(/A submitted version/)).toBeVisible();
  expect(await keys(page)).toEqual(before);
});

async function submittedApplication(page: Page) {
  await create(page);
  await page.getByText("Save as a resume").click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  const [[resumeId, versionId]] = await keys(page);
  const role = { id: crypto.randomUUID(), title: "Engineer", level: "", location: "" };
  const other = { ...role, id: crypto.randomUUID(), title: "Designer" };
  const interview = { id: crypto.randomUUID(), name: "Screen", date: "2035-01-01" };
  const app = {
    id: crypto.randomUUID(), role: role.id, title: "Core", status: "Applied",
    schedule: [interview], next: "", notes: "",
    submitted: { resumeId, versionId, number: 1, label: "Pasted resume" },
  };
  const company = {
    id: crypto.randomUUID(), name: "Cedar", roles: [role, other], applications: [app],
  };
  await page.evaluate((company) => {
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({
      companies: [company], selected: company.id, attempts: [],
    }));
  }, company);
  return { company, role, other, app, interview };
}

test("both submitted resume controls restore the originating scope after reload", async ({ page }) => {
  const { company, role, other, app, interview } = await submittedApplication(page);
  const target = "/targets?company=" + company.id;
  const detail = target + "&role=" + role.id + "&view=Applications&application=" + app.id;
  const origins = [
    "/applications",
    "/applications#Scheduled",
    target + "&view=Applications",
    target + "&role=" + other.id + "&view=Applications",
    detail,
    detail + "&interview=" + interview.id + "#Scheduled",
  ];
  for (const origin of origins) {
    const filtered = origin === "/applications#Scheduled";
    const status = page.getByLabel("Interview status");
    if (filtered) {
      await page.goto("/applications");
      await status.selectOption("Scheduled");
      await expect(page).toHaveURL(origin);
      await expect(status).toHaveValue("Scheduled");
    } else {
      await page.goto(origin);
    }
    for (const control of ["Back to application", "Close preview"]) {
      await page.getByRole("link", { name: /Pasted resume/ }).click();
      await expect(page.getByRole("heading", { name: "Submitted resume" })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("article", { name: "Version 1" })).toContainText("riley@example.test");
      await page.getByText(control, { exact: true }).click();
      await expect(page).toHaveURL(origin);
      if (filtered) await expect(status).toHaveValue("Scheduled");
    }
  }
});

test("a deletion notification clears a submitted preview and an open application picker", async ({
  page,
  context,
}) => {
  const { company, role, app } = await submittedApplication(page);
  const editor = await context.newPage();
  await editor.goto("/targets?company=" + company.id + "&role=" + role.id + "&view=Applications");
  await editor.getByText("Record application").click();
  const picker = editor.getByLabel("Resume submitted");
  await picker.selectOption({ index: 1 });
  const preview = await context.newPage();
  await preview.goto("/applications");
  await preview.getByRole("link", { name: /Pasted resume/ }).click();
  const snapshot = preview.getByRole("article", { name: "Version 1" });
  await expect(snapshot).toContainText("riley@example.test");
  await page.evaluate((id) => {
    const channel = new BroadcastChannel("offerbound-resume-deletions");
    channel.postMessage(id);
    channel.close();
  }, app.submitted.resumeId);
  await expect(preview.getByText(/Could not open this version/)).toBeVisible();
  await expect(snapshot).toHaveCount(0);
  await expect(picker).toHaveValue("");
  await expect(picker).toBeDisabled();
  await expect(picker.locator("option")).toHaveCount(1);
});

for (const first of ["deletion", "submission"]) {
  test(`older version selection when ${first} finishes first`, async ({ page, context }) => {
    await create(page);
    await page.getByText("Save as a resume").click();
    await page.getByText("Open resume").click();
    await page.getByRole("button", { name: "Resume tools", exact: true }).click();
    const [earlier] = await keys(page);
    await page.getByLabel("Resume name").fill("Second version");
    await page.getByText("Save version", { exact: true }).click();
    await expect(page.getByText("Open resume")).toBeVisible();
    const url = await page.evaluate(() => {
      const role = { id: crypto.randomUUID(), title: "Engineer", level: "", location: "" };
      const company = { id: crypto.randomUUID(), name: "Cedar", roles: [role] };
      localStorage.setItem("offerbound.plan.v2", JSON.stringify({
        companies: [company], selected: company.id, attempts: [],
      }));
      const post = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function (message) {
        if (this.name !== "offerbound-resume-deletions") post.call(this, message);
      };
      return "/targets?company=" + company.id + "&role=" + role.id + "&view=Applications";
    });
    const editor = await context.newPage();
    await editor.goto(url);
    await editor.getByText("Record application").click();
    const dialog = editor.getByRole("dialog");
    await dialog.getByLabel("Target role").selectOption({ index: 1 });
    await dialog.getByLabel("Application title").fill("Core");
    await dialog.getByLabel("I applied externally").check();
    const picker = dialog.getByLabel("Resume submitted");
    await picker.selectOption({ index: 1 });
    const applications = () => editor.evaluate(() =>
      JSON.parse(localStorage.getItem("offerbound.plan.v2")!).companies[0].applications ?? [],
    );
    await page.getByText("Delete resume").click();
    if (first === "deletion") {
      await page.getByText("Delete permanently").click();
      await expect(page.getByRole("button", { name: "Paste text" })).toBeVisible();
      await dialog.getByText("Save application").click();
      await expect(dialog.getByRole("alert")).toContainText("no longer available");
      expect(await applications()).toEqual([]);
      await expect(dialog.getByLabel("Application title")).toHaveValue("Core");
      await picker.selectOption("");
      await dialog.getByText("Save application").click();
      await expect(dialog).toBeHidden();
      expect(await applications()).toEqual([expect.objectContaining({ title: "Core" })]);
      expect((await applications())[0].submitted).toBeUndefined();
    } else {
      const pending = await page.evaluateHandle(() => {
        const open = IDBFactory.prototype.open;
        const state = { release: undefined as (() => void) | undefined };
        IDBFactory.prototype.open = function (...args) {
          const request = open.apply(this, args);
          if (args[0] === "offerbound-resumes") {
            IDBFactory.prototype.open = open;
            request.addEventListener("success", (event) => {
              event.stopImmediatePropagation();
              state.release = () => request.dispatchEvent(new Event("success"));
            }, { once: true });
          }
          return request;
        };
        return state;
      });
      await page.getByText("Delete permanently").click();
      await expect.poll(() => pending.evaluate((state) => !!state.release)).toBe(true);
      await dialog.getByText("Save application").click();
      await expect(dialog).toBeHidden();
      expect((await applications())[0].submitted).toEqual({
        resumeId: earlier[0], versionId: earlier[1], number: 1, label: "Pasted resume · Version 1",
      });
      await pending.evaluate((state) => state.release!());
      await expect(page.getByText(/Could not update the library/)).toBeVisible();
      expect(await keys(page)).toContainEqual(earlier);
    }
  });
}

test("editing an application retains an unavailable historical submission", async ({ page }) => {
  const { company, role, app } = await submittedApplication(page);
  const submitted = { ...app.submitted, versionId: "historical-unavailable" };
  await page.evaluate((sent) => {
    const plan = JSON.parse(localStorage.getItem("offerbound.plan.v2")!);
    plan.companies[0].applications[0].submitted = sent;
    localStorage.setItem("offerbound.plan.v2", JSON.stringify(plan));
  }, submitted);
  await page.goto("/targets?company=" + company.id + "&role=" + role.id + "&view=Applications");
  await page.getByText("Edit application").click();
  await page.getByLabel("Application title").fill("Updated");
  await page.getByText("Save application").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await page.evaluate(() =>
    JSON.parse(localStorage.getItem("offerbound.plan.v2")!).companies[0].applications[0],
  )).toMatchObject({ title: "Updated", submitted });
});

test("a saved version with only private story facts keeps TXT empty and explains unavailable formats", async ({ page }) => {
  await page.goto("/experience");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("Start a blank resume");
  await click("Add company");
  await click("Add story");
  await click("Write it yourself");
  await page.getByLabel("Story", { exact: true }).fill("Private work");
  await click("Save story");
  await click("Edit story");
  await page.getByRole("textbox", { name: "Contribution" }).fill("Private work");
  await page.getByRole("textbox", { name: "Resume wording" }).fill("");
  await click("Done editing");
  await click("Save version");
  await click("Open and edit");
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  const preview = page.getByRole("article", { name: "Version 1" });
  await expect(preview).toContainText("no resume wording to export");
  await expect(preview.getByRole("button", { name: /Download (PDF|Word)/ })).toHaveCount(0);
  const txt = preview.getByRole("button", { name: "Download full resume (.txt)" });
  await expect(txt).toHaveAccessibleDescription(/private information and unverified wording/);
  const download = page.waitForEvent("download");
  await txt.click();
  const { readFile } = await import("node:fs/promises");
  expect(await readFile(await (await download).path(), "utf8")).toBe("");
  await preview.getByText("Story details").click();
  await expect(preview.getByText("Contribution: Private work")).toBeVisible();
});

test("formatted downloads use only the selected saved wording, including submitted versions", async ({ page }, info) => {
  const { app } = await submittedApplication(page);
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("Newer candidate");
  await page.getByText("Save version", { exact: true }).click();
  await expect(page.getByText("Open resume")).toBeVisible();
  const { resumeId, versionId } = app.submitted;
  const identifier = "中".repeat(40) + "Ł" + "a".repeat(150) + "END";
  const awards = "Gold\u0085Silver\u2028Bronze\u2029Best in class" + "\u2028 \t\u0085\u2029\n".repeat(50);
  const marginName = "中".repeat(48) + " Łukasz";
  const longNameLine = "東京 Łukasz " + "a".repeat(150) + "END";
  const nonbreaking = "中".repeat(40) + "Ł" + "b".repeat(60) + "\u00a0" + "b".repeat(60) + "END";
  const heading = "Staff Engineer, " + "International Infrastructure & Developer Experience ".repeat(4);
  await page.evaluate(({ resumeId, versionId, heading, identifier, longNameLine, nonbreaking, marginName, awards }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("offerbound-resumes");
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("versions", "readwrite");
      const store = tx.objectStore("versions");
      const key = [resumeId, versionId];
      const read = store.get(key);
      read.onsuccess = () => {
        const version = read.result;
        Object.assign(version.template, {
          name: "Zoë Łukasz 张三", summary: "東京\nŁódź\n" + identifier + "\n" + longNameLine + "\n" + nonbreaking + "\n" + marginName, custom: [{ label: "Availability", value: "München & 京都" }],
          skills: [{ label: "Languages", value: "C++, Go <3" }],
          schools: [{ school: "Université", degree: "BS", subject: "Math", dates: "2012", location: "Paris", details: "Honors" }],
          sections: [{ label: "Awards", value: awards }],
        });
        const story = { title: "Reliability", wording: "Reduced latency by 25% – “fast” isn’t enough.", context: "Private context", contribution: "", outcome: "" };
        version.companies = [{ employer: "Cedar Labs", roles: [
          { title: heading, team: "Platform", dates: "2020–2025", location: "Zürich", summary: "Owned releases.", skills: ["Rust", "Go"], stories: [story] },
          { title: "Engineer", team: "", dates: "2012–2020", location: "Oslo",
            stories: Array.from({ length: 72 }, (_, i) => ({ ...story, title: "", wording: "Project " + i + ". " + story.wording })) },
        ] }];
        store.put(version, key);
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }), { resumeId, versionId, heading, identifier, longNameLine, nonbreaking, marginName, awards });
  await page.getByText("Open resume").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  const preview = page.locator(".snapshot");
  await expect(preview).toContainText("Zoë");
  await expect(preview).toContainText("Owned releases.");
  await expect(preview).toContainText("Rust, Go");
  const state = async () => (await page.context().storageState({ indexedDB: true })).origins;
  const before = await state();
  expect(JSON.stringify(before)).toContain("offerbound-resumes");
  const unexpected: string[] = [];
  const track = (request: import("@playwright/test").Request) => {
    const url = new URL(request.url());
    if (url.origin !== info.project.use.baseURL || request.method() !== "GET" ||
        !/^\/(?:_next\/static\/|resume-fonts\/NotoSans(?:SC)?_(?:400Regular|700Bold)\.ttf$)/.test(url.pathname) ||
        url.search) unexpected.push(request.url());
  };
  page.on("request", track);
  async function save(name: string, extension: string) {
    const button = preview.getByRole("button", { name });
    await expect(button).toHaveAccessibleDescription(/private information and unverified wording/);
    const file = page.waitForEvent("download", { timeout: 10000 });
    await button.press("Enter");
    const download = await file;
    expect(download.suggestedFilename()).toBe("Offerbound-resume-v1." + extension);
    const path = info.outputPath("resume." + extension);
    await download.saveAs(path);
    return path;
  }
  await page.route("**/resume-fonts/*", route => route.abort());
  await preview.getByText("Download PDF").click();
  await expect(preview.getByRole("alert")).toContainText("Could not create PDF");
  await page.unroute("**/resume-fonts/*");
  const pdf = await save("Download PDF", "pdf");
  await expect(preview.getByRole("alert")).toHaveCount(0);
  page.off("request", track);
  await page.goto("/applications");
  await page.getByRole("link", { name: /Pasted resume/ }).click();
  await expect(preview).toContainText("Zoë");
  page.on("request", track);
  await page.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = () => {
      URL.createObjectURL = create;
      throw Error("Download unavailable");
    };
  });
  await preview.getByText("Download Word (.docx)").press("Space");
  await expect(preview.getByRole("alert")).toContainText("Could not create Word");
  const word = await save("Download Word", "docx");
  await expect(preview.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const { readFile } = await import("node:fs/promises");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const parsed = await getDocument({ data: new Uint8Array(await readFile(pdf)) }).promise;
  expect(parsed.numPages).toBeGreaterThan(1);
  const pages: string[] = [];
  for (let i = 1; i <= parsed.numPages; i++) {
    const sheet = await parsed.getPage(i);
    const { items } = await sheet.getTextContent();
    for (const item of items) {
      if ("str" in item && item.str.trim())
        expect(item.transform[4] + item.width).toBeLessThanOrEqual(sheet.view[2] - 47);
    }
    if (i === 1) {
      const text = items.filter(item => "str" in item);
      const prefix = text.find(item => item.str.trim() === "中".repeat(48));
      const name = text.findLast(item => item.str === "Łukasz");
      expect(prefix).toBeDefined();
      expect(name).toBeDefined();
      expect(prefix!.transform[5] - name!.transform[5]).toBeGreaterThan(10);
      expect(name!.transform[4]).toBeCloseTo(48);
      const tokyo = text.find(item => item.str === "東京");
      const lodz = text.find(item => item.str === "Łódź");
      expect(tokyo).toBeDefined();
      expect(lodz).toBeDefined();
      expect(tokyo!.transform[5] - lodz!.transform[5]).toBeGreaterThan(10);
    }
    pages.push(items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "").join(""));
  }
  expect(pages.join("\n")).toMatch(/Gold\n+Silver\n+Bronze\n+Best in class/);
  expect(pages.at(-1)?.trimEnd()).toMatch(/Best in class$/);
  const mammoth = await import("mammoth");
  const { value: html } = await mammoth.convertToHtml({ path: word });
  const wordText = await page.evaluate(markup => {
    const doc = new DOMParser().parseFromString(markup, "text/html");
    doc.querySelectorAll("br").forEach(br => br.replaceWith("\n"));
    doc.querySelectorAll("li").forEach(li => li.prepend("• "));
    return Array.from(doc.body.querySelectorAll("p, li"), element => element.textContent).join("\n");
  }, html);
  expect(wordText).toContain("東京\nŁódź");
  expect(wordText.endsWith("Gold\nSilver\nBronze\nBest in class")).toBe(true);
  const wording = "Reduced latency by 25% – “fast” isn’t enough.";
  const expected = [
    "Profile", "Zoë Łukasz 张三", "riley@example.test", "Availability: München & 京都",
    "", "Summary", "東京", "Łódź", identifier, longNameLine, nonbreaking, marginName, "", "Skills", "Languages: C++, Go <3", "", "Experience", "Cedar Labs",
    heading + " · Platform · 2020–2025 · Zürich", "Owned releases.", "Rust, Go", "Reliability", "• " + wording,
    "Engineer · 2012–2020 · Oslo",
    ...Array.from({ length: 72 }, (_, i) => "• Project " + i + ". " + wording),
    "", "Education", "Pacific College", "Université · BS · Math · 2012 · Paris · Honors",
    "", "Awards",
  ];
  const txt = page.waitForEvent("download");
  await preview.getByText("Download full resume (.txt)").click();
  expect(await readFile(await (await txt).path(), "utf8")).toBe([...expected, awards].join("\n"));
  const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
  expect(pages[0]).toContain("東京 Łukasz");
  // PDF extraction inserts whitespace where these long identifiers wrap.
  const pdfText = pages.join(" ").replace(/東京 Łukasz\s+[a\s]+END/u, token => {
    expect(token.replace(/\s/g, "")).toBe(longNameLine.replace(/\s/g, ""));
    return longNameLine;
  }).replace(/中[\s中Łab]*END/gu, token => {
    const original = token.includes("b") ? nonbreaking : identifier;
    expect(token.replace(/\s/g, "")).toBe(original.replace(/\s/g, ""));
    return original;
  });
  for (const text of [pdfText, wordText])
    expect(normalize(text)).toBe(normalize([...expected.slice(1), "Gold Silver Bronze Best in class"].join(" ")));
  expect(unexpected).toEqual([]);
  expect(await state()).toEqual(before);
});

test("formatted downloads omit trailing tabs without adding a blank page", async ({ page }) => {
  await page.goto("/experience");
  await page.getByText("Start a blank resume").click();
  await page.getByText("Optional overview").click();
  await page.getByText("Edit summary").click();
  const identifier = "a".repeat(87);
  const summary = "Line\n".repeat(46) + identifier + "\t\t";
  await page.getByRole("textbox", { name: "Summary" }).fill(summary);
  await page.getByText("Save version", { exact: true }).click();
  await page.getByText("Open and edit").click();
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  const preview = page.locator(".snapshot");
  async function download(name: string) {
    const file = page.waitForEvent("download");
    await preview.getByRole("button", { name }).click();
    return (await file).path();
  }
  const { readFile } = await import("node:fs/promises");
  expect(await readFile(await download("Download full resume"), "utf8")).toBe("Summary\n" + summary);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({
    data: new Uint8Array(await readFile(await download("Download PDF"))),
  }).promise;
  const { items } = await (await pdf.getPage(pdf.numPages)).getTextContent();
  expect(items.some(item => "str" in item && item.str === identifier)).toBe(true);
  expect(pdf.numPages).toBe(1);
  const mammoth = await import("mammoth");
  const { value } = await mammoth.convertToHtml({ path: await download("Download Word") });
  const last = await page.evaluate(html =>
    new DOMParser().parseFromString(html, "text/html").body.lastElementChild?.textContent, value);
  expect(last?.endsWith(identifier)).toBe(true);
});
