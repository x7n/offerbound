import { restorePractice } from "./practiceBackup";
import { readFile } from "node:fs/promises";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { type DesignTask, evidence, validateDesign } from "../design";
import { namedProfiles, changeDefault, recoverModel } from "./profiles";
const key = "offerbound.plan.v2";
async function seed(page: Page, withSignal = false) {
  const id = () => crypto.randomUUID();
  const round = { id: id(), type: "System design", name: "Reliability" };
  const role = {
    id: id(),
    level: "Senior",
    title: "Platform Engineer",
    location: "",
    stages: [
      { id: id(), order: "Single", name: "Onsite", interviews: [round] },
    ],
  };
  const question = {
    id: id(),
    type: round.type,
    text: "Design stable retries",
    detail: "Bound outage traffic",
    roles: [],
    version: 3,
    focus: [
      {
        topic: "Availability",
        check: "Bound retry load",
        priority: "Required",
        Junior: "",
        Senior: "Use backoff",
        Staff: "",
      },
      {
        topic: "Caching",
        check: "excluded secret",
        priority: "Out of scope",
        Junior: "",
        Senior: "",
        Staff: "",
      },
    ],
  };
  const company = {
    id: id(),
    name: "Harbor",
    roles: [role],
    questions: [question],
    runbookVersion: 2,
    signals: withSignal
      ? [
          {
            id: id(),
            name: "Reliability",
            source: "Handbook",
            notes: "Own recovery",
            example: "Replay",
          },
        ]
      : [],
  };
  const plan = {
    companies: [company, { id: id(), name: "unrelated secret", roles: [] }],
    selected: company.id,
    selectedRole: role.id,
    attempts: [],
    connections: ["codex"],
    tests: [
      {
        id: id(),
        date: new Date().toISOString(),
        provider: "codex",
        engine: "gpt-6.2-sol",
        outcome: "Completed",
        usage: {},
      },
    ],
  };
  await page.goto("/targets");
  await page.evaluate(
    ([k, v]) => localStorage.setItem(k, v),
    [key, JSON.stringify(plan)],
  );
  await namedProfiles(page);
  const url = "/targets?company=" + company.id + "&role=" + role.id;
  await page.goto(url + "&view=Questions");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const state = () =>
    page.evaluate(
      (k) => JSON.parse(localStorage.getItem(k)!).companies[0],
      key,
    );
  return { click, state, url, round, role };
}
const preferences = "offerbound.preferences.v1";
const canvasOf = (page: Page) =>
  page.locator(".drawing canvas.excalidraw__canvas.interactive");
const contrast = (control: Locator) =>
  control.evaluate((element) => {
    function luminance(rgb: string) {
      const [r, g, b] = rgb.match(/\d+/g)!.map((channel) => {
        const value = Number(channel) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const { color, backgroundColor } = getComputedStyle(element);
    const [darker, lighter] = [luminance(color), luminance(backgroundColor)].sort((a, b) => a - b);
    return (lighter + 0.05) / (darker + 0.05);
  });
async function expectEditor(page: Page, theme: "light" | "dark") {
  await expect(canvasOf(page)).toBeVisible();
  const dark = theme === "dark";
  await expect.poll(() => page.locator(".drawing .App-toolbar").first().evaluate((element) => {
    const [r, g, b] = getComputedStyle(element).backgroundColor.match(/[\d.]+/g)!.map(Number);
    return (r + g + b) / 765 < 0.5;
  }), { message: `${theme} toolbar` }).toBe(dark);
  // Excalidraw keeps scene colors and inverts its painted canvas in Dark.
  await expect(page.locator(".drawing canvas.excalidraw__canvas.static"))
    .toHaveCSS("filter", dark ? /invert/ : "none");
  await expect(page.locator("html")).toHaveCSS("color-scheme", theme);
}
async function drawRectangle(page: Page) {
  const canvas = canvasOf(page);
  await canvas.scrollIntoViewIfNeeded();
  await canvas.click();
  // Excalidraw refreshes its page offset 100ms after scrolling stops.
  await page.waitForTimeout(200);
  await page.keyboard.press("r");
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.35, box.y + 180);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.68, box.y + 260, { steps: 5 });
  await page.mouse.up();
}
for (const [app, system] of [["light", "dark"], ["dark", "light"]] as const)
  test(`SD-2: the editor is ${app} in Offerbound ${app} on a ${system} device`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: system });
    const { click, state } = await seed(page);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v),
      [preferences, JSON.stringify({ appearance: app })]);
    await page.reload();
    await click("Practice question");
    await expectEditor(page, app);
    await drawRectangle(page);
    const answer = async () => (await state()).sessions[0].design.answer;
    await expect.poll(async () => (await answer()).scene).toContain("rectangle");
    const heading = page.locator(".drawing .panelColumn h3").first();
    if (info.project.name === "desktop") await expect(heading).toHaveCSS("font-size", "12px");
    else await expect(heading).toHaveCount(0);
    await page.locator(".drawing").screenshot({ path: info.outputPath(`${app}.png`) });
    const saved = await answer();
    await page.reload();
    await expectEditor(page, app);
    expect(await answer()).toEqual(saved);
  });
