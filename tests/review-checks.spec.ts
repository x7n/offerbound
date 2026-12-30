import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { connectSyntheticAgents } from "./profiles";
import { checkSelection, planChecks } from "../resume/checkSelection";
import {
  findings,
  checkRequest,
  checkMessage,
  matchesCheck,
  type SavedCheck,
  validateChecks,
  type CheckTask,
  type CheckRecord,
} from "../resume/checks";
import { activeDocument, evaluationFile, versions } from "../resume/documents";
import { normalizeImport } from "../resume/recognition";
import { prepare } from "../resume/Sharing";
import { project, observe } from "../local/progress";

const rich = readFileSync("tests/fixtures/rich.md", "utf8");
const canary =
  /Alex Rivera|alex@example|555-0131|Seattle|Pacific|US citizen|https:|Northern Lights/;
function fixture() {
  const { fields } = normalizeImport(rich);
  fields.template.sections.push({
    label: "Certifications",
    value: "Certified instructor",
  });
  return { ...fields, revision: 0, receipts: [], findings: [] };
}
function outcomes(task: CheckTask): CheckRecord[] {
  return task.items.map(({ itemId, roleId }, i) => ({
    itemId,
    roleId,
    state: i ? "pass" : "gap",
    gap: i
      ? null
      : {
          criterion: "Impact",
          fieldId: "contribution",
          quote: "Built release tools.",
          reason: "The result for the release team is unclear.",
          question: "Which release step became easier?",
        },
  }));
}
test("only reviewed evidence in role order, eligible Summary last", () => {
  const draft = fixture();
  const { task } = checkSelection(draft, true);
  expect(task.items.map((i) => i.section)).toEqual([
    "experience",
    "experience",
    "roleSummary",
    "experience",
    "experience",
    "skills",
    "education",
    "sections",
    "summary",
  ]);
  const input = checkRequest.parse({
    provider: "codex",
    engine: "gpt-6.2-sol",
    task,
  });
  expect(JSON.stringify(input)).not.toMatch(canary);
  expect(task.items[0].roleId).not.toEqual(task.items[3].roleId);
  expect(JSON.stringify(checkSelection(draft, false))).not.toContain(
    "accessible sites",
  );
  const scan = prepare(
    rich,
    {
      profile: false,
      provider: "codex",
      engine: "gpt-6.2-sol",
      current: () => true,
    },
    draft.template,
    true,
  );
  expect(scan.approval?.input.task.summary).toBe(draft.template.summary);
  expect(JSON.stringify(scan.approval!.input)).not.toMatch(canary);
  draft.companies[0].roles[0].stories[0].contribution += " Pacific";
  expect(JSON.stringify(checkSelection(draft, true))).not.toContain("Pacific");
});
test("unknown, duplicate, cross-story, ambiguous and ungrounded records cannot pass", () => {
  const { task } = checkSelection(fixture(), true);
  const [first, second, , third] = outcomes(task);
  const gap = first.gap!;
  for (const bad of [
    { ...first, itemId: "other" },
    { ...first, roleId: third.roleId },
    { ...first, state: "pass" },
    ...[
      { quote: "Reduced build time." },
      { fieldId: "outcome" },
      { criterion: "Overall" },
      { criterion: "Unknown" },
      { reason: " " },
      { question: "Do better" },
      { question: "x".repeat(200) + "?" },
    ].map((change) => ({ ...first, gap: { ...gap, ...change } })),
  ]) {
    expect(validateChecks(task, { records: [bad, second] })?.records).toEqual([
      second,
    ]);
  }
  expect(
    validateChecks(task, { records: [first, second, first] })?.records,
  ).toEqual([second]);
  task.items[0].fields[0].text += " Built release tools.";
  expect(validateChecks(task, { records: [first] })?.records).toEqual([]);
});
test("both adapter projections wait for closed records and distinguish buffered output", () => {
  const { task } = checkSelection(fixture(), true);
  const records = outcomes(task);
  const raw = JSON.stringify({ records });
  const events: unknown[] = [];
  const emit = (e: unknown) => events.push(e);
  const present = project(task, emit);
  present(raw.slice(0, raw.indexOf("Which release")));
  expect(events.at(-1)).toMatchObject({
    records: [],
    active: { itemId: records[0].itemId },
  });
  present(raw.slice(0, raw.indexOf('"state":"pass"')));
  expect(events.at(-1)).toMatchObject({
    records: [records[0]],
    active: { itemId: records[1].itemId },
  });
  present(raw);
  expect(events.at(-1)).toEqual({ type: "evaluation", records, active: null });
  const claude = observe({ provider: "claude", task }, emit);
  const feed = (event: unknown) =>
    claude(JSON.stringify({ type: "stream_event", event }) + "\n");
  events.length = 0;
  feed({
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", name: "StructuredOutput" },
  });
  feed({
    type: "content_block_delta",
    index: 0,
    delta: { type: "input_json_delta", partial_json: raw },
  });
  expect(events).toEqual([
    { type: "started" },
    { type: "evaluation", records, active: null },
  ]);
});

