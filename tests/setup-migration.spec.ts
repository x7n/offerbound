import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, expect, type Page } from "@playwright/test";
import JSZip from "jszip";
import { testedModels, type Plan } from "../plan";
import { profilesFor } from "../AgentControls";

const key = "offerbound.plan.v2";
const general = "offerbound.preferences.v1";
const tenantKey = "offerbound.watch.tenant";
const companyId = "a0000000-1000-4000-8000-000000000001";
const roleId = "a0000000-1000-4000-8000-000000000002";
const profileId = "a0000000-1000-4000-8000-000000000003";
const tenant = "a0000000-1000-4000-8000-000000000004";
const now = Date.now();
const board = "juniper-example";
const match = {
  source: `https://job-boards.greenhouse.io/${board}/jobs/12`,
  title: "Principal Platform Engineer",
  roles: [roleId],
};
const dismissed = `https://job-boards.greenhouse.io/${board}/jobs/11`;
const settings = { board, cadence: "Weekly", paused: true };
const profile = { id: profileId, name: "Synthetic profile", provider: "codex", engine: "gpt-6.2-sol" };
const otherProfile = { ...profile, id: "a0000000-1000-4000-8000-000000000006", name: "Other synthetic profile" };
const receipt = {
  id: "a0000000-1000-4000-8000-000000000005",
  date: new Date(now).toISOString(),
  provider: profile.provider, engine: profile.engine, outcome: "Completed", usage: {},
  profileId, profileName: profile.name,
};
const setup = {
  profiles: [profile, otherProfile], defaultProfile: profileId, tests: [receipt],
  documents: { "interview-process.md": ["# First revision", "# Second revision"] },
  answerRubrics: { Behavioral: "Describe the observed result." },
  pendingLinks: ["https://example.com/jobs/pending"],
  selected: companyId, selectedRole: roleId,
};
const defaults = { appearance: "dark", timeZone: "America/Los_Angeles", cadence: "Every 6 hours" };
const source = {
  ...setup,
  companies: [{
    id: companyId, name: "Juniper Example", monitor: settings,
    roles: [{ id: roleId, title: "Platform engineer", level: "Senior", location: "Remote", watch: true }],
  }],
  connections: ["codex"], monitor: { token: tenant, revision: 1, dismissed: [dismissed] }, attempts: [],
};

async function seed(page: Page, address: string, fixture = source) {
  await page.goto(address);
  await page.evaluate(({ key, general, tenantKey, tenant, source, defaults }) => {
    localStorage.setItem(key, JSON.stringify(source));
    localStorage.setItem(general, JSON.stringify({ ...defaults, obsolete: "local" }));
    localStorage.setItem(tenantKey, tenant);
  }, { key, general, tenantKey, tenant, source: fixture, defaults });
  await page.reload();
}

async function download(page: Page) {
  const requested = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download target archive" }).click();
  return readFile((await (await requested).path())!);
}

async function inspect(archive: Buffer) {
  const zip = await JSZip.loadAsync(archive);
  const contents = await zip.file("records/setup.json")!.async("string");
  expect(contents).not.toContain(tenant);
  return JSON.parse(contents)[0];
}

async function preview(page: Page, archive: Buffer) {
  await page.getByLabel("Target archive file").setInputFiles({
    name: "fixture.offerbound-export", mimeType: "application/zip", buffer: archive,
  });
  await expect(page.getByRole("button", { name: "Import targets" })).toBeEnabled();
}

async function inventory(page: Page) {
  return page.evaluate(({ key, general, tenantKey }) => {
    const generation = localStorage.getItem(key + ".generation");
    const json = localStorage.getItem(generation ? key + "." + generation : key);
    return {
      generation, plan: JSON.parse(json ?? "null"),
      preferences: localStorage.getItem(general), tenant: localStorage.getItem(tenantKey),
    };
  }, { key, general, tenantKey });
}

