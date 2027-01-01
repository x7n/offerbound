import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { anchors, expectations } from "../design";
import { questions } from "../plan";
import { anchors as behavioralAnchors } from "../runbook";

async function inspect(page: Page, data: unknown, keyboard = false) {
  const file = {
    name: "fixture.json", mimeType: "application/json",
    buffer: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)),
  };
  const button = page.getByRole("button", { name: "Upload backup" });
  await expect(button).toBeEnabled();
  if (!keyboard) {
    await page.getByLabel("Backup file").setInputFiles(file);
    await expect(button).toBeEnabled();
    return;
  }
  const chooser = page.waitForEvent("filechooser");
  await button.press("Enter");
  await (await chooser).setFiles(file);
}

async function download(page: Page) {
  const button = page.getByRole("button", { name: "Download backup" });
  await expect(button).toBeEnabled();
  const pending = page.waitForEvent("download");
  await button.press("Enter");
  const file = await pending;
  expect(file.suggestedFilename()).toBe("offerbound-backup-v2.json");
  return readFile(await file.path(), "utf8");
}

test("empty workspace stays empty through inspection and invalid files", async ({ page }) => {
  await page.goto("/agents");
  await page.getByText("What’s in a backup?").click();
  await expect(page.getByText("10,000 array entries across all lists")).toBeVisible();
  await expect(page.getByText(/^Excludes original files/)).toContainText("resume evaluation runbooks");
  const empty = {
    format: "offerbound.local-backup", schemaVersion: 1, companies: [],
    standaloneRoles: [], attempts: [], drafts: [], versions: [],
  };
  await inspect(page, empty, true);
  await expect(page.getByText("No records in this backup.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel preview" }).click();
  await expect(page.getByRole("button", { name: "Upload backup" })).toBeFocused();
  await expect(page.getByText("Restore preview")).toHaveCount(0);
  const raw = await download(page);
  expect(JSON.parse(raw)).toEqual({ ...empty, schemaVersion: 2 });
  await inspect(page, raw);
  await expect(page.getByText("No records in this backup.")).toBeVisible();
  for (const [input, error] of [
    ["{", "valid UTF-8"],
    [{ ...empty, format: "other" }, "Choose an Offerbound"],
    [{ ...empty, schemaVersion: 3 }, "Unsupported schema"],
    [{ ...empty, schemaVersion: 0 }, "Unsupported schema"],
    [{ ...empty, token: "secret" }, "Invalid or unknown"],
    [{ ...empty, companies: [{}] }, "Invalid or unknown"],
  ] as const) {
    await inspect(page, input);
    await expect(page.getByText(error)).toBeVisible();
    await expect(page.getByText("No records in this backup.")).toHaveCount(0);
  }
  const excess = Array(10_001).fill(0);
  for (const input of [
    ...["companies", "standaloneRoles", "attempts", "drafts", "versions"].map(key => ({ ...empty, [key]: excess })),
    { ...empty, drafts: [{ template: { links: excess } }] },
  ]) {
    await inspect(page, input);
    await expect(page.getByText("Backups support up to 10,000 array entries")).toBeVisible();
  }
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toBeNull();
});

test("legacy resume contacts become template fields without changing stored drafts or IDs", async ({ page }) => {
  await page.goto("/agents");
  const contacts = [
    { id: "early", contact: "early@example.test" },
    { id: "1780000000000-" + crypto.randomUUID(), contact: "Line one\nLine two" },
    { id: "blank", contact: "" },
  ];
  await page.evaluate(rows => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("offerbound-resumes", 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      const originals = db.createObjectStore("originals");
      const drafts = db.createObjectStore("drafts");
      db.createObjectStore("versions");
      db.createObjectStore("copies");
      for (const { id, contact } of rows) {
        originals.add({ name: "Early.txt", text: "Private source" }, id);
        drafts.add({ revision: 4, companies: [], contact, receipts: [], findings: [] }, id);
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { request.result.close(); resolve(); };
  }), contacts);
  const before = await page.context().storageState({ indexedDB: true });
  const raw = await download(page);
  const data = JSON.parse(raw);
  const template = { name: "", email: "", phone: "", location: "", authorization: "",
    links: [], custom: [], summary: "", skills: [], education: "", sections: [] };
  const draft = { revision: 4, companies: [], versions: [], imported: true };
  expect(data.drafts).toHaveLength(3);
  expect(data.drafts).toEqual(expect.arrayContaining([
    { ...draft, resumeId: "early", template: { ...template, email: "early@example.test" } },
    { ...draft, resumeId: contacts[1].id, template: { ...template,
      custom: [{ label: "Contact details", value: "Line one\nLine two" }] } },
    { ...draft, resumeId: "blank", template },
  ]));
  expect(raw).not.toContain("Private source");
  await inspect(page, raw);
  await expect(page.getByText("Resume drafts (3)").locator("..")).toContainText("3 identical");
  expect(await page.context().storageState({ indexedDB: true })).toEqual(before);
  data.drafts[0].resumeId = "";
  await inspect(page, data);
  await expect(page.getByText("Invalid or unknown")).toBeVisible();
});

test("missing local story sources block download and comparison without blaming a valid file", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const question = { id: id(), type: "Behavioral", text: "A challenge?", roles: [], detail: "" };
  const origin = { resumeId: "1780000000000-" + id(), versionId: id(), storyId: id(), label: "Private resume" };
  const session = { id: id(), question, label: "Practice", answer: "Delivered", revision: 1,
    story: "Private story", origin };
  const company = { id: id(), name: "Cedar", roles: [], questions: [question], sessions: [session] };
  const empty = { format: "offerbound.local-backup", schemaVersion: 1, companies: [],
    standaloneRoles: [], attempts: [], drafts: [], versions: [] };
  await page.goto("/agents");
  await page.evaluate(c => localStorage.setItem("offerbound.plan.v2", JSON.stringify({
    selected: c.id, attempts: [], companies: [{ ...c, sessions: [{ ...c.sessions[0], evaluations: [], changes: [] }] }],
  })), company);
  await page.reload();
  const status = page.getByRole("region", { name: "Backup and restore" }).getByRole("status");
  const downloads: string[] = [];
  page.on("download", file => downloads.push(file.suggestedFilename()));
  await page.getByRole("button", { name: "Download backup" }).click();
  await expect(status).toContainText("Review local practice stories and their linked resume versions");
  await inspect(page, { ...empty, companies: [company] });
  await expect(status).toContainText("Choose a complete export");
  await inspect(page, empty);
  await expect(status).toContainText("Review local practice stories and their linked resume versions");
  await expect(status).not.toContainText(/Choose a complete export|Private|Read-only preview/);
  expect(downloads).toEqual([]);
});