test("SD-2: the editor falls back to light for new and reopened diagrams", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { click, state } = await seed(page);
  await click("Practice question");
  await expectEditor(page, "light");
  await drawRectangle(page);
  await expect.poll(async () => (await state()).sessions[0].design.answer.scene).toContain("rectangle");
  for (const stored of [null, "{", JSON.stringify({ appearance: "sepia" })]) {
    await page.evaluate(([k, v]) =>
      v === null ? localStorage.removeItem(k!) : localStorage.setItem(k!, v), [preferences, stored]);
    await page.reload();
    await expectEditor(page, "light");
  }
});
test("SD-2: changing appearance keeps the drawing, undo history and autosave", async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const { click, state } = await seed(page);
  await click("Practice question");
  await expectEditor(page, "light");
  await drawRectangle(page);
  const session = async () => (await state()).sessions[0];
  const elements = async () =>
    JSON.parse((await session())?.design.answer.scene || '{"elements":[]}').elements;
  await expect.poll(async () => (await elements()).length).toBe(1);
  const saved = await session();
  const x = (await elements())[0].x;
  // Another tab changes the preference while this editor stays open.
  const settings = await context.newPage();
  await settings.goto("/agents");
  const appearance = settings.getByLabel("Appearance");
  await appearance.selectOption("dark");
  await expectEditor(page, "dark");
  await appearance.selectOption("system");
  await expectEditor(page, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expectEditor(page, "light");
  await appearance.selectOption("dark");
  await expectEditor(page, "dark");
  await settings.close();
  expect(await session()).toEqual(saved);
  // A Settings visit keeps this editor mounted but hidden.
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Appearance").selectOption("light");
  await page.goBack();
  await expectEditor(page, "light");
  expect(await session()).toEqual(saved);
  // Later edits save, and undo still reaches the drawing made before the change.
  await canvasOf(page).click({ position: { x: 8, y: 200 } });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await elements())[0]?.x).toBeGreaterThan(x);
  await expect.poll(async () => {
    await page.keyboard.press("ControlOrMeta+z");
    return (await elements()).length;
  }).toBe(0);
});
test("SD: diagram evidence distinguishes arrow direction and frame membership", () => {
  const project = (reverse: boolean) =>
    evidence(
      {
        fields: {},
        diagramRevision: 1,
        level: "General",
        scene: JSON.stringify({
          elements: [
            {
              type: "frame",
              id: "region",
              name: "West",
              backgroundColor: "#ffffff",
              fillStyle: "solid",
            },
            {
              type: "arrow",
              strokeStyle: "dashed",
              strokeColor: "#000000",
              frameId: "region",
              startBinding: { elementId: "API" },
              endBinding: { elementId: "Queue" },
              startArrowhead: reverse ? "arrow" : null,
              endArrowhead: reverse ? null : "arrow",
            },
          ],
        }),
      },
      "Architecture",
    ).map((row) => JSON.parse(row.value));
  const [frame, forward] = project(false);
  expect(frame).toMatchObject({
    id: "region",
    name: "West",
    backgroundColor: "#ffffff",
    fillStyle: "solid",
  });
  expect(forward).toMatchObject({
    frameId: "region",
    strokeStyle: "dashed",
    strokeColor: "#000000",
    startArrowhead: null,
    endArrowhead: "arrow",
  });
  expect(project(true)[1]).toMatchObject({
    startArrowhead: "arrow",
    endArrowhead: null,
  });
});
test("SD: only rendered strokes and fills count as diagram evidence", () => {
  const path = [[0, 0], [60, 0], [60, 60]];
  const elements = [
    { type: "text", strokeColor: "#abc0" },
    { type: "arrow", strokeColor: "#11223300" },
    { type: "ellipse", backgroundColor: "#fff0" },
    { type: "diamond", backgroundColor: "#11223300" },
    { type: "line", points: path },
    { type: "freedraw", points: path },
    { type: "line", points: [...path, [0, 0]] },
    { type: "freedraw", points: [...path, [0, 0]] },
    { type: "rectangle" },
    { type: "ellipse", strokeColor: "#123", backgroundColor: "transparent" },
    { type: "frame", id: "west", name: "West", backgroundColor: "transparent" },
    { type: "image", backgroundColor: "transparent" },
    { type: "text", strokeColor: "#123", text: "Visible", frameId: "west" },
    { type: "text", strokeColor: "#123", text: "Hidden", frameId: "inner" },
    { type: "magicframe", id: "inner", frameId: "outer" },
    { type: "frame", id: "outer", opacity: 0 },
    { type: "frame", id: "a", frameId: "b" },
    { type: "frame", id: "b", frameId: "a" },
  ].map((element, id) => ({
    id, strokeColor: "transparent", backgroundColor: "#fff", ...element,
  }));
  const rows = evidence({
    fields: {}, level: "General", diagramRevision: 1,
    scene: JSON.stringify({ elements }),
  }, "Architecture");
  expect(rows.map((row) => JSON.parse(row.value).id)).toEqual([
    6, 7, 8, 9, "west", 11, 12,
  ]);
});
test("SD: invisible shapes survive reopening without qualifying for finish", async ({
  page,
}) => {
  const { click, state } = await seed(page);
  await click("Practice question");
  const notes = page.getByLabel("Design notes");
  await notes.fill("Temporary notes");
  await page.evaluate((key) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const answer = plan.companies[0].sessions[0].design.answer;
    answer.scene = JSON.stringify({
      elements: [
        {
          type: "rectangle",
          id: "hidden",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          opacity: 0,
          version: 1,
          versionNonce: 122,
        },
        {
          type: "rectangle",
          id: "transparent",
          x: 120,
          y: 0,
          width: 100,
          height: 100,
          opacity: 100,
          strokeColor: "transparent",
          backgroundColor: "transparent",
          version: 1,
          versionNonce: 123,
        },
        {
          type: "rectangle",
          id: "child",
          frameId: "boundary",
          x: 260,
          y: 20,
          width: 60,
          height: 60,
          strokeColor: "#123456",
          opacity: 100,
          version: 1,
          versionNonce: 124,
        },
        {
          type: "frame",
          id: "boundary",
          x: 240,
          y: 0,
          width: 100,
          height: 100,
          opacity: 0,
          version: 1,
          versionNonce: 125,
        },
      ],
    });
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  await expect(page.getByLabel("Design notes")).toBeEditable();
  await notes.fill("");
  const draft = (await state()).sessions[0];
  expect(draft.answer).toBe("");
  expect(JSON.parse(draft.design.answer.scene).elements).toMatchObject([
    { opacity: 0 },
    { opacity: 100, strokeColor: "transparent", backgroundColor: "transparent" },
    { id: "child", frameId: "boundary", opacity: 100 },
    { id: "boundary", opacity: 0 },
  ]);
  await page.reload();
  await expect(page.getByLabel("Design notes")).toBeEditable();
  for (const name of ["Check architecture", "Evaluate full design", "Submit answer"])
    await expect(page.getByRole("button", { name })).toBeDisabled();
  await notes.fill("Queue");
  await expect(page.getByRole("button", { name: "Submit answer" })).toBeEnabled();
});
test("SD-1/2, PH-1/2: draw and restore, then finish only the chosen scope", async ({
  page,
}, info) => {
  const { click, state, url, round } = await seed(page);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Delayed queue");
  const canvas = canvasOf(page);
  await expect(canvas).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  if (info.project.name === "desktop") {
    const zoom = page.locator(".drawing .reset-zoom-button");
    await expect(zoom).toBeVisible();
    expect(await contrast(zoom)).toBeGreaterThanOrEqual(4.5);
  }
  await page.screenshot({ path: info.outputPath("architecture.png") });
  await drawRectangle(page);
  const draft = async () => (await state()).sessions.find(
    (s: { round?: string; finished?: string }) => !s.round && !s.finished,
  );
  const scene = async () =>
    JSON.parse(
      (await draft()).design.answer.scene || '{"elements":[]}',
    ).elements;
  await expect.poll(async () => (await scene())[0]?.type).toBe("rectangle");
  const rect = (await scene())[0];
  let checkedEvidence: DesignTask["evidence"] = [];
  await page.route("**/local-assessment", async (route) => {
    const t: DesignTask = route.request().postDataJSON().coach;
    if (t.mode === "Check") checkedEvidence = t.evidence;
    const diagram = t.evidence.find((e) => e.field === "Diagram")!.value;
    expect(JSON.parse(diagram)).toMatchObject({
      id: rect.id,
      type: "rectangle",
    });
    expect(diagram).not.toContain("seed");
    await route.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          type: "complete",
          data: {
            feedback: {
              evidence: diagram,
              strength: "Queue shown",
              judgment: "Supported",
              next: "How is load limited?",
              score: t.mode === "Check" ? 0 : 3,
            },
            usage: {},
          },
        }) + "\n",
    });
  });
  const architecture = page.locator("#design-Architecture");
  const check = architecture.getByText(/^Draft check ·/);
  await click("Check architecture");
  await click("Approve and send");
  await expect(check).toBeVisible();
  await click("Evaluate full design");
  await click("Approve and send");
  await expect(page.getByText("Overall · 3.0 / 4")).toBeVisible();
  await expect(
    page.getByText("Requirements / scope · 3 Meets bar"),
  ).toBeVisible();
  const { id: draftId, revision, design } = await draft();
  // Open the actual canvas and scored history on a fresh, unauthorized device.
  const settings = await page.context().newPage();
  await settings.goto("/agents");
  const download = settings.waitForEvent("download", { timeout: 6000 });
  await settings.getByRole("button", { name: "Download backup" }).click();
  const bytes = await readFile(await (await download).path());
  await settings.close();
  const backup = JSON.parse(bytes.toString());
  expect(backup.companies[0].sessions[0].design.reports).toHaveLength(2);
  expect(bytes.toString()).not.toContain("Preferred");
  const fresh = await page.context().browser()!.newPage({
    baseURL: new URL(page.url()).origin, viewport: page.viewportSize(),
  });
  try {
    await fresh.goto("/agents");
    const invalid = structuredClone(backup);
    const scores = invalid.companies[0].sessions[0].design.reports[1].cards;
    for (const cards of [[{ ...scores[0], task: { ...scores[0].task, context: undefined } }],
      [...scores, { ...scores[0], receipt: { ...scores[0].receipt, id: crypto.randomUUID() } }]]) {
      invalid.companies[0].sessions[0].design.reports[1].cards = cards;
      await fresh.getByLabel("Backup file").setInputFiles({
        name: "invalid.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(invalid)),
      });
      await expect(fresh.getByText("Duplicate ID or broken reference")).toBeVisible();
    }
    await fresh.getByLabel("Backup file").setInputFiles({
      name: "design.json", mimeType: "application/json", buffer: bytes,
    });
    await fresh.getByLabel("I confirm the changes").check();
    await fresh.getByRole("button", { name: "Restore backup" }).click();
    await expect(fresh.getByText(/Restore complete/)).toBeVisible();
    const restoredPlan = await fresh.evaluate(k =>
      JSON.parse(localStorage.getItem(k + "." + localStorage.getItem(k + ".generation"))!), key);
    expect(restoredPlan.connections).toEqual([]);
    expect(restoredPlan.tests).toEqual([]);
    await fresh.goto(url + "&view=Questions");
    await fresh.getByRole("button", { name: "Resume practice" }).click();
    const restoredCanvas = canvasOf(fresh);
    await expect(restoredCanvas).toBeVisible();
    await expect(fresh.getByText("Overall · 3.0 / 4")).toBeVisible();
    await expect(fresh.getByLabel("Design notes")).toHaveValue("Delayed queue");
    await restoredCanvas.click();
    await fresh.keyboard.press("ControlOrMeta+a");
    await fresh.keyboard.press("ArrowRight");
    await expect.poll(() => fresh.evaluate(({ key, id }) => {
      const saved = JSON.parse(localStorage.getItem(key + "." + localStorage.getItem(key + ".generation"))!);
      const drawing = JSON.parse(saved.companies[0].sessions[0].design.answer.scene);
      return drawing.elements.find((e: { id: string }) => e.id === id)?.x;
    }, { key, id: rect.id })).toBeGreaterThan(rect.x);
  } finally {
    await fresh.close();
  }
  expect(rect.width).toBeGreaterThan(30);
  expect((await state()).practice).toBeFalsy();
  await page.reload();
  await expect(page.getByLabel("Design notes")).toBeEditable();
  await expect(canvas).toBeVisible();
  await expect(page.getByLabel("Design notes")).toHaveValue("Delayed queue");
  await canvas.click();

  expect((await draft()).revision).toBe(revision);
  await expect(check).toBeVisible();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await scene())[0]?.x).toBeGreaterThan(rect.x);
  await expect(page.getByText(/Evaluation is out of date/)).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await scene())[0]?.x).toBe(rect.x);
  const restored = (await draft()).design.answer;
  expect(restored.diagramRevision).toBeGreaterThan(design.answer.diagramRevision);
  expect(evidence(restored, "Architecture")).toEqual(checkedEvidence);
  await expect(architecture.getByText(/Check out of date/)).toBeVisible();
  await expect(check).toHaveCount(0);
  await expect(page.getByText(/Evaluation is out of date/)).toBeVisible();
  await click("Back to questions");
  await page.goto(url);
  await page.getByText("Browse questions").click();
  await click("Practice question");
  await expect(page.getByLabel("Design notes")).toHaveValue("");
  await page.getByLabel("Core entities", { exact: true }).fill("Job");
  await click("Submit answer");
  expect((await state()).practice[0]).toMatchObject({
    round: round.id,
    assistance: "Unassessed",
  });
  await page.goto(url + "&view=Questions");
  await click("Resume practice");
  await click("Submit answer");
  expect((await state()).practice).toHaveLength(1);
  expect(
    (await state()).sessions.filter((s: { finished?: string }) => s.finished),
  ).toHaveLength(2);
  await click("Practice question");
  await click("History (1)");
  await click("View answer");
  await click("Score this submission");
  await click("Approve and send");
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  const snapshot = (await state()).sessions.find((row: { id: string }) => row.id === draftId);
  expect(snapshot.design.reports).toHaveLength(1);
  expect(snapshot.design.reports[0].answer).toEqual(restored);
  await click("Restart from this version");
  await expect(page.getByLabel("Design notes")).toHaveValue("Delayed queue");
  await expect(canvas).toBeVisible();
  await canvas.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await scene())[0]?.x).toBeGreaterThan(rect.x);
  expect((await state()).sessions.find((row: { id: string }) => row.id === snapshot.id)).toEqual(snapshot);
});
test("SD: consent, retry, scoped checks, stale evidence and level-specific scores", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { click, state, role } = await seed(page, true);
  const calls: DesignTask[] = [];
  let fail = true;
  await page.route("**/local-assessment", async (route) => {
    const body = route.request().postDataJSON();
    expect(JSON.stringify(body)).not.toMatch(
      /secret|profileId|Preferred|Alternate/,
    );
    const t: DesignTask = body.coach;
    calls.push(t);
    if (t.mode === "Check") expect(t.context).toBeUndefined();
    if (t.mode === "Company")
      expect(t.expectation).toContain(
        "Source: Handbook\nCandidate notes: Own recovery",
      );
    else expect(JSON.stringify(t)).not.toContain("Own recovery");
    if (t.section === "Architecture") {
      expect(t.evidence).toContainEqual({
        field: "Functional requirements",
        value: "Bounded retries",
      });
    }
    if (fail) {
      fail = false;
      return route.fulfill({ status: 502 });
    }
    const staff = t.level === "Staff";
    const feedback = {
      evidence: t.evidence[0].value,
      strength: "Bounded traffic",
      judgment: staff ? "Insufficient evidence" : "Supported",
      next: "How will recovery be verified?",
      score: t.mode === "Score" ? (staff ? 2 : 3) : 0,
    };
    expect(
      validateDesign(t, { ...feedback, evidence: "invented" }),
    ).toBeUndefined();
    return route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({
        type: "complete",
        data: { feedback, usage: {} },
      }) + "\n",
    });
  });
  async function streamProgress() {
    await page.evaluate(() => {
      const request = window.fetch;
      window.fetch = async (url, init) => {
        const response = await request(url, init);
        if (url !== "/local-assessment" || !response.ok) return response;
        const task = JSON.parse(String(init?.body)).coach;
        if (
          task.level !== "Senior" ||
          (task.section !== "Requirements" && task.mode !== "Company")
        )
          return response;
        const complete = await response.arrayBuffer();
        const signal = init?.signal ?? undefined;
        const body = new ReadableStream({
          start(controller) {
            const event = { type: "finding", fields: { finding: "Bounded" } };
            controller.enqueue(new TextEncoder().encode(JSON.stringify(event) + "\n"));
            window.addEventListener(
              "finish-finding",
              () => {
                controller.enqueue(new Uint8Array(complete));
                controller.close();
              },
              { once: true, signal },
            );
            signal?.addEventListener("abort", () => controller.error(Error()));
          },
        });
        return new Response(body, { headers: response.headers });
      };
    });
  }
  async function finish(status: string) {
    const progress = page.getByRole("status").filter({ hasText: status });
    await expect(progress).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("finish-finding")));
    await expect(progress).toHaveCount(0);
  }
  await page.getByLabel("Filter by role").selectOption(role.id);
  await click("Practice question");
  await changeDefault(page);
  const input = page.getByRole("textbox", {
    name: "Functional requirements",
    exact: true,
  });
  await input.fill("Retry with backoff");
  await click("Check requirements");
  await input.fill("Retry with bounded backoff");
  await expect(page.getByText("Approve and send")).toHaveCount(0);
  await click("Check requirements");
  const settings = await page.context().newPage();
  await settings.goto("/agents");
  await recoverModel(settings);
  await expect(page.getByText("Approve and send")).toHaveCount(0);
  await settings.close();
  expect(calls).toHaveLength(0);
  async function send(name: string) {
    await click(name);
    await click("Approve and send");
  }
  await send("Check requirements");
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await streamProgress();
  await send("Check requirements");
  await finish("Checking Requirements · Bounded");
  await expect(
    page.locator("#design-Requirements").getByText("Draft check · Senior"),
  ).toBeVisible();
  expect(calls[1].brief).toEqual([
    expect.objectContaining({ anchor: "Use backoff" }),
  ]);
  expect(
    (await state()).sessions[0].design.reports[1].cards[0].receipt.profileName,
  ).toBe("Alternate");
  await page.reload();
  await expect(page.getByLabel("Design notes")).toBeEditable();
  await expect(
    page.locator("#design-Requirements").getByText("Draft check · Senior"),
  ).toBeVisible();
  await page.getByLabel("Average RPS").fill("25");
  await page.getByLabel("Peak RPS").fill("100");
  await page.getByLabel("Design notes").fill("Retry with bounded backoff.");
  await expect(
    page.locator("#design-Requirements").getByText("Draft check · Senior"),
  ).toBeVisible();
  await input.fill("Bounded retries");
  await expect(page.getByText(/Check out of date/)).toBeVisible();
  await streamProgress();
  await send("Evaluate full design");
  await finish("Evaluating Requirements / scope · Bounded");
  const companyProgress = "Checking company signals · Bounded";
  await expect(page.getByText(companyProgress)).toBeVisible();
  const score = page.getByText("Requirements / scope · Senior · 3 Meets bar");
  await expect(score).toBeVisible();
  const other = await page.context().newPage();
  await other.goto("/agents");
  await other.evaluate((key) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.tests.unshift({
      ...plan.tests[0],
      id: crypto.randomUUID(),
      date: new Date().toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await expect(page.getByText(/Result discarded/)).toBeVisible();
  await expect(page.getByText(companyProgress)).toHaveCount(0);
  await expect(score).toHaveCount(0);
  expect((await state()).sessions[0].design.reports).toHaveLength(2);
  await other.close();
  await send("Evaluate full design");
  await finish("Evaluating Requirements / scope · Bounded");
  await finish(companyProgress);
  await expect(page.getByText("Overall · 3.0 / 4")).toBeVisible();
  await send("Evaluate full design");
  await finish("Evaluating Requirements / scope · Bounded");
  await expect(page.getByText(companyProgress)).toBeVisible();
  await expect(page.getByText("No documented company signal.")).toHaveCount(0);
  await finish(companyProgress);
  for (const name of ["Requirements / scope", "Architecture / data flow", "Technical depth / trade-offs", "Clarity of reasoning"]) {
    await page.getByRole("link", { name: name + " · 3 Meets bar", exact: true }).click();
    await expect(page.locator(":target > strong")).toHaveText(name + " · Senior · 3 Meets bar");
    await expect(page.locator(":target > strong")).toBeInViewport();
  }
  await page.getByLabel("Target level").selectOption("Staff");
  await expect(page.getByText("Overall · 3.0 / 4")).toHaveCount(0);
  await send("Evaluate full design");
  await expect(
    page.getByText("Architecture / data flow · 2 Needs detail"),
  ).toBeVisible();
  await click("Submit answer");
  const saved = (await state()).sessions.find((s: { finished?: string }) => s.finished);
  expect(saved.evaluated).toBe(true);
  await page.getByText("Practice history (1)").click();
  await expect(page.getByText("Target level · Staff")).toBeVisible();
  await expect(
    page.getByText(
      "Harbor · Platform Engineer · Role level: Senior · Standalone · System design · Question v3",
    ),
  ).toBeVisible();
  expect(
    saved.design.reports.map(
      (r: { answer: { level: string } }) => r.answer.level,
    ),
  ).toEqual(["Staff"]);
  expect((await state()).practice).toBeFalsy();
});
test("QB-2: focus presets preserve edits, preview exclusions and version the brief", async ({
  page,
}) => {
  const { click, state } = await seed(page);
  await click("Edit question");
  await click("Distributed cache");
  await page.getByLabel("Expiry check").fill("What bounds staleness?");
  await click("Distributed cache");
  await click("Analytics dashboard");
  await page.getByLabel("Latency priority").selectOption("Deep dive");
  await page.getByLabel("Expiry · Senior").fill("Bound clock skew");
  const type = page.getByLabel("Question type");
  await type.selectOption("Behavioral");
  await type.selectOption("Coding");
  await type.selectOption("System design");
  await click("Preview evaluation brief");
  await expect(
    page.getByText("Required · Expiry · What bounds staleness?", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByText(/Out of scope · Caching/)).toBeVisible();
  await expect(page.getByText(/Deep dive · Latency/)).toBeVisible();
  await expect(page.getByText(/Senior · Bound clock skew/)).toBeVisible();
  await page.getByLabel("Design prompt").fill("New prompt " + "a".repeat(3050));
  await expect(page.locator("dialog .response")).toContainText("New prompt");
  await click("Save question");
  const q = (await state()).questions[0];
  expect(q.version).toBe(4);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Partition by key");
  await expect(
    page.getByRole("button", { name: "Check architecture" }),
  ).toBeEnabled();
  expect(q.focus).toContainEqual(
    expect.objectContaining({
      topic: "Expiry",
      check: "What bounds staleness?",
      Senior: "Bound clock skew",
    }),
  );
  expect(q.focus).toContainEqual(
    expect.objectContaining({ topic: "Retention/purge" }),
  );
});

test("SD: Back from Settings keeps practice open after a section link", async ({ page }) => {
  const { click } = await seed(page);
  await click("Practice question");
  const notes = page.getByLabel("Design notes");
  await notes.fill("Bound retries during failover.");
  await page.getByRole("link", { name: "High-level architecture", exact: true }).click();
  await expect(page).toHaveURL(/#design-Architecture$/);
  const section = page.url();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/agents$/);
  await page.goBack();
  await expect(page).toHaveURL(section);
  await expect(notes).toHaveValue("Bound retries during failover.");
});

test("the expanded design prompt stays reachable and title-only questions omit it", async ({ page }, info) => {
  const { click } = await seed(page);
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const questions = plan.companies[0].questions;
    questions[0].detail = "Merchants register several endpoints.\n\nPlan for 1,000 events per second.\nRetry failures for 24 hours.\n\nExample: billing times out but shipping succeeds.";
    questions.push({ ...questions[0], id: crypto.randomUUID(), text: "Design a notification platform", detail: "" });
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  await click("Design stable retries");
  const description = page.getByText(/Merchants register/);
  await expect(description).toBeVisible();
  await expect(description).toHaveCSS("white-space", "pre-wrap");
  await page.screenshot({ path: info.outputPath("detailed.png") });
  await page.getByRole("link", { name: "Deep dives", exact: true }).click();
  await expect(page.getByRole("button", { name: "Read prompt" })).toBeInViewport();
  await click("Read prompt");
  await expect(description).toBeFocused();
  await expect(description).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await click("Back to questions");
  await click("Design a notification platform");
  await expect(page.getByText("Read prompt")).toHaveCount(0);
});

for (const legacy of [false, true]) test("deferred scoring keeps the submitted design target through a rename · " +
  (legacy ? "legacy" : "current"), async ({ page }) => {
  const { click, state, role } = await seed(page);
  await page.getByLabel("Filter by role").selectOption(role.id);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Partition retries by tenant.");
  await click("Submit answer");
  const snapshot = (await state()).sessions[0];
  await page.evaluate(({ key, legacy }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    if (legacy) {
      const saved = plan.companies[0].sessions[0];
      delete saved.submittedTarget;
      delete saved.practiceLevel;
      delete saved.practiceRole;
    }
    plan.companies[0].name = "Renamed";
    plan.companies[0].roles[0].title = "Renamed Engineer";
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, legacy });
  await page.reload();
  await click("Practice question");
  await expect(page.getByLabel("Target level")).toHaveAccessibleName("Target level Renamed Engineer");
  await click("History (1)");
  await click("View answer");
  await page.route("**/local-assessment", route => {
    const t: DesignTask = route.request().postDataJSON().coach;
    expect(t.company).toBe("Harbor");
    expect(t.role).toBe(role.title);
    const feedback = { evidence: t.evidence[0].value, judgment: "Supported",
      strength: "Isolation by tenant", next: "How do retries expire?", score: 3 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage: {} } }) + "\n" });
  });
  await click("Score this submission");
  await click("Approve and send");
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  const saved = (await state()).sessions[0];
  expect(saved.design.target).toBe(snapshot.design.target);
  expect(saved.design.reports[0].target).toBe(snapshot.design.target);
  expect(saved.design.answer).toEqual(snapshot.design.answer);
  await page.goto("/agents");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const data = JSON.parse((await readFile(await (await download).path())).toString());
  expect(data.companies[0].sessions[0].design.target).toEqual(snapshot.design.target);
});