type Harness = Window & {
  calls: CheckTask[];
  engines: string[];
  push: (event: unknown, close: boolean) => void;
};
async function upload(page: Page, source = rich) {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  await page.evaluate(() => {
    const w = window as Harness & typeof globalThis;
    w.calls = [];
    w.engines = [];
    const original = window.fetch;
    window.fetch = async (url, options) => {
      if (url !== "/local-resume") return original(url, options);
      const { task, engine } = JSON.parse(String(options!.body));
      w.calls.push(task);
      w.engines.push(engine);
      return new Response(
        new ReadableStream({
          start(controller) {
            w.push = (event, close) => {
              controller.enqueue(
                new TextEncoder().encode(JSON.stringify(event) + "\n"),
              );
              if (close) controller.close();
            };
          },
        }),
        { headers: { "content-type": "application/x-ndjson" } },
      );
    };
  });
  await page.getByText("Scan options and limits").click();
  await page.getByLabel("Keep everything local").check();
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "rich.md", mimeType: "text/markdown", buffer: Buffer.from(source) });
  await expect(
    page.getByText("Evaluate resume", { exact: true }),
  ).toBeEnabled();
  expect(
    await page.evaluate(
      () => (window as Harness & typeof globalThis).calls.length,
    ),
  ).toBe(0);
}
async function push(page: Page, event: unknown, close = false) {
  await page.evaluate(
    ({ event, close }) =>
      (window as Harness & typeof globalThis).push(event, close),
    { event, close },
  );
}
async function start(page: Page, name = "Evaluate resume", count = 1) {
  await page.getByText(name, { exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as Harness & typeof globalThis).calls.length),
    )
    .toBe(count);
  return page.evaluate(() =>
    (window as Harness & typeof globalThis).calls.at(-1)!,
  );
}
test("upload, follow one real item, pause, complete, save, reopen, edit", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await upload(page);
  await expect(page.getByText(/Include Summary|Evaluation criteria|Skip Summary/)).toHaveCount(0);
  const task = await start(page);
  expect(JSON.stringify(task)).not.toMatch(canary);
  expect(task.items.at(-1)?.section).toBe("summary");
  const records = outcomes(task);
  const { itemId, roleId } = records[1];
  await expect(page.locator(".check-bar")).toContainText("one batch");
  await push(page, {
    type: "evaluation",
    records: [records[0]],
    active: { itemId, roleId },
  });
  const row = page.locator(".checking");
  await expect(row).toHaveText(/Reduced build time/);
  await expect(row).toHaveCount(1);
  expect(
    await row.evaluate((e) => getComputedStyle(e, "::before").animationName),
  ).toBe("none");
  await expect(page.locator(".review-role li").first()).toContainText(
    "Which release step",
  );
  await expect(page.locator("#section-profile .check-count")).toHaveCount(0);
  await expect(page.locator("#section-experience .check-count")).toContainText(
    "1/5",
  );
  await expect
    .poll(() =>
      row.evaluate((e) =>
        Math.abs(
          e.getBoundingClientRect().top +
            e.clientHeight / 2 -
            (innerHeight + document.querySelector(".check-bar")!.clientHeight) /
              2,
        ),
      ),
    )
    .toBeLessThan(6);
  await page.mouse.wheel(0, -120);
  await page.getByText("Follow off", { exact: true }).click();
  await expect(page.getByText("Follow on", { exact: true })).toBeFocused();
  await page.getByText("Pause updates").click();
  await push(
    page,
    { type: "complete", data: { feedback: { records }, usage: {} } },
    true,
  );
  await expect(row).toHaveCount(0);
  await expect(page.locator(".check-bar")).toContainText("1/8");
  await page.getByText("Resume updates").click();
  await expect(page.locator(".check-bar")).toContainText("8/8");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByText("Save resume", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Saved resumes" }),
  ).toBeVisible();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("8/8");
  await expect(page.getByText("Evaluate again", { exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Edit Full name" }).click();
  await page.getByLabel("Full name", { exact: true }).fill("New Name");
  await page.getByLabel("Full name", { exact: true }).press("Enter");
  await expect(page.locator(".check-gap")).toHaveCount(1);
  await page.getByRole("button", { name: "Edit Story 1" }).first().click();
  await page.getByLabel("Story 1", { exact: true }).fill("Updated tools.");
  await page.getByLabel("Story 1", { exact: true }).press("Enter");
  await expect(page.locator(".check-gap")).toHaveCount(0);
});
test("partial, retry, cancellation and save while running keep validated results only", async ({
  page,
}) => {
  await upload(page);
  const task = await start(page);
  expect(JSON.stringify(task)).toContain("accessible sites");
  const records = outcomes(task).slice(0, 1);
  await push(page, { type: "evaluation", records, active: null });
  await push(page, { type: "failed", usage: {} }, true);
  await expect(page.locator(".check-bar")).toContainText(
    "Partial evaluation · 1/8",
  );
  await start(page, "Retry unchecked", 2);
  await push(page, { type: "evaluation", records, active: null });
  await expect(page.locator(".check-gap")).toHaveCount(1);
  await page.getByText("Stop evaluation").click();
  await expect(page.locator(".check-bar")).toContainText("stopped · 1/8");
  await start(page, "Retry unchecked", 3);
  await push(page, { type: "evaluation", records, active: null });
  await expect(page.locator(".check-gap")).toHaveCount(1);
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("stopped · 1/8");
});

test("edits discard late streams and stopping paused updates does not hang", async ({
  page,
}) => {
  await upload(page);
  const task = await start(page);
  const records = outcomes(task);
  await push(page, {
    type: "evaluation",
    records: records.slice(0, 1),
    active: null,
  });
  await expect(page.locator(".check-gap")).toHaveCount(1);
  await page.getByRole("button", { name: "Edit Story 1" }).first().click();
  await page.getByLabel("Story 1", { exact: true }).fill("Changed evidence.");
  await page.getByLabel("Story 1", { exact: true }).press("Enter");
  await expect(page.locator(".check-bar")).toHaveCount(0);
  await push(
    page,
    { type: "complete", data: { feedback: { records }, usage: {} } },
    true,
  );
  await expect(page.locator(".check-gap")).toHaveCount(0);
  await start(page, "Evaluate resume", 2);
  await page.getByText("Pause updates").click();
  await push(page, { type: "evaluation", records, active: null });
  await page.getByText("Stop evaluation").click();
  await expect(page.locator(".check-bar")).toContainText("stopped · 0/8");
});
test("one connected extraction and one explicit evaluation, both including eligible Summary", async ({
  page,
}) => {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  const calls: string[] = [];
  await page.route("**/local-resume", async (route) => {
    const { task } = route.request().postDataJSON();
    calls.push(task.kind);
    expect(JSON.stringify(task)).not.toMatch(canary);
    expect(JSON.stringify(task)).toContain("accessible sites");
    const feedback =
      task.kind === "evaluate"
        ? { records: outcomes(task) }
        : {
            profile: {
              name: "",
              email: "",
              phone: "",
              location: "",
              authorization: "",
            },
            links: [],
            custom: [],
            summary: task.summary,
            skills: task.skills,
            education: task.education,
            sections: task.sections,
            experience: [],
          };
    await route.fulfill({
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({ type: "complete", data: { feedback, usage: {} } }) +
        "\n",
    });
  });
  await page.getByText("Scan options and limits").click();
  await expect(page.getByLabel(/Include Summary/)).toHaveCount(0);
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/rich.md");
  await expect(page.locator("#section-summary")).toContainText(
    "accessible sites",
  );
  await expect(
    page.getByText("Evaluate resume", { exact: true }),
  ).toBeEnabled();
  expect(calls).toEqual(["scan"]);
  await page.getByText("Evaluate resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("8/8");
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-gap")).toHaveCount(1);
  expect(calls).toEqual(["scan", "evaluate"]);
});

test("mapped text, tables, stacked roles and assignments preserve every eligible story", () => {
  for (const file of [
    "plain.txt",
    "table.md",
    "stacked.md",
    "comma.md",
    "rows.md",
    "assignments.md",
    "compact-assignments.md",
  ]) {
    const { fields } = normalizeImport(
      readFileSync("tests/fixtures/" + file, "utf8"),
    );
    const { task } = checkSelection(
      { ...fields, receipts: [], revision: 0, findings: [] },
      false,
    );
    expect(JSON.stringify(task)).not.toMatch(
      /Morgan Lee|Riley Stone|Casey Brook|Jordan Willow|Taylor Quinn|example.test|willow.test|Unclear placement|Uncertain ownership|Unclear ownership|Authorized to work|Maple, OR|address workflows/,
    );
    expect(
      task.items
        .filter((i) => i.section === "experience")
        .map((i) => [i.roleId, i.itemId, i.fields[0].text]),
      file,
    ).toEqual(
      fields.companies.flatMap((c) =>
        c.roles.flatMap((r) =>
          r.stories
            .filter(
              (s) => s.contribution !== "Built address workflows for staff.",
            )
            .map((s) => [r.id, s.id, s.contribution]),
        ),
      ),
    );
  }
});

test("changing one rubric criterion pins a new request and keeps earlier findings attributed", async ({
  page,
}) => {
  await upload(page);
  const rule = "Ask which teams adopted the release tools.";
  async function respond(task: CheckTask) {
    const records = outcomes(task);
    if (task.rubric.criteria.Impact === rule) {
      records[0].gap!.reason = "Adoption is unclear.";
      records[0].gap!.question = "Which teams adopted the release tools?";
    }
    await push(
      page,
      { type: "complete", data: { feedback: { records }, usage: {} } },
      true,
    );
    await expect(page.locator(".check-bar")).toContainText(task.rubric.version);
  }
  const first = await start(page);
  await respond(first);
  await expect(page.locator(".check-gap")).toContainText(
    "Which release step became easier?",
  );
  await page.getByText("Resume tools", { exact: true }).click();
  await page
    .getByText("Resume evaluation runbook · Resume review v1", { exact: true })
    .click();
  await page.getByRole("textbox", { name: "Impact", exact: true }).fill(rule);
  await page.getByText("Save new version", { exact: true }).click();
  await page.getByText("Back to review", { exact: true }).click();
  await expect(page.locator(".check-gap")).toHaveCount(0);
  const second = await start(page, "Evaluate resume", 2);
  expect(second.items).toEqual(first.items);
  expect(second.rubric).toEqual({
    version: "Resume review v2",
    criteria: { ...first.rubric.criteria, Impact: rule },
  });
  expect(JSON.stringify(second)).not.toMatch(canary);
  expect(
    await page.evaluate(() => (window as Harness & typeof globalThis).engines),
  ).toEqual(["gpt-6.2-sol", "gpt-6.2-sol"]);
  await respond(second);
  await expect(page.locator(".check-gap")).toContainText(
    "Which teams adopted the release tools?",
  );
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("Resume review v2");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Earlier evaluations (1)", { exact: true }).click();
  const prior = page
    .locator("details")
    .filter({
      has: page
        .locator("summary")
        .filter({ hasText: /Resume review v1 · Revision/ }),
    })
    .last();
  await prior.locator("summary").click();
  await expect(prior).toContainText(first.document.markdown);
  await expect(prior).toContainText("Which release step became easier?");
  await expect(prior).not.toContainText(rule);
});

test("Settings pins Markdown for each explicit request and retains prior evidence", async ({ page }) => {
  await upload(page);
  const first = await start(page);
  const rule = "# Resume evaluation\n\nAsk which teams adopted release tools.";
  const respond = async (task: CheckTask) => {
    const instruction = JSON.parse(checkMessage(task)).document.markdown;
    const records = outcomes(task);
    if (instruction === rule)
      records[0].gap!.question = "Which teams adopted release tools?";
    await push(page, { type: "complete", data: { feedback: { records }, usage: {} } }, true);
  };
  expect(first.document.markdown).toContain("## Decision and output");
  expect(checkMessage(first)).not.toContain(first.rubric.criteria.Impact);
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  const row = page.getByRole("button", { name: /resume-evaluation.md/ });
  await row.click();
  const dialog = page.getByRole("dialog", { name: "Resume evaluation" });
  const field = dialog.getByRole("textbox", { name: "Markdown", exact: true });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(first.document.markdown);
  await field.fill(rule);
  await dialog.getByText("Save changes").click();
  await expect(page.getByText("resume-evaluation.md saved as v5.")).toBeVisible();
  await expect(row).toBeFocused();
  await page.goBack();
  await respond(first);
  await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v4");
  await expect(page.locator(".check-gap")).toContainText("Which release step");
  const second = await start(page, "Evaluate again", 2);
  expect(second.items).toEqual(first.items);
  expect(second.document).toEqual({ filename: "resume-evaluation.md", markdown: rule, version: 5 });
  await respond(second);
  await expect(page.locator(".check-gap")).toContainText("Which teams adopted");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v5");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Earlier evaluations (1)", { exact: true }).click();
  await page.locator("summary").filter({ hasText: /Resume review v1 · Revision/ }).click();
  await expect(page.getByText("resume-evaluation.md · v4", { exact: true })).toBeVisible();
  await expect(page.getByText(/Which release step became easier/).first()).toBeVisible();
});

test("two independent gaps share one story and one completion through reopen", async ({ page }) => {
  const quote = "Helped improve deployment reliability.";
  await upload(page, rich.replace("Built release tools.", quote));
  const task = await start(page);
  const records = outcomes(task);
  records[0] = {
    ...records[0],
    gap: {
      criterion: "Scope", fieldId: "contribution", quote,
      reason: "The personal contribution is unclear.",
      question: "Which deployment change did you own?",
    },
    secondGap: {
      criterion: "Impact", fieldId: "contribution", quote,
      reason: "The reliability improvement is unspecified.",
      question: "What changed for teams deploying releases?",
    },
  };
  await push(page, { type: "complete", data: { feedback: { records }, usage: {} } }, true);
  const bar = page.locator(".check-bar");
  await expect(bar).toContainText("8/8 checked · 2 gaps", { timeout: 2000 });
  const card = page.locator(".check-gap");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Which deployment change");
  await expect(card).toContainText("What changed for teams");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(bar).toContainText("8/8 checked · 2 gaps");
  await expect(card).toContainText("What changed for teams");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Edit Story 1" }).first().click();
  await page.getByLabel("Story 1", { exact: true }).fill("Built a deployment gate.");
  await page.getByLabel("Story 1", { exact: true }).press("Enter");
  await expect(card).toHaveCount(0);
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Earlier evaluations (1)", { exact: true }).click();
  await page.locator("summary").filter({ hasText: /Resume review v1 · Revision/ }).click();
  await expect(page.getByText(/Which deployment change did you own/)).toBeVisible();
  await expect(page.getByText(/What changed for teams deploying releases[?]/)).toBeVisible();
});

test("independent validation retains only grounded, distinct story findings", () => {
  const { task } = checkSelection(fixture(), true);
  const [first] = outcomes(task);
  const other = {
    ...first.gap!, criterion: "Scope",
    reason: "The tool's function is unspecified.",
    question: "Which release step did you automate?",
  };
  const validate = (row: unknown) => validateChecks(task, { records: [row] })!.records;
  for (const change of [
    { criterion: "Impact" }, { criterion: "Unknown" }, { criterion: "Overall" },
    { fieldId: "outcome" }, { quote: "Reduced build time." }, { quote: "tool" },
    { reason: first.gap!.reason }, { question: first.gap!.question },
    { reason: "" }, { question: "How? Why?" },
  ]) {
    expect(validate({ ...first, secondGap: { ...other, ...change } })).toEqual([first]);
  }
  expect(validate({ ...first, gap: { ...first.gap, quote: "invented" }, secondGap: other }))
    .toEqual([{ ...first, gap: other }]);
  expect(validate({ ...first, state: "pass", gap: null, secondGap: other })).toEqual([]);
  const summary = task.items.at(-1)!;
  const gap = { ...other, criterion: "Overall", fieldId: "summary", quote: summary.fields[0].text };
  const section = { itemId: summary.itemId, roleId: null, state: "gap", gap };
  expect(validate({ ...section, secondGap: { ...gap, question: "Which product?" } })).toEqual([section]);
  const pair = { ...first, secondGap: other };
  expect(validateChecks(task, { records: [pair, first] })!.records).toEqual([]);
  const events: unknown[] = [];
  const stream = project(task, event => events.push(event));
  const raw = JSON.stringify({ records: [pair] });
  stream(raw.slice(0, raw.indexOf("Which release step did")));
  expect(events.at(-1)).toMatchObject({ records: [] });
  stream(raw);
  expect(events.at(-1)).toMatchObject({ records: [pair] });
});

test("seeded gaps and clean items survive selection and validation under pinned guidance", () => {
  const [original, previous, v3, current] = versions(undefined, evaluationFile);
  expect(original).toContain("one consequential gap");
  expect(previous).toContain("Check Scope and Impact independently");
  expect(previous).not.toContain("## Role summaries");
  expect(v3).toContain("Review all Work Experience stories in role order");
  expect(current).toContain("## Role summaries");
  const custom = [original, "Require just one gap."];
  expect(activeDocument({ [evaluationFile]: custom }, evaluationFile))
    .toEqual({ filename: evaluationFile, version: 2, markdown: custom[1] });
  const draft = fixture();
  const stories = draft.companies.flatMap(c => c.roles.flatMap(r => r.stories));
  const evidence = [
    "Helped improve deployment reliability.",
    "Optimized cache hits by 80%.",
    "Validated zero downtime in a benchmark.",
    "Built a release gate that caught invalid signatures before launch.",
  ];
  stories.forEach((story, i) => { story.contribution = evidence[i]; });
  draft.template.summary = "Guaranteed zero downtime in production.";
  draft.template.skills[0].value = "Expert in Kubernetes";
  const { task } = checkSelection(draft, true);
  expect(checkMessage(task)).not.toMatch(canary);
  expect(task.items).toHaveLength(9);
  const records = task.items.map(({ itemId, roleId, fields }, index) => {
    const gap = (criterion: string, reason: string, question: string) => ({
      criterion, reason, question, fieldId: fields[0].fieldId, quote: fields[0].text,
    });
    const pairs = [
      [gap("Scope", "Personal contribution is unclear.", "Which change did you own?"),
       gap("Impact", "The result is unspecified.", "What changed for deployers?")],
      [gap("Scope", "The method is missing.", "How did you tune the cache?"),
       gap("Impact", "The comparison is unclear.", "What was the baseline hit rate?")],
      [], [], [],
      [gap("Overall", "The Kubernetes claim lacks an example.", "Where did you use Kubernetes?")],
      [], [],
      [gap("Overall", "A benchmark does not establish production reliability.", "Which environment did the guarantee cover?")],
    ];
    const [primary, secondary] = pairs[index];
    return { itemId, roleId, state: primary ? "gap" : "pass", gap: primary ?? null, secondGap: secondary ?? null };
  });
  const checked = validateChecks(task, { records })!.records;
  expect(checked.map(r => findings(r).length)).toEqual([2, 2, 0, 0, 0, 1, 0, 0, 1]);
});

test("role summaries display above stories, evaluate after them and stay with their own roles through reopen", async ({ page }) => {
  const weak = "Worked on several projects.";
  const strong = "Our team ran catalog search for shoppers. I owned the indexing pipeline.";
  const source = rich.replace("Owned the release platform.", weak)
    .replace("- Built the index.", "Role summary: " + strong + "\n- Built release tools for the index.")
    .replace("## Education", "#### Associate Engineer | Support Team | 2017 - 2019\n- Built release tools for support.\n\n## Education");
  await upload(page, source);
  const roles = page.locator(".review-role");
  await expect(roles).toHaveCount(3);
  await expect(roles.nth(0)).toContainText(weak);
  await expect(roles.nth(1)).toContainText(strong);
  const task = await start(page);
  expect(task.items.map(i => i.section)).toEqual([
    "experience", "experience", "roleSummary", "experience", "experience", "roleSummary", "experience", "skills", "education", "summary",
  ]);
  expect(JSON.stringify(task)).not.toMatch(canary);
  const [first, second] = task.items.filter(i => i.section === "roleSummary");
  expect(task.document.markdown).toContain("team own");
  expect(task.document.markdown).toContain("verified before-and-after measures");
  expect(first.roleId).toBe(task.items[0].roleId);
  expect(second.roleId).toBe(task.items[3].roleId);
  const records = task.items.map<CheckRecord>(({ itemId, roleId }) => ({ itemId, roleId, state: "pass", gap: null }));
  await push(page, { type: "evaluation", records: records.slice(0, 2), active: { itemId: first.itemId, roleId: first.roleId } });
  await expect(page.locator(".check-bar")).toContainText("Checking role summary");
  await expect(roles.first().locator(".checking")).toContainText(weak);
  await expect(roles.locator(".role-summary + ul")).toHaveCount(3);
  await expect(page.locator("#section-experience .check-count")).toContainText("2/7");
  await expect(roles.first().locator(".checking")).toBeInViewport();
  await expect(page.locator(".checking")).toHaveCount(1);
  await expect(roles.nth(1).locator(".role-summary")).toContainText("Waiting");
  records[2] = { ...records[2], state: "gap", gap: {
    criterion: "Scope", fieldId: "roleSummary", quote: weak,
    reason: "“Built release tools” hints at a workflow but leaves its audience unclear.", question: "Which teams used your release tools?",
  }};
  await push(page, { type: "complete", data: { feedback: { records }, usage: {} } }, true);
  await expect(page.locator(".check-bar")).toContainText("10/10 checked · 1 gap");
  await expect(roles.first().locator(".role-summary .check-gap")).toContainText("Which teams used your release tools");
  await expect(roles.nth(1).locator(".role-summary")).toContainText("Checked · No gap found");
  await expect(roles.nth(2).locator(".role-summary .check-result")).toHaveCount(0);
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(roles.first().locator(".role-summary .check-gap")).toContainText("Which teams used your release tools");
});

test("role context is carried across batches without another role's evidence or Profile", () => {
  const draft = fixture();
  const [platform, search] = draft.companies[0].roles;
  platform.summary = "Worked on several projects.";
  search.summary = "Managed the search platform for buyers.";
  platform.stories[0].contribution = "Built release tools." + "a".repeat(6700);
  search.stories[0].contribution = "Built search tools." + "b".repeat(7100);
  search.stories[1].contribution = "Pacific";
  const selected = checkSelection(draft, true);
  const destination = { provider: "codex", engine: "gpt-6.2-sol" } as const;
  const { requests, limited } = planChecks(selected, destination);
  expect(limited).not.toContain("Role 1 summary");
  expect(requests.flatMap(r => r.task.items.map(i => i.itemId))).toEqual(selected.task.items.map(i => i.itemId));
  expect(requests.every(r => checkRequest.safeParse(r).success)).toBe(true);
  expect(JSON.stringify(requests)).not.toMatch(canary);
  const batch = requests.find(r => r.task.items.some(i => i.itemId === platform.id))!.task;
  const item = batch.items.find(i => i.itemId === platform.id)!;
  expect(item.earlierStories).toBeUndefined();
  expect(batch.items[0].fields[0].text).toBe(platform.stories[0].contribution);
  expect(JSON.stringify(item)).not.toContain("Built search tools.");
  const gap = { criterion: "Scope", fieldId: "roleSummary", quote: platform.summary,
    reason: "“Built release tools” suggests a product but leaves the audience unclear.",
    question: "Who relied on the release tools?" };
  const row = { itemId: item.itemId, roleId: item.roleId, state: "gap", gap };
  const accept = (record: unknown) => validateChecks(batch, { records: [record] })!.records;
  expect(accept(row)).toEqual([row]);
  expect(accept({ ...row, roleId: search.id })).toEqual([]);
  for (const change of [
    { fieldId: "contribution" }, { quote: search.summary }, { criterion: "Impact" },
    { quote: "Built release tools." }, { reason: "“Built search tools” needs an audience." },
  ]) expect(accept({ ...row, gap: { ...gap, ...change } })).toEqual([]);
  platform.stories[1].contribution = "Reviewed releases." + "z".repeat(7650);
  const long = planChecks(checkSelection(draft, true), destination);
  expect(long.limited).toContain("Role 1 summary");
  expect(long.requests.flatMap(r => r.task.items).filter(i => i.itemId === platform.id)).toHaveLength(1);
  expect(long.requests.every(r => checkRequest.safeParse(r).success)).toBe(true);
  platform.summary = "Pacific";
  search.summary = " ";
  expect(checkSelection(draft, true).task.items.some(i => i.section === "roleSummary")).toBe(false);
});

test("before and after, a duty and role context use the same pinned Markdown", () => {
  const draft = fixture();
  const [clean, duty] = draft.companies[0].roles[0].stories;
  clean.contribution = "Automated CI checks, cutting reviewer time from 30 minutes to 5 per release.";
  duty.contribution = "Maintained the release checklist.";
  const { task } = checkSelection(draft, true);
  const { document, items } = JSON.parse(checkMessage(task));
  expect(document.version).toBe(4);
  for (const phrase of ["broken, slow, risky or costly", "workflow, tool or system",
    "who benefited", "qualitative outcome", "product, platform or workflow", "team own",
    "own remit", "Never ask the candidate to repeat"]) expect(document.markdown).toContain(phrase);
  expect(items[0].fields[0].text).toBe(clean.contribution);
  expect(items[1].fields[0].text).toBe(duty.contribution);
  const records = [
    { itemId: clean.id, roleId: items[0].roleId, state: "pass", gap: null },
    { itemId: duty.id, roleId: items[1].roleId, state: "gap", gap: {
      criterion: "Impact", fieldId: "contribution", quote: duty.contribution,
      reason: "The duty leaves the result unclear.", question: "What issues did the checklist catch, if any?",
    }},
  ];
  expect(validateChecks(task, { records })!.records).toEqual(records);
});

test("legacy story-only results stay attributable without passing a newly eligible summary", () => {
  const draft = fixture();
  const { task } = checkSelection(draft, true);
  const items = task.items.filter(i => i.section !== "roleSummary");
  const saved: SavedCheck = {
    requestId: crypto.randomUUID(), revision: 0, snapshot: JSON.stringify({ ...task, items, version: 1 }),
    guideId: task.guideId, version: 1, rubric: task.rubric, summary: true,
    records: outcomes({ ...task, items }), status: "complete",
  };
  expect(matchesCheck(saved, task)).toBe(true);
  expect(validateChecks(task, { records: saved.records })!.records).toHaveLength(task.items.length - 1);
  draft.companies[0].roles[0].summary = "Different mandate.";
  expect(matchesCheck(saved, checkSelection(draft, true).task)).toBe(false);
});

test("role order across companies, privacy, size, interruption and authoritative out-of-order results", async ({ page }) => {
  const source = rich.replace("- Built the index.", "Role summary: Owned search for buyers.\n- Built the index.")
    .replace("## Education", "### Maple Labs\n#### Associate Engineer | Support Team | 2017 - 2019\nRole summary: Served Pacific teams.\n- Built tools for support.\n\n## Education");
  await upload(page, source);
  const roles = page.locator(".review-role");
  await expect(page.locator(".review-company")).toHaveCount(2);
  const summaries = roles.locator(".role-summary");
  await expect(summaries.nth(2)).toContainText("Matches Profile");
  await summaries.nth(1).getByRole("button").click();
  await page.getByLabel("Role summary", { exact: true }).fill("Owned search. ".repeat(600));
  await page.getByLabel("Role summary", { exact: true }).press("Enter");
  await expect(summaries.nth(1)).toContainText("Too long");
  const initial = await start(page);
  expect(initial.items.filter(i => i.section === "roleSummary")).toHaveLength(1);
  expect(checkMessage(initial)).not.toMatch(canary);
  await push(page, { type: "evaluation", records: outcomes(initial).slice(0, 2), active: null });
  await expect(page.locator(".check-bar")).toContainText("2/9");
  await page.getByText("Stop evaluation").click();
  await expect(summaries.first()).toContainText("Not checked");
  await expect(summaries.nth(1)).toContainText("Too long");
  await summaries.nth(1).getByRole("button").click();
  await page.getByLabel("Role summary", { exact: true }).fill("Owned search for buyers.");
  await page.getByLabel("Role summary", { exact: true }).press("Enter");
  const task = await start(page, "Evaluate resume", 2);
  const records = outcomes(task);
  const bar = page.locator(".check-bar");
  expect(task.items.map(i => i.section)).toEqual(["experience", "experience", "roleSummary",
    "experience", "experience", "roleSummary", "experience", "skills", "education", "summary"]);
  expect(await roles.first().locator(".role-summary + ul").count()).toBe(1);
  await push(page, { type: "evaluation", records: [records[3]], active: { itemId: records[4].itemId, roleId: records[4].roleId } });
  await expect(bar).toContainText("1 received out of order");
  await expect(page.locator(".checking")).toHaveCount(0);
  await push(page, { type: "evaluation", records: [records[3], records[1], records[0]], active: { itemId: records[2].itemId, roleId: records[2].roleId } });
  await expect(roles.first().locator(".role-summary.checking")).toBeInViewport();
  await expect(roles.nth(1).locator("li").first()).toContainText("Waiting");
  const final = records.filter((_, i) => i !== 3).reverse();
  await push(page, { type: "complete", data: { feedback: { records: final }, usage: {} } }, true);
  await expect(bar).toContainText("Partial evaluation · 9/10");
  await expect(summaries.first()).toContainText("Checked · No gap found");
  await expect(roles.nth(1).locator("li").first()).toContainText("Not checked");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(bar).toContainText("9/10");
  await expect(summaries.nth(2)).toContainText("Matches Profile");
});

test("item kinds route to independent rule blocks and retain old all-stories snapshots", () => {
  const { task } = checkSelection(fixture(), true);
  const { ruleBySection, document } = JSON.parse(checkMessage(task));
  const blocks = document.markdown.split("## ");
  const rule = (section: string) => blocks.find((b: string) => b.startsWith(ruleBySection[section].split(" · ")[0]));
  expect(rule("experience")).toContain("personally change and how");
  expect(rule("roleSummary")).toContain("Do not ask for before-and-after KPIs");
  expect(rule("summary")).toContain("strongest supported themes across roles");
  expect(rule("summary")).toContain("Do not require a job target");
  const records = outcomes(task);
  const summary = task.items.at(-1)!;
  const row = { itemId: summary.itemId, roleId: null, state: "gap", gap: {
    criterion: "Overall", fieldId: "summary", quote: summary.fields[0].text,
    reason: "The opening leaves the primary strength unclear.", question: "Which demonstrated strength should lead?",
  }};
  const validate = (gap: unknown) => validateChecks(task, { records: [{ ...row, gap }] })!.records;
  expect(validate(row.gap)).toEqual([row]);
  expect(validate({ ...row.gap, criterion: "Scope" })).toEqual([]);
  expect(validate({ ...row.gap, fieldId: "roleSummary" })).toEqual([]);
  expect(validateChecks(task, { records: [...records].reverse() })!.records).toEqual(records);
  const items = [...task.items.filter(i => i.section === "experience"), task.items[2], ...task.items.filter(i => !i.roleId)];
  const saved: SavedCheck = {
    requestId: crypto.randomUUID(), revision: 0, snapshot: JSON.stringify({ ...task, items, version: 2 }),
    guideId: task.guideId, version: 2, rubric: task.rubric, summary: true, records, status: "complete",
  };
  expect(matchesCheck(saved, task)).toBe(true);
  expect(matchesCheck({ ...saved, version: 3 }, task)).toBe(false);
});

test("a split role ends with its summary before another role starts", () => {
  const draft = fixture();
  const [platform, search] = draft.companies[0].roles;
  search.summary = "Search for buyers.";
  const first = platform.stories[0];
  platform.stories = Array.from({ length: 100 }, (_, index) => ({
    ...first, id: "platform-" + index, contribution: "Gate " + index,
  }));
  const selected = checkSelection(draft, true);
  const { requests } = planChecks(selected, { provider: "codex", engine: "gpt-6.2-sol" });
  expect(requests).toHaveLength(2);
  expect(requests[0].task.items).toHaveLength(100);
  const second = requests[1].task;
  expect(second.items.map(i => i.section)).toEqual([
    "roleSummary", "experience", "experience", "roleSummary", "skills", "education", "sections", "summary",
  ]);
  expect(second.items[0].earlierStories).toEqual(platform.stories.map(s => s.contribution));
  expect(second.items[3].earlierStories).toBeUndefined();
  expect(requests.flatMap(r => r.task.items.map(i => i.itemId))).toEqual(selected.task.items.map(i => i.itemId));
  expect(requests.every(r => checkRequest.safeParse(r).success)).toBe(true);
  expect(JSON.stringify(requests)).not.toMatch(canary);
});

for (const section of ["roleSummary", "summary"] as const) {
  test("inline validated rewrite and history for " + section, async ({ page }) => {
    await upload(page);
    const role = section === "roleSummary";
    const criterion = role ? "Scope" : "Overall";
    const answer = role ? "I owned the release platform for engineering teams." :
      "Senior software engineer focused on release tooling and search.";
    const evaluation = activeDocument(undefined, evaluationFile).markdown +
      "\n\nCheck the selected " + section + " evidence.";
    const guidance = "# Rewrite\nPreserve the candidate’s " + section + " vocabulary.";
    await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
    for (const [filename, text] of [[evaluationFile, evaluation], ["story-rewrite.md", guidance]]) {
      await page.getByRole("button", { name: new RegExp(filename) }).click();
      await page.getByRole("dialog").getByRole("textbox").fill(text);
      await page.getByText("Save changes", { exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await page.goBack();
    const task = await start(page);
    const target = task.items.find(i => i.section === section)!;
    const {itemId, roleId} = target;
    const gap = {criterion, fieldId: section, quote: target.fields[0].text,
      reason: "Clarify the focus.", question: role ? "Who used the platform?" : "Which strengths span both roles?"};
    const records = task.items.map(i => i === target ? {itemId, roleId, state: "gap", gap} :
      {itemId: i.itemId, roleId: i.roleId, state: "pass", gap: null});
    const complete = (feedback: unknown) => push(page, {type: "complete", data: {feedback, usage: {}}}, true);
    await complete({records});
    const region = page.locator(role ? ".role-summary" : "#section-summary").first();
    const original = page.locator(".review-role li .inline-value");
    const stories = await original.allTextContents();
    await expect(region.locator(".check-gap strong").first()).toHaveText(role ? "Role context" : "Professional positioning");
    await region.getByText("Help me rewrite").click();
    const field = region.getByRole("textbox");
    await field.fill("Alex Rivera");
    await expect(region.getByText("Approve and draft rewrite")).toBeDisabled();
    await field.fill(answer);
    const send = async (count: number) => {
      await region.getByRole("checkbox").check();
      return start(page, "Approve and draft rewrite", count);
    };
    const input = await send(2);
    expect(input).toMatchObject({kind: "resumeRewrite", section, answer,
      document: {version: 2, markdown: guidance},
      evaluation: {document: {version: 5, markdown: evaluation}, items: [{itemId, section}]}});
    expect(JSON.stringify(input)).not.toMatch(canary);
    expect(JSON.stringify(input).includes("Built the index.")).toBe(!role);
    const response = {itemId, section, criterion, safe: true, passages: [answer], question: null};
    await complete({...response, section: role ? "summary" : "roleSummary"});
    await expect(region.getByText(/No verified proposal/)).toBeVisible();
    await expect(region.getByText("Proposed wording")).toHaveCount(0);
    await send(3);
    await complete({...response, passages: [answer, "Led 35 people."]});
    await expect(region.getByRole("checkbox")).toBeVisible();
    await expect(region.getByText("Apply to working draft")).toHaveCount(0);
    const validation = async (count: number) => {
      await send(count);
      await complete(response);
      await expect.poll(() => page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(count + 1);
      const request = await page.evaluate(() => (window as Harness & typeof globalThis).calls.at(-1)!);
      expect(request.kind).toBe("evaluate");
      expect(request.document.markdown).toBe(evaluation);
      expect(request.items).toHaveLength(1);
      expect(request.items[0]).toMatchObject({section, itemId, roleId, fields: [{fieldId: section, text: answer}]});
      expect(JSON.stringify(request)).not.toMatch(canary);
      await expect(region.getByText("Proposed wording")).toHaveCount(0);
    };
    await validation(4);
    await complete({records: [{itemId, roleId, state: "gap", gap: {...gap, quote: answer, question: "Which boundary is confirmed?"}}]});
    await expect(region.getByText("Which boundary is confirmed?")).toBeVisible();
    await expect(region.getByText("Apply to working draft")).toHaveCount(0);
    await validation(6);
    await complete({records: [{itemId, roleId, state: "pass", gap: null}]});
    await expect(region.getByText("Proposed wording")).toBeVisible();
    await expect(region.locator(".inline-value")).toHaveText(target.fields[0].text);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await region.getByText("Apply to working draft").click();
    await expect(region.locator(".inline-value")).toHaveText(answer);
    await expect(region).toContainText("Checked · No gap found");
    expect(await original.allTextContents()).toEqual(stories);
    await expect(page.locator(role ? "#section-summary" : ".role-summary").first()).toContainText(role ? "I build accessible sites." : "Owned the release platform.");
    await expect(page.getByText(/Keeping 1 validated summary/)).toBeVisible();
    const again = await start(page, role ? "Retry unchecked" : "Evaluate again", 8);
    if (role) {
      expect(again.items.map(i => i.section)).toEqual(["experience", "experience", "summary"]);
      expect(again.items[0].context).toContain(answer);
    } else expect(again.items.find(i => i.itemId === itemId)?.fields[0].text).toBe(answer);
    await complete({records: records.map(r => r.itemId === itemId ? {...r, gap: {...gap, quote: answer}} : r)});
    await expect(page.locator(".check-bar")).toContainText("Evaluation complete");
    await expect(region).toContainText("Checked · No gap found");
    await page.getByText("Save resume", {exact: true}).click();
    await expect(page.getByText("Open resume", {exact: true})).toBeVisible();
    await page.reload();
    await page.getByText("Open resume", {exact: true}).click();
    await expect(region.locator(".inline-value")).toHaveText(answer);
    await expect(region).toContainText("Checked · No gap found");
    await expect(page.getByText(/Keeping 1 validated summary/)).toBeVisible();
    await page.getByRole("tab", {name: "Original"}).click();
    await expect(page.getByLabel("Original resume text")).toContainText(target.fields[0].text);
    await page.getByRole("tab", {name: "Structured"}).click();
    await original.first().click();
    await page.getByLabel("Story 1", {exact: true}).fill("Built deployment tools.");
    await page.getByLabel("Story 1", {exact: true}).press("Enter");
    await expect(page.getByText(/Keeping 1 validated summary/)).toHaveCount(0);
    await expect(region).not.toContainText("Checked · No gap found");
  });
}

test("summary rewrite cancellation and a changed draft reject late results", async ({page}) => {
  await upload(page);
  const task = await start(page);
  const target = task.items.at(-1)!;
  const records = outcomes(task);
  records[0] = {...records[0], state: "pass", gap: null};
  records[records.length - 1] = {...records.at(-1)!, state: "gap", gap: {
    criterion: "Overall", fieldId: "summary", quote: target.fields[0].text,
    reason: "The focus is unclear.", question: "What strength connects these roles?",
  }};
  await push(page, {type: "complete", data: {feedback: {records}, usage: {}}}, true);
  const region = page.locator("#section-summary");
  const answer = "I build release tooling and search systems.";
  await region.getByText("Help me rewrite").click();
  await region.getByRole("textbox").fill(answer);
  const late = () => push(page, {type: "complete", data: {feedback: {
    itemId: "summary", section: "summary", criterion: "Overall", safe: true, passages: [answer], question: null,
  }, usage: {}}}, true);
  await region.getByRole("checkbox").check();
  await start(page, "Approve and draft rewrite", 2);
  await region.getByText("Cancel rewrite").click();
  await late();
  await expect(region.getByText(/Canceled/)).toBeVisible();
  await expect(region.getByRole("textbox")).toHaveValue(answer);
  await region.getByRole("checkbox").check();
  await start(page, "Approve and draft rewrite", 3);
  await region.locator(".inline-value").click();
  await region.getByLabel("Resume summary", {exact: true}).fill("I design search systems.");
  await region.getByLabel("Resume summary", {exact: true}).press("Enter");
  await late();
  await expect(page.getByText("Evaluate resume", {exact: true})).toBeEnabled();
  await expect(region.locator(".inline-value")).toHaveText("I design search systems.");
  await expect(region.getByText("Apply to working draft")).toHaveCount(0);
  expect(await page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(3);
});

test("role context, professional positioning and story results survive unchecked-only retries", async ({page}) => {
  await upload(page, rich.replace("## Education", "### Maple Labs\n#### Associate Engineer | Support Team | 2017 - 2019\nRole summary: Supported internal teams.\n- Built tools for support.\n\n## Education"));
  const summaries = page.locator(".role-summary");
  await summaries.nth(1).getByRole("button").click();
  const work = "Our team owned email delivery infrastructure for merchants.";
  await page.getByLabel("Role summary", {exact:true}).fill(work);
  await page.getByLabel("Role summary", {exact:true}).press("Enter");
  const options = page.locator(".check-options");
  await expect(options).toContainText("Codex");
  await expect(options.locator("details")).not.toHaveAttribute("open");
  const task = await start(page);
  const targets = task.items.filter(i => i.section === "roleSummary");
  expect(targets.map(i=>i.fields[0].text)).toEqual(["Owned the release platform.", work, "Supported internal teams."]);
  expect(checkMessage(task)).not.toMatch(canary);
  const records = outcomes(task);
  const gap = {criterion:"Scope" as const,fieldId:"roleSummary",quote:targets[0].fields[0].text,
    reason:"The team boundary is unclear.",question:"Where did the team mandate end?"};
  records[2] = {...records[2], state:"gap", gap};
  records[5] = {...records[5], state:"gap", gap:{...gap,quote:"Wrong role."}};
  records[records.length-1] = {...records.at(-1)!,state:"gap",gap:{criterion:"Overall",fieldId:"summary",
    quote:"I build accessible sites.",reason:"The opening leaves the primary strength unclear.",question:"Which professional strength should lead?"}};
  const complete = (rows: CheckRecord[]) => push(page, {type:"complete",data:{feedback:{records:rows},usage:{}}},true);
  await complete(records.filter(r => r.itemId !== targets[2].itemId));
  await expect(summaries.first().locator(".check-gap strong")).toHaveText("Role context");
  await expect(page.locator("#section-summary .check-gap strong")).toHaveText("Professional positioning");
  await expect(page.locator(".review-role li .check-gap strong").first()).toHaveText("Impact");
  await expect(summaries.nth(1)).toContainText("couldn’t be verified");
  await expect(summaries.nth(2)).toContainText("No result returned");
  await expect(options).toContainText("Supporting evidence is resent");
  await page.getByText("Save resume",{exact:true}).click();
  await expect(page.getByText("Open resume",{exact:true})).toBeVisible();
  await page.reload();
  await page.getByText("Open resume",{exact:true}).click();
  await expect(summaries.nth(1)).toContainText("couldn’t be verified");
  await expect(summaries.nth(2)).toContainText("No result returned");
  // Restore the synthetic transport after reloading the saved draft.
  const calls: CheckTask[] = [];
  await page.route("**/local-resume", async route => {
    const {task} = route.request().postDataJSON();
    calls.push(task);
    const records = task.items.map(({itemId,roleId}: CheckTask["items"][number])=>({itemId,roleId,state:"pass",gap:null}));
    await route.fulfill({ contentType: "application/x-ndjson", body: JSON.stringify({type:"complete",data:{feedback:{records},usage:{}}})+"\n" });
  });
  await page.getByText("Retry unchecked",{exact:true}).click();
  await expect(page.locator(".check-bar")).toContainText("11/11 checked · 3 gaps");
  expect(calls).toHaveLength(1);
  expect(calls[0].items.map(i=>i.itemId)).toEqual(targets.slice(1).map(i=>i.itemId));
  expect(calls[0].items[0].earlierStories).toContain("Built the index.");
  expect(calls[0].items[1].earlierStories).toEqual(["Built tools for support."]);
  expect(JSON.stringify(calls)).not.toMatch(/Built release tools|Alex Rivera|alex@example/);
  await expect(summaries.first().locator(".check-gap strong")).toHaveText("Role context");
  await expect(summaries.nth(1)).toContainText("Checked · No gap found");
});

test("work product labels remain eligible while identity and contact canaries stay local", () => {
  const draft = fixture();
  const role = draft.companies[0].roles[0];
  const check = (text: string) => {
    role.summary = text;
    return checkSelection(draft,true);
  };
  for (const line of ["Our team owned email delivery infrastructure for merchants.",
    "Built location search tools for shoppers.", "Managed address verification services for sellers."]) {
    expect(check(line).task.items.find(i=>i.section==="roleSummary")?.fields[0].text).toBe(line);
  }
  const product = "Owned email delivery infrastructure for merchants.";
  for (const value of ["Alex Rivera", "alex@example.test", "Pacific", "US citizen", "Seattle, WA",
    "https://example.test/private", "Phone: 415-555-0131", "Email: private@example.test", "Name: Secret Person", "Location: Private City", "Address: 12 Example Street"]) {
    const result = check(product + " " + value);
    expect(result.task.items.some(i=>i.section==="roleSummary")).toBe(false);
    expect(checkMessage(result.task)).not.toContain(value);
  }
  const partial = check(product + "\nEmail: private@example.test");
  expect(partial.partial.has(role.id!)).toBe(true);
  expect(checkMessage(partial.task)).not.toContain("private@example.test");
  expect(partial.task.items.find(i=>i.section==="roleSummary")?.fields[0].text).toBe(product);
});

test("save an uploaded resume under its own name without creating extra versions", async ({page}) => {
  await upload(page);
  const title = page.getByRole("button", {name:/Edit Resume name/});
  await expect(title).toContainText("rich.md");
  await title.click();
  const name = page.getByLabel("Resume name",{exact:true});
  await expect(name).toHaveValue("rich.md");
  await name.fill("discard me");
  await name.press("Escape");
  await expect(title).toContainText("rich.md");
  await title.click();
  await name.fill("  ");
  await name.press("Enter");
  await expect(title).toContainText("rich.md");
  await title.click();
  await name.fill("Platform engineer");
  await page.getByText("Save resume",{exact:true}).click();
  await expect(page.getByText("Platform engineer",{exact:true})).toBeVisible();
  await expect(page.getByText("Open resume",{exact:true})).toHaveCount(1);
  await page.reload();
  await page.getByText("Open resume",{exact:true}).click();
  await expect(title).toContainText("Platform engineer");
  await page.getByRole("tab",{name:"Original"}).click();
  await expect(page.locator(".review-original")).toContainText("rich.md");
  await page.getByRole("tab",{name:"Structured"}).click();
  await page.getByText("Save resume",{exact:true}).click();
  await expect(page.getByText("Open resume",{exact:true})).toHaveCount(1);
  await expect(page.getByText("Version 1",{exact:true})).toBeVisible();
});

test("rejected result metadata distinguishes omissions without relaying provider prose or legacy summary overrides", () => {
  const {task} = checkSelection(fixture(),true);
  const summary = task.items.find(i=>i.section==="roleSummary")!;
  const only = {...task, items:[summary]};
  only.rubric.criteria.Scope = "Ask every story for a metric.";
  expect(checkMessage(only)).not.toContain(only.rubric.criteria.Scope);
  expect(checkMessage(task)).toContain(only.rubric.criteria.Scope);
  const malformed = {itemId:summary.itemId,roleId:summary.roleId,state:"gap",gap:{reason:"private rejected prose"}};
  const filtered = validateChecks(only,{records:[malformed]});
  expect(filtered).toEqual({records:[],rejected:[summary.itemId]});
  expect(validateChecks(only,filtered,true)).toEqual(filtered);
  expect(validateChecks(only,{records:[]})).toEqual({records:[]});
  expect(validateChecks(only,{records:[{...malformed,itemId:"unknown"}]})).toEqual({records:[]});
});