test("round trip compares scoped IDs, checks exact story versions and never writes", async ({ page }, info) => {
  const company = crypto.randomUUID(), role = crypto.randomUUID(), token = crypto.randomUUID();
  const resumeId = "early/copy";
  const versionId = crypto.randomUUID(), earlier = crypto.randomUUID(), storyId = crypto.randomUUID();
  const question = { id: crypto.randomUUID(), type: "Behavioral", text: "A challenge?", roles: [role], detail: "" };
  const opening = crypto.randomUUID();
  const school = { school: "Cedar College", degree: "BS", subject: "Math", dates: "2020", location: "", details: "" };
  const submitted = { resumeId, versionId: earlier, number: 1, label: "Resume · Version 1" };
  const followUp = { date: "2026-01-12", done: false };
  const plan = {
    selected: company, monitor: { token, revision: 1, dismissed: [] },
    connections: ["codex"], pendingLinks: ["SECRET"],
    companies: [{
      id: company, name: "Cedar", roles: [{ id: role, title: "Engineer", level: "", location: "", watch: true }],
      monitor: { board: "cedar", cadence: "Daily", paused: true },
      openings: [{ id: opening, role, title: "Engineer", source: "https://example.test/?token=SECRET", date: "2026-01-01" }],
      applications: [{ id: crypto.randomUUID(), title: "Engineer", role, opening, status: "Applied",
        applied: "2026-01-02", followUp, submitted, next: "", notes: "", schedule: [] }],
      questions: [question],
      sessions: [{ id: crypto.randomUUID(), role, question, label: "Practice", answer: "Delivered",
        revision: 1, evaluations: [], changes: [], story: "Built a dashboard",
        origin: { resumeId, versionId, storyId, label: "Resume · Version 2 · Cedar · Engineer" } }],
    }],
    attempts: [{ id: crypto.randomUUID(), company, role, question: questions[0].id, prompt: questions[0].prompt,
      response: "Check orders", date: "2026-01-01T00:00:00Z" }],
  };
  await page.goto("/agents");
  await page.evaluate(async ({ plan, resumeId, earlier, versionId, storyId, school }) => {
    localStorage.setItem("offerbound.plan.v2", JSON.stringify(plan));
    localStorage.setItem("offerbound.watch.tenant", plan.monitor.token);
    localStorage.setItem("other", "/device/SECRET");
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("offerbound-experience", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("records");
      req.onsuccess = () => {
        const tx = req.result.transaction("records", "readwrite");
        tx.objectStore("records").put({ template: { name: "Shared Riley", email: "", phone: "", location: "", authorization: "",
          links: [], custom: [], summary: "", skills: [], education: "", sections: [], token: "SECRET" },
          companies: [], revision: 1, receipts: [], findings: [] }, "shared");
        tx.oncomplete = () => { req.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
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
          name: " Resume", template: { name: "Riley", email: "", phone: "", location: "", authorization: "",
            schools: [{ ...school, token: "SECRET" }],
            links: [{ label: "Portfolio", value: "example.test", token: "SECRET" }], custom: [], summary: "", skills: [], education: "", sections: [] },
          companies: [{ id: crypto.randomUUID(), employer: "Cedar", roles: [{ id: crypto.randomUUID(),
            title: "Engineer", team: "", dates: "", stories: [{ id: storyId, context: "", contribution: "Built a dashboard",
              outcome: "", excerpt: "", wording: "Built a dashboard", approved: true, proposal: "", token: "SECRET" }] }] }],
        };
        tx.objectStore("originals").put({ name: "SECRET", text: "SECRET" }, resumeId);
        tx.objectStore("copies").put({ text: "SECRET" }, 1);
        tx.objectStore("drafts").put({ ...content, receipts: ["SECRET"], revision: 3,
          archived: true, targetCompany: "Cedar", targetRole: "Engineer",
          versions: [earlier, versionId].map(versionId => ({ versionId, savedAt })) }, resumeId);
        tx.objectStore("versions").put({
          name: content.name, template: { ...content.template, name: "", links: [] }, companies: [],
          resumeId, versionId: earlier, savedAt,
        }, [resumeId, earlier]);
        tx.objectStore("versions").put({
          ...content, targetCompany: "Pine", targetRole: "Lead", resumeId, versionId, savedAt,
        }, [resumeId, versionId]);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, { plan, resumeId, earlier, versionId, storyId, school });
  await page.reload();
  await expect(page.getByRole("button", { name: "Upload backup" })).toBeVisible();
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
  for (const row of [...data.drafts, ...data.versions]) {
    expect(row.name).toBe(" Resume");
    expect(row.template.schools).toEqual([school]);
    expect(row.template.links).toEqual(row.versionId === earlier ? [] : [{ label: "Portfolio", value: "example.test" }]);
  }
  expect(data.drafts[0]).toMatchObject({ archived: true, targetCompany: "Cedar", targetRole: "Engineer" });
  expect(data.versions).toContainEqual(expect.objectContaining({ versionId, targetCompany: "Pine", targetRole: "Lead" }));
  expect(data.attempts[0].catalogVersion).toBe(questions[0].version);
  expect(data.companies[0].applications[0]).toMatchObject({ opening, applied: "2026-01-02", followUp, submitted });
  await inspect(page, raw);
  const panel = page.getByRole("region", { name: "Backup and restore" });
  await expect(panel.getByText("Resume versions (2)").locator("..")).toContainText("2 identical");
  await expect(panel.getByText("Watches (1)")).toBeVisible();
  expect(data.shared.template.name).toBe("Shared Riley");
  await expect(panel.getByText("Shared Profile and Work Experience (1)")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.screenshot({ path: info.outputPath("preview.png") });
  await panel.getByText("What’s in a backup?").click();
  await expect(panel.getByText(/diagram files and links/)).toBeVisible();
  for (const change of [
    { applied: "2026-01-03" },
    { submitted: { ...submitted, label: "Saved resume · Version 1" } },
    { followUp: { ...followUp, done: true } },
    { submitted: { resumeId, versionId, number: 2, label: "Resume · Version 2" } },
    { applied: undefined, submitted: undefined, followUp: undefined },
  ]) {
    const edited = JSON.parse(raw);
    Object.assign(edited.companies[0].applications[0], change);
    await inspect(page, edited);
    await expect(panel.getByText("Applications (1)").locator("..")).toContainText("1 conflict");
  }
  const numbered = JSON.parse(raw);
  const saved = numbered.versions.find((v: { versionId: string }) => v.versionId === versionId);
  saved.name = "Resume · Version 7";
  saved.companies[0].employer = "Version 8";
  saved.companies[0].roles[0].stories[0].title = "Version 9";
  numbered.companies[0].sessions[0].origin.label =
    "Resume · Version 7 · Version 2 · Version 8 · Engineer · Version 9";
  numbered.companies[0].applications[0].submitted.label = "Saved resume";
  await inspect(page, numbered);
  await expect(panel.getByText("Practice sessions (1)").locator("..")).toContainText("1 conflict");
  numbered.companies[0].sessions[0].origin.label =
    "Resume · Version 7 · Version 2 · Version 8 · Engineer · Other title";
  await inspect(page, numbered);
  await expect(panel.getByText("Duplicate ID or broken reference")).toBeVisible();
  const short = JSON.parse(raw);
  short.companies[0].sessions[0].origin.label = "Resume · Version 2";
  await inspect(page, short);
  await expect(panel.getByText("Practice sessions (1)").locator("..")).toContainText("1 conflict");
  const renamed = JSON.parse(raw);
  const first = renamed.versions.find((v: { versionId: string }) => v.versionId === earlier);
  const second = renamed.versions.find((v: { versionId: string }) => v.versionId === versionId);
  first.companies = second.companies;
  second.name = "Beta";
  const origin = renamed.companies[0].sessions[0].origin;
  origin.versionId = earlier;
  origin.label = "Resume · Version 1 · Cedar · Engineer";
  await inspect(page, renamed);
  await expect(panel.getByText("Practice sessions (1)").locator("..")).toContainText("1 conflict");
  origin.versionId = versionId;
  await inspect(page, renamed);
  await expect(panel.getByText("Duplicate ID or broken reference")).toBeVisible();
  const legacy = JSON.parse(raw);
  legacy.companies[0].sessions[0].origin.label = "Dashboard";
  for (const row of [legacy.drafts[0], legacy.versions.find((v: { versionId: string }) => v.versionId === versionId)]) {
    delete row.archived;
    delete row.targetCompany;
    delete row.targetRole;
    delete row.template.schools;
  }
  await inspect(page, legacy);
  await expect(panel.getByText("Resume drafts (1)").locator("..")).toContainText("1 conflict");
  await expect(panel.getByText("Resume versions (2)").locator("..")).toContainText("1 conflict");
  data.drafts[0].targetRole = "Designer";
  data.versions.find((v: { versionId: string }) => v.versionId === versionId).targetCompany = "Oak";
  await inspect(page, data);
  await expect(panel.getByText("Resume drafts (1)").locator("..")).toContainText("1 conflict");
  await expect(panel.getByText("Resume versions (2)").locator("..")).toContainText("1 conflict");
  Object.assign(data, JSON.parse(raw));
  data.companies[0].name = "Changed";
  data.attempts[0].id = crypto.randomUUID();
  await inspect(page, data);
  await expect(panel.getByText("1 conflict")).toBeVisible();
  await expect(panel.getByText("1 to add")).toBeVisible();
  for (const mutate of [
    () => { Object.assign(data.companies[0].applications[0].submitted, { resumeId: "early", versionId: "copy/" + earlier }); },
    () => { Object.assign(data.companies[0].sessions[0].origin, { resumeId: "early", versionId: "copy/" + versionId }); },
    () => { data.companies[0].sessions[0].origin.versionId = earlier; },
    () => { data.versions.pop(); },
    () => { data.companies[0].applications[0].submitted.resumeId = "1780000000001-" + crypto.randomUUID(); },
    () => { data.companies[0].applications[0].submitted.versionId = crypto.randomUUID(); },
    () => { data.companies[0].applications[0].submitted.number = 2; },
    () => { data.companies[0].applications[0].submitted.label = "Resume · Version 2"; },
    () => { data.companies[0].applications[0].submitted.label = "Other · Version 1"; },
    () => { data.companies[0].sessions[0].origin.label = "Other · Version 2 · Cedar · Engineer"; },
    () => { data.companies[0].sessions[0].origin.label = "Resume · Version 2 · Other Employer · Engineer"; },
    () => { data.companies[0].sessions[0].origin.label = "Resume · Version 2 · Cedar · Manager"; },
    () => { data.companies[0].sessions[0].origin.label = "Resume · Version 1 · Cedar · Engineer"; },
    () => { data.companies[0].sessions[0].origin.label = "Resume · Version 1"; },
    () => { data.drafts[0].versions.reverse(); },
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
  const linked = JSON.parse(raw);
  linked.companies[0].questions[0].type = "System design";
  linked.companies[0].sessions[0].question.type = "System design";
  await inspect(page, linked);
  await expect(panel.getByText("Invalid or unknown")).toBeVisible();
  const blank = { companies: [], template: { ...data.drafts[0].template, name: " ", links: [], schools: [] } };
  await inspect(page, { ...JSON.parse(raw), drafts: [{ ...data.drafts[0], ...blank }] });
  await expect(panel.getByText("Resume drafts (1)")).toBeVisible();
  const tailored = { ...data.drafts[0], resumeId: "1780000000001-" + crypto.randomUUID(),
    versions: [], tailoredFrom: { resumeId, versionId, openingId: opening, label: "Cedar" } };
  const copyId = crypto.randomUUID();
  const copy = JSON.parse(raw);
  const from = { ...tailored.tailoredFrom, label: " Resume · Version 2 · " + versionId.slice(0, 8) };
  copy.drafts.push({ ...tailored, tailoredFrom: from, versions: [copyId] });
  copy.versions.push({ ...saved, resumeId: tailored.resumeId, versionId: copyId, tailoredFrom: from });
  await inspect(page, copy);
  await expect(panel.getByText("Resume versions (3)")).toBeVisible();
  for (const prefix of [" Resume · Version 1", "Other · Version 2", "Resume · Version 2"]) {
    from.label = prefix + " · " + versionId.slice(0, 8);
    await inspect(page, copy);
    await expect(panel.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  for (const change of [
    { versions: data.versions.map((v: { versionId: string }) => v.versionId === earlier ? { ...v, ...blank } : v) },
    { drafts: [{ ...data.drafts[0], revision: 1 }] },
    { drafts: [...data.drafts, tailored] },
    { attempts: [{ ...JSON.parse(raw).attempts[0], response: " " }] },
  ]) {
    await inspect(page, { ...JSON.parse(raw), ...change });
    await expect(panel.getByText("Invalid or unknown")).toBeVisible();
  }
  expect(writes).toEqual([]);
});

test("retrying a design draft preserves its round label and target across a new duplicate round", async ({ page, context }) => {
  const id = () => crypto.randomUUID();
  const round = { id: id(), name: "Reliability", type: "System design" };
  const stage = { id: id(), name: "Panel", order: "Single", interviews: [round] };
  const role = { id: id(), title: "Engineer", level: "", location: "", stages: [stage] };
  const company = { id: id(), name: "Cedar", roles: [role],
    questions: [{ id: id(), type: round.type, text: "Design a queue", detail: "", roles: [] }] };
  const plan = { selected: company.id, companies: [company], attempts: [] };
  const other = await context.newPage();
  await other.goto("/agents");
  await other.evaluate(plan => localStorage.setItem("offerbound.plan.v2", JSON.stringify(plan)), plan);
  await page.goto(`/targets?company=${company.id}&role=${role.id}&view=Questions&round=${round.id}`);
  await page.getByRole("button", { name: "Practice question" }).click();
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "offerbound.plan.v2") {
        Storage.prototype.setItem = write;
        throw new DOMException("Full", "QuotaExceededError");
      }
      write.call(this, key, value);
    };
  });
  const notes = page.getByLabel("Design notes");
  await notes.fill("Bound retries");
  const retry = page.getByRole("button", { name: "Retry saving" });
  await expect(retry).toBeVisible();
  role.stages.push({ ...stage, id: id(), interviews: [{ ...round, id: id() }] });
  await other.evaluate(plan => localStorage.setItem("offerbound.plan.v2", JSON.stringify(plan)), plan);
  await expect(page.getByText(/Stage 1.*Unsaved/)).toBeVisible();
  await retry.click();
  await expect(retry).toHaveCount(0);
  await other.reload();
  const raw = await download(other);
  expect(JSON.parse(raw).companies[0].sessions[0]).toMatchObject({
    label: "Reliability", answer: "Bound retries", design: { target: "Cedar · Engineer · Reliability" },
  });
  await inspect(other, raw);
  await expect(other.getByText("No changes selected.")).toBeVisible();
  await notes.fill("Bound retries with backoff");
  await other.reload();
  const label = "Reliability · Stage 1 · Panel · Interview 1";
  expect(JSON.parse(await download(other)).companies[0].sessions[0]).toMatchObject({
    label, design: { target: "Cedar · Engineer · " + label },
  });
});

test("System Design preserves answer revisions and consistent focus without external scene data", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const company = id(), token = id();
  const capacity = { topic: "Capacity", check: "Estimate peak load", priority: "Required",
    Junior: "Estimate reads", Senior: "Explain bursts", Staff: "Bound overload" };
  const api = { ...capacity, topic: "API", check: "Handle retries", priority: "Deep dive" };
  const question = { id: id(), type: "System design", version: 2, text: "Design a queue",
    source: "Team handbook", tags: [{ id: id(), label: "Queues" }],
    detail: "", roles: [], focus: [capacity, api] };
  const shape = {
    x: 0, y: 0, width: 100, height: 30, angle: 0, strokeColor: "#111111",
    backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid",
    roughness: 1, opacity: 100, groupIds: [], seed: 1, version: 1, versionNonce: 1,
    isDeleted: false, updated: 1, locked: false,
  };
  const path = { ...shape, points: [[0, 0], [100, 30]], lastCommittedPoint: null };
  const line = { ...path, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null };
  const answer = {
    fields: { API: "POST /jobs", "Design notes": "  Partition by tenant.\nKeep ordering.  " },
    scene: JSON.stringify({ elements: [{
      ...shape, id: "queue", type: "text", text: "PRIVATE_SCENE", originalText: "PRIVATE_SCENE",
      fontFamily: 1, fontSize: 20, textAlign: "left",
      verticalAlign: "top", lineHeight: 1.25, containerId: null, autoResize: true,
      link: "https://example.test/?token=SECRET", customData: { token: "SECRET" },
    }, { ...line, id: "line", type: "line" },
    { ...path, id: "pen", type: "freedraw", simulatePressure: false, pressures: [0.3, 0.7] },
    { ...shape, id: "box", type: "rectangle", boundElements: [{ id: "edge", type: "arrow" }] },
    { ...line, id: "edge", type: "arrow", elbowed: true, endArrowhead: "arrow",
      points: [[0, 0], [50, 0], [50, 30], [100, 30]],
      startBinding: { elementId: "box", focus: 0, gap: 0, fixedPoint: [1.05, 0.5] },
      fixedSegments: [{ index: 2, start: [50, 0], end: [50, 30] }], startIsSpecial: false, endIsSpecial: false,
    }], files: { private: "SECRET" } }),
    diagramRevision: 1, level: "Senior",
  };
  const report = { revision: 3, answer, runbook: 1, rubric: 1, target: "Cedar · No role · Standalone", check: "API",
    complete: true, cards: [{
      task: { kind: "design", mode: "Check", question: question.text, constraints: "", version: 2,
        rubric: 1, runbook: 1, company: "Cedar", role: "", level: "Senior", anchor: anchors.Senior,
        section: "API", expectation: expectations.API, brief: [
          { topic: "Capacity", priority: "Required", check: "Estimate peak load", anchor: "Explain bursts" },
          { topic: "API", priority: "Deep dive", check: "Handle retries", anchor: "Explain bursts" },
        ], evidence: [{ field: "API", value: "POST /jobs" }] },
      receipt: { id: id(), date: "2026-01-01T00:00:00Z", provider: "codex", engine: "gpt-6.2-sol",
        outcome: "Completed", usage: {} },
      feedback: { evidence: "POST /jobs", strength: "Concrete endpoint", judgment: "Supported", next: "Specify retries", score: 0 },
    }] };
  const written = "API: POST /jobs\n\n  Partition by tenant.\nKeep ordering.  ";
  const session = { id: id(), question, label: "Standalone", answer: written, revision: 3,
    evaluations: [], changes: [], design: { target: "Cedar · No role · Standalone", answer, reports: [report] } };
  const plan = { selected: company, attempts: [], monitor: { token, revision: 1, dismissed: [] },
    companies: [{ id: company, name: "Cedar", roles: [], questions: [question], sessions: [session] }] };
  await page.goto("/agents");
  await page.evaluate(plan => localStorage.setItem("offerbound.plan.v2", JSON.stringify(plan)), plan);
  await page.reload();
  const raw = await download(page);
  for (const marker of [token, "SECRET", "customData", "https://example.test"])
    expect(raw).not.toContain(marker);
  const data = JSON.parse(raw);
  const saved = data.companies[0];
  expect(saved.questions).toEqual([question]);
  expect(saved.sessions[0]).toMatchObject({ id: session.id, question, label: "Standalone", answer: written, revision: 3,
    design: { target: "Cedar · No role · Standalone", reports: [{ target: "Cedar · No role · Standalone" }] } });
  expect(JSON.parse(saved.sessions[0].design.answer.scene).elements[0].text).toBe("PRIVATE_SCENE");
  await inspect(page, raw);
  await expect(page.getByText("Practice sessions (1)").locator("..")).toContainText("1 identical");
  for (const change of [
    { source: "Engineering blog" },
    { tags: [{ ...question.tags[0], id: id() }] },
    { tags: [{ ...question.tags[0], label: "Storage" }] },
  ]) {
    const invalid = JSON.parse(raw);
    Object.assign(invalid.companies[0].sessions[0].question, change);
    await inspect(page, invalid);
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  const reordered = JSON.parse(raw);
  const design = reordered.companies[0].sessions[0].design;
  for (const snapshot of [design.answer, design.reports[0].answer]) {
    snapshot.fields = Object.fromEntries(Object.entries(snapshot.fields).reverse());
  }
  reordered.standaloneRoles.push({ id: id(), title: "Analyst", level: "", location: "" });
  await inspect(page, reordered);
  await expect(page.getByText("Practice sessions (1)").locator("..")).toContainText("1 identical");
  await expect(page.getByLabel("I confirm the changes")).toBeVisible();
  const reversed = JSON.parse(design.answer.scene);
  reversed.elements.reverse();
  design.answer.scene = design.reports[0].answer.scene = JSON.stringify(reversed);
  await inspect(page, reordered);
  await expect(page.getByText("Practice sessions (1)").locator("..")).toContainText("1 conflict");
  for (const count of [1300, 10001]) {
    const oversized = JSON.parse(raw);
    const draft = oversized.companies[0].sessions[0].design;
    const drawing = JSON.parse(draft.answer.scene);
    const pen = drawing.elements[2];
    pen.points = Array.from({ length: count }, (_, i) => [i, i]);
    pen.pressures = Array(count).fill(0.5);
    draft.answer.scene = JSON.stringify(drawing);
    if (count === 1300) draft.reports[0].answer.scene = draft.answer.scene;
    else draft.reports = [];
    await inspect(page, oversized);
    await expect(page.getByText("Backups support up to 10,000 array entries")).toBeVisible();
  }
  for (const withReport of [false, true]) {
    const invalid = JSON.parse(raw);
    const draft = invalid.companies[0].sessions[0];
    if (withReport) draft.design.reports[0].revision = 2;
    else {
      draft.design.reports = [];
      draft.revision = 2;
    }
    await inspect(page, invalid);
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  const checkOnly = JSON.parse(raw);
  Object.assign(checkOnly.companies[0].sessions[0], { evaluated: true, finished: "2026-01-02" });
  await inspect(page, checkOnly);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  const card = report.cards[0];
  for (const cards of [[], [{ ...card, task: { ...card.task, company: "Pine" } }],
    [{ ...card, task: { ...card.task, role: "Engineer" } }], [{ ...card, task: { ...card.task, brief: [] } }], [card, { ...card, receipt: { ...card.receipt, id: id() } }],
    [{ ...card, feedback: undefined }], [{ ...card, task: { ...card.task, mode: "Score" } }],
    [{ ...card, receipt: { ...card.receipt, outcome: "Failed" } }]]) {
    const invalid = JSON.parse(raw);
    invalid.companies[0].sessions[0].design.reports[0].cards = cards;
    await inspect(page, invalid);
    await expect(page.getByText(/Invalid or unknown|Duplicate ID or broken reference/)).toBeVisible();
  }
  for (const [first, second, current, valid] of [
    [1, 0, 2, false], [0, 2, 2, false], [1, 1, 20, false], [1, 1, 2, true],
  ] as const) {
    const copy = JSON.parse(raw);
    const session = copy.companies[0].sessions[0];
    const { answer, reports } = session.design;
    session.revision = 6;
    answer.diagramRevision = current;
    const later = structuredClone(reports[0]);
    reports[0].revision = 4;
    later.revision = 5;
    later.cards[0].receipt.id = id();
    reports.push(later);
    reports[0].answer.diagramRevision = first;
    later.answer.diagramRevision = second;
    if (!first) reports[0].answer.scene = "";
    if (!second) later.answer.scene = "";
    if (valid) later.answer.fields["Design notes"] = answer.fields["Design notes"] = "Keep ordering.";
    session.answer = "API: POST /jobs\n\n" + answer.fields["Design notes"];
    await inspect(page, copy);
    if (valid) await expect(page.getByText("Practice sessions (1)")).toBeVisible();
    else await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  for (const [edits, valid] of [[1, false], [2, false], [3, true]] as const) {
    const copy = JSON.parse(raw);
    const session = copy.companies[0].sessions[0];
    const { answer, reports } = session.design;
    reports[0].revision = 4;
    reports[0].answer.scene = "";
    reports[0].answer.diagramRevision = 0;
    session.revision = 4 + edits;
    answer.fields.API = "POST /tasks";
    answer.level = "Staff";
    session.answer = "API: POST /tasks\n\n" + answer.fields["Design notes"];
    await inspect(page, copy);
    if (valid) await expect(page.getByText("Practice sessions (1)")).toBeVisible();
    else await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  for (const change of ["field", "runbook", "revision"]) {
    const copy = JSON.parse(raw);
    const company = copy.companies[0];
    company.runbookVersion = 3;
    const session = company.sessions[0];
    const { reports } = session.design;
    session.revision = 6;
    const earlier = structuredClone(reports[0]);
    earlier.revision = change === "revision" ? 6 : 4;
    earlier.cards[0].receipt.id = id();
    earlier.complete = false;
    earlier.cards[0].receipt.outcome = "Canceled";
    delete earlier.cards[0].feedback;
    if (change === "field") {
      earlier.answer.scene = "";
      earlier.answer.diagramRevision = 0;
      earlier.answer.fields["Design notes"] = "Changed";
    }
    if (change === "runbook") earlier.runbook = earlier.cards[0].task.runbook = 2;
    reports[0].revision = 5;
    reports.unshift(earlier);
    await inspect(page, copy);
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  const conflicting = JSON.parse(raw);
  conflicting.companies[0].sessions[0].revision++;
  conflicting.companies[0].sessions[0].design.reports[0].answer.scene = "";
  await inspect(page, conflicting);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  for (const [index, patch] of [
    [0, { lineHeight: 0 }], [0, { fontFamily: 4 }], [0, { originalText: undefined }],
    [0, { textAlign: undefined }], [0, { verticalAlign: undefined }], [0, { fontSize: -1 }],
    [1, { points: [[0, 0]] }], [1, { startArrowhead: "unknown" }],
    [2, { pressures: [0.1] }], [2, { simulatePressure: undefined }],
    [4, { points: [[0, 0]] }], [4, { endArrowhead: "unknown" }],
    [4, { fixedSegments: [{ index: 4, start: [50, 0], end: [50, 30] }] }],
    ...["focus", "gap", "fixedPoint", "mode"].map(key => [4, { startBinding: {
      elementId: "box", focus: 0, gap: 0, fixedPoint: [1.05, 0.5], [key]: key === "mode" ? "inside" : undefined,
    } }] as const),
  ] as const) {
    const invalid = JSON.parse(raw);
    const design = invalid.companies[0].sessions[0].design;
    const scene = JSON.parse(design.answer.scene);
    Object.assign(scene.elements[index], patch);
    design.answer.scene = design.reports[0].answer.scene = JSON.stringify(scene);
    await inspect(page, invalid);
    await expect(page.getByText("Invalid or unknown")).toBeVisible();
  }
  const badScene = JSON.parse(raw);
  const value = badScene.companies[0].sessions[0].design.answer;
  const drawing = JSON.parse(value.scene);
  drawing.elements.push({ ...drawing.elements[0], id: "nested", containerId: "queue" });
  value.scene = JSON.stringify(drawing);
  await inspect(page, badScene);
  await expect(page.getByText("Invalid or unknown")).toBeVisible();
  drawing.elements[0] = { ...shape, type: "rectangle", id: "queue", boundElements: [{ id: "nested", type: "text" }] };
  drawing.elements.at(-1).containerId = null;
  value.scene = JSON.stringify(drawing);
  await inspect(page, badScene);
  await expect(page.getByText("Invalid or unknown")).toBeVisible();
  const snapshot = saved.sessions[0].question;
  for (const focus of [
    ...[{ topic: "Storage" }, { check: "Estimate writes" }, { priority: "Required" },
      { Junior: "" }, { Senior: "" }, { Staff: "" }].map(change => [capacity, { ...api, ...change }]),
    [api, capacity], [capacity], undefined,
  ]) {
    snapshot.focus = focus;
    await inspect(page, data);
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  snapshot.focus = [{ ...capacity, topic: "" }];
  await inspect(page, data);
  await expect(page.getByText("Invalid or unknown")).toBeVisible();
  snapshot.version = 1;
  saved.sessions[0].design.reports = [];
  snapshot.focus = [capacity];
  const historical = structuredClone(saved.sessions[0]);
  historical.id = id();
  historical.finished = "2026-01-01";
  historical.evaluated = false;
  saved.sessions.push(historical);
  await inspect(page, data);
  await expect(page.getByText("Practice sessions (2)")).toBeVisible();
  historical.question.focus[0].topic = "Storage";
  await inspect(page, data);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
});

test("unversioned question edits preserve completed and paused logs", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const role = id(), other = id(), round = id();
  const question = { id: id(), type: "Behavioral", roles: [other], text: "Edited prompt", detail: "" };
  const practice = [false, true].map(paused => ({
    id: id(), paused, role, round, name: "Code", question: question.id, prompt: "Original problem",
    notes: "Solution", date: "2026-01-01", kind: "New practice", assistance: "", source: "Offerbound",
  }));
  const target = { id: other, title: "Designer", level: "", location: "" };
  const company = {
    id: id(), name: "Cedar", questions: [question], practice,
    roles: [target, { ...target, id: role, title: "Engineer", stages: [{
      id: id(), name: "Panel", order: "Single", interviews: [{ id: round, name: "Code", type: "Coding" }],
    }] }],
  };
  await page.goto("/agents");
  await page.evaluate(c => localStorage.setItem("offerbound.plan.v2", JSON.stringify({
    companies: [c], selected: c.id, attempts: [],
  })), company);
  await page.reload();
  const raw = await download(page);
  const saved = JSON.parse(raw);
  expect(saved.companies[0].questions).toEqual([question]);
  expect(saved.companies[0].practice).toMatchObject(practice.map(({ id, paused, prompt }) => ({ id, paused, prompt })));
  await inspect(page, raw);
  await expect(page.getByText("Interview practice (2)").locator("..")).toContainText("2 identical");
  saved.companies[0].questions = [];
  await inspect(page, saved);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
});

test("inspection checks historical question scope and completed round logs", async ({ page }) => {
  await page.goto("/agents");
  const id = () => crypto.randomUUID();
  const role = id(), other = id(), round = id(), coding = id(), scheduled = id();
  const question = { id: id(), type: "Behavioral", text: "Why?", detail: "Explain.", roles: [role] };
  const session = { id: id(), question, role, round, label: "Panel", answer: "Example", revision: 1,
    finished: "2026-01-01" };
  const log = { id: session.id, role, round, name: "Panel", question: question.id,
    prompt: "Why?\nExplain.", notes: "Example", date: "2026-01-01", kind: "New practice", assistance: "" };
  const standalone = { id: id(), question: { ...question, version: 1 }, label: "Draft", answer: "", revision: 0 };
  const target = { id: other, title: "Engineer", level: "", location: "" };
  const company = {
    id: id(), name: "Cedar", roles: [{ ...target, level: "Senior" }, { ...target, id: role, stages: [{
      id: id(), name: "Panel", order: "Parallel", interviews: [
        { id: round, type: "Other", name: "Panel" }, { id: coding, type: "Coding", name: "Code" },
      ],
    }] }],
    questions: [{ ...question, version: 2, roles: [other], text: "New prompt" }],
    applications: [{ id: id(), role, title: "Engineer", status: "Applied", next: "", notes: "",
      schedule: [{ id: scheduled, date: log.date, name: "Call" }] }],
    sessions: [session, standalone],
    practice: [log, { ...log, id: id(), round: scheduled, kind: "External practice", notes: "" }],
  };
  const data = { format: "offerbound.local-backup", schemaVersion: 1, companies: [company],
    standaloneRoles: [], attempts: [], drafts: [], versions: [] };
  await inspect(page, data);
  await expect(page.getByText("Interview practice (2)")).toBeVisible();
  for (const evaluated of [true, false]) {
    await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...company,
      sessions: [{ ...session, evaluated }], practice: [{ ...log, assistance: "Evaluated" }] }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  const starter = { id: id(), company: null, question: questions[0].id, catalogVersion: questions[0].version,
    date: "2026-01-01T00:00:00Z", response: "Check orders" };
  const independent = { ...log, id: id() };
  const current = { ...company, questions: [{ ...question, version: 1 }], sessions: [], practice: [independent] };
  await inspect(page, { ...data, companies: [current], attempts: [starter] });
  await expect(page.getByText("Starter answers (1)")).toBeVisible();
  for (const entry of company.practice) {
    await inspect(page, { ...data, attempts: [{ ...starter, id: entry.id }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  for (const paused of [false, true]) {
    const entry = { ...independent, paused };
    await inspect(page, { ...data, companies: [{ ...current, practice: [{ ...entry, round: scheduled }] }] });
    await expect(page.getByText("Interview practice (1)")).toBeVisible();
    for (const change of [
      { questions: [{ ...question, roles: [other], version: 1 }], practice: [entry] },
      { practice: [{ ...entry, round: coding }] },
      { practice: [{ ...entry, prompt: question.text }] },
    ]) {
      await inspect(page, { ...data, companies: [{ ...current, ...change }] });
      await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
    }
  }
  const problem = { ...question, type: "Coding" };
  const design = { ...question, type: "System design" };
  const notes = { ...session, question: design };
  await inspect(page, { ...data, companies: [{
    ...company, questions: [design], sessions: [notes], practice: [log],
  }] });
  await expect(page.getByText("Practice sessions (1)")).toBeVisible();
  const codingLog = { ...current, questions: [problem], practice: [{ ...independent, round: coding }] };
  await inspect(page, { ...data, companies: [codingLog] });
  await expect(page.getByText("Interview practice (1)")).toBeVisible();
  for (const invalid of [
    { ...codingLog, sessions: [{ ...standalone, question: problem }] },
    { ...company, questions: [design], sessions: [{ ...notes, story: "Pasted story" }], practice: [log] },
    { ...company, sessions: [{ ...standalone, question: design, story: "" }], practice: [] },
  ]) {
    await inspect(page, { ...data, companies: [invalid] });
    await expect(page.getByText("Invalid or unknown")).toBeVisible();
  }
  const draft = { ...session, finished: undefined };
  const paused = { ...log, id: id(), paused: true };
  await inspect(page, { ...data, companies: [{ ...company, sessions: [draft], practice: [] }] });
  await expect(page.getByText("Practice sessions (1)")).toBeVisible();
  await inspect(page, { ...data, companies: [{
    ...company, sessions: [session, { ...draft, id: id() }, standalone], practice: [log, paused],
    questions: [{ ...company.questions[0], type: "Coding", criteria: [] }],
  }] });
  await expect(page.getByText("Practice sessions (3)")).toBeVisible();
  for (const change of [
    { practice: [] },
    ...[{ name: "Different" }, { prompt: "Why?" }, { notes: "Different" }, { paused: true },
      { date: "2026-01-02" }, { kind: "Previous practice" }, { question: undefined }, { round: scheduled }]
      .map(fields => ({ practice: [{ ...log, ...fields }] })),
    { sessions: [{ ...session, finished: undefined }] },
    { sessions: [{ ...session, round: undefined }] },
    { sessions: [{ ...standalone, role: other }] },
    ...[coding, scheduled].map(round => ({ sessions: [{ ...draft, round }], practice: [] })),
    { sessions: [draft, { ...draft, id: id() }], practice: [] },
    { sessions: [standalone, { ...standalone, id: id() }], practice: [] },
    { practice: [log, paused, { ...paused, id: id() }] },
    ...["Previous practice", "External practice"].map(kind => ({ practice: [log, { ...paused, kind }] })),
    ...[{ roles: [role, role] }, { criteria: ["unknown"] }, { criteria: ["Judgment", "Judgment"] },
      { type: "System design", criteria: ["Judgment"] }].flatMap(fields => [
      { questions: [{ ...company.questions[0], ...fields }] },
      { sessions: [{ ...standalone, question: { ...question, ...fields } }], practice: [] },
    ]),
    { sessions: [session, { ...standalone, question: { ...question, text: "Contradiction" } }] },
  ]) {
    await inspect(page, { ...data, companies: [{ ...company, ...change }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  const opening = { id: id(), role, title: "Engineer", date: log.date };
  for (const change of [
    { openings: [{ ...opening, title: " " }] }, { openings: [{ ...opening, location: "" }] },
    { sessions: [{ ...session, answer: " " }] }, { practice: [{ ...log, notes: " " }] },
  ]) {
    await inspect(page, { ...data, companies: [{ ...company, ...change }] });
    await expect(page.getByText("Invalid or unknown")).toBeVisible();
  }
});

test("goals require a date or weekly hours in every target scope", async ({ page }) => {
  await page.goto("/agents");
  const goal = { id: crypto.randomUUID() };
  const role = { id: crypto.randomUUID(), title: "Engineer", level: "", location: "" };
  const company = { id: crypto.randomUUID(), name: "Cedar", roles: [] };
  const data = { format: "offerbound.local-backup", schemaVersion: 1, companies: [],
    standaloneRoles: [], attempts: [], drafts: [], versions: [] };
  await inspect(page, { ...data, companies: [{ ...company, goal: { ...goal, date: "2026-06-01" },
    roles: [{ ...role, goal: { id: crypto.randomUUID(), hours: 0.5 } }] }] });
  await expect(page.getByText("Roles (1)")).toBeVisible();
  for (const change of [
    { companies: [{ ...company, goal }] },
    { companies: [{ ...company, roles: [{ ...role, goal }] }] },
    { standaloneRoles: [{ ...role, goal }] },
  ]) {
    await inspect(page, { ...data, ...change });
    await expect(page.getByText("Invalid or unknown")).toBeVisible();
  }
});

function legacyBackup() {
  const id = () => crypto.randomUUID();
  const role = id(), company = id(), opening = id(), round = id();
  const resumeId = "1780000000000-" + id(), storyId = id();
  const versions = [id(), id()];
  const template = { name: "Riley", email: "", phone: "", location: "", authorization: "",
    links: [], custom: [], summary: "", skills: [], education: "", sections: [] };
  const companies = [{ id: id(), employer: "Cedar", roles: [{ id: id(), title: "Engineer", team: "", dates: "",
    stories: [{ id: storyId, context: "", contribution: "Built a dashboard", outcome: "", excerpt: "",
      wording: "Built a dashboard", approved: true, proposal: "" }] }] }];
  const content = { resumeId, name: "Platform resume", template, companies };
  const question = { id: id(), type: "Behavioral", text: "A challenge?", roles: [role], detail: "" };
  return {
    format: "offerbound.local-backup", schemaVersion: 1,
    companies: [{
      id: company, name: "Cedar", roles: [{ id: role, title: "Engineer", level: "", location: "", watch: true,
        stages: [{ id: id(), name: "Panel", order: "Single", interviews: [{ id: round, name: "Call", type: "Behavioral" }] }] }],
      monitor: { board: "cedar", cadence: "Weekly", paused: false },
      openings: [{ id: opening, role, title: "Engineer", date: "2026-01-01" }],
      applications: [{ id: id(), title: "Engineer", role, opening, status: "Applied", next: "", notes: "",
        schedule: [{ id: id(), expected: round, date: "2026-01-02" }] }],
      questions: [question],
      sessions: [{ id: id(), role, question, label: "Practice", answer: "Delivered",
        revision: 1, story: "Built a dashboard", origin: { resumeId, versionId: versions[0], storyId, label: "Dashboard" } }],
      practice: [{ id: id(), role, round, name: "Call", prompt: "Explain", kind: "New practice",
        date: "2026-01-01", assistance: "", notes: "Check metrics" }],
    }],
    standaloneRoles: [{ id: id(), title: "Designer", level: "", location: "" }],
    attempts: [{ id: id(), company, role, question: questions[0].id, catalogVersion: questions[0].version,
      response: "Check orders", date: "2026-01-01T00:00:00Z" }],
    drafts: [{ ...content, revision: 2, versions }],
    versions: versions.map((versionId, index) => ({
      ...content, versionId, savedAt: "2026-01-01T00:00:00.000Z",
      companies: index ? [] : companies, template: { ...template, name: index ? "Taylor" : "Riley" },
    })),
  };
}

async function confirmRestore(page: Page) {
  const apply = page.getByRole("button", { name: "Restore backup" });
  await expect(apply).toBeDisabled();
  await page.getByLabel("I confirm the changes").check();
  await apply.click();
}

test("tag IDs identify one category across questions, history and combined restores", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const tag = { id: id(), label: "Scope" };
  const equivalent = { id: id(), label: "scope" };
  const other = { ...tag, label: "Delivery" };
  const question = { id: id(), type: "Behavioral", companies: "all", roles: [],
    text: "Why?", detail: "", tags: [tag], version: 2 };
  const data = { format: "offerbound.local-backup", schemaVersion: 2, companies: [],
    standaloneRoles: [], attempts: [], drafts: [], versions: [], questions: [question] };
  await page.goto("/agents");
  const conflict = { ...question, id: id(), tags: [other] };
  const session = { id: id(), question: { ...question, version: 1, tags: [other] },
    label: "Standalone", answer: "", revision: 0, evaluations: [], changes: [] };
  for (const change of [
    { questions: [{ ...question, tags: [tag, equivalent] }] },
    { sessions: [{ ...session, question: { ...session.question, tags: [tag, equivalent] } }] },
    { questions: [{ ...question, tags: [tag, tag] }] },
    { questions: [{ ...question, tags: [tag, other] }] },
    { questions: [question, conflict] },
    { sessions: [session] },
  ]) {
    await inspect(page, { ...data, ...change });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  await inspect(page, { ...data, questions: [question,
    { ...question, id: id(), tags: [equivalent] }] });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await inspect(page, { ...data, questions: [], companies: [
    { id: id(), name: "Atlas", roles: [], questions: [conflict] },
  ] });
  await expect(page.getByText(/Review local private question tags/)).toBeVisible();
  await expect(page.getByLabel("I confirm the changes")).toHaveCount(0);
});

test("combined targets reject equivalent names and allow distinct levels and locations", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const company = { id: id(), name: "Cedar Labs" };
  const role = { id: id(), title: "Platform Engineer", level: "Senior", location: "New York" };
  const standalone = { id: id(), title: "Product Designer", level: "", location: "" };
  const empty = { ...legacyBackup(), attempts: [], drafts: [], versions: [], companies: [], standaloneRoles: [] };
  const saved = { ...empty, companies: [{ ...company, roles: [role] }], standaloneRoles: [standalone] };
  const duplicate = { id: id(), title: "platform  engineer", level: "SENIOR", location: "New  York" };
  await page.goto("/agents");
  await inspect(page, saved);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  const before = await page.evaluate(() => JSON.stringify(localStorage));
  for (const change of [
    { companies: [{ id: id(), name: "cedar  LABS", roles: [] }] },
    { standaloneRoles: [{ ...standalone, id: id(), title: "Product  DESIGNER" }] },
    { companies: [{ ...company, roles: [duplicate] }] },
  ]) {
    await inspect(page, { ...empty, ...change });
    await expect(page.getByText(/duplicate (company names|target roles)/)).toBeVisible();
    await expect(page.getByLabel("I confirm the changes")).toHaveCount(0);
  }
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(before);
  const roles = [{ ...duplicate, level: "Staff" }, { ...duplicate, id: id(), location: "Boston" }];
  await inspect(page, { ...empty, companies: [{ ...company, roles }] });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  expect(JSON.parse(await download(page)).companies[0].roles).toEqual([role, ...roles]);
});

test("legacy library ID stays navigable and shared version IDs select the right resume", async ({ page }) => {
  const data = legacyBackup();
  const version = data.versions[0];
  const rows = ["library", "z-other"].map((resumeId, i) => {
    const name = i ? "Other resume" : "Legacy resume";
    const companies = structuredClone(version.companies);
    const story = companies[0].roles[0].stories[0];
    story.wording = story.contribution = i ? "Designed a queue" : "Built a dashboard";
    const fragment = "Reduced latency by 40%";
    const role = companies[0].roles[0];
    Object.assign(role, { sourceBlock: "Cedar | Engineer\n- " + fragment + "\n  in simulations only" });
    role.stories.unshift({
      ...story, id: crypto.randomUUID(), contribution: fragment, wording: fragment, excerpt: fragment,
      ...(i ? { detected: false } : {}),
    });
    return {
      draft: { ...data.drafts[0], name, resumeId, companies, versions: [version.versionId], archived: !i },
      version: { ...version, name, resumeId, companies },
    };
  });
  await page.goto("/agents");
  await page.evaluate(() => {
    const role = crypto.randomUUID();
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({
      selected: null, attempts: [], connections: ["codex"],
        profiles: [{ id: "codex", name: "Codex", provider: "codex", engine: "gpt-6.2-sol" }],
        defaultProfile: "codex",
      tests: [{ id: crypto.randomUUID(), provider: "codex", engine: "gpt-6.2-sol",
        date: new Date().toISOString(), outcome: "Completed", usage: {} }],
      companies: [{ id: crypto.randomUUID(), name: "Pine", roles: [{ id: role, title: "Engineer", level: "", location: "" }],
        openings: [{ id: crypto.randomUUID(), role, title: "Engineer", date: "2026-01-01",
          source: "Job board", description: "Build dashboards." }] }],
    }));
  });
  await page.reload();
  await inspect(page, { ...data, companies: [], attempts: [], standaloneRoles: [],
    drafts: rows.map(row => row.draft), versions: rows.map(row => row.version) });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goto("/experience");
  await page.getByText("Archived resumes (1)").click();
  const legacy = page.locator(".resume-row").filter({ hasText: "Legacy resume" });
  await legacy.getByText("Restore resume").click();
  await legacy.getByText("Open and edit").click();
  await expect(page.getByLabel("Resume name", { exact: true })).toHaveValue("Legacy resume");
  const switcher = page.getByLabel("Resume library");
  for (const name of ["Other resume", "Legacy resume"]) {
    const option = switcher.getByRole("option", { name: new RegExp(" · " + name + "$") });
    await switcher.selectOption({ label: await option.innerText() });
    await expect(page.getByLabel("Resume name", { exact: true })).toHaveValue(name);
  }
  await page.getByRole("button", { name: "Saved resumes", exact: true }).click();
  await expect(legacy).toBeVisible();
  await page.goto("/openings");
  await page.getByText("Check resume fit").click();
  await expect(page.locator(".fit")).toContainText("Default model · Codex");
  const picker = page.getByLabel("Saved resume version");
  for (const [name, wording] of [["Other resume", "Designed a queue"], ["Legacy resume", "Built a dashboard"]]) {
    const option = picker.locator("option").filter({ hasText: name });
    await picker.selectOption({ label: await option.innerText() });
    await expect(page.locator(".fit h3").first()).toContainText(name);
    const preview = page.locator(".fit pre.response");
    await expect(preview).toContainText(wording);
    expect(JSON.parse((await preview.textContent())!).evidence).toEqual([
      { wording, contribution: wording, context: "", outcome: "" },
    ]);
  }
});

test("open watch forms follow General and restored defaults independently until edited", async ({ page, context }) => {
  const company = { id: crypto.randomUUID(), name: "Cedar", roles: [] };
  await page.goto("/agents");
  await page.evaluate(company => localStorage.setItem("offerbound.plan.v2", JSON.stringify({
    selected: company.id, companies: [company], attempts: [],
  })), company);
  const url = "/targets?company=" + company.id + "&view=Openings";
  const other = await context.newPage();
  const settings = await context.newPage();
  await page.goto(url);
  await other.goto(url);
  await settings.goto("/agents");
  const frequency = page.getByLabel("Company frequency");
  const board = other.getByLabel("Official Greenhouse board URL");
  await expect(frequency).toHaveValue("Daily");
  await other.getByLabel("Company frequency").selectOption("Every 6 hours");
  const general = settings.getByLabel("Default frequency for new watches");
  await general.selectOption("Weekly");
  await expect(frequency).toHaveValue("Weekly");
  await expect(other.getByLabel("Company frequency")).toHaveValue("Every 6 hours");
  await page.getByLabel("Official Greenhouse board URL").fill("https://boards.greenhouse.io/pine");
  await inspect(settings, { format: "offerbound.local-backup", schemaVersion: 2,
    companies: [{ ...company, monitor: { board: "cedar", cadence: "Daily", paused: false } }],
    standaloneRoles: [], attempts: [], drafts: [], versions: [] });
  await confirmRestore(settings);
  await expect(settings.getByText(/Restore complete/)).toBeVisible();
  await expect(board).toHaveValue("https://boards.greenhouse.io/cedar");
  await expect(frequency).toHaveValue("Daily");
  await general.selectOption("Every 6 hours");
  await expect(frequency).toHaveValue("Daily");
  await expect(page.getByLabel("Official Greenhouse board URL")).toHaveValue("https://boards.greenhouse.io/pine");
  await expect(other.getByLabel("Company frequency")).toHaveValue("Every 6 hours");
});

test("v1 restores exact history and inactive watch preferences once", async ({ page }, info) => {
  const data = legacyBackup();
  const legacy = { ...data, versions: data.versions.map(v => ({ ...v, savedAt: "2026-01-01T00:00:00Z" })) };
  await page.goto("/agents");
  await inspect(page, legacy);
  const panel = page.getByRole("region", { name: "Backup and restore" });
  await expect(panel.getByText("Resume versions (2)").locator("..")).toContainText("2 to add");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await panel.screenshot({ path: info.outputPath("restore.png") });
  await confirmRestore(page);
  await expect(panel.getByText(/Restore complete/)).toBeVisible();
  await page.reload();
  const raw = await download(page);
  const exported = JSON.parse(raw);
  expect(exported).toEqual({ ...data, schemaVersion: 2, versions: [...data.versions].sort((a, b) => a.versionId.localeCompare(b.versionId)) });
  const state = await page.evaluate(() => JSON.stringify(localStorage));
  expect(state).not.toContain("offerbound.watch.tenant");
  await inspect(page, data);
  await expect(panel.getByText("No changes selected.")).toBeVisible();
  await expect(panel.getByText(/to add|\d+ conflict/)).toHaveCount(0);
  await inspect(page, { ...data, companies: [{ ...data.companies[0], name: "Changed" }] });
  await expect(panel.getByRole("alert")).toContainText("conflicts");
  await expect(panel.getByRole("button", { name: "Restore backup" })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toEqual(state);
  await page.goto("/targets?company=" + data.companies[0].id + "&view=Openings");
  await expect(page.getByLabel("Company frequency")).toHaveValue("Weekly");
  await expect(page.getByLabel("Official Greenhouse board URL")).toHaveValue("https://boards.greenhouse.io/cedar");
  await page.goto("/experience");
  await page.getByText("Open and edit").click();
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  await expect(page.getByRole("article", { name: "Version 1" })).toContainText("Riley");
  await page.getByRole("button", { name: /^Version 2 ·/ }).click();
  await expect(page.getByRole("article", { name: "Version 2" })).toContainText("Taylor");
});

test("replay normalizes optional histories and only reuses completed practice from another round", async ({ page }) => {
  const data = legacyBackup();
  const company = data.companies[0];
  const log = company.practice[0];
  const other = company.applications[0].schedule[0].id;
  const assessment = { date: "2026-01-01T00:00:00Z", provider: "codex", engine: "gpt-6.2-sol",
    version: "1", outcome: "Canceled", usage: {}, assistance: "", answer: "Earlier answer" };
  const backup = { ...data, schemaVersion: 2, companies: [{ ...company,
    sessions: [{ ...company.sessions[0], evaluations: [], changes: [] }],
    reuse: [{ round: other, attempt: log.id }],
  }], attempts: [{ ...data.attempts[0], assessments: [] },
    { ...data.attempts[0], id: crypto.randomUUID(), assessments: [
      { ...assessment, id: crypto.randomUUID() },
      { ...assessment, date: "2026-01-02T00:00:00Z", id: crypto.randomUUID() },
    ] }] };
  await page.goto("/agents");
  for (const [round, paused] of [[log.round, false], [other, true]] as const) {
    await inspect(page, { ...backup, companies: [{ ...backup.companies[0],
      practice: [{ ...log, paused }], reuse: [{ round, attempt: log.id }] }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  await inspect(page, backup);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.reload();
  await inspect(page, backup);
  await expect(page.getByText("No changes selected.")).toBeVisible();
});

test("manual approvals require supported wording in drafts and immutable versions", async ({ page }) => {
  await page.goto("/agents");
  for (const collection of ["drafts", "versions"] as const) {
    for (const patch of [{ contribution: "" }, { wording: "" }, { wording: "Built 30 dashboards" }]) {
      const invalid = JSON.parse(JSON.stringify(legacyBackup()));
      Object.assign(invalid[collection][0].companies[0].roles[0].stories[0], patch);
      await inspect(page, invalid);
      await expect(page.getByText(/Cannot verify approved resume evidence/)).toBeVisible();
    }
  }
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
  await inspect(page, legacyBackup());
  await expect(page.getByLabel("I confirm the changes")).toBeVisible();
});

for (const [kind, name] of [["omitted", undefined], ["empty", ""], ["whitespace", "   "]] as const) {
  test(`matching drafts with ${kind} names keep the saved name without a duplicate version`, async ({ page }) => {
    const data = legacyBackup();
    const draft = data.drafts[0];
    if (name === undefined) Reflect.deleteProperty(draft, "name");
    else draft.name = name;
    const latest = data.versions[1];
    latest.companies = draft.companies;
    latest.template = draft.template;
    latest.name = "Pasted resume";
    await page.goto("/agents");
    await inspect(page, data);
    await confirmRestore(page);
    await expect(page.getByText(/Restore complete/)).toBeVisible();
    await page.goto("/experience");
    await expect(page.getByRole("heading", { name: latest.name })).toBeVisible();
    await expect(page.getByText(/Draft edited/)).toHaveCount(0);
    await page.getByText("Open and edit").click();
    await expect(page.getByLabel("Resume name", { exact: true })).toHaveValue(name ?? latest.name);
    await expect(page.getByText("Draft matches version 2")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save version" })).toBeDisabled();
    await page.goto("/agents");
    await inspect(page, data);
    await expect(page.getByText("No changes selected.")).toBeVisible();
  });
}

test("an open practice picker can confirm a restored story after cross-tab deletion", async ({ page, context }) => {
  const data = legacyBackup();
  const company = data.companies[0];
  company.sessions = [];
  data.versions.pop();
  data.drafts[0].versions.pop();
  const library = await context.newPage();
  await library.goto("/agents");
  await inspect(library, data);
  await confirmRestore(library);
  await expect(library.getByText(/Restore complete/)).toBeVisible();
  await page.goto(`/targets?company=${company.id}&role=${company.roles[0].id}&view=Questions`);
  await page.getByLabel("Filter by role").selectOption(company.roles[0].id);
  await page.getByRole("button", { name: "Practice question" }).click();
  await page.getByText("Start from a private story").click();
  const browse = page.getByRole("button", { name: "Browse saved stories" });
  const confirm = page.getByRole("button", { name: "Confirm and use story" });
  await browse.click();
  await expect(confirm).toBeVisible();
  await library.goto("/experience");
  await library.getByText("Delete resume").click();
  await library.getByText("Delete permanently").click();
  await expect(page.getByText("No stories in saved versions.")).toBeVisible();
  await library.goto("/agents");
  await inspect(library, { ...data, companies: [], standaloneRoles: [], attempts: [] });
  await confirmRestore(library);
  await expect(library.getByText(/Restore complete/)).toBeVisible();
  await browse.click();
  await confirm.click();
  await expect(page.getByLabel("Your response")).toHaveValue("Built a dashboard");
});

test("a pending retry cannot overwrite a restored resume with the same ID and revision", async ({ page, context }) => {
  const data = { ...legacyBackup(), companies: [], standaloneRoles: [], attempts: [] };
  await page.goto("/agents");
  await inspect(page, data);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goto("/experience");
  await page.getByText("Open and edit").click();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "drafts") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await page.getByLabel("Resume name", { exact: true }).fill("Stale edit");
  await expect(page.getByText("Retry save")).toBeVisible();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();

  const other = await context.newPage();
  await other.goto("/experience");
  await other.getByText("Delete resume").click();
  await other.getByText("Delete permanently").click();
  await expect(other.getByText("Resume deleted from this browser.")).toBeVisible();
  data.drafts[0].name = "Restored draft";
  data.drafts[0].versions[1] = data.versions[1].versionId = crypto.randomUUID();
  await other.goto("/agents");
  await inspect(other, data);
  await confirmRestore(other);
  await expect(other.getByText(/Restore complete/)).toBeVisible();
  await page.getByRole("link", { name: "Resume", exact: true }).click();
  await expect(page.getByLabel("Resume name", { exact: true })).toHaveValue("Stale edit");
  await page.getByText("Retry save").click();
  await expect(page.getByText("Retry save")).toBeVisible();
  const exported = JSON.parse(await download(other));
  expect(exported.drafts).toEqual(data.drafts);
  expect(exported.versions).toContainEqual(data.versions[1]);
  await other.goto("/experience");
  await other.getByText("Open and edit").click();
  await other.getByLabel("Resume name", { exact: true }).fill("Fresh edit");
  await expect(other.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await other.reload();
  await expect(other.getByRole("heading", { name: "Fresh edit" })).toBeVisible();
});

test("v1 long role and proposal evidence survives restore and v2 download", async ({ page }) => {
  const data = legacyBackup();
  const excerpt = "- Built a dashboard " + "for service monitoring ".repeat(360).trim();
  const block = "Cedar | Engineer\n" + excerpt;
  const role = data.drafts[0].companies[0].roles[0];
  Object.assign(role, { sourceBlock: block });
  Object.assign(role.stories[0], { approved: false, detected: true, excerpt });
  const saved = structuredClone(role);
  Object.assign(saved.stories[0], { detected: false, proposal: "Built a dashboard",
    origin: { block, employer: "Cedar", title: "Engineer", team: "", dates: "" } });
  data.versions[0].companies = [{ ...data.drafts[0].companies[0], roles: [saved] }];
  await page.goto("/agents");
  await inspect(page, data);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  const exported = JSON.parse(await download(page));
  expect(exported.drafts).toEqual(data.drafts);
  expect(exported.versions).toContainEqual(data.versions[0]);
  await inspect(page, exported);
  await expect(page.getByText("No changes selected.")).toBeVisible();
});

for (const [body, eligible] of [["Built tools.", true], ["Built tools: dashboards.", false]] as const) {
  test(`adjacent roles after a quantity survive backup, inspection and restore with ${body}`, async ({ page, browser }) => {
    const first = "Acme | Engineer\n- Led a team of 3";
    const second = "X | Manager\n- " + body;
    const employers = eligible ? ["Acme", "X"] : ["Acme"];
    await page.goto("/experience");
    await page.getByRole("button", { name: "Paste text", exact: true }).click();
    await page.getByLabel("Paste resume").fill(["Experience", first, second].join("\n"));
    await page.getByText("Scan text").click();
    await page.getByRole("button", { name: "Resume tools", exact: true }).click();
    await expect(page.locator(".company-head")).toHaveCount(employers.length);
    await page.getByText("Save as a resume", { exact: true }).click();
    await page.getByText("Open resume", { exact: true }).click();
    await page.getByRole("button", { name: "Resume tools", exact: true }).click();
    for (const employer of employers) {
      const folder = page.locator(".folder").filter({ has: page.getByText(employer, { exact: true }) });
      await folder.locator(".company-head").click();
      await folder.getByLabel(/verified the facts/).check();
    }
    await page.getByText("Save version", { exact: true }).click();
    await expect(page.getByText(/Version 2 saved/)).toBeVisible();
    await page.goto("/agents");
    const raw = await download(page);
    const data = JSON.parse(raw);
    expect(data.versions).toHaveLength(2);
    for (const record of [...data.drafts, ...data.versions]) {
      expect(record.companies).toMatchObject(employers.map((employer, index) => ({
        employer, roles: [{ sourceBlock: [first, second][index] }],
      })));
    }
    await inspect(page, raw);
    await expect(page.getByText("No changes selected.")).toBeVisible();
    const fresh = await browser.newPage();
    try {
      await fresh.goto("/agents");
      await inspect(fresh, raw);
      await confirmRestore(fresh);
      await expect(fresh.getByText(/Restore complete/)).toBeVisible();
      const restored = JSON.parse(await download(fresh));
      expect(restored.drafts).toEqual(data.drafts);
      expect(restored.versions).toEqual(data.versions);
    } finally {
      await fresh.close();
    }
  });
}

test("approved citations survive restore while unsupported version evidence blocks inspection", async ({ page }) => {
  const data = legacyBackup();
  const role = data.drafts[0].companies[0].roles[0];
  const block = "Cedar | Engineer\n- Built a dashboard";
  Object.assign(role, { sourceBlock: block });
  Object.assign(role.stories[0], { contribution: "Built a dashboard", excerpt: "Built a dashboard" });
  const backup = JSON.parse(JSON.stringify(data));
  const version = backup.versions[0].companies[0].roles[0].stories[0];
  version.proposal = version.wording;
  version.origin = { block, employer: "Cedar", title: "Engineer", team: "", dates: "" };
  await page.goto("/agents");
  version.excerpt = "Unrelated claim";
  await inspect(page, backup);
  await expect(page.getByText(/Cannot verify approved resume evidence/)).toBeVisible();
  version.excerpt = "Built a dashboard";
  await inspect(page, backup);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  expect(JSON.parse(await download(page)).versions).toContainEqual(backup.versions[0]);
  await page.goto("/experience");
  await page.getByText("Open and edit").click();
  await page.getByRole("button", { name: "Go to Experience" }).click();
  await page.getByRole("button", { name: "Cedar Engineer 1 story" }).click();
  const approval = page.getByRole("checkbox", { name: /verified the facts/ });
  await expect(approval).not.toBeChecked();
  await expect(page.getByText("Copy approved text")).toBeDisabled();
  await approval.check();
  await expect(approval).toBeChecked();
  await expect(page.getByText("Copy approved text")).toBeEnabled();
  await page.getByText("Save version", { exact: true }).click();
  await expect(page.getByText(/Version 3 saved/)).toBeVisible();
  await page.goto("/agents");
  const saved = JSON.parse(await download(page));
  expect(saved.versions).toContainEqual(backup.versions[0]);
  expect(JSON.stringify(saved)).not.toContain("reviewedAfterRestore");
});

for (const proposal of [false, true]) {
  test("unfinished " + (proposal ? "proposal" : "role") + " keeps its citation when wording is restored", async ({ page }) => {
    const data = legacyBackup();
    data.drafts[0].companies = structuredClone(data.drafts[0].companies);
    const role = data.drafts[0].companies[0].roles[0];
    const block = "Cedar | Engineer\n- Built a dashboard";
    const story = role.stories[0];
    Object.assign(story, { contribution: story.wording, excerpt: story.wording, approved: false, wording: "" });
    if (proposal) Object.assign(story, { proposal: story.contribution,
      origin: { block, employer: "Cedar", title: "Engineer", team: "", dates: "" } });
    else Object.assign(role, { sourceBlock: block });
    await page.goto("/agents");
    await inspect(page, data);
    await confirmRestore(page);
    await expect(page.getByText(/Restore complete/)).toBeVisible();
    await page.goto("/experience");
    await page.getByText("Open and edit").click();
    await page.getByRole("button", { name: "Cedar Engineer 1 story" }).click();
    const approval = page.getByRole("checkbox", { name: /verified the facts/ });
    await expect(approval).toBeDisabled();
    await page.getByRole("button", { name: "Edit story" }).click();
    await page.getByRole("textbox", { name: "Resume wording" }).fill("Built a dashboard");
    await page.getByRole("button", { name: "Done editing" }).click();
    await approval.check();
    await expect(approval).toBeChecked();
  });
}

test("v2 defaults require a separate opt-in and never import authorization", async ({ page }) => {
  await page.goto("/agents");
  await page.getByLabel("Appearance").selectOption("dark");
  await page.getByLabel("Default frequency").selectOption("Weekly");
  await page.getByLabel("Include General defaults").check();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe("offerbound-backup-v2.json");
  const data = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(data.defaults).toEqual({ timeZone: "", appearance: "dark", cadence: "Weekly" });
  await page.getByLabel("Appearance").selectOption("light");
  await inspect(page, { ...data, defaults: { ...data.defaults, token: "secret" } });
  await expect(page.getByText("Invalid or unknown")).toBeVisible();
  await inspect(page, { ...legacyBackup(), schemaVersion: 2, defaults: data.defaults });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Appearance" })).toHaveValue("light");
  await inspect(page, data);
  await page.getByLabel("Replace General defaults").check();
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Appearance")).toHaveValue("dark");
  const key = await page.evaluate(() => "offerbound.plan.v2." + localStorage.getItem("offerbound.plan.v2.generation"));
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...plan, future: "preserve",
      defaults: { ...plan.defaults, future: "keep too" } }));
  }, key);
  await page.getByLabel("Appearance").selectOption("system");
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key))
    .toMatchObject({ future: "preserve", defaults: { future: "keep too" } });
  await expect(page.getByLabel("Appearance")).toHaveValue("system");
});

test("failed plan commit rolls back only newly staged resume rows", async ({ page }) => {
  await page.goto("/agents");
  const original = legacyBackup();
  await inspect(page, original);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  const before = await download(page);
  const record = legacyBackup();
  record.companies[0].name = "Pine";
  record.standaloneRoles[0].title = "Analyst";
  const incoming = { ...record, schemaVersion: 2,
    shared: { template: record.drafts[0].template, companies: [], revision: 1 } };
  await inspect(page, incoming);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "offerbound.plan.v2.generation") throw new DOMException("Full", "QuotaExceededError");
      write.call(this, key, value);
    };
  });
  await confirmRestore(page);
  await expect(page.getByText(/Could not save the restore/)).toBeVisible();
  await page.reload();
  expect(await download(page)).toEqual(before);
});

test("closing between IndexedDB and plan commit recovers before the library is read", async ({ page }) => {
  await page.goto("/agents");
  await inspect(page, legacyBackup());
  await page.evaluate(() => {
    // Simulate termination after staging by preventing the plan and cleanup transaction.
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "offerbound.plan.v2.generation") {
        IDBDatabase.prototype.transaction = () => { throw Error("Interrupted"); };
        throw Error("Interrupted");
      }
      write.call(this, key, value);
    };
  });
  await confirmRestore(page);
  await expect(page.getByText(/Restore failed/)).toBeVisible();
  await page.goto("/experience");
  await expect(page.getByRole("button", { name: "Paste text" })).toBeVisible();
  await page.goto("/agents");
  expect(JSON.parse(await download(page))).toMatchObject({ drafts: [], versions: [], companies: [] });
});

test("a plan edit after preview cancels the confirmed restore", async ({ page }) => {
  await page.goto("/agents");
  await inspect(page, legacyBackup());
  const newer = JSON.stringify({ companies: [], selected: null, attempts: [], connections: ["codex"] });
  await page.evaluate(value => localStorage.setItem("offerbound.plan.v2", value), newer);
  await confirmRestore(page);
  await expect(page.getByText(/Workspace changed/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toEqual(newer);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
});

for (const schemaVersion of [1, 2]) {
  test("v" + schemaVersion + " restores exact debriefs and legacy schedules", async ({ page }) => {
    const data = legacyBackup();
    const application = data.companies[0].applications[0];
    const legacy = application.schedule[0];
    const debrief = "  Discussed retries.\nFollow up on idempotency.  ";
    const schedule = [legacy, { id: crypto.randomUUID(), date: "2026-01-03", name: "Panel", debrief,
      onsite: "Final", recruiterNotes: "  Join privately.  ", time: "09:30", timeZone: "Asia/Kolkata",
      previous: [{ date: "2026-01-02", time: "15:00", timeZone: "EST5EDT" }] }];
    Object.assign(application, { schedule });
    const incoming = { ...data, schemaVersion };
    await page.goto("/agents");
    await inspect(page, incoming);
    await confirmRestore(page);
    await expect(page.getByText(/Restore complete/)).toBeVisible();
    await page.reload();
    const saved = JSON.parse(await download(page));
    const restored = saved.companies[0].applications[0].schedule;
    expect(restored).toEqual(schedule);
    expect(restored[0]).not.toHaveProperty("debrief");
    await inspect(page, incoming);
    await expect(page.getByText("No changes selected.")).toBeVisible();
    restored[1].debrief = "Another answer";
    await inspect(page, saved);
    await expect(page.getByRole("region", { name: "Backup and restore" }).getByRole("alert")).toContainText("conflicts");
    await expect(page.getByRole("button", { name: "Restore backup" })).toHaveCount(0);
    expect(JSON.parse(await download(page)).companies[0].applications[0].schedule).toEqual(schedule);
  });
}

test("restore keeps the exact archived submission and refuses newer local schedule fields", async ({ page }) => {
  const data = legacyBackup();
  const company = data.companies[0];
  const submitted = {
    resumeId: data.drafts[0].resumeId, versionId: data.versions[0].versionId,
    number: 1, label: "Platform resume · Version 1",
  };
  const extended = { ...company, applications: [{ ...company.applications[0], submitted }] };
  const incoming = { ...data, companies: [extended], drafts: [{ ...data.drafts[0], archived: true }] };
  await page.goto("/agents");
  await inspect(page, incoming);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.reload();
  const saved = JSON.parse(await download(page));
  expect(saved.companies[0].applications[0].submitted).toEqual(submitted);
  expect(saved.drafts[0].archived).toBe(true);
  saved.companies[0].applications[0].submitted.versionId = data.versions[1].versionId;
  await inspect(page, saved);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  const key = await page.evaluate(() => "offerbound.plan.v2." + localStorage.getItem("offerbound.plan.v2.generation"));
  const newer = await page.evaluate(key => {
    const value = JSON.parse(localStorage.getItem(key)!);
    value.companies[0].applications[0].schedule[0].futureField = "Keep me";
    localStorage.setItem(key, JSON.stringify(value));
    return JSON.stringify(value);
  }, key);
  await page.reload();
  await inspect(page, legacyBackup());
  await expect(page.getByText(/workspace contains unsupported data/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Restore backup" })).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toEqual(newer);
});

test("a synchronous version write failure aborts staged originals and drafts", async ({ page }) => {
  await page.goto("/agents");
  await inspect(page, legacyBackup());
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function(value, key) {
      if (this.name === "versions") throw Error("Version storage unavailable");
      return add.call(this, value, key);
    };
  });
  await confirmRestore(page);
  await expect(page.getByText(/Restore failed/)).toBeVisible();
  await page.reload();
  expect(JSON.parse(await download(page))).toMatchObject({ drafts: [], versions: [], companies: [] });
});

test("a save already writing when restore starts reports the retained edit", async ({ page }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "offerbound.plan.v2" || key === "offerbound.preferences.v1")
        write.call(this, "offerbound.plan.v2.pending", crypto.randomUUID());
      write.call(this, key, value);
    };
  });
  await page.goto("/targets");
  await page.getByRole("button", { name: "Add target" }).click();
  await page.getByLabel("Company name").fill("First writer");
  await page.getByText("Save target").click();
  await expect(page.getByRole("heading", { name: "First writer", exact: true })).toBeVisible();
  await page.evaluate(() => localStorage.removeItem("offerbound.plan.v2.pending"));
  await page.goto("/agents");
  await page.getByLabel("Appearance").selectOption("dark");
  await expect(page.getByLabel("Appearance")).toHaveValue("dark");
  await expect(page.getByText(/Could not save defaults/)).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem("offerbound.plan.v2.pending"));
  await page.reload();
  await expect(page.getByLabel("Appearance")).toHaveValue("dark");
  expect(JSON.parse(await download(page)).companies).toMatchObject([{ name: "First writer" }]);
});

test("restore waits for a prior writer and rejects its outdated preview", async ({ page }) => {
  await page.goto("/agents");
  await inspect(page, legacyBackup());
  await page.evaluate(() => new Promise<void>(ready => {
    void navigator.locks.request("offerbound-plan-writers", { mode: "shared" }, () =>
      new Promise<void>(release => {
        window.addEventListener("finish-edit", () => {
          localStorage.setItem("offerbound.plan.v2", JSON.stringify({
            companies: [{ id: crypto.randomUUID(), name: "Retained", roles: [] }], selected: null, attempts: [],
          }));
          release();
        }, { once: true });
        ready();
      }));
  }));
  await confirmRestore(page);
  await expect.poll(() => page.evaluate(async () =>
    (await navigator.locks.query()).pending?.some(lock => lock.name === "offerbound-plan-writers"))).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("finish-edit")));
  await expect(page.getByText(/Workspace changed/)).toBeVisible();
  await page.reload();
  expect(JSON.parse(await download(page))).toMatchObject({ companies: [{ name: "Retained" }], drafts: [], versions: [] });
});

test("an ordinary target save cannot succeed inside restore publication", async ({ page }) => {
  await page.goto("/agents");
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.src = "/targets";
    frame.id = "writer";
    document.body.append(frame);
  });
  const writer = page.frameLocator("#writer");
  await writer.getByRole("button", { name: "Add target" }).click();
  await writer.getByLabel("Company name").fill("Interleaved target");
  const data = legacyBackup();
  await inspect(page, data);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "offerbound.plan.v2.generation") {
        document.querySelector<HTMLIFrameElement>("#writer")!.contentDocument!
          .querySelector<HTMLFormElement>("#add-company form")!.requestSubmit();
      }
      write.call(this, key, value);
    };
  });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await expect(writer.getByText(/Could not save/)).toBeVisible();
  await writer.getByText("Save target").click();
  await expect(writer.getByRole("heading", { name: "Interleaved target", exact: true })).toBeVisible();
  const exported = JSON.parse(await download(page));
  expect(exported.companies.map((c: { name: string }) => c.name)).toEqual(["Cedar", "Interleaved target"]);
});