test("submission uses the exact active report when the target name changes back", async ({ page }) => {
  const { click, state } = await seed(page);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Queue one job per tenant.");
  await page.route("**/local-assessment", route => {
    const task: DesignTask = route.request().postDataJSON().coach;
    const feedback = { evidence: task.evidence[0].value, judgment: "Supported",
      strength: "Bounded queue", next: "How do retries expire?", score: task.company === "Harbor" ? 3 : 4 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage: {} } }) + "\n" });
  });
  async function rename(name: string) {
    await page.evaluate(({ key, name }) => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].name = name;
      localStorage.setItem(key, JSON.stringify(plan));
    }, { key, name });
    await page.reload();
  }
  for (const name of ["Harbor", "Renamed"]) {
    await rename(name);
    await click("Evaluate full design");
    await click("Approve and send");
    await expect(page.getByText(name === "Harbor" ? "Overall · 3.0 / 4" : "Overall · 4.0 / 4")).toBeVisible();
  }
  await rename("Harbor");
  await expect(page.getByText("Overall · 3.0 / 4")).toBeVisible();
  await click("Submit answer");
  const [saved] = (await state()).sessions;
  expect(saved.design.reports).toHaveLength(1);
  expect(saved.design.reports[0].target).toBe(saved.design.target);
  expect(saved.design.reports[0].cards[0].feedback.score).toBe(3);
});

