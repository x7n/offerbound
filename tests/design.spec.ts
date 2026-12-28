import { test, expect, type Page } from "@playwright/test";
import { type DesignTask, validateDesign } from "../design";
import { namedProfiles, overrideDefault, recoverModel } from "./profiles";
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
test("SD-1/2, PH-1/2: draw and restore, then finish only the chosen scope", async ({
  page,
}, info) => {
  const { click, state, url, round } = await seed(page);
  await click("Practice question");
  await page.getByLabel("Design notes").fill("Delayed queue");
  const canvas = page.locator(".drawing canvas.excalidraw__canvas.interactive");
  await expect(canvas).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("architecture.png") });
  await canvas.click();
  await page.keyboard.press("r");
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.35, box.y + 180);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.68, box.y + 260, { steps: 5 });
  await page.mouse.up();
  const scene = async () =>
    JSON.parse(
      (await state()).sessions[0].design.answer.scene || '{"elements":[]}',
    ).elements;
  await expect.poll(async () => (await scene())[0]?.type).toBe("rectangle");
  const rect = (await scene())[0];
  await page.route("**/local-assessment", async (route) => {
    const t: DesignTask = route.request().postDataJSON().coach;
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
              score: 3,
            },
            usage: {},
          },
        }) + "\n",
    });
  });
  await click("Evaluate full design");
  await click("Approve and send");
  await expect(page.getByText("1 of 7 sections scored")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Capacity · Skipped" }),
  ).toBeVisible();
  const revision = (await state()).sessions[0].revision;
  expect(rect.width).toBeGreaterThan(30);
  expect((await state()).practice).toBeFalsy();
  await page.reload();
  await click("Resume practice");
  await expect(canvas).toBeVisible();
  await expect(page.getByLabel("Design notes")).toHaveValue("Delayed queue");
  await canvas.click();

  expect((await state()).sessions[0].revision).toBe(revision);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await scene())[0]?.x).toBeGreaterThan(rect.x);
  await expect(page.getByText(/Evaluation is out of date/)).toBeVisible();
  await click("Back to questions");
  await page.goto(url);
  await page.getByText("Browse questions").click();
  await click("Practice question");
  await expect(page.getByLabel("Design notes")).toHaveValue("");
  await page.getByLabel("Core entities", { exact: true }).fill("Job");
  await click("Finish practice");
  expect((await state()).practice[0]).toMatchObject({
    round: round.id,
    assistance: "Unassessed",
  });
  await page.goto(url + "&view=Questions");
  await click("Resume practice");
  await click("Finish practice");
  expect((await state()).practice).toHaveLength(1);
  expect(
    (await state()).sessions.filter((s: { finished?: string }) => s.finished),
  ).toHaveLength(2);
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
      expect(t.context).toContainEqual({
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
      body: [
        { type: "finding", fields: { finding: "Bounded" } },
        { type: "complete", data: { feedback, usage: {} } },
      ]
        .map((e) => JSON.stringify(e) + "\n")
        .join(""),
    });
  });
  await page.getByLabel("Filter by role").selectOption(role.id);
  await click("Practice question");
  await overrideDefault(page.getByLabel("Agent and model"));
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
  await send("Check requirements");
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
  await page.getByLabel("Filter by role").selectOption(role.id);
  await click("Resume practice");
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
  await send("Evaluate full design");
  await expect(page.getByText("3 of 7 sections scored")).toBeVisible();
  await expect(page.getByText("Data flow · Skipped")).toBeVisible();
  await expect(page.getByText("API · Unscored")).toBeVisible();
  await page
    .getByText("Architecture · 3 Meets bar", { exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/#design-Architecture/);
  await page.getByLabel("Target level").selectOption("Staff");
  await expect(page.getByText(/Evaluation is out of date/)).toBeVisible();
  await send("Evaluate full design");
  await expect(
    page.getByRole("link", { name: "Architecture · 2 Needs detail" }),
  ).toBeVisible();
  await click("Finish practice");
  const saved = (await state()).sessions[0];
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
  ).toEqual(["Senior", "Senior", "Senior", "Staff"]);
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
  await page.getByLabel("Expiry · Senior").fill("Bound clock skew");
  await click("Preview evaluation brief");
  await expect(
    page.getByText("Required · Expiry · What bounds staleness?", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByText(/Out of scope · Caching/)).toBeVisible();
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