for (const published of [false, true]) {
  test("recover " + (published ? "published defaults" : "staged plan") + " without inactive workspace copies", async ({ page }) => {
    await page.goto("/agents");
    const data = legacyBackup();
    const empty = { ...data, schemaVersion: 2, companies: [], drafts: [], versions: [], attempts: [], standaloneRoles: [] };
    await inspect(page, { ...empty, standaloneRoles: data.standaloneRoles });
    await confirmRestore(page);
    await expect(page.getByText(/Restore complete/)).toBeVisible();
    const previous = await page.evaluate(() => localStorage.getItem("offerbound.plan.v2.generation"));
    await inspect(page, published ? { ...empty, defaults: { appearance: "dark", timeZone: "UTC", cadence: "Weekly" } }
      : { ...empty, standaloneRoles: [{ ...data.standaloneRoles[0], id: crypto.randomUUID(), title: "Analyst" }] });
    if (published) await page.getByLabel("Replace General defaults").check();
    await page.evaluate(published => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key === "offerbound.plan.v2.generation") {
          IDBDatabase.prototype.transaction = () => { throw Error("Interrupted"); };
          if (!published) throw Error("Interrupted");
        }
        write.call(this, key, value);
      };
    }, published);
    await confirmRestore(page);
    await expect(page.getByText(published ? /Restore complete/ : /Restore failed/)).toBeVisible();
    await page.goto("/experience");
    await expect(page.getByRole("button", { name: "Paste text" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("offerbound.plan.v2.pending"))).toBeNull();
    const active = await page.evaluate(() => localStorage.getItem("offerbound.plan.v2.generation"));
    expect(active === previous).toBe(!published);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("offerbound.plan.v2")).sort()))
      .toEqual(["offerbound.plan.v2.generation", "offerbound.plan.v2." + active].sort());
    await page.goto("/agents");
    expect(JSON.parse(await download(page)).standaloneRoles).toEqual(data.standaloneRoles);
    if (published) await expect(page.getByLabel("Appearance")).toHaveValue("dark");
  });
}