test("design step markers count secondary fields independently", async ({ page }) => {
  const { click } = await seed(page);
  await click("Practice question");
  const steps = page.getByRole("navigation", { name: "Design steps" }).getByRole("link");
  await expect(steps).toHaveCount(4);
  for (const [i, name] of ["Peak RPS", "API", "Data flow", "Deep dives"].entries()) {
    const anchor = await steps.nth(i).getAttribute("href");
    await expect(page.locator(anchor!).getByRole("textbox", { name, exact: true })).toBeVisible();
    const field = page.getByRole("textbox", { name, exact: true });
    await field.fill("100");
    await expect(steps.nth(i)).toContainText("✓");
    await field.fill("");
    await expect(steps.nth(i)).not.toContainText("✓");
  }
});

for (const textOnly of [false, true]) test("ambiguous legacy design identity cannot be shared as a guessed role · " +
  (textOnly ? "text only" : "saved design"), async ({ page }) => {
  const { click, role } = await seed(page);
  await page.getByLabel("Filter by role").selectOption(role.id);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Queue retries.");
  await click("Submit answer");
  await page.evaluate(({ key, textOnly }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const saved = plan.companies[0].sessions[0];
    delete saved.submittedTarget;
    if (textOnly) {
      delete saved.design;
      delete saved.evaluated;
      delete saved.practiceLevel;
      delete saved.practiceRole;
      plan.companies[0].name = "New company name";
      plan.companies[0].roles[0].title = "New role";
    } else saved.design.target = "Harbor · West · Engineer · " + saved.label;
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, textOnly });
  await page.reload();
  await click("Practice question");
  await click("History (1)");
  await click("View answer");
  await expect(page.getByText(/company and role are ambiguous/)).toBeVisible();
  await expect(page.getByText("Score this submission")).toHaveCount(0);
});

