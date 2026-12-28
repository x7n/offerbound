import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { questions } from "../plan";

async function inspect(page: Page, data: unknown, keyboard = false) {
  const file = {
    name: "fixture.json", mimeType: "application/json",
    buffer: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)),
  };
  const button = page.getByRole("button", { name: "Inspect backup" });
  await expect(button).toBeEnabled();
  if (!keyboard) {
    await page.getByLabel("Backup file").setInputFiles(file);
    await expect(button).toBeEnabled();
    return;
  }
  await page.getByRole("button", { name: "Inspect backup" }).focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles(file);
}

async function download(page: Page) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).focus();
  await page.keyboard.press("Enter");
  const file = await pending;
  expect(file.suggestedFilename()).toBe("offerbound-backup-v1.json");
  return readFile(await file.path(), "utf8");
}

test("empty workspace stays empty through inspection and invalid files", async ({ page }) => {
  await page.goto("/agents");
  const raw = await download(page);
  const empty = {
    format: "offerbound.local-backup", schemaVersion: 1, companies: [],
    standaloneRoles: [], attempts: [], drafts: [], versions: [],
  };
  expect(JSON.parse(raw)).toEqual(empty);
  await inspect(page, raw, true);
  await expect(page.getByText("No records in this backup.")).toBeVisible();
  for (const [input, error] of [
    ["{", "valid UTF-8"],
    [{ ...empty, format: "other" }, "Choose an Offerbound"],
    [{ ...empty, schemaVersion: 2 }, "Unsupported schema"],
    [{ ...empty, schemaVersion: 0 }, "Unsupported schema"],
    [{ ...empty, token: "secret" }, "Invalid or unknown"],
    [{ ...empty, companies: [{}] }, "Invalid or unknown"],
  ] as const) {
    await inspect(page, input);
    await expect(page.getByText(error)).toBeVisible();
    await expect(page.getByText("No records in this backup.")).toHaveCount(0);
  }
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toBeNull();
});

test("round trip compares scoped IDs, checks exact story versions and never writes", async ({ page }, info) => {
  const company = crypto.randomUUID(), role = crypto.randomUUID(), token = crypto.randomUUID();
  const resumeId = "1780000000000-" + crypto.randomUUID();
  const versionId = crypto.randomUUID(), earlier = crypto.randomUUID(), storyId = crypto.randomUUID();
  const question = { id: crypto.randomUUID(), type: "Behavioral", text: "A challenge?", roles: [role], detail: "" };
  const opening = crypto.randomUUID();
  const plan = {
    selected: company, monitor: { token, revision: 1, dismissed: [] },
    connections: ["codex"], pendingLinks: ["SECRET"],
    companies: [{
      id: company, name: "Cedar", roles: [{ id: role, title: "Engineer", level: "", location: "", watch: true }],
      monitor: { board: "cedar", cadence: "Daily", paused: true },
      openings: [{ id: opening, role, title: "Engineer", source: "https://example.test/?token=SECRET", date: "2026-01-01" }],
      applications: [{ id: crypto.randomUUID(), title: "Engineer", role, opening, status: "Applied", next: "", notes: "", schedule: [] }],
      questions: [question],
      sessions: [{ id: crypto.randomUUID(), role, question, label: "Practice", answer: "Delivered",
        revision: 1, evaluations: [], changes: [], story: "Built a dashboard",
        origin: { resumeId, versionId, storyId, label: "Dashboard" } }],
    }],
    attempts: [{ id: crypto.randomUUID(), company, role, question: questions[0].id, prompt: questions[0].prompt,
      response: "Check orders", date: "2026-01-01T00:00:00Z" }],
  };
  await page.goto("/agents");
  await page.evaluate(async ({ plan, resumeId, earlier, versionId, storyId }) => {
    localStorage.setItem("offerbound.plan.v2", JSON.stringify(plan));
    localStorage.setItem("offerbound.watch.tenant", plan.monitor.token);
    localStorage.setItem("other", "/device/SECRET");
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("offerbound-resumes", 2);
      req.onupgradeneeded = () => {
        for (const name of ["drafts", "originals", "copies", "versions"]) req.result.createObjectStore(name);
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(Array.from(db.objectStoreNames), "readwrite");
        const savedAt = new Date();
        const content = {
          name: "Resume", template: { name: "Riley", email: "", phone: "", location: "", authorization: "",
            links: [], custom: [], summary: "", skills: [], education: "", sections: [] },
          companies: [{ id: crypto.randomUUID(), employer: "Cedar", roles: [{ id: crypto.randomUUID(),
            title: "Engineer", team: "", dates: "", stories: [{ id: storyId, context: "", contribution: "",
              outcome: "", excerpt: "", wording: "Built a dashboard", approved: true, proposal: "", token: "SECRET" }] }] }],
        };
        tx.objectStore("originals").put({ name: "SECRET", text: "SECRET" }, resumeId);
        tx.objectStore("copies").put({ text: "SECRET" }, 1);
        tx.objectStore("drafts").put({ ...content, receipts: ["SECRET"], revision: 2,
          versions: [earlier, versionId].map(versionId => ({ versionId, savedAt })) }, resumeId);
        for (const id of [earlier, versionId]) tx.objectStore("versions").put({
          ...content, companies: id === earlier ? [] : content.companies, resumeId, versionId: id, savedAt,
        }, [resumeId, id]);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, { plan, resumeId, earlier, versionId, storyId });
  await page.reload();
  await expect(page.getByRole("button", { name: "Inspect backup" })).toBeVisible();
  const writes: string[] = [];
  page.on("console", msg => { if (msg.text() === "unexpected write") writes.push(msg.text()); });
  await page.evaluate(() => {
    for (const method of ["setItem", "removeItem", "clear"] as const)
      Storage.prototype[method] = () => { console.error("unexpected write"); };
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      if (mode && mode !== "readonly") console.error("unexpected write");
      return transaction.call(this, stores, mode, options);
    };
  });
  const raw = await download(page);
  for (const value of [token, "SECRET", "codex", questions[0].prompt]) expect(raw).not.toContain(value);
  const data = JSON.parse(raw);
  expect(data.attempts[0].catalogVersion).toBe(questions[0].version);
  expect(data.companies[0].applications[0].opening).toBe(opening);
  await inspect(page, raw, true);
  const panel = page.getByRole("region", { name: "Backup & Restore" });
  await expect(panel.getByText("Resume versions (2)").locator("..")).toContainText("2 identical");
  await expect(panel.getByText("Watches (1)")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.screenshot({ path: info.outputPath("preview.png") });
  data.companies[0].name = "Changed";
  data.attempts[0].id = crypto.randomUUID();
  await inspect(page, data);
  await expect(panel.getByText("1 conflict")).toBeVisible();
  await expect(panel.getByText("1 to add")).toBeVisible();
  for (const mutate of [
    () => { data.companies[0].sessions[0].origin.versionId = earlier; },
    () => { data.versions.pop(); },
    () => { data.companies[0].sessions[0].story = "Wrong version"; },
    () => { data.companies[0].sessions[0].question.text = "Changed"; },
    () => { data.companies[0].applications[0].opening = crypto.randomUUID(); },
    () => { data.attempts.push(data.attempts[0]); },
    () => { data.attempts[0].catalogVersion = "unknown"; },
  ]) {
    Object.assign(data, JSON.parse(raw));
    mutate();
    await inspect(page, data);
    await expect(panel.getByText("Duplicate ID or broken reference")).toBeVisible();
    await expect(panel.getByText("Resume versions (2)")).toHaveCount(0);
  }
  expect(writes).toEqual([]);
});