for (const interrupted of [false, true]) {
  test(`a committed journal preserves v1 during ${interrupted ? "interrupted" : "immediate"} cleanup`, async ({ page }) => {
    const data = legacyBackup();
    const legacy = JSON.stringify({ companies: [{ id: crypto.randomUUID(), name: "Pine", roles: [] }],
      selected: null, attempts: [] });
    await page.goto("/agents");
    await page.evaluate(legacy => {
      localStorage.setItem("offerbound.plan.v1", legacy);
      localStorage.setItem("offerbound.plan.v2", JSON.stringify({ companies: [], selected: null, attempts: [] }));
    }, legacy);
    await page.reload();
    await inspect(page, data);
    if (interrupted) await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        write.call(this, key, value);
        if (key === "offerbound.plan.v2.generation")
          IDBDatabase.prototype.transaction = () => { throw Error("Cleanup interrupted"); };
      };
    });
    await confirmRestore(page);
    await expect(page.getByText(/Restore complete/)).toBeVisible();
    await page.goto("/experience");
    await expect(page.getByText("Open and edit")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("offerbound.plan.v1"))).toBe(legacy);
    expect(await page.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toBeNull();
    await page.goto("/agents");
    await inspect(page, data);
    await expect(page.getByText("No changes selected.")).toBeVisible();
  });
}