for (const deferred of [false, true]) test("legacy section report survives four-competency scoring " +
  (deferred ? "after submission" : "before submission"), async ({ page }) => {
  const { click, state } = await seed(page);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Queue retries.");
  let scores = 0;
  await page.route("**/local-assessment", route => {
    const t: DesignTask = route.request().postDataJSON().coach;
    if (deferred && t.mode === "Score" && ++scores === 2) return route.fulfill({ status: 502 });
    const feedback = { evidence: t.evidence[0].value, judgment: "Supported",
      strength: "Queued", next: "How do retries expire?", score: t.mode === "Check" ? 0 : 3 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage: { input: 17 } } }) + "\n" });
  });
  await click("Check architecture");
  await click("Approve and send");
  await expect(page.locator("#design-Architecture").getByText(/^Draft check ·/)).toBeVisible();
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const report = plan.companies[0].sessions[0].design.reports[0];
    delete report.check;
    Object.assign(report.cards[0].task, { mode: "Score", context: [] });
    report.cards[0].feedback.score = 3;
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  const legacy = (await state()).sessions[0].design.reports[0];
  await page.evaluate(({ key, deferred }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const company = plan.companies[0];
    if (deferred) company.runbookVersion++;
    else company.name = "Renamed Harbor";
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, deferred });
  await page.reload();
  if (!deferred) {
    for (let i = 0; i < 2; i++) {
      await click("Evaluate full design");
      await click("Approve and send");
      await expect(page.getByText("Overall · 3.0 / 4")).toBeVisible();
    }
  }
  const latest = (await state()).sessions[0].design.reports.at(-1);
  await click("Submit answer");
  expect((await state()).sessions[0].evaluated).toBe(!deferred);
  await click("Practice question");
  await click("History (1)");
  await click("View answer");
  if (deferred) {
    await click("Score this submission");
    await click("Approve and send");
    await expect(page.getByText(/Request failed/)).toBeVisible();
    expect((await state()).sessions[0].design.reports).toMatchObject([legacy, { complete: false }]);
    await click("Score this submission");
    await click("Approve and send");
  }
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  const reports = (await state()).sessions[0].design.reports;
  expect(reports).toHaveLength(2);
  expect(reports[0]).toEqual(legacy);
  expect(reports[1].cards).toHaveLength(4);
  if (!deferred) expect(reports[1]).toEqual(latest);
  await page.locator("summary").filter({ hasText: "Full evaluation" }).last().click();
  await page.getByRole("link", { name: "Clarity of reasoning · 3 Meets bar" }).click();
  await expect(page.locator(":target > strong")).toHaveText("Clarity of reasoning · Senior · 3 Meets bar");
  const restored = await restorePractice(page);
  expect(restored.evaluated).toBe(true);
  expect(restored.design?.reports).toMatchObject([
    { cards: [{ receipt: { id: legacy.cards[0].receipt.id }, feedback: { strength: "Queued" } }] },
    { competencies: true, complete: true },
  ]);
  if (deferred) expect(restored.receipts).toMatchObject([
    { outcome: "Completed", usage: { input: 17 } }, { outcome: "Failed" },
  ]);
  else expect(restored.receipts).toHaveLength(4);
});