async function companion() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address() as { port: number };
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  const directory = await mkdtemp(join(tmpdir(), "offerbound-setup-"));
  const store = join(directory, ".offerbound", String(port));
  await mkdir(store, { recursive: true });
  const watches = join(store, "watches.sqlite");
  const watchDb = new DatabaseSync(watches);
  watchDb.exec("CREATE TABLE tenants (token TEXT PRIMARY KEY, due INTEGER, data TEXT NOT NULL)");
  watchDb.prepare("INSERT INTO tenants VALUES (?, NULL, ?)").run(tenant, JSON.stringify({
    revision: 1,
    watches: [{
      id: companyId, config: { ...settings, id: companyId, roles: [{ id: roleId, title: "Platform engineer" }], excluded: [11] },
      attempt: now, success: now, outcome: "found", next: null, matches: [match],
    }],
  }));
  watchDb.close();
  const usage = join(store, "usage.sqlite");
  const usageDb = new DatabaseSync(usage);
  usageDb.exec(`
    CREATE TABLE started (id INTEGER PRIMARY KEY CHECK (id = 1), time INTEGER NOT NULL);
    CREATE TABLE requests (id INTEGER PRIMARY KEY, time INTEGER NOT NULL, feature TEXT NOT NULL,
      provider TEXT NOT NULL, model TEXT NOT NULL, input INTEGER, output INTEGER, cache_read INTEGER,
      cache_write INTEGER, cost REAL, rate TEXT);
  `);
  usageDb.prepare("INSERT INTO started VALUES (1, ?)").run(now - 24 * 3600_000);
  usageDb.prepare("INSERT INTO requests VALUES (1, ?, 'behavioral', ?, ?, 123, 45, NULL, NULL, 0.01, 'fixture')")
    .run(now, profile.provider, profile.engine);
  usageDb.close();
  const child = spawn(process.execPath, ["--experimental-strip-types", "local/server.ts"], {
    env: { ...process.env, HOME: directory, PORT: String(port), NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST: "1" },
  });
  const baseURL = `http://127.0.0.1:${port}`;
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }
    await rm(directory, { recursive: true, force: true });
  };
  try {
    await expect.poll(async () => (await fetch(baseURL + "/agents").catch(() => undefined))?.status).toBe(200);
    return { baseURL, watches, usage, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

test("profiles follow connection order and include disconnected imports once", () => {
  const claude = { id: "claude", name: "Claude", provider: "claude", engine: "claude-sonnet-5-6" } as const;
  const plan: Plan = {
    companies: [], attempts: [], selected: null, tests: [], connections: ["codex", "claude"],
    profiles: [{ ...profile, provider: "codex" }, claude, { ...otherProfile, provider: "codex" }],
  };
  expect(profilesFor(plan).map(p => p.id)).toEqual([profileId, otherProfile.id, claude.id]);
  plan.connections = ["claude"];
  plan.unconfirmedProfiles = [profileId, otherProfile.id];
  expect(profilesFor(plan).map(p => p.id)).toEqual([claude.id, profileId, otherProfile.id]);
  plan.connections.push("codex");
  plan.unconfirmedProfiles = [otherProfile.id];
  expect(profilesFor(plan).map(p => p.id)).toEqual([claude.id, profileId, otherProfile.id]);
});

test.describe("test-gated setup migration", () => {
  test.skip(process.env.NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST !== "1", "Requires the migration test build");

  test("SQLite history and saved setup reopen without sending runtime requests", async ({ page, browser }) => {
    const service = await companion();
    const destination = await browser.newContext();
    try {
      const chat = {
        time: now, feature: "floating", provider: profile.provider, model: profile.engine,
        companyId, questionType: "Behavioral", usage: { cacheRead: 12 },
      };
      const ledger = new DatabaseSync(service.usage);
      ledger.prepare(`INSERT INTO requests
        (time, feature, provider, model, company_id, question_type, cache_read)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(chat.time, chat.feature, chat.provider, chat.model, chat.companyId, chat.questionType, chat.usage.cacheRead);
      ledger.close();
      await seed(page, service.baseURL + "/agents");
      const before = await inventory(page);
      const dbs = await Promise.all([readFile(service.watches), readFile(service.usage)]);
      const archive = await download(page);
      const exported = await inspect(archive);
      expect(exported).toMatchObject({
        ...setup, defaults, currentCompanion: "available", dismissed: [dismissed],
        watches: [{ companyId, settings, roles: [roleId] }],
        companion: { status: "available", reports: [{ id: companyId, board, attempt: now, success: now, outcome: "found", matches: [match] }] },
      });
      const expectedUsage = {
        since: now - 24 * 3600_000,
        requests: [{
          time: now, feature: "behavioral", provider: profile.provider, model: profile.engine,
          usage: { input: 123, output: 45 }, cost: 0.01, rate: "fixture",
        }, chat],
      };
      expect(exported.companion.usage).toEqual(expectedUsage);
      expect(exported.companion.reports[0]).not.toHaveProperty("next");
      expect(await inventory(page)).toEqual(before);
      expect(await Promise.all([readFile(service.watches), readFile(service.usage)])).toEqual(dbs);

      const restored = await destination.newPage();
      await restored.goto(service.baseURL + "/agents");
      await preview(restored, archive);
      const runtime: string[] = [];
      restored.on("request", request => {
        if (new URL(request.url()).pathname.startsWith("/local-")) runtime.push(request.url());
      });
      await restored.getByRole("button", { name: "Import targets" }).click();
      await expect(restored.getByText("Target import complete.")).toBeVisible();
      await restored.reload();
      const saved = await inventory(restored);
      expect(saved.tenant).toBeNull();
      expect(saved.preferences).toBeNull();
      expect(saved.plan).toMatchObject({
        ...setup, defaults, connections: [], unconfirmedProfiles: [profileId, otherProfile.id], historicalTests: [receipt.id],
        restoredDismissals: [dismissed], companionHistory: exported.companion,
        companies: [{ restoredWatch: settings, roles: [{ id: roleId, watch: true }] }],
      });
      expect(saved.plan).not.toHaveProperty("monitor");
      await expect(restored.getByLabel("Appearance")).toHaveValue("dark");
      await expect(restored.getByLabel("Default frequency for new watches")).toHaveValue("Every 6 hours");
      await restored.getByText("Setup and connection settings").click();
      await expect(restored.getByRole("region", { name: profile.name, exact: true })).toContainText("Completed");
      await expect(restored.getByText("Companion coverage began", { exact: false })).toBeVisible();
      await expect(restored.getByLabel("Usage summary")).toContainText("$0.01");
      await restored.goto(service.baseURL + "/openings");
      await expect(restored.getByRole("link", { name: match.title })).toHaveAttribute("href", match.source);
      await restored.goto(service.baseURL + "/targets?company=" + companyId + "&view=Openings");
      await expect(restored.getByRole("button", { name: "Start watch" })).toBeEnabled();
      await expect(restored.getByText(/Live monitoring and alerts are unavailable|Syncing watch/)).toHaveCount(0);
      expect(runtime).toEqual([]);

      await restored.goto(service.baseURL + "/agents");
      expect((await inspect(await download(restored))).companion).toEqual(exported.companion);
      await restored.route("**/local-migration-history", route => route.fulfill({ status: 404 }), { times: 1 });
      await restored.route("**/local-watches", route => route.fulfill({ status: 404 }), { times: 1 });
      const hosted = await download(restored);
      expect(await inspect(hosted)).toMatchObject({ currentCompanion: "unavailable", companion: exported.companion });
      const previewPage = await browser.newPage();
      try {
        await previewPage.goto(service.baseURL + "/agents");
        await preview(previewPage, hosted);
        await expect(previewPage.getByText(/Source companion unavailable. Archived history available/)).toBeVisible();
      } finally { await previewPage.close(); }
      const localUsage = new DatabaseSync(service.usage);
      localUsage.prepare(`INSERT INTO requests
        (time, feature, provider, model, input, output, cache_read, cache_write, cost, rate)
        VALUES (?, 'design', ?, ?, 210, 50, NULL, NULL, 0.02, 'fixture')`)
        .run(Date.now(), profile.provider, profile.engine);
      localUsage.close();
      await restored.getByRole("button", { name: "Show local usage" }).click();
      await expect(restored.getByText("Usage recorded by OfferBond on this device.")).toBeVisible();
      await expect(restored.getByLabel("Usage summary")).toContainText("$0.03");
      await restored.getByRole("button", { name: "Show imported usage" }).click();
      await expect(restored.getByText("Companion coverage began", { exact: false })).toBeVisible();
      await expect(restored.getByLabel("Usage summary")).toContainText("$0.01");
      const recaptured = (await inspect(await download(restored))).companion;
      expect(recaptured.usage.requests).toEqual([
        ...expectedUsage.requests,
        expect.objectContaining({ feature: "design", cost: 0.02 }),
      ]);

      await restored.getByText("Setup and connection settings").click();
      await restored.route("**/local-assessment", route => route.fulfill({
        json: { feedback: { finding: "Fixture result", exercise: "What changed?" }, usage: {} },
      }), { times: 1 });
      await restored.getByRole("button", { name: "Test " + profile.name, exact: true }).click();
      const picker = restored.getByLabel("Default agent and model");
      await expect(picker).toHaveValue(profileId);
      await restored.route("**/local-assessment", route => route.fulfill({ status: 502, json: { usage: {} } }));
      await restored.getByRole("button", { name: "Test " + otherProfile.name, exact: true }).click();
      await expect(restored.getByRole("region", { name: otherProfile.name, exact: true })).toContainText("Failed");
      await expect(picker).toHaveValue("");
      await restored.getByRole("button", { name: "Remove " + otherProfile.name }).click();
      await expect(restored.getByRole("region", { name: otherProfile.name, exact: true })).toHaveCount(0);
      expect(testedModels((await inventory(restored)).plan)).toEqual([]);

    } finally {
      await destination.close();
      await service.stop();
    }
  });

  test("an imported watch needs a successful probe before scoped local sync", async ({ page, browser, baseURL }) => {
    const fixture = structuredClone(source);
    const otherBoard = "cedar-example";
    const unselected = { ...fixture.companies[0].roles[0], id: "a0000000-1000-4000-8000-000000000007", title: "Designer", watch: false };
    fixture.companies[0].roles.push(unselected);
    fixture.companies.push({
      id: "a0000000-1000-4000-8000-000000000008", name: "Cedar Example",
      monitor: { ...settings, board: otherBoard },
      roles: [{ ...unselected, id: "a0000000-1000-4000-8000-000000000009", watch: true }],
    });
    fixture.monitor.dismissed.push(`https://job-boards.greenhouse.io/${otherBoard}/jobs/99`);
    await seed(page, baseURL + "/agents", fixture);
    const archive = await download(page);
    const restored = await browser.newPage();
    try {
      await restored.goto(baseURL + "/agents");
      await preview(restored, archive);
      const requests: unknown[] = [];
      let ready = false;
      await restored.route("**/local-watches", route => {
        const body = route.request().postDataJSON();
        requests.push(body);
        if (!ready) return route.fulfill({ status: 503 });
        if (body === null) return route.fulfill({ status: 204 });
        return route.fulfill({ json: [{ id: companyId, next: Date.now() + 60000, matches: [] }] });
      });
      await restored.getByRole("button", { name: "Import targets" }).click();
      await expect(restored.getByText("Target import complete.")).toBeVisible();
      await restored.goto(baseURL + "/targets?company=" + companyId + "&view=Openings");
      const start = restored.getByRole("button", { name: "Start watch" });
      await expect(start).toBeEnabled();
      const before = await inventory(restored);
      expect(before.tenant).toBeNull();
      expect(requests).toEqual([]);
      await start.click();
      await expect(restored.getByText("Start the local service to enable monitoring.")).toBeVisible();
      expect(requests).toEqual([null]);
      expect(await inventory(restored)).toEqual(before);

      ready = true;
      await start.click();
      await expect(restored.getByText("Watch active", { exact: true })).toBeVisible();
      const saved = await inventory(restored);
      expect(saved.tenant).toEqual(expect.any(String));
      expect(saved.tenant).not.toBe(tenant);
      expect(saved.plan.monitor.token).toBe(saved.tenant);
      expect(requests).toEqual([null, null, {
        token: saved.tenant, previous: 0, revision: 1,
        watches: [{
          id: companyId, board, cadence: "Weekly", paused: false,
          roles: [{ id: roleId, title: "Platform engineer" }], excluded: [11],
        }],
      }]);
    } finally { await restored.close(); }
  });

  test("a companion read failure prevents download", async ({ page }) => {
    const service = await companion();
    try {
      await seed(page, service.baseURL + "/agents");
      const db = new DatabaseSync(service.usage);
      db.exec("DROP TABLE requests");
      db.close();
      const downloads: string[] = [];
      page.on("download", file => downloads.push(file.suggestedFilename()));
      await page.getByRole("button", { name: "Download target archive" }).click();
      await expect(page.getByText("Could not read companion history.", { exact: false })).toBeVisible();
      expect(downloads).toEqual([]);
    } finally { await service.stop(); }
  });

  test("hosted-only history is explicit and a staged error rolls back all setup", async ({ page, browser, baseURL }) => {
    await seed(page, baseURL + "/agents");
    const archive = await download(page);
    expect(await inspect(archive)).toMatchObject({ defaults, currentCompanion: "unavailable", companion: { status: "unavailable" } });
    const destination = await browser.newContext();
    try {
      const restored = await destination.newPage();
      await restored.goto(baseURL + "/agents");
      await preview(restored, archive);
      await restored.evaluate(key => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name, value) {
          write.call(this, name, value);
          if (name.startsWith(key + ".") && !name.endsWith(".pending") && !name.endsWith(".generation"))
            throw Error("Interrupted after staging");
        };
      }, key);
      await restored.getByRole("button", { name: "Import targets" }).click();
      await expect(restored.getByText("Could not finish importing targets.", { exact: false })).toBeVisible();
      await restored.reload();
      expect(await inventory(restored)).toEqual({ generation: null, plan: null, preferences: null, tenant: null });
      await expect(restored.getByLabel("Appearance")).toHaveValue("light");
      await preview(restored, archive);
      await restored.getByRole("button", { name: "Import targets" }).click();
      await expect(restored.getByLabel("Appearance")).toHaveValue("dark");

      await expect(restored.getByText("Companion usage history was unavailable in the export.")).toBeVisible();
      await expect(restored.getByLabel("Usage summary")).toHaveCount(0);
      await expect(restored.getByText("No usage history")).toHaveCount(0);
      await restored.getByRole("button", { name: "Show local usage" }).click();
      await expect(restored.getByLabel("Usage summary")).toBeVisible();
      await restored.getByRole("button", { name: "Show imported usage" }).click();
      await expect(restored.getByLabel("Usage summary")).toHaveCount(0);

      // Simulate a renderer with an old projection after the durable generation changed.
      await restored.evaluate(key => {
        const read = Storage.prototype.getItem;
        Storage.prototype.getItem = function (name) {
          return name === key + ".generation" ? null : read.call(this, name);
        };
      }, key);
      await restored.getByRole("button", { name: "Download target archive" }).click();
      await expect(restored.getByText("The source workspace changed. Try the export again.")).toBeVisible();
    } finally { await destination.close(); }
  });
  test("preview rejects an out-of-range imported usage timestamp", async ({ page, browser, baseURL }) => {
    await seed(page, baseURL + "/agents");
    const zip = await JSZip.loadAsync(await download(page));
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
    const collection = manifest.records.find(({ collection }: { collection: string }) => collection === "setup");
    const [portable] = JSON.parse(await zip.file(collection.path)!.async("string"));
    async function archiveWithUsage(since: number, time: number) {
      const requests = [{ time, feature: "behavioral", provider: profile.provider, model: profile.engine, usage: {} }];
      portable.companion = { status: "available", reports: [], usage: { since, requests } };
      const bytes = Buffer.from(JSON.stringify([portable]));
      collection.bytes = bytes.length;
      collection.sha256 = createHash("sha256").update(bytes).digest("hex");
      zip.file(collection.path, bytes, { createFolders: false });
      zip.file("manifest.json", JSON.stringify(manifest));
      return zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
    }
    const destination = await browser.newContext();
    try {
      const restored = await destination.newPage();
      await restored.goto(baseURL + "/agents");
      for (const [since, time] of [[9e15, now], [now, 9e15]]) {
        await preview(restored, await archiveWithUsage(now, now));
        await restored.getByLabel("Target archive file").setInputFiles({
          name: "fixture.offerbound-export", mimeType: "application/zip", buffer: await archiveWithUsage(since, time),
        });
        await expect(restored.getByText("Invalid or unsupported target archive.")).toBeVisible();
        await expect(restored.getByRole("button", { name: "Import targets" })).toHaveCount(0);
        expect((await inventory(restored)).generation).toBeNull();
      }
    } finally { await destination.close(); }
  });

  test("a version 1 target-only archive still imports without General settings", async ({ page, browser, baseURL }) => {
    await seed(page, baseURL + "/agents");
    const zip = await JSZip.loadAsync(await download(page));
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
    manifest.scope = "target-slice";
    manifest.records = manifest.records.filter(({ collection }: { collection: string }) => collection !== "setup");
    zip.file("manifest.json", JSON.stringify(manifest));
    zip.remove("records/setup.json");
    const archive = await zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
    const destination = await browser.newContext();
    try {
      const restored = await destination.newPage();
      await restored.goto(baseURL + "/agents");
      await preview(restored, archive);
      await restored.getByRole("button", { name: "Import targets" }).click();
      await expect(restored.getByText("Target import complete.")).toBeVisible();
      expect((await inventory(restored)).plan).not.toHaveProperty("defaults");
      await expect(restored.getByLabel("Appearance")).toHaveValue("light");
    } finally { await destination.close(); }
  });

});