test("behavioral history respects the editor's request limits without limiting drafts or historical engines", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const receipt = { date: "2026-01-01T00:00:00Z", provider: "codex", engine: "historical-engine",
    outcome: "Completed", usage: {} };
  const feedback = { evidence: "", relationship: "inconclusive", verdict: "Insufficient evidence",
    reason: "Missing decision", followUp: "Why?" };
  await page.goto("/agents");
  for (const excess of ["none", "answer", "prompt", "expectation", "unsent", "draft"]) {
    const answer = "A".repeat(excess === "answer" || excess === "draft" ? 8001 : 8000);
    const question = { id: id(), type: "Behavioral" as const, text: "Why?", roles: [], criteria: ["Judgment"],
      detail: "Q".repeat(excess === "prompt" || excess === "draft" ? 5996 : 5995) };
    const start = "Company signal: Ownership\nSource: Interview\nCandidate notes: ";
    const end = "\nExample in action: None recorded\nConnect only observed behavior to this signal. Missing evidence is insufficient.";
    const signal = { id: id(), name: "Ownership", source: "Interview",
      notes: "N".repeat((excess === "expectation" || excess === "unsent" ? 3001 : 3000) - start.length - end.length) };
    const interrupted = excess === "expectation" || excess === "prompt";
    const evaluation = { id: id(), answer, revision: 1, rubric: 1, runbook: 2,
      target: "No role · General baseline", complete: !interrupted, findings: [
        { ...behavioralAnchors(question)[0], receipt: { ...receipt, id: id() }, feedback },
        { name: signal.name, signal, expectation: start + signal.notes + end,
          receipt: { ...receipt, id: id(), outcome: interrupted ? "Canceled" : "Completed" },
          feedback: interrupted ? undefined : feedback },
      ] };
    if (excess === "unsent") {
      evaluation.complete = false;
      evaluation.findings.pop();
    }
    const session = { id: id(), question, answer, revision: 1, label: "Standalone",
      ...(excess === "none" || excess === "answer" ? { finished: "2026-01-02", evaluated: true } : {}),
      evaluations: excess === "draft" ? [] : [evaluation] };
    await inspect(page, { format: "offerbound.local-backup", schemaVersion: 2, companies: [
      { id: id(), name: "Cedar", roles: [], questions: [question], signals: [signal], runbookVersion: 2, sessions: [session] },
    ], standaloneRoles: [], attempts: [], drafts: [], versions: [] });
    if (excess === "none" || excess === "draft") await expect(page.getByText("Practice sessions (1)")).toBeVisible();
    else await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
});

test("historical runbooks agree across evaluations, interrupted prefixes and design scores", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const data = legacyBackup();
  const company = data.companies[0];
  const question = { ...company.questions[0], type: "Behavioral" as const, criteria: ["Judgment"] };
  const signal = { id: id(), name: "Ownership", source: "Interview", notes: "Explain impact" };
  const expectation = "Company signal: Ownership\nSource: Interview\nCandidate notes: Explain impact\nExample in action: None recorded";
  const receipt = () => ({ id: id(), date: "2026-01-01T00:00:00Z", provider: "codex",
    engine: "gpt-6.2-sol", outcome: "Completed", usage: {} });
  const feedback = { evidence: "Delivered", relationship: "demonstrates", verdict: "Meets bar",
    reason: "Concrete action", followUp: "Impact?" };
  const session = { ...company.sessions[0], question };
  const evaluation = () => ({
    id: id(), revision: 1, answer: session.answer, story: session.story, origin: session.origin,
    rubric: 1, runbook: 2, target: "Role: Engineer", complete: true,
    findings: [{ ...behavioralAnchors(question)[0], receipt: receipt(), feedback },
      { name: signal.name, signal, receipt: receipt(), feedback,
        expectation: expectation + "\nConnect only observed behavior to this signal. Missing evidence is insufficient." }],
  });
  const designQuestion = { id: id(), type: "System design", text: "Design a queue", detail: "", roles: [] };
  const answer = { fields: { API: "POST /jobs" }, scene: "", diagramRevision: 0, level: "Senior" };
  const task = { kind: "design", question: designQuestion.text, constraints: "", version: 1, rubric: 1,
    runbook: 2, company: "Cedar", role: "", level: "Senior", anchor: anchors.Senior, brief: [],
    evidence: [{ field: "API", value: "POST /jobs" }] };
  const designFeedback = { evidence: "POST /jobs", strength: "Endpoint", judgment: "Supported", next: "Retries?" };
  const target = "Cedar · No role · Standalone";
  const report = { answer, target, revision: 2, rubric: 1, runbook: 2, complete: true, cards: [
    { task: { ...task, mode: "Score", section: "API", expectation: expectations.API, context: [] },
      receipt: receipt(), feedback: { ...designFeedback, score: 3 } },
    { task: { ...task, mode: "Company", section: "Company signals", expectation },
      receipt: receipt(), feedback: { ...designFeedback, score: 0 } },
  ] };
  const design = { id: id(), question: designQuestion, revision: 2, label: "Standalone", answer: "API: POST /jobs",
    design: { target, answer, reports: [report] } };
  const interrupted = evaluation();
  interrupted.complete = false;
  interrupted.findings.pop();
  interrupted.findings[0].receipt.outcome = "Canceled";
  Reflect.deleteProperty(interrupted.findings[0], "feedback");
  const canceled = evaluation();
  canceled.complete = false;
  canceled.findings[1].receipt.outcome = "Canceled";
  Reflect.deleteProperty(canceled.findings[1], "feedback");
  const repeated = evaluation();
  const prefix = evaluation();
  prefix.complete = false;
  prefix.findings.pop();
  const behavioral = { ...session, evaluations: [interrupted, prefix, evaluation(), canceled, repeated] };
  const snapshot = () => ({ ...data, schemaVersion: 2, companies: [{ ...company, runbookVersion: 3,
    signals: [{ ...signal, notes: "Revised guidance" }], questions: [question, designQuestion],
    sessions: [behavioral, design] }] });
  await page.goto("/agents");
  const finished = "2026-01-02";
  for (const [role, level, valid] of [
    [undefined, "Senior", false], [undefined, "General", true], [session.role, "Senior", true],
  ] as const) {
    const draft = { ...design, role, revision: 1, design: {
      target: role ? "Cedar · Engineer · Role level: Senior · Standalone" : target, answer: { ...answer, level }, reports: [],
    } };
    await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...company,
      roles: [{ ...company.roles[0], level: "Senior" }], questions: [designQuestion], sessions: [draft] }] });
    await expect(page.getByText(valid ? "Practice sessions (1)" : "Duplicate ID or broken reference")).toBeVisible();
  }
  const retry = { ...interrupted, runbook: 3 };
  const section = { ...report, runbook: 3, check: "API", cards: [{
    task: { ...task, runbook: 3, mode: "Check", section: "API", expectation: expectations.API },
    receipt: receipt(), feedback: { ...designFeedback, score: 0 },
  }] };
  const partial = { ...report, runbook: 3, complete: false, cards: [{
    task: { ...report.cards[0].task, runbook: 3 }, receipt: { ...receipt(), outcome: "Canceled" },
  }] };
  const longSignal = structuredClone(design);
  longSignal.design.reports[0].cards[1].task.expectation = expectation.replace(signal.notes, "N".repeat(3000));
  const stopped = { ...session, evaluations: [prefix] };
  for (const sessions of [[longSignal], [stopped, longSignal], [longSignal, stopped]]) {
    await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...snapshot().companies[0], sessions }] });
    await expect(page.getByText(sessions.length === 1 ? "Practice sessions (1)" : "Duplicate ID or broken reference")).toBeVisible();
  }
  for (const mode of ["Check", "Score", "Company", "Unsent company"]) {
    const check = mode === "Check";
    const withSignal = mode === "Company" || mode === "Unsent company";
    const base = check ? section : mode === "Unsent company" ? partial : report;
    const coach = check ? section.cards[0].task : report.cards[withSignal ? 1 : 0].task;
    const { provider, engine } = receipt();
    const room = 65536 - Buffer.byteLength(JSON.stringify({ provider, engine, coach }));
    for (const extra of [0, 1]) {
      const padding = "界".repeat(Math.floor(room / 3)) + "x".repeat(room % 3 + extra);
      const value = "POST /jobs" + (withSignal ? "" : padding);
      const notes = signal.notes + (withSignal ? padding : "");
      const snapshotAnswer = { ...answer, fields: { API: value } };
      const cards = base.cards.slice(0, mode === "Company" ? 2 : 1).map(card => ({
        ...card, task: { ...card.task, expectation: card.task.expectation.replace(signal.notes, notes),
          evidence: [{ field: "API", value }] },
      }));
      const saved = { ...design, answer: "API: " + value, design: { target, answer: snapshotAnswer,
        reports: [{ ...base, answer: snapshotAnswer, cards }] } };
      await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...company, runbookVersion: base.runbook,
        signals: withSignal ? [{ ...signal, notes }] : [], questions: [designQuestion], sessions: [saved] }] });
      await expect(page.getByText(extra ? "Duplicate ID or broken reference" : "Practice sessions (1)")).toBeVisible();
    }
  }
  for (const attempt of [
    { ...session, evaluations: [evaluation(), retry] },
    ...[partial, section].map(last => ({ ...design, design: { ...design.design, reports: [report, last] } })),
  ]) {
    for (const evaluated of [true, false]) {
      await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...snapshot().companies[0],
        sessions: [{ ...attempt, finished, evaluated }] }] });
      await expect(page.getByText(evaluated ? "Duplicate ID or broken reference" : "Practice sessions (1)")).toBeVisible();
    }
  }
  await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...snapshot().companies[0], sessions: [
    { ...session, finished, evaluated: true, evaluations: [evaluation(), interrupted] },
    { ...design, finished, evaluated: true },
  ] }] });
  await expect(page.getByText("Practice sessions (2)")).toBeVisible();
  for (const sessions of [[behavioral, design], [design, behavioral]]) {
    const backup = snapshot();
    backup.companies[0].sessions = sessions;
    await inspect(page, backup);
    await expect(page.getByText("Practice sessions (2)")).toBeVisible();
  }
  const exhausted = evaluation();
  exhausted.complete = false;
  for (const evaluations of [[exhausted, evaluation()], [evaluation(), exhausted]]) {
    await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...snapshot().companies[0],
      sessions: [{ ...session, evaluations }] }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...snapshot().companies[0],
    sessions: [{ ...design, design: { ...design.design, reports: [{ ...report, complete: false, cards: report.cards.slice(0, 1) }] } }] }] });
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  for (const field of ["revision", "runbook"] as const) {
    const later = structuredClone(interrupted);
    later[field] = field === "revision" ? 2 : 3;
    const history = { ...behavioral, revision: 2, evaluations: [later, evaluation()] };
    await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...company, runbookVersion: 3,
      questions: [question], sessions: [history] }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
    history.evaluations.reverse();
    await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...company, runbookVersion: 3,
      questions: [question], sessions: [history] }] });
    await expect(page.getByText("Practice sessions (1)")).toBeVisible();
  }
  design.design.target = " · No role · Standalone";
  await inspect(page, snapshot());
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  design.design.target = target;
  for (const entry of [repeated.findings[1], report.cards[1]]) {
    entry.receipt.engine = "another-engine";
    await inspect(page, snapshot());
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
    entry.receipt.engine = "gpt-6.2-sol";
  }
  const companyTask = report.cards[1].task;
  companyTask.expectation = expectation.replace("Explain impact", "Changed");
  await inspect(page, snapshot());
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  companyTask.expectation = expectation;
  const finding = repeated.findings[1];
  Object.assign(finding, { signal: { ...signal, id: id() } });
  await inspect(page, snapshot());
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  Object.assign(finding, { signal: { ...signal, notes: "Changed" },
    expectation: finding.expectation.replace("Explain impact", "Changed") });
  await inspect(page, snapshot());
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  repeated.findings.pop();
  await inspect(page, snapshot());
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  const pending = { ...session, evaluations: [prefix] };
  const moreCriteria = { ...question, criteria: ["Judgment", "Collaboration"] };
  await inspect(page, { ...data, schemaVersion: 2, companies: [{ ...company, runbookVersion: 2,
    questions: [moreCriteria], sessions: [{ ...pending, question: moreCriteria }] }] });
  await expect(page.getByText("Practice sessions (1)")).toBeVisible();
  const backup = { ...data, schemaVersion: 2, companies: [{ ...company, runbookVersion: 2,
    signals: [signal], questions: [question], sessions: [pending] }] };
  await inspect(page, backup);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  const raw = await download(page);
  expect(JSON.parse(raw).companies[0].sessions[0].evaluations).toEqual([prefix]);
  await inspect(page, raw);
  await expect(page.getByText("No changes selected.")).toBeVisible();
});