test("deferred scoring preserves the original label on imported standalone designs", async ({ page }) => {
  const { click, state } = await seed(page);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Queue updates per tenant.");
  await click("Submit answer");
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const saved = plan.companies[0].sessions[0];
    delete saved.submittedTarget;
    saved.label = "Practice";
    saved.design.target = "Harbor · No role · Practice";
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  const url = page.url();
  const snapshot = await restorePractice(page);
  await page.goto(url);
  await click("Practice question");
  await click("History (1)");
  await click("View answer");
  let fail = true;
  await page.route("**/local-assessment", route => {
    if (fail) return route.fulfill({ status: 502 });
    const t: DesignTask = route.request().postDataJSON().coach;
    const feedback = { evidence: t.evidence[0].value, judgment: "Supported",
      strength: "Tenant isolation", next: "How do retries expire?", score: 3 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage: {} } }) + "\n" });
  });
  for (const complete of [false, true]) {
    fail = !complete;
    await click("Score this submission");
    await click("Approve and send");
    await expect.poll(async () => (await state()).sessions[0].design.reports.at(-1)?.complete).toBe(complete);
    const other = await page.context().newPage();
    const saved = await restorePractice(other);
    await other.close();
    expect(saved.label).toBe(snapshot.label);
    expect(saved.design?.target).toBe(snapshot.design?.target);
    expect(saved.design?.reports).toMatchObject([{ complete, target: snapshot.design?.target }]);
  }
});

