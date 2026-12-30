import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { connectSyntheticAgents } from "./profiles";
import { checkSelection } from "../resume/checkSelection";
import {
  findings,
  checkRequest,
  checkMessage,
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
  expect(task.items[0].roleId).not.toEqual(task.items[2].roleId);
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
  const [first, second, third] = outcomes(task);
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
    "1/4",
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
  await expect(page.locator(".check-bar")).toContainText("1/7");
  await page.getByText("Resume updates").click();
  await expect(page.locator(".check-bar")).toContainText("7/7");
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
  await expect(page.locator(".check-bar")).toContainText("7/7");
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
    "Partial evaluation · 1/7",
  );
  await start(page, "Retry evaluation", 2);
  await push(page, { type: "evaluation", records, active: null });
  await expect(page.locator(".check-gap")).toHaveCount(1);
  await page.getByText("Stop evaluation").click();
  await expect(page.locator(".check-bar")).toContainText("stopped · 1/7");
  await start(page, "Retry evaluation", 3);
  await push(page, { type: "evaluation", records, active: null });
  await expect(page.locator(".check-gap")).toHaveCount(1);
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("stopped · 1/7");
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
  await expect(page.locator(".check-bar")).toContainText("stopped · 0/7");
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
  await expect(page.locator(".check-bar")).toContainText("7/7");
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
  await expect(page.getByText("resume-evaluation.md saved as v3.")).toBeVisible();
  await expect(row).toBeFocused();
  await page.goBack();
  await respond(first);
  await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v2");
  await expect(page.locator(".check-gap")).toContainText("Which release step");
  const second = await start(page, "Evaluate again", 2);
  expect(second.items).toEqual(first.items);
  expect(second.document).toEqual({ filename: "resume-evaluation.md", markdown: rule, version: 3 });
  await respond(second);
  await expect(page.locator(".check-gap")).toContainText("Which teams adopted");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v3");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Earlier evaluations (1)", { exact: true }).click();
  await page.locator("summary").filter({ hasText: /Resume review v1 · Revision/ }).click();
  await expect(page.getByText("resume-evaluation.md · v2", { exact: true })).toBeVisible();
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
  await expect(bar).toContainText("7/7 checked · 2 gaps", { timeout: 2000 });
  const card = page.locator(".check-gap");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Which deployment change");
  await expect(card).toContainText("What changed for teams");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(bar).toContainText("7/7 checked · 2 gaps");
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
  const [original, current] = versions(undefined, evaluationFile);
  expect(original).toContain("one consequential gap");
  expect(current).toContain("Check Scope and Impact independently");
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
  expect(task.items).toHaveLength(8);
  const records = task.items.map(({ itemId, roleId, fields }, index) => {
    const gap = (criterion: string, reason: string, question: string) => ({
      criterion, reason, question, fieldId: fields[0].fieldId, quote: fields[0].text,
    });
    const pairs = [
      [gap("Scope", "Personal contribution is unclear.", "Which change did you own?"),
       gap("Impact", "The result is unspecified.", "What changed for deployers?")],
      [gap("Scope", "The method is missing.", "How did you tune the cache?"),
       gap("Impact", "The comparison is unclear.", "What was the baseline hit rate?")],
      [], [],
      [gap("Overall", "The Kubernetes claim lacks an example.", "Where did you use Kubernetes?")],
      [], [],
      [gap("Overall", "A benchmark does not establish production reliability.", "Which environment did the guarantee cover?")],
    ];
    const [primary, secondary] = pairs[index];
    return { itemId, roleId, state: primary ? "gap" : "pass", gap: primary ?? null, secondGap: secondary ?? null };
  });
  const checked = validateChecks(task, { records })!.records;
  expect(checked.map(r => findings(r).length)).toEqual([2, 2, 0, 0, 1, 0, 0, 1]);
});