test("shared Experience, runbooks and historical assessment evidence round-trip privately", async ({ page }) => {
  const data = legacyBackup();
  const company = data.companies[0], s = company.sessions[0];
  const receipt = {
    id: crypto.randomUUID(), date: "2026-01-01T00:00:00.000Z", provider: "codex",
    engine: "gpt-6.2-sol", outcome: "Completed", usage: {},
  };
  const signal = { id: crypto.randomUUID(), name: "Ownership", notes: "Check impact", source: "Interview" };
  const question = { ...s.question, type: "Behavioral" as const, criteria: ["Judgment"] };
  const sharedCompanies = structuredClone(data.drafts[0].companies);
  sharedCompanies[0].roles[0].stories[0].approved = false;
  const evaluation = {
    id: crypto.randomUUID(), revision: 1, answer: s.answer, story: s.story, origin: s.origin,
    rubric: 1, runbook: 1, target: 'Role: "Former · Engineer" · Location: West', complete: true,
    findings: [{ name: "Judgment", expectation: behavioralAnchors(question)[0].expectation, receipt, feedback: {
      evidence: s.answer, relationship: "demonstrates", verdict: "Meets bar", reason: "Good", followUp: "Impact?",
    } }],
  };
  const backup = {
    ...data, schemaVersion: 2,
    shared: { template: data.drafts[0].template, companies: sharedCompanies, revision: 3 },
    companies: [{ ...company, questions: [question], signals: [signal], runbookVersion: 2,
      reuse: [{ round: company.practice[0].round, attempt: data.attempts[0].id }],
      sessions: [{ ...s, question, answer: "Newer answer", revision: 3, evaluations: [evaluation], changes: [{
        evaluation: evaluation.id, criterion: "Core · 1 · Judgment", context: "Checked metrics",
        receipt: { ...receipt, id: crypto.randomUUID() }, proposal: "Delivered\n\nChecked metrics", applied: true,
      }] }] }],
    attempts: [{ ...data.attempts[0], assessments: [{
      ...receipt, id: crypto.randomUUID(), version: "1", assistance: "", answer: "Earlier answer",
      feedback: { finding: "Check capacity", exercise: "Size a queue" },
    }] }],
  };
  await page.goto("/agents");
  const history = structuredClone(backup);
  const draft = history.companies[0].sessions[0];
  const first = draft.changes[0];
  const second = structuredClone(evaluation);
  second.id = crypto.randomUUID();
  second.revision = 2;
  second.answer = first.proposal;
  second.findings[0].receipt.id = crypto.randomUUID();
  second.findings[0].feedback.evidence = second.answer;
  draft.evaluations.push(second);
  const next = { ...first, evaluation: second.id, context: "Verified impact",
    proposal: second.answer + "\n\nVerified impact", receipt: { ...receipt, id: crypto.randomUUID() } };
  draft.answer = next.proposal;
  Object.assign(draft, { rewritten: true });
  const canceled = { ...first, applied: false, receipt: { ...receipt, id: crypto.randomUUID(), outcome: "Canceled" } };
  Reflect.deleteProperty(canceled, "proposal");
  const unused = { ...first, applied: false, receipt: { ...receipt, id: crypto.randomUUID() } };
  draft.changes = [canceled, unused, first, next];
  await inspect(page, history);
  await expect(page.getByText("Practice sessions (1)")).toBeVisible();
  const retry = structuredClone(evaluation);
  retry.id = crypto.randomUUID();
  retry.findings[0].receipt.id = crypto.randomUUID();
  draft.evaluations.splice(1, 0, retry);
  draft.changes = [unused, { ...first, evaluation: retry.id }, next];
  await inspect(page, history);
  await expect(page.getByText("Practice sessions (1)")).toBeVisible();
  const failedRewrite = { ...canceled, receipt: { ...canceled.receipt, outcome: "Failed" } };
  const expanded = { ...question, criteria: ["Judgment", "Collaboration"] };
  const complete = { ...evaluation, findings: [...evaluation.findings, {
    ...behavioralAnchors(expanded)[1], feedback: evaluation.findings[0].feedback,
    receipt: { ...receipt, id: crypto.randomUUID() },
  }] };
  const partial = { ...retry, complete: false };
  const laterPartial = { ...partial, id: crypto.randomUUID(), findings: [
    { ...partial.findings[0], receipt: { ...receipt, id: crypto.randomUUID() } },
  ] };
  const laterComplete = { ...complete, id: crypto.randomUUID(), findings: complete.findings.map(finding => ({
    ...finding, receipt: { ...receipt, id: crypto.randomUUID() },
  })) };
  for (const change of [first, unused, failedRewrite, canceled]) {
    for (const [evaluations, source, valid] of [
      [[partial], partial, true],
      [[complete, partial], partial, false],
      [[complete, partial], complete, true],
      [[partial, complete], partial, !change.applied],
      [[partial, laterPartial], partial, !change.applied],
      [[complete, laterComplete], complete, !change.applied],
      [[complete, { ...partial, runbook: 2 }], complete, !change.applied],
      [[complete, { ...partial, runbook: 2 }], partial, true],
    ] as const) {
      const attributed = { ...change, evaluation: source.id };
      const saved = { ...s, question: expanded, evaluations, changes: [attributed],
        ...(change.applied ? { revision: 2, answer: first.proposal, rewritten: true } : {}) };
      await inspect(page, { ...backup, companies: [{ ...company, questions: [expanded], runbookVersion: 2,
        signals: [signal], sessions: [saved] }] });
      await expect(page.getByText(valid ? "Practice sessions (1)" : "Duplicate ID or broken reference")).toBeVisible();
    }
  }
  for (const changes of [
    [next, first], [first, next, canceled], [first, next, unused],
    ...[canceled, failedRewrite, unused].flatMap(change => [
      [first, change, next], [first, { ...change, evaluation: retry.id }, next],
    ]),
  ]) {
    draft.changes = changes;
    await inspect(page, history);
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  await inspect(page, { ...backup, shared: { ...backup.shared, revision: 0 } });
  await expect(page.getByText("Invalid or unknown")).toBeVisible();
  for (const patch of [{ approved: true }, { excerpt: "Hidden source" }, { proposal: "Hidden wording" }]) {
    const invalid = structuredClone(backup);
    Object.assign(invalid.shared.companies[0].roles[0].stories[0], patch);
    await inspect(page, invalid);
    await expect(page.getByText("Invalid or unknown")).toBeVisible();
  }
  await inspect(page, { ...backup, shared: { ...backup.shared,
    template: { ...backup.shared.template, summary: "Private resume summary" } } });
  await expect(page.getByText("Invalid or unknown")).toBeVisible();
  const signalFinding = { ...evaluation.findings[0], name: signal.name, signal,
    expectation: "Unrelated signal", receipt: { ...receipt, id: crypto.randomUUID() } };
  const wrongSignal = structuredClone(backup);
  wrongSignal.companies[0].sessions[0].evaluations[0].findings.push(signalFinding);
  await inspect(page, wrongSignal);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  for (const target of ["Cedar", "No role · General baseline", "Role: Engineer · Level: Senior"]) {
    const invalid = structuredClone(backup);
    invalid.companies[0].sessions[0].evaluations[0].target = target;
    await inspect(page, invalid);
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  const unscoped = structuredClone(backup);
  Reflect.deleteProperty(unscoped.companies[0].sessions[0], "role");
  await inspect(page, unscoped);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  unscoped.companies[0].sessions[0].evaluations[0].target = "No role · General baseline";
  await inspect(page, unscoped);
  await expect(page.getByText("Practice sessions (1)")).toBeVisible();
  const wrongCriterion = structuredClone(backup);
  wrongCriterion.companies[0].sessions[0].evaluations[0].findings[0].expectation = "Explain the impact";
  await inspect(page, wrongCriterion);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  const finished = { ...s, question, finished: "2026-01-02", evaluated: false, evaluations: [evaluation] };
  await inspect(page, { ...backup, companies: [{ ...company, questions: [question], sessions: [finished] }] });
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  await inspect(page, { ...backup, companies: [{ ...company, questions: [question], runbookVersion: 2,
    sessions: [{ ...finished, evaluated: true }] }] });
  await expect(page.getByText("Practice sessions (1)")).toBeVisible();
  for (const patch of [{ criterion: "Unknown" }, { proposal: undefined }, { proposal: "Unrelated" },
    { context: "Changed" }, { receipt: { ...receipt, id: crypto.randomUUID(), outcome: "Failed" } }]) {
    const invalid = structuredClone(backup);
    Object.assign(invalid.companies[0].sessions[0].changes[0], patch);
    await inspect(page, invalid);
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  const repeated = structuredClone(backup);
  repeated.companies[0].sessions[0].evaluations.push({
    ...evaluation, id: crypto.randomUUID(), answer: "Different answer",
    findings: [{ ...evaluation.findings[0], receipt: { ...receipt, id: crypto.randomUUID() },
      feedback: { ...evaluation.findings[0].feedback, evidence: "Different answer" } }],
  });
  await inspect(page, repeated);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  const failed = structuredClone(backup);
  failed.attempts[0].assessments[0].outcome = "Failed";
  await inspect(page, failed);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  const incorrect = structuredClone(backup);
  incorrect.companies[0].sessions[0].evaluations[0].findings[0].feedback.evidence = "Deliver";
  await inspect(page, incorrect);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  await inspect(page, backup);
  await expect(page.getByText("Shared Profile and Work Experience (1)")).toBeVisible();
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goto("/experience");
  await page.getByRole("button", { name: "Start blank", exact: true }).click();
  await page.getByText("Use current shared profile").click();
  await expect(page.locator(".card .response")).toContainText("Riley");
  await page.getByText("Copy from Work Experience").click();
  await expect(page.getByRole("button", { name: /Copy Cedar · Engineer.*1 stories/ })).toBeVisible();
  await page.goto("/agents");
  const raw = await download(page);
  expect(raw).not.toContain(questions[0].prompt);
  expect(JSON.parse(raw)).toMatchObject({ shared: backup.shared, attempts: backup.attempts, companies: backup.companies });
  await inspect(page, raw);
  await expect(page.getByText("No changes selected.")).toBeVisible();
  const conflict = JSON.parse(raw);
  conflict.shared.template.name = "Riley Stone";
  await inspect(page, conflict);
  await expect(page.getByText("Shared Profile and Work Experience (1)").locator("..")).toContainText("1 conflict");
  const broken = JSON.parse(raw);
  broken.companies[0].sessions[0].evaluations[0].origin.versionId = data.versions[1].versionId;
  await inspect(page, broken);
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  expect(await download(page)).toEqual(raw);
});

test("a shared store failure rolls back resumes and leaves the plan untouched", async ({ page }) => {
  const data = legacyBackup();
  await page.goto("/agents");
  await inspect(page, { ...data, schemaVersion: 2,
    shared: { template: data.drafts[0].template, companies: [], revision: 1 } });
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function(value, key) {
      const request = add.call(this, value, key);
      if (this.name === "records" && key === "shared") this.transaction.abort();
      return request;
    };
  });
  await confirmRestore(page);
  await expect(page.getByText(/Restore failed/)).toBeVisible();
  await page.reload();
  expect(await page.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toBeNull();
  expect(JSON.parse(await download(page))).toEqual({
    format: data.format, schemaVersion: 2, companies: [], drafts: [], versions: [], attempts: [], standaloneRoles: [],
  });
});

test("General recovers unreadable legacy preferences and preserves future keys", async ({ page }) => {
  await page.goto("/agents");
  await page.evaluate(() => localStorage.setItem("offerbound.preferences.v1", "{"));
  await page.getByLabel("Appearance").selectOption("dark");
  await expect(page.getByLabel("Appearance")).toHaveValue("dark");
  await page.evaluate(() => localStorage.setItem("offerbound.preferences.v1",
    JSON.stringify({ appearance: "dark", future: "preserve" })));
  await page.getByLabel("Appearance").selectOption("light");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("offerbound.preferences.v1")!).future)).toBe("preserve");
});

test("same-tab restore refreshes Experience without replacing pasted text", async ({ page }) => {
  await page.goto("/experience");
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  const paste = page.getByLabel("Paste resume");
  await paste.fill("Draft still in progress");
  await page.getByText("Scan options and limits").click();
  await page.locator(".scope").getByRole("link", { name: "Settings" }).click();
  await inspect(page, legacyBackup());
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goBack();
  await expect(paste).toHaveValue("Draft still in progress");
  await page.getByText("Back to library").click();
  await expect(page.locator(".resume-row")).toContainText("Platform resume");
});

test("restoring shared records after deleting the last resume preserves the new intake", async ({ page }) => {
  const data = legacyBackup();
  await page.goto("/experience");
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  const paste = page.getByLabel("Paste resume");
  await paste.fill("First local draft");
  await page.getByText("Scan text").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.getByText("Delete resume").click();
  await page.getByText("Delete permanently").click();
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  await paste.fill("Replacement draft");
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await inspect(page, { ...data, schemaVersion: 2,
    shared: { template: data.drafts[0].template, companies: [], revision: 1 } });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goBack();
  await expect(paste).toHaveValue("Replacement draft");
  await page.getByText("Back to library").click();
  await expect(page.locator(".resume-row")).toContainText("Platform resume");
  await page.getByText("Start blank", { exact: true }).click();
  await page.getByText("Use current shared profile").click();
  await expect(page.locator(".card .response")).toContainText("Riley");
});

test("restoring an unrelated target preserves unfinished draft stories", async ({ page }) => {
  await page.goto("/experience");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("Start a blank resume");
  await click("Save draft");
  await click("Add company");
  await click("Add story");
  await click("Write it yourself");
  const story = page.getByRole("textbox", { name: "Story", exact: true });
  await story.fill("I automated the release checklist.");
  await click("Add company");
  await click("Add story");
  await click("Guide me");
  const situation = page.getByLabel("Situation");
  const action = page.getByLabel("Your action or behavior");
  await situation.fill("The queue stalled.");
  await action.fill("I fixed retries.");
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await inspect(page, { ...legacyBackup(), companies: [], attempts: [], drafts: [], versions: [] });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goBack();
  await expect(story).toHaveValue("I automated the release checklist.");
  await expect(situation).toHaveValue("The queue stalled.");
  await expect(action).toHaveValue("I fixed retries.");
  await click("Save story");
  await click("Review wording");
  await expect(page.getByLabel("Proposed wording")).toHaveValue("The queue stalled. I fixed retries.");
  await click("Save story");
  await expect(page.getByText("Saved in this browser")).toBeVisible();
});

for (const missing of ["promotions", "parents", "intermediate roles"])
test("history-only " + missing + " retain the verified employer through restore and another backup", async ({ page }) => {
  const data = legacyBackup();
  const cedar = data.drafts[0].companies[0];
  const first = cedar.roles[0];
  Object.assign(first, { sourceBlock: "Cedar | Engineer\n- Built a dashboard" });
  first.stories[0].excerpt = first.stories[0].contribution;
  const oak = { id: crypto.randomUUID(), employer: "Oak", roles: [{
    ...first, id: crypto.randomUUID(), sourceBlock: "Oak | Engineer\n- Built a dashboard",
    stories: [{ ...first.stories[0], id: crypto.randomUUID() }],
  }] };
  data.drafts[0].companies.push(oak);
  data.drafts[0].companies = structuredClone(data.drafts[0].companies);
  const block = "Senior Engineer\n- Led hiring.";
  const promotion = {
    ...first, id: crypto.randomUUID(), title: "Senior Engineer", sourceEmployer: "Cedar", sourceBlock: block,
    stories: [{ ...first.stories[0], id: crypto.randomUUID(), wording: "Led hiring.", contribution: "Led hiring.",
      excerpt: "Led hiring.", proposal: "Led hiring.",
      origin: { block, employer: "", title: "Senior Engineer", team: "", dates: "" } }],
  };
  cedar.roles.push(promotion);
  const conflict = structuredClone(data);
  const other = { ...promotion, sourceEmployer: "Oak" };
  conflict.drafts[0].companies[1].roles.push(other);
  await page.goto("/agents");
  await inspect(page, conflict);
  await expect(page.getByText(/Cannot verify approved resume evidence/)).toBeVisible();
  if (missing === "parents") data.drafts[0].companies[0].roles = [promotion];
  if (missing === "intermediate roles") {
    data.drafts[0].companies[0].roles.push(promotion);
    const intermediate = {
      ...first, id: crypto.randomUUID(), title: "Designer",
      sourceBlock: "Cedar | Designer\n- Built a dashboard",
      stories: [{ ...first.stories[0], id: crypto.randomUUID() }],
    };
    cedar.roles.splice(1, 0, intermediate);
  }
  await inspect(page, data);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  const saved = JSON.parse(await download(page));
  expect(saved.versions).toContainEqual(data.versions[0]);
  expect(saved.drafts[0].companies).toEqual(data.drafts[0].companies);
});