test("design scores distinguish company and role with identical display labels", async ({ page }) => {
  const { click, state, role } = await seed(page);
  await page.getByLabel("Filter by role").selectOption(role.id);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Partition jobs by tenant.");
  async function rename(company: string, title: string) {
    await page.evaluate(({ key, company, title }) => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].name = company;
      plan.companies[0].roles[0].title = title;
      localStorage.setItem(key, JSON.stringify(plan));
    }, { key, company, title });
    await page.reload();
  }
  await rename("A · B", "C");
  await page.route("**/local-assessment", route => {
    const task: DesignTask = route.request().postDataJSON().coach;
    const feedback = { evidence: task.evidence[0].value, judgment: "Supported",
      strength: "Tenant isolation", next: "How do retries expire?", score: 3 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage: {} } }) + "\n" });
  });
  await click("Evaluate full design");
  await click("Approve and send");
  await expect(page.getByText("Overall · 3.0 / 4")).toBeVisible();
  await rename("A", "B · C");
  await expect(page.getByText(/Evaluation is out of date/)).toBeVisible();
  await rename("A · B", "C");
  await expect(page.getByText("Overall · 3.0 / 4")).toBeVisible();
  await click("Submit answer");
  expect((await state()).sessions[0].evaluated).toBe(true);
  await page.goto("/agents");
  const download = page.waitForEvent("download");
  await click("Download backup");
  const backup = JSON.parse((await readFile(await (await download).path())).toString());
  const saved = backup.companies[0].sessions[0];
  for (const { task } of saved.design.reports[0].cards) Object.assign(task, { company: "A", role: "B · C" });
  await page.getByLabel("Backup file").setInputFiles({
    name: "wrong-target.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.getByText("Duplicate ID or broken reference")).toBeVisible();
});