test("private question tags share one record and restore company practice", async ({ page, browser }, info) => {
  const id = () => crypto.randomUUID();
  const role = { id: id(), title: "Engineer", level: "", location: "" };
  const legacy = { id: id(), type: "Behavioral", roles: [role.id], criteria: ["Judgment"], text: "Legacy prompt", detail: "Saved signal" };
  const owner = { id: id(), name: "Cedar", roles: [role], questions: [legacy] };
  const others = Array.from({ length: 80 }, (_, i) => ({ id: id(), name: "Studio " + i, roles: [] }));
  const second = others[79];
  await page.goto("/targets");
  await page.evaluate(plan => localStorage.setItem("offerbound.plan.v2", JSON.stringify(plan)),
    { companies: [owner, ...others], selected: owner.id, attempts: [] });
  const url = (company: string) => "/targets?company=" + company + "&view=Questions";
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  const categories = dialog.getByRole("combobox", { name: "Find a category" });
  const companies = dialog.getByRole("combobox", { name: "Find another company" });
  await page.goto(url(owner.id));
  await click("Add question");
  await expect(dialog.getByText(/Evaluate these criteria/)).toHaveCount(0);
  const details = dialog.getByText("Evaluation details", { exact: true });
  await expect(details).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Remove Cedar" })).toBeVisible();
  await dialog.getByLabel("Prompt").fill("What changed?");
  await categories.click();
  await categories.press("Escape");
  await expect(dialog).toBeVisible();
  await categories.press("ArrowDown");
  await categories.press("Enter");
  await categories.click();
  await expect(dialog.getByRole("listbox").getByRole("option")).toHaveCount(6);
  await expect(dialog.getByRole("option", { name: "Ownership & initiative" })).toHaveCount(0);
  await categories.fill("collab");
  await categories.press("Enter");
  await categories.press("Backspace");
  await categories.click();
  await dialog.getByRole("option", { name: "Collaboration" }).click();
  await companies.fill("Studio");
  await expect(dialog.getByRole("listbox").getByRole("option")).toHaveCount(6);
  await companies.fill("Studio 79");
  await companies.press("Enter");
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.screenshot({ path: info.outputPath("tags.png") });
  await click("Save question");
  await page.goto(url(others[0].id));
  await expect(page.getByText("No questions in this view.")).toBeVisible();
  await page.goto(url(second.id));
  await click("Practice question");
  await page.getByLabel("Target level").selectOption("Senior");
  await page.getByLabel("Your response").fill("We revised the launch.");
  await click("Submit answer");
  await click("Edit question");
  await expect(dialog.getByRole("button", { name: "Remove Collaboration" })).toBeVisible();
  const judgment = dialog.getByRole("checkbox", { name: "Judgment" });
  const signal = dialog.getByLabel("Competency or signal");
  await expect(judgment).toBeHidden();
  await details.click();
  await judgment.check();
  await signal.fill("Evaluate tradeoffs");
  await dialog.getByLabel("Prompt").fill("What changed next?");
  await click("Save question");
  await page.reload();
  await expect(page.getByText("Practice history (1)")).toBeVisible();
  await page.goto(url(owner.id));
  await expect(page.getByText("What changed next?")).toBeVisible();
  const editShared = page.locator("article").filter({ hasText: "What changed next?" }).getByText("Edit question");
  await editShared.click();
  await details.click();
  await expect(judgment).toBeChecked();
  await expect(signal).toHaveValue("Evaluate tradeoffs");
  await judgment.uncheck();
  await signal.clear();
  await click("Save question");
  await editShared.click();
  await details.click();
  await expect(judgment).not.toBeChecked();
  await expect(signal).toHaveValue("");
  await click("Cancel");
  await page.locator("article").filter({ hasText: legacy.text }).getByText("Edit question").click();
  await dialog.getByLabel("All companies").check();
  await click("Save question");
  await page.goto("/targets");
  await click("Add target");
  await page.getByLabel("Company name").fill("Future Labs");
  await click("Save target");
  await page.getByRole("link", { name: "Questions", exact: true }).click();
  await expect(page.getByText(legacy.text)).toBeVisible();
  await click("Edit question");
  await dialog.getByLabel("Question type").selectOption("Coding");
  await expect(categories).toHaveCount(1);
  await categories.click();
  await expect(dialog.getByRole("option", { name: "Collaboration" })).toHaveCount(0);
  await categories.press("Escape");
  await click("Cancel");
  await page.goto("/agents");
  const data = JSON.parse(await download(page));
  const [original, shared] = data.companies[0].questions;
  expect(original).toMatchObject({ ...legacy, companies: "all" });
  expect(shared).toMatchObject({ companies: [owner.id, second.id], categoryIds: ["ownership", "collaboration"], criteria: [], detail: "", version: 3 });
  expect(data.companies.slice(1).flatMap((c: { questions?: unknown[] }) => c.questions ?? [])).toEqual([]);
  expect(data.companies[80].sessions[0].question.id).toBe(shared.id);
  const fresh = await browser.newPage({ baseURL: info.project.use.baseURL });
  await fresh.goto("/agents");
  await inspect(fresh, data);
  await confirmRestore(fresh);
  await expect(fresh.getByText(/Restore complete/)).toBeVisible();
  expect(JSON.parse(await download(fresh)).companies).toEqual(data.companies);
  await fresh.goto(url(second.id));
  await fresh.getByText("Practice history (1)").click();
  await expect(fresh.getByText("We revised the launch.")).toBeVisible();
  await page.goto(url(second.id));
  await page.locator("article").filter({ hasText: shared.text }).getByText("Edit question").click();
  await click("Remove Studio 79");
  await dialog.getByLabel("Question type").selectOption("System design");
  await expect(categories).toHaveCount(1);
  await categories.click();
  await expect(dialog.getByRole("option", { name: "Collaboration" })).toHaveCount(0);
  await categories.press("Escape");
  await click("Save question");
  await expect(page.getByText(shared.text)).toHaveCount(0);
  await page.goto("/agents");
  const changed = JSON.parse(await download(page));
  expect(changed.companies[0].questions[1]).not.toHaveProperty("categoryIds");
  expect(changed.companies[80].sessions).toEqual(data.companies[80].sessions);
  await page.goto(url(second.id));
  await page.getByText("Past questions (1)").click();
  await expect(page.getByText("We revised the launch.")).toBeVisible();
  await expect(page.getByText("What changed?")).toBeVisible();
  await expect(page.getByRole("button", { name: "What changed?" })).toHaveCount(0);
  await expect(page.getByText(shared.text)).toHaveCount(0);
  await fresh.close();
});

test("legacy scoped design criteria survive restore without entering new practice", async ({ page }) => {
  const question = { id: crypto.randomUUID(), version: 2, text: "Design a ledger", detail: "",
    type: "System design", companies: "all", roles: [], criteria: ["Judgment"] };
  const session = { id: crypto.randomUUID(), question, label: "Standalone", answer: "Old notes",
    revision: 1, finished: "2026-01-01" };
  const legacy = { format: "offerbound.local-backup", schemaVersion: 2, companies: [], standaloneRoles: [],
    attempts: [], drafts: [], versions: [], questions: [question], sessions: [session] };
  await page.goto("/agents");
  for (const criteria of [["unknown"], ["Judgment", "Judgment"]]) {
    const invalid = { ...question, criteria };
    await inspect(page, { ...legacy, questions: [invalid], sessions: [{ ...session, question: invalid }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  await inspect(page, legacy);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  expect(JSON.parse(await download(page))).toEqual(legacy);
  await page.goto("/practice");
  await page.getByRole("button", { name: "Practice: " + question.text, exact: true }).click();
  await page.getByRole("textbox", { name: "Core entities", exact: true }).fill("Account");
  await page.getByRole("button", { name: "Back to questions" }).click();
  await expect(page.getByRole("button", { name: "Add question" })).toBeVisible();
  await page.goto("/agents");
  const saved = JSON.parse(await download(page));
  expect(saved.questions).toEqual([question]);
  expect(saved.sessions).toHaveLength(2);
  expect(saved.sessions).toContainEqual(session);
  expect(saved.sessions.find((s: { id: string }) => s.id !== session.id).question)
    .toEqual({ ...question, criteria: undefined });
  await inspect(page, saved);
  await expect(page.getByText("Practice sessions (2)")).toBeVisible();
});

test("Question Bank restores independent drafts and completed answers without a company", async ({ page, browser }, info) => {
  await page.goto("/practice");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  for (const type of ["Behavioral", "System design"]) {
    await button("Add question").click();
    await page.getByLabel("Question type").selectOption(type);
    await page.getByPlaceholder("Write the question you want to practice").fill(type + " prompt");
    await button("Save question").click();
    await button("Practice: " + type + " prompt").click();
    if (type === "Behavioral") {
      await page.getByLabel("Target level").selectOption("Junior");
      await page.getByLabel("Your response").fill("Independent example");
      await button("Submit answer").click();
    } else {
      await page.getByRole("textbox", { name: "Core entities", exact: true }).fill("Account");
      await button("Back to questions").click();
    }
    await expect(button("Add question")).toBeVisible();
  }
  await page.goto("/agents");
  const backup = JSON.parse(await download(page));
  expect(backup.companies).toEqual([]);
  expect(backup.questions).toHaveLength(2);
  expect(backup.sessions).toHaveLength(2);
  const fresh = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await fresh.goto("/agents");
    await inspect(fresh, backup);
    await confirmRestore(fresh);
    await expect(fresh.getByText(/Restore complete/)).toBeVisible();
    expect(JSON.parse(await download(fresh))).toEqual(backup);
    await fresh.goto("/practice");
    await fresh.getByRole("button", { name: /^Details: Behavioral prompt/ }).click();
    await fresh.getByText("Practice history (1)").click();
    await expect(fresh.getByText("Independent example")).toBeVisible();
    await fresh.getByRole("button", { name: "Resume: System design prompt" }).click();
    await expect(fresh.getByRole("textbox", { name: "Core entities", exact: true })).toHaveValue("Account");
  } finally {
    await fresh.close();
  }
});

for (const fixture of ["table", "assignments"]) {
  test("approved line citations survive backup and restore for " + fixture, async ({ page, browser }) => {
    await page.goto("/experience");
    await page.locator("input[type=file]").setInputFiles("tests/fixtures/" + fixture + ".markdown");
    await page.getByText("Resume tools", { exact: true }).click();
    await page.locator(".company-head").first().click();
    await page.getByLabel(/verified the facts/).first().check();
    await page.getByText("Save as a resume", { exact: true }).click();
    await expect(page.getByText("Open resume")).toBeVisible();
    await page.goto("/agents");
    const raw = await download(page);
    const data = JSON.parse(raw);
    expect(data.drafts[0].imported).toBe(true);
    const item = data.versions[0].companies[0].roles[0].stories[0];
    expect(item).toMatchObject({ approved: true, sourceLine: expect.any(Number) });
    const fresh = await browser.newPage();
    try {
      await fresh.goto("/agents");
      item.detected = false;
      item.excerpt = "";
      await inspect(fresh, data);
      await expect(fresh.getByText(/Cannot verify approved resume evidence/)).toBeVisible();
      item.excerpt = "Unsupported citation";
      await inspect(fresh, data);
      await expect(fresh.getByText(/Cannot verify approved resume evidence/)).toBeVisible();
      await inspect(fresh, raw);
      await confirmRestore(fresh);
      await expect(fresh.getByText(/Restore complete/)).toBeVisible();
      expect(JSON.parse(await download(fresh)).versions).toEqual(JSON.parse(raw).versions);
      await fresh.goto("/experience");
      await fresh.getByText("Open and edit", { exact: true }).click();
      await fresh.locator(".company-head").first().click();
      const approval = fresh.getByLabel(/verified the facts/).first();
      await expect(approval).not.toBeChecked();
      await approval.check();
      await expect(approval).toBeChecked();
      await expect(fresh.getByText(/Update shared profile|Save role to Work Experience|Copy from Work Experience/)).toHaveCount(0);
    } finally {
      await fresh.close();
    }
  });
}

test("edited manual placements retain text without role authorization across restores", async ({ page, browser }) => {
  await page.goto("/experience");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/rich.markdown");
  await page.locator(".needs-review summary").click();
  await expect(page.locator("blockquote")).toHaveText("Northern Lights");
  await page.getByLabel("Move to role").selectOption({ index: 2 });
  await page.getByRole("button", { name: "Add as story" }).click();
  await expect(page.locator(".needs-review")).toHaveCount(0);
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").first().click();
  await page.getByText("Edit story", { exact: true }).last().click();
  await expect(page.getByRole("textbox", { name: "Source excerpt", exact: true })).toHaveValue("Northern Lights");
  await page.getByRole("textbox", { name: "Source excerpt", exact: true }).fill("- Built the index.");
  for (const name of ["Contribution", "Resume wording"])
    await page.getByRole("textbox", { name, exact: true }).fill("Built the index.");
  await page.getByText("Done editing", { exact: true }).click();
  await expect(page.getByLabel(/verified the facts/).last()).toBeDisabled();
  await page.getByText("Save as a resume", { exact: true }).click();
  await expect(page.getByText("Open resume")).toBeVisible();
  await page.goto("/agents");
  let raw = await download(page);
  for (let i = 0; i < 2; i++) {
    const data = JSON.parse(raw);
    expect(data.versions).toHaveLength(1);
    for (const record of [...data.drafts, ...data.versions]) {
      const story = record.companies[0].roles[1].stories[2];
      expect(story).toMatchObject({ excerpt: "- Built the index.", approved: false });
      expect(story).not.toHaveProperty("sourceLine");
    }
    const fresh = await browser.newPage();
    try {
      await fresh.goto("/agents");
      await inspect(fresh, raw);
      await confirmRestore(fresh);
      await expect(fresh.getByText(/Restore complete/)).toBeVisible();
      await fresh.goto("/experience");
      await fresh.getByText("Open and edit").click();
      await fresh.locator(".company-head").first().click();
      await expect(fresh.getByLabel(/verified the facts/).last()).toBeDisabled();
      await fresh.getByText("Edit story", { exact: true }).last().click();
      await expect(fresh.getByRole("textbox", { name: "Source excerpt", exact: true })).toHaveValue("- Built the index.");
      await fresh.goto("/agents");
      raw = await download(fresh);
    } finally {
      await fresh.close();
    }
  }
});

test("edited line excerpts stay unverified after restore", async ({ page, browser }) => {
  await page.goto("/experience");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/table.markdown");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").first().click();
  await page.getByText("Edit story", { exact: true }).first().click();
  for (const name of ["Contribution", "Source excerpt", "Resume wording"])
    await page.getByRole("textbox", { name, exact: true }).first().fill("Invented evidence.");
  await page.getByText("Done editing", { exact: true }).first().click();
  await expect(page.getByLabel(/verified the facts/).first()).toBeDisabled();
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await page.goto("/agents");
  const raw = await download(page);
  const fresh = await browser.newPage();
  try {
    await fresh.goto("/agents");
    await inspect(fresh, raw);
    await confirmRestore(fresh);
    await expect(fresh.getByText(/Restore complete/)).toBeVisible();
    await fresh.goto("/experience");
    await fresh.locator(".company-head").first().click();
    await expect(fresh.getByLabel(/verified the facts/).first()).toBeDisabled();
    await expect(fresh.getByText("Invented evidence.").first()).toBeVisible();
    await fresh.getByText("Edit story", { exact: true }).first().click();
    await fresh.getByRole("textbox", { name: /Source excerpt/ }).clear();
    await expect(fresh.getByLabel(/verified the facts/).first()).toBeDisabled();
    await expect(fresh.getByText("Saved in this browser", { exact: true })).toBeVisible();
    await fresh.goto("/agents");
    const exported = JSON.parse(await download(fresh));
    const story = exported.drafts[0].companies[0].roles[0].stories[0];
    expect(story).not.toHaveProperty("sourceLine");
    expect(story).toMatchObject({ excerpt: "", approved: false, contribution: "Invented evidence." });
    story.approved = true;
    await inspect(fresh, exported);
    await expect(fresh.getByText(/Cannot verify approved resume evidence/)).toBeVisible();
  } finally {
    await fresh.close();
  }
});

test("restored imports can edit and clear role details without changing prior versions", async ({ page, browser }) => {
  await page.goto("/experience");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/rich.markdown");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume")).toBeVisible();
  await page.goto("/agents");
  const backup = JSON.parse(await download(page));
  const fresh = await browser.newPage();
  await fresh.goto("/agents");
  await inspect(fresh, backup);
  await confirmRestore(fresh);
  await expect(fresh.getByText(/Restore complete/)).toBeVisible();
  await fresh.goto("/experience");
  await fresh.getByText("Open and edit").click();
  await expect(fresh.getByText("Restored import", { exact: true })).toBeVisible();
  await fresh.locator(".company-head").first().click();
  await expect(fresh.getByText(/Copy from Work Experience|Save role to Work Experience|Use current shared profile|Update shared profile/)).toHaveCount(0);
  await fresh.getByText("Edit role", { exact: true }).first().click();
  const summary = fresh.getByRole("textbox", { name: "Role summary", exact: true });
  const skills = fresh.getByRole("textbox", { name: "Role skills", exact: true });
  await expect(summary).toHaveValue("Owned the release platform.");
  await expect(skills).toHaveValue("Rust\nSQL");
  await summary.fill("Managed releases.");
  await skills.fill("Go\nSQL");
  await fresh.getByText("Done editing", { exact: true }).click();
  await fresh.getByText("Save version", { exact: true }).click();
  await expect(fresh.getByText(/Version 2 saved/)).toBeVisible();
  await fresh.getByText("Open and edit").click();
  await fresh.locator(".company-head").first().click();
  for (const label of ["Role summary", "Role skills"]) {
    await fresh.getByRole("button", { name: new RegExp("^" + label) }).first().click();
    await fresh.getByRole("textbox", { name: label, exact: true }).clear();
    await fresh.getByText("Done", { exact: true }).click();
  }
  await fresh.getByText("Save version", { exact: true }).click();
  await expect(fresh.getByText(/Version 3 saved/)).toBeVisible();
  await fresh.getByText("Open and edit").click();
  await fresh.getByRole("button", { name: /^Version 2 ·/ }).click();
  await expect(fresh.locator(".snapshot")).toContainText("Managed releases.");
  await expect(fresh.locator(".snapshot")).toContainText("Go, SQL");
  await fresh.getByRole("button", { name: /^Version 3 ·/ }).click();
  const cleared = fresh.getByRole("article", { name: "Version 3" });
  await expect(cleared).toContainText("Built release tools.");
  await expect(cleared).not.toContainText(/Managed releases|Go, SQL/);
  await fresh.goto("/agents");
  const saved = JSON.parse(await download(fresh));
  expect(saved.versions).toContainEqual(backup.versions[0]);
  const roles = saved.drafts[0].versions.map((id: string) =>
    saved.versions.find((v: {versionId: string}) => v.versionId === id).companies[0].roles[0]);
  expect(roles[1]).toMatchObject({ summary: "Managed releases.", skills: ["Go", "SQL"] });
  expect(roles[2]).toMatchObject({ summary: "", skills: [] });
  await fresh.close();
});

test("clearing an edited table citation cannot authorize a new claim", async ({ page }) => {
  await page.goto("/experience");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/table.markdown");
  await page.getByRole("button", { name: "Edit Story 1, Built search." }).click();
  await page.getByLabel("Story 1", { exact: true }).fill("Invented evidence.");
  await page.getByLabel("Story 1", { exact: true }).press("Enter");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").first().click();
  await page.getByText("Edit story", { exact: true }).first().click();
  await page.getByRole("textbox", { name: /Source excerpt/ }).clear();
  await expect(page.getByLabel(/verified the facts/).first()).toBeDisabled();
  await page.getByLabel(/verified the facts/).nth(1).check();
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await page.goto("/agents");
  const saved = JSON.parse(await download(page));
  expect(saved.drafts[0].companies[0].roles[0].stories.slice(0, 2)).toMatchObject([
    { approved: false, excerpt: "" }, { approved: true, contribution: "Tuned queries." },
  ]);
});

test("target metadata survives restore and participates in conflict checks", async ({ page }) => {
  const data = legacyBackup();
  const target = {
    priority: "High", archived: true, pursuit: "Rejected",
    cooldown: { scope: "Platform", reapply: "2028-02-03", source: "Recruiter" },
  };
  Object.assign(data.companies[0], target);
  await page.goto("/agents");
  await inspect(page, { ...data, schemaVersion: 2 });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.reload();
  const saved = JSON.parse(await download(page));
  expect(saved.companies[0]).toMatchObject(target);
  saved.companies[0].archived = false;
  await inspect(page, saved);
  await expect(page.getByText("Companies (1)").locator("..")).toContainText("1 conflict");
  await expect(page.getByRole("button", { name: "Restore backup" })).toHaveCount(0);
});

for (const standalone of [false, true]) test("restore distinguishes unassigned and inferred draft levels for " +
  (standalone ? "standalone practice" : "a role and round"), async ({ page }) => {
  const id = () => crypto.randomUUID();
  const round = { id: id(), name: "Leadership", type: "Behavioral" };
  const role = { id: id(), title: "Engineer", level: "Senior", location: "",
    stages: [{ id: id(), name: "Onsite", order: "Parallel", interviews: [round] }] };
  const company = { id: id(), name: "Cedar", roles: [role] };
  const question = { id: id(), type: "Behavioral", text: "Describe a decision.", detail: "", roles: [],
    companies: "all" };
  const draft = { id: id(), question, answer: "Original", revision: 1, label: "Practice",
    ...(!standalone && { role: role.id, round: round.id }) };
  const incoming = { ...draft, id: id(), answer: "Incoming" };
  function backup(session: typeof draft & { practiceLevel?: string; needsLevel?: boolean }) {
    const records = { questions: [question], sessions: [session] };
    return { format: "offerbound.local-backup", schemaVersion: 2, attempts: [], drafts: [], versions: [],
      ...(standalone ? { companies: [], standaloneRoles: [role], ...records }
        : { companies: [{ ...company, ...records }], standaloneRoles: [] }) };
  }
  await page.goto("/agents");
  await inspect(page, backup({ ...draft, practiceLevel: "Senior" }));
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await inspect(page, backup(incoming));
  await expect(page.getByText(/Review local practice drafts/)).toBeVisible();
  await expect(page.getByLabel("I confirm the changes")).toHaveCount(0);
  await inspect(page, backup({ ...incoming, needsLevel: true }));
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  const saved = JSON.parse(await download(page));
  expect((standalone ? saved : saved.companies[0]).sessions).toMatchObject([
    { answer: "Original", practiceLevel: "Senior" }, { answer: "Incoming", needsLevel: true },
  ]);
});

test("interview prep requires v2 for company and standalone roles", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const role = (title: string) => ({
    id: id(), title, level: "", location: "",
    stages: [{ id: id(), name: "Panel", order: "Single",
      interviews: [{ id: id(), name: "Call", type: "Behavioral", prep: "Review " + title }] }],
  });
  const company = { id: id(), name: "Cedar", roles: [role("Engineer")] };
  const standaloneRoles = [role("Designer")];
  const backup = { format: "offerbound.local-backup", schemaVersion: 1, attempts: [], drafts: [], versions: [] };
  await page.goto("/agents");
  for (const records of [{ companies: [company], standaloneRoles: [] }, { companies: [], standaloneRoles }]) {
    await inspect(page, { ...backup, ...records });
    await expect(page.getByText(/Invalid or unknown records/)).toBeVisible();
  }
  const current = { ...backup, schemaVersion: 2, companies: [company], standaloneRoles };
  await inspect(page, current);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  expect(JSON.parse(await download(page))).toEqual(current);
});

test("practice targets, guided fields and weights require v2 and round-trip there", async ({ page }) => {
  const question = { id: crypto.randomUUID(), text: "Describe a decision.", type: "Behavioral", detail: "", roles: [] };
  const session = { id: crypto.randomUUID(), question, answer: "I checked.", label: "Practice", revision: 1 };
  const company = { id: crypto.randomUUID(), name: "Cedar", roles: [] };
  const backup = { format: "offerbound.local-backup", schemaVersion: 1, standaloneRoles: [], attempts: [], drafts: [], versions: [] };
  const weights = { Senior: { Judgment: 2 } };
  const fields = { practiceLevel: "Senior", practiceRole: "Engineer", parts: ["", session.answer, ""] };
  await page.goto("/agents");
  for (const [name, value] of Object.entries(fields)) {
    await inspect(page, { ...backup, companies: [{ ...company, questions: [question], sessions: [{ ...session, [name]: value }] }] });
    await expect(page.getByText(/Invalid or unknown records/)).toBeVisible();
  }
  const weighted = { ...question, weights };
  for (const embedded of [false, true]) {
    await inspect(page, { ...backup, companies: [{ ...company, questions: [embedded ? question : weighted],
      sessions: [{ ...session, question: embedded ? weighted : question }] }] });
    await expect(page.getByText(/Invalid or unknown records/)).toBeVisible();
  }
  const current = { ...backup, schemaVersion: 2, companies: [{ ...company, questions: [weighted],
    sessions: [{ ...session, ...fields, question: weighted }] }] };
  await inspect(page, current);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  expect(JSON.parse(await download(page))).toEqual(current);
});

for (const independent of [false, true]) for (const inferred of [false, true])
test("restore pins sibling drafts before role additions in " + (independent ? "independent" : "company") +
  " practice with " + (inferred ? "an inferred level" : "no level"), async ({ page }) => {
  const id = () => crypto.randomUUID();
  const question = { id: id(), text: "Describe a decision.", type: "Behavioral", detail: "", roles: [], companies: "all" };
  const legacy = { id: id(), question, answer: "Original", label: "Practice", revision: 1 };
  const submission = { ...legacy, id: id(), answer: "Submitted", finished: "2026-01-01" };
  const staff = { ...legacy, id: id(), answer: "Staff answer", practiceLevel: "Staff" };
  const company = { id: id(), name: "Cedar" };
  const senior = { id: id(), title: "Engineer", level: "Senior", location: "" };
  const roles = inferred ? [senior] : [];
  async function restore(sessions: typeof legacy[], targets = roles) {
    const records = { questions: [question], sessions };
    await inspect(page, { format: "offerbound.local-backup", schemaVersion: 2, attempts: [], drafts: [], versions: [],
      ...(independent ? { companies: [], standaloneRoles: targets, ...records }
        : { companies: [{ ...company, roles: targets, ...records }], standaloneRoles: [] }) });
    await confirmRestore(page);
    await expect(page.getByText(/Restore complete/)).toBeVisible();
  }
  await page.goto("/agents");
  const architect = { ...senior, id: id(), title: "Architect", level: "Staff" };
  const staffRoles = inferred ? roles : [architect];
  await restore([independent ? staff : legacy, submission], independent ? staffRoles : roles);
  await restore([independent ? legacy : staff], independent ? roles : staffRoles);
  const saved = JSON.parse(await download(page));
  expect((independent ? saved : saved.companies[0]).sessions).toEqual(expect.arrayContaining([
    submission, staff, inferred ? { ...legacy, practiceLevel: "Senior", practiceRole: "Engineer" } : { ...legacy, needsLevel: true },
  ]));
  if (inferred) await restore([], [architect]);
  await page.goto(independent ? "/practice" : "/targets?company=" + company.id + "&view=Questions");
  await page.getByRole("button", { name: (independent ? "Resume: " : "") + question.text, exact: true }).click();
  const picker = page.getByLabel("Target level");
  await expect(picker).toBeEnabled();
  await picker.selectOption("Staff");
  await expect(page.getByLabel("Situation")).toHaveValue("Staff answer");
  await picker.selectOption(inferred ? "Senior" : "");
  await expect(page.getByLabel("Situation")).toHaveValue("Original");
});

for (const independent of [false, true]) for (const legacyFirst of [false, true])
test("simultaneous role and draft restore preserves " + (independent ? "independent" : "company") +
  " targets with the legacy draft " + (legacyFirst ? "local" : "incoming"), async ({ page }) => {
  const id = () => crypto.randomUUID();
  const company = { id: id(), name: "Cedar" };
  const senior = { id: id(), title: "Engineer", level: "Senior", location: "" };
  const staff = { id: id(), title: "Architect", level: "Staff", location: "" };
  const question = { id: id(), text: "Describe a decision.", type: "Behavioral", detail: "", roles: [], companies: "all" };
  const other = { ...question, id: id(), text: "What changed?" };
  const legacy = { id: id(), question, answer: "Senior answer", label: "Practice", revision: 1 };
  const second = { ...legacy, id: id(), question: other, answer: "Another Senior answer" };
  const explicit = { ...legacy, id: id(), practiceLevel: "Staff", answer: "Staff answer" };
  const junior = { ...explicit, id: id(), question: other, practiceLevel: "Junior", answer: "Junior answer" };
  function backup(role: typeof senior, sessions: typeof legacy[]) {
    const records = { questions: [question, other], sessions };
    return { format: "offerbound.local-backup", schemaVersion: 2, attempts: [], drafts: [], versions: [],
      ...(independent ? { companies: [], standaloneRoles: [role], ...records }
        : { companies: [{ ...company, roles: [role], ...records }], standaloneRoles: [] }) };
  }
  const original = backup(senior, [legacy, second]);
  const additions = backup(staff, [explicit, junior]);
  await page.goto("/agents");
  for (const input of legacyFirst ? [original, additions] : [additions, original]) {
    await inspect(page, input);
    await confirmRestore(page);
    await expect(page.getByText(/Restore complete/)).toBeVisible();
  }
  const saved = JSON.parse(await download(page));
  expect((independent ? saved : saved.companies[0]).sessions).toEqual(expect.arrayContaining([
    { ...legacy, practiceLevel: "Senior", practiceRole: "Engineer" },
    { ...second, practiceLevel: "Senior", practiceRole: "Engineer" }, explicit, junior,
  ]));
  for (const input of [original, additions]) {
    await inspect(page, input);
    await expect(page.getByText("No changes selected.")).toBeVisible();
  }
  await inspect(page, backup(senior, [{ ...legacy, id: id() }]));
  await expect(page.getByText(/Review local practice drafts/)).toBeVisible();
  await inspect(page, backup(senior, [{ ...legacy, answer: "Changed answer" }]));
  await expect(page.getByText(/Resolve conflicts before restoring/)).toBeVisible();
  expect(JSON.parse(await download(page))).toEqual(saved);
});

test("submitted practice targets agree with saved identities and session scope", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const role = { id: id(), title: "Renamed Engineer", level: "Staff", location: "" };
  const company = { id: id(), name: "Renamed Harbor", roles: [role] };
  const question = { id: id(), text: "Describe a decision.", type: "Behavioral", detail: "", roles: [], companies: "all" };
  const designQuestion = { ...question, id: id(), text: "Design a queue.", type: "System design" };
  const target = { company: "Harbor", role: "Engineer", label: "Role: Engineer · Level: Senior" };
  const noRole = { label: "No role · General baseline" };
  const behavioral = { id: id(), question, answer: "I made a decision.", revision: 1, label: "Standalone",
    practiceLevel: "Senior", submittedTarget: noRole, finished: "2026-01-01", evaluated: false };
  const design = { ...behavioral, id: id(), question: designQuestion, role: role.id, answer: "Queue retries.",
    submittedTarget: target, design: { target: "Harbor · Engineer · Role level: Senior · Standalone", reports: [],
      answer: { fields: { "Design notes": "Queue retries." }, scene: "", diagramRevision: 0, level: "Senior" } } };
  const backup = { format: "offerbound.local-backup", schemaVersion: 2, attempts: [], drafts: [], versions: [],
    standaloneRoles: [], questions: [question], sessions: [behavioral],
    companies: [{ ...company, questions: [designQuestion], sessions: [design] }] };
  await page.goto("/agents");
  for (const submittedTarget of [
    { ...target, company: "Cedar" }, { ...target, company: undefined }, { ...target, role: "Other" },
    { ...target, label: "Role: Engineer · Level: Staff" }, { ...target, label: noRole.label },
  ]) {
    await inspect(page, { ...backup, companies: [{ ...backup.companies[0], sessions: [{ ...design, submittedTarget }] }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  for (const patch of [
    { submittedTarget: { label: target.label } }, { submittedTarget: { ...noRole, role: "Engineer" } },
    { submittedTarget: { ...noRole, company: "Harbor" } }, { finished: undefined, evaluated: undefined },
  ]) {
    await inspect(page, { ...backup, sessions: [{ ...behavioral, ...patch }] });
    await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
  }
  await inspect(page, backup);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  expect(JSON.parse(await download(page))).toEqual(backup);
});

test("v2 weights must match the rubric of each question and earlier snapshot", async ({ page }) => {
  const question = { id: crypto.randomUUID(), text: "Describe a decision.", type: "Behavioral",
    detail: "", roles: [], companies: "all" };
  const weights = { Senior: { Judgment: 2 } };
  const tagged = { ...question, categoryIds: ["judgment"], weights };
  const design = { ...question, type: "System design" };
  const backup = { format: "offerbound.local-backup", schemaVersion: 2, companies: [],
    standaloneRoles: [], attempts: [], drafts: [], versions: [] };
  await page.goto("/agents");
  for (const invalid of [
    { ...question, type: "Coding", weights },
    tagged,
    { ...question, criteria: ["Collaboration"], weights },
    { ...design, weights: { Staff: { Architecture: 2 } } },
  ]) {
    await inspect(page, { ...backup, questions: [invalid] });
    await expect(page.getByText(/Invalid or unknown records/)).toBeVisible();
  }
  const current = { ...backup, questions: [{ ...question, version: 2, weights },
    { ...design, id: crypto.randomUUID(), weights: { Staff: { "Architecture / data flow": 2 } } }] };
  const draft = { id: crypto.randomUUID(), answer: "I checked.", label: "Practice", revision: 1 };
  await inspect(page, { ...current, sessions: [{ ...draft, question: tagged }] });
  await expect(page.getByText(/Invalid or unknown records/)).toBeVisible();
  const valid = { ...tagged, weights: { Senior: { "Judgment & trade-offs": 2 } } };
  await inspect(page, { ...current, sessions: [{ ...draft, question: valid }] });
  await expect(page.getByText("Restore preview", { exact: true })).toBeVisible();
});

test("restored standalone design drafts with an older label remain exportable after submission", async ({ page }) => {
  const question = { id: crypto.randomUUID(), text: "Design a ledger", detail: "",
    type: "System design", companies: "all", roles: [] };
  const draft = { id: crypto.randomUUID(), question, label: "Practice", answer: "Queue ledger updates", revision: 1 };
  await page.goto("/agents");
  await inspect(page, { format: "offerbound.local-backup", schemaVersion: 2, companies: [], standaloneRoles: [],
    attempts: [], drafts: [], versions: [], questions: [question], sessions: [draft] });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goto("/practice");
  await page.getByRole("button", { name: "Resume: " + question.text, exact: true }).click();
  await expect(page.getByLabel("Design notes")).toHaveValue(draft.answer);
  await page.getByLabel("Target level").selectOption("Senior");
  await page.getByRole("button", { name: "Submit answer" }).click();
  await expect(page.getByRole("button", { name: "Add question" })).toBeVisible();
  await page.goto("/agents");
  const saved = JSON.parse(await download(page));
  expect(saved.sessions).toMatchObject([{ id: draft.id, label: "Standalone", answer: draft.answer,
    design: { target: "Independent practice · No role · Standalone" } }]);
  await inspect(page, saved);
  await expect(page.getByText("No changes selected.")).toBeVisible();
});

test("an unrecognized independent target can be reopened without guessing its identity", async ({ page }) => {
  const question = { id: crypto.randomUUID(), text: "Design a ledger", detail: "",
    type: "System design", companies: "all", roles: [] };
  const entry = { id: crypto.randomUUID(), question, label: "Standalone", answer: "Queue updates", revision: 1,
    finished: "2026-01-01", evaluated: false, design: { target: "Practice · No role · Standalone", reports: [],
      answer: { fields: { "Design notes": "Queue updates" }, level: "General", scene: "", diagramRevision: 0 } } };
  await page.goto("/agents");
  await inspect(page, { format: "offerbound.local-backup", schemaVersion: 2, companies: [], standaloneRoles: [],
    attempts: [], drafts: [], versions: [], questions: [question], sessions: [entry] });
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goto("/practice");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("Practice: " + question.text);
  await click("History (1)");
  await click("View answer");
  await expect(page.getByText(/company and role are ambiguous/)).toBeVisible();
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  await click("Restart from this version");
  await expect(page.getByLabel("Design notes")).toHaveValue(entry.answer);
  await page.goto("/agents");
  expect(JSON.parse(await download(page)).sessions).toContainEqual(entry);
});

test("restore keeps skipped and repeated appointments editable without recommending them", async ({ page }) => {
  const data = legacyBackup();
  const company = data.companies[0];
  const app = company.applications[0];
  const schedule = [
    { id: crypto.randomUUID(), name: "Spring", date: "2027-03-14", time: "02:30", timeZone: "America/New_York" },
    { id: crypto.randomUUID(), name: "Autumn", date: "2027-11-07", time: "01:30", timeZone: "America/New_York" },
    { id: crypto.randomUUID(), name: "Travel", date: "2027-11-09", time: "11:00", timeZone: "America/Future_City" },
  ];
  Object.assign(app, { schedule });
  await page.clock.setFixedTime(new Date("2027-03-01T11:00:00Z"));
  await page.goto("/agents");
  await inspect(page, data);
  await confirmRestore(page);
  await expect(page.getByText(/Restore complete/)).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("You’re caught up")).toBeVisible();
  await expect(page.getByText("Open interview")).toHaveCount(0);
  await page.goto("/targets?company=" + company.id + "&role=" + app.role + "&view=Applications");
  await expect(page.getByText(/Check time zone/)).toHaveCount(3);
  await page.getByText("Reschedule").first().click();
  await page.getByLabel("Local time").fill("02:45");
  await page.getByText("Save interview").click();
  await expect(page.getByText(/skipped or repeated/)).toBeVisible();
  await page.getByLabel("Local time").fill("02:30");
  await page.getByLabel("Time zone").selectOption("UTC");
  await page.getByText("Save interview").click();
  await expect(page.getByText(/02:30 · UTC · Spring/)).toBeVisible();
});