for (const match of ["conflicting identities", "earlier revision", "different answer", "exact answer"])
test("legacy design checks resolve sharing identity for " + match, async ({ page }) => {
  const { click, role, state } = await seed(page);
  await page.getByLabel("Filter by role").selectOption(role.id);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Partition jobs by tenant.");
  await page.route("**/local-assessment", route => {
    const task: DesignTask = route.request().postDataJSON().coach;
    const feedback = { evidence: task.evidence[0].value, judgment: "Supported",
      strength: "Tenant isolation", next: "How do retries expire?", score: 0 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage: {} } }) + "\n" });
  });
  const conflict = match === "conflicting identities";
  const identities = conflict ? [["A · B", "C"], ["A", "B · C"]] : [["A · B", "C"]];
  for (const [name, title] of identities) {
    await page.evaluate(({ key, name, title }) => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].name = name;
      plan.companies[0].roles[0].title = title;
      localStorage.setItem(key, JSON.stringify(plan));
    }, { key, name, title });
    await page.reload();
    await click("Check architecture");
    await click("Approve and send");
    await expect(page.locator("#design-Architecture").getByText(/^Draft check ·/)).toBeVisible();
  }
  await page.evaluate(({ key, match }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const saved = plan.companies[0].sessions[0];
    plan.companies[0].name = "Renamed";
    plan.companies[0].roles[0].title = "New title";
    if (match === "earlier revision") saved.revision += 2;
    if (match === "different answer") saved.design.reports[0].answer.fields.API = "POST /jobs";
    delete saved.practiceLevel;
    delete saved.practiceRole;
    Object.assign(saved, { finished: "2026-01-01", evaluated: false });
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, match });
  await page.reload();
  await click("History (1)");
  await click("View answer");
  if (match === "exact answer") {
    await click("Score this submission");
    const preview = page.getByRole("heading", { name: "Review before sharing" }).locator("..").locator("pre");
    await expect(preview).toHaveCount(4);
    for (const request of await preview.allTextContents())
      expect(JSON.parse(request)).toMatchObject({ company: "A · B", role: "C" });
    return;
  }
  await expect(page.getByText(/Saved company and role are ambiguous/)).toBeVisible();
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  await expect(page.getByText(/^Check Architecture ·/)).toHaveCount(identities.length);
  await click("Back to questions");
  await page.getByText("Practice history (1)").click();
  await click("View submission");
  await expect(page.getByText(/Saved company and role are ambiguous/)).toBeVisible();
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  expect((await state()).sessions[0].answer).toBe("Partition jobs by tenant.");
});

test("fresh design selection survives section and score fragments on reload", async ({ page }) => {
  const { click, role } = await seed(page);
  await page.getByLabel("Filter by role").selectOption(role.id);
  await click("Practice question");
  const notes = page.getByLabel("Design notes");
  const picker = page.getByLabel("Target level");
  await notes.fill("Senior design");
  await picker.selectOption("Staff");
  await notes.fill("Staff design");
  await picker.selectOption("Senior");
  await page.getByRole("link", { name: "High-level architecture", exact: true }).click();
  await expect(page).toHaveURL(/#design-Architecture$/);
  await page.reload();
  await expect(notes).toHaveValue("Senior design");
  await page.getByRole("link", { name: "Next · Deep dives" }).click();
  await page.getByRole("link", { name: "Previous · High-level architecture" }).click();
  await page.reload();
  await expect(picker).toHaveValue("Senior");
  await page.route("**/local-assessment", route => {
    const feedback = { evidence: "Senior design", judgment: "Supported",
      strength: "Defined scope", next: "What are the limits?", score: 3 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage: {} } }) + "\n" });
  });
  await click("Evaluate full design");
  await click("Approve and send");
  await page.getByRole("link", { name: "Requirements / scope · 3 Meets bar" }).click();
  await expect(page).toHaveURL(/#finding-/);
  await page.reload();
  await expect(notes).toHaveValue("Senior design");
  await expect(page.getByText("Overall · 3.0 / 4")).toBeVisible();
});
