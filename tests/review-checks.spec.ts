import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { connectSyntheticAgents } from "./profiles";
import { checkSelection, planChecks, relatedRecheck, relatedResult, retryChecks, rewriteCheck, summaryCheck, withPriorFindings } from "../resume/checkSelection";
import {
  carryReport,
  findings,
  checkRequest,
  checkMessage,
  matchesCheck,
  type SavedCheck,
  validateChecks,
  checkOutput,
  type CheckTask,
  type CheckRecord,
  type Report,
} from "../resume/checks";
import { activeDocument, evaluationFile, versions } from "../resume/documents";
import { normalizeImport } from "../resume/recognition";
import { prepare } from "../resume/Sharing";
import { project, observe } from "../local/progress";

const rich = readFileSync("tests/fixtures/rich.markdown", "utf8");
const canary =
  /Alex Rivera|alex@example|555-0131|Seattle|Pacific|US citizen|https:|Northern Lights/;
function checkEnvelope(task: CheckTask) {
  return { provider: "codex", engine: "gpt-6.2-sol", task };
}
function fixture() {
  const { fields } = normalizeImport(rich);
  fields.template.sections.push({
    label: "Certifications",
    value: "Certified instructor",
  });
  return { ...fields, revision: 0, receipts: [], findings: [] };
}
function legacyOutcomes(task: CheckTask): CheckRecord[] {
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
function pass({itemId, roleId, fields}: CheckTask["items"][number]): CheckRecord {
  return {itemId, roleId, state:"pass", gap:null,
    ...(roleId ? {review:{summaryState:fields.some(f=>f.fieldId==="roleSummary") ? "pass" : null, verdict:"Clear remit and distinct accomplishments.", recommendations:[]}} : {})};
}
function outcomes(task: CheckTask): CheckRecord[] {
  const records = task.items.map(pass);
  const story = task.items[0].stories![0];
  records[0].state = "gap";
  records[0].review = {
    summaryState:records[0].review!.summaryState,
    verdict:"The release work is clear but its result is uncertain.",
    recommendations:[{action:"refine", evidence:[{storyId:story.storyId, fieldId:story.fields[0].fieldId, quote:story.fields[0].text}],
      reason:"The result for the release team is unclear.", question:"Which release step became easier?"}],
  };
  return records;
}
test("explicit evaluation discloses and sends supported text verbatim", async ({ page }) => {
  const summary = "Managed releases with alex@example.test and @release_team.";
  const story = "Built account recovery workflows. Phone: (212) 555-9876.";
  await upload(page);
  for (const [label, text] of [["Role title", "Senior Account Manager"], ["Role summary", summary], ["Story 1", story]]) {
    await page.getByRole("button", { name: "Edit " + label }).first().click();
    const field = page.getByLabel(label, { exact: true });
    await field.fill(text);
    await field.press("Enter");
  }
  await expect(page.locator(".check-options > small").first()).toBeVisible();
  await expect(page.locator(".check-options > small").first()).toContainText("Profile stays local. Other evaluated text may contain personal details.");
  const task = await start(page);
  expect(task.items[0].fields).toContainEqual({ fieldId: "roleSummary", text: summary });
  expect(task.items[0].stories![0].fields[0].text).toBe(story);
  expect(checkMessage(task)).toContain("Senior Account Manager");
  expect(checkMessage(task)).not.toMatch(/Alex Rivera|Northern Lights|US citizen|Pacific|Seattle/);
});

test("visible wording without a contribution keeps the whole role incomplete", async ({page}) => {
  await upload(page);
  await page.getByText("Resume tools", {exact:true}).click();
  await page.locator(".company-head").first().click();
  await page.getByText("Edit story", {exact:true}).first().click();
  await page.getByRole("textbox", {name:"Contribution", exact:true}).first().fill("");
  await page.getByText("Done editing", {exact:true}).first().click();
  await page.getByText("Back to review", {exact:true}).click();
  const role = page.locator(".review-role").first();
  await expect(role).toContainText("Built release tools.");
  await expect(page.locator(".check-options")).toContainText("Contribution");
  const task = await start(page);
  expect(task.items.filter(i => i.section === "role")).toHaveLength(1);
  expect(checkMessage(task)).not.toContain("Reduced build time.");
  await push(page,{type:"complete",data:{feedback:{records:task.items.map(pass)},usage:{}}},true);
  await expect(page.locator(".check-bar")).toContainText("Partial evaluation");
  await expect(page.locator("#section-experience .check-count")).toContainText("1/2");
  await expect(role).toContainText("Contribution");
  await expect(role).toContainText("Resume tools");
});

test("reopen a fixed dce2640 v5 evaluation without sending a request", async ({page}) => {
  await upload(page);
  const task = await start(page);
  await push(page,{type:"complete",data:{feedback:{records:task.items.map(pass)},usage:{}}},true);
  await expect(page.locator(".check-bar")).toContainText("Evaluation complete");
  await page.getByText("Save resume",{exact:true}).click();
  await expect(page.getByText("Open resume",{exact:true})).toBeVisible();
  const document = {filename:evaluationFile,version:6,markdown:versions(undefined,evaluationFile)[5]};
  await page.evaluate(async document => new Promise<void>(resolve => {
    const db = indexedDB.open("offerbound-resumes");
    db.onsuccess = () => {
      const tx = db.result.transaction("drafts","readwrite");
      const request = tx.objectStore("drafts").openCursor();
      request.onsuccess = () => {
        const cursor = request.result!;
        const draft = cursor.value;
        const role = draft.companies[0].roles[0];
        draft.companies = [{...draft.companies[0],roles:[role]}];
        const story = role.stories[0];
        Object.assign(role, {title:"Account Manager",team:"Platform",dates:"2022",summary:"Managed 5 k accounts.",
          skills:["SQL","Account management"],stories:[story]});
        Object.assign(story, {contribution:"Built tooling with demo@hidden.test for merchants.",context:"",outcome:"",
          wording:"Created tools for merchants.",approved:false});
        Object.assign(draft.template, {skills:[{label:"Phone",value:"SQL"}],education:"",schools:[],summary:"Managed social media ◆ hidden-handle",sections:[]});
        const roleId = role.id;
        const storyId = story.id;
        const items = [
          {section:"role",itemId:roleId,roleId,context:"SQL · Account management",
            fields:[{fieldId:"roleSummary",text:"Managed 5 k accounts."},{fieldId:"heading",text:"Cedar Labs · Account Manager · Platform · 2022"}],
            stories:[{storyId,fields:[{fieldId:"contribution",text:"Built tooling with █ for merchants."}]}]},
          {section:"skills",itemId:"skills",roleId:null,context:"Skills",fields:[{fieldId:"skill-0",text:"SQL"}]},
          {section:"summary",itemId:"summary",roleId:null,context:"Summary",fields:[{fieldId:"summary",text:"Managed social media ◆ hidden-handle"}]},
        ];
        const saved = draft.evaluation;
        const snapshot = JSON.stringify({kind:"evaluate",guideId:"resume-evidence",version:5,rubric:saved.rubric,document,items});
        Object.assign(saved,{version:5,document,snapshot,records:[
          {itemId:roleId,roleId,state:"gap",gap:null,review:{summaryState:"pass",verdict:"Clarify the tooling impact.",
            recommendations:[{action:"refine",reason:"The outcome is unclear.",question:"How did merchants benefit?",
              evidence:[{storyId,fieldId:"contribution",quote:"for merchants."}]}]}},
          {itemId:"skills",roleId:null,state:"pass",gap:null},
          {itemId:"summary",roleId:null,state:"pass",gap:null},
        ]});
        cursor.update(draft);
      };
      tx.oncomplete = () => {db.result.close();resolve();};
    };
  }),document);
  await page.reload();
  await controlProvider(page);
  await page.getByText("Open resume",{exact:true}).click();
  await expect(page.locator(".role-review")).toContainText("How did merchants benefit?");
  await expect(page.locator(".role-review")).toContainText("Limited context");
  expect(await page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(0);
  await page.locator(".role-summary .inline-value").first().click();
  await page.getByLabel("Role summary", {exact:true}).fill("Managed renewals.");
  await page.getByLabel("Role summary", {exact:true}).press("Enter");
  await expect(page.locator(".role-review")).toHaveCount(0);
});

test("saved v5 quotes cannot bridge hidden evidence", () => {
  const draft = fixture();
  draft.companies[0].roles[0].stories[0].contribution = "Built tooling with demo@hidden.test for merchants.";
  const {task} = checkSelection(draft, true, undefined, 5);
  const [row] = outcomes(task);
  const ref = row.review!.recommendations[0].evidence[0];
  expect(ref.quote).toContain("█");
  const checked = () => validateChecks(task, {records:[row]}, false, {savedVersion:5})?.records;
  expect(checked()).toHaveLength(0);
  ref.quote = "for merchants.";
  expect(checked()).toHaveLength(1);
});

test("only reviewed evidence in role order, eligible Summary last", () => {
  const draft = fixture();
  const { task } = checkSelection(draft, true);
  expect(task.items.map(i => i.section)).toEqual(["role","role","skills","education","sections","summary"]);
  expect(task.items[0].stories).toHaveLength(2);
  expect(task.items[0].roleId).not.toEqual(task.items[1].roleId);
  expect(JSON.stringify(checkRequest.parse({provider:"codex",engine:"gpt-6.2-sol",task}))).not.toMatch(canary);
  expect(JSON.stringify(checkSelection(draft, false))).not.toContain("accessible sites");
  const scan = prepare(rich, {profile:false,provider:"codex",engine:"gpt-6.2-sol",current:()=>true},draft.template,true);
  expect(scan.approval?.input.task.summary).toBe(draft.template.summary);
  expect(JSON.stringify(scan.approval!.input)).not.toMatch(canary);
  draft.companies[0].roles[0].stories[0].contribution += " Pacific";
  expect(checkMessage(checkSelection(draft, true).task)).toContain("Built release tools. Pacific");
});

test("unknown, duplicate, cross-role, stale and malformed recommendations cannot pass", () => {
  const {task} = checkSelection(fixture(), true);
  const [first,second] = outcomes(task);
  const review = first.review!;
  const advice = review.recommendations[0];
  const [ref] = advice.evidence;
  const other = task.items[1].stories![0];
  const cross = {storyId:other.storyId,fieldId:"contribution",quote:other.fields[0].text};
  for (const bad of [
    {...first, itemId:"other"}, {...first,roleId:second.roleId}, {...first,state:"pass"},
    {...first,review:null}, {...first,review:{...review,verdict:"x".repeat(221)}},
    ...[{evidence:[cross]}, {evidence:[{...ref,quote:"Reduced build time."}]},
      {action:"combine",evidence:[ref,cross]}, {action:"combine",evidence:[ref,ref]},
      {action:"combine"}, {action:"delete"}, {reason:"“Built the index” duplicates this."},
      {reason:" "}, {question:"Do better"}, {question:"x".repeat(200)+"?"}]
      .map(change=>({...first,review:{...review,recommendations:[{...advice,...change}]}})),
  ]) expect(validateChecks(task,{records:[bad,second]})?.records).toEqual([second]);
  const omit = {...first, review:{...review, recommendations:[{...advice,action:"omit",question:null}]}};
  expect(validateChecks(task,{records:[omit]})?.records).toEqual([omit]);
  expect(validateChecks(task,{records:[first,second,first]})?.records).toEqual([second]);
  task.items[0].stories![0].fields[0].text += " Built release tools.";
  expect(validateChecks(task,{records:[first]})?.records).toEqual([]);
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
  hang?: boolean;
  calls: CheckTask[];
  engines: string[];
  push: (event: unknown, close: boolean) => void;
};
async function upload(page: Page, source = rich) {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  await controlProvider(page);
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
async function controlProvider(page: Page) {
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
      if (w.hang) {
        w.hang = false;
        return new Promise<Response>((_,reject) => options!.signal!.addEventListener("abort",
          () => reject(new DOMException("Stopped","AbortError")), {once:true}));
      }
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
test("Deleting a skill never redirects a click on Go to Rust", async ({ page }) => {
  await upload(page, rich.replace("JavaScript, Go", "JavaScript, Go, Rust")
    .replace("Rust, SQL", "JavaScript, Go, Rust"));
  for (const skills of [page.locator("#section-skills"), page.locator(".review-role").first()]) {
    await skills.getByRole("button", { name: /, JavaScript$/ }).click();
    await skills.getByRole("textbox").fill("");
    await skills.getByRole("button", { name: /, Go$/ }).click();
    await expect(skills.getByRole("button", { name: /, Rust$/ })).toBeVisible();
    await expect(skills.getByRole("button", { name: /, JavaScript$/ })).toHaveCount(0);
  }
});

test("One click toggles Skills while committing a multiline summary", async ({ page }) => {
  await upload(page);
  const summary = page.locator("#section-summary");
  const skills = page.locator("#section-skills > details");
  const text = "Coordinated release testing with engineers and prepared deployment guides. ".repeat(20).trim();
  await summary.locator("button.inline-value").click();
  await summary.getByRole("textbox").fill(text);
  await skills.locator("summary").click();
  await expect(skills).toHaveJSProperty("open", false);
  await expect(skills.locator("summary")).toBeFocused();
  await expect(summary.locator("button.inline-value")).toHaveText(text);
});

test("Structured shortcuts, Follow and findings reveal independent disclosures", async ({ page }) => {
  const detail = " Coordinated deployments with regional teams and documented rollback steps for on-call engineers.".repeat(2);
  await upload(page, rich.replace("Built release tools.", "Built release tools." + detail)
    .replace("Reduced build time.", "Reduced build time." + detail));
  const skills = page.locator("#section-skills > details");
  const work = page.locator("#section-experience > details");
  const stories = work.locator("details.long-story");
  await skills.locator("summary").press("Space");
  await expect(skills.locator(".skill-tag").first()).toBeHidden();
  await expect(stories).toHaveCount(2);
  const first = stories.first().locator("summary");
  await first.press("Enter");
  await expect(first).toBeFocused();
  await expect(stories.first().locator("button")).toBeVisible();
  await expect(stories.last().locator("button")).toBeHidden();
  await first.press("Space");
  await work.locator("summary").first().press("Enter");
  await page.getByRole("link", { name: "Skills", exact: true }).press("Enter");
  await expect(skills.locator(".skill-tag").first()).toBeVisible();
  await expect(work.locator(".review-company")).toBeHidden();

  const task = await start(page);
  const records = outcomes(task);
  const { itemId, roleId } = records[1];
  await push(page, { type: "evaluation", records: [records[0]], active: { itemId, roleId } });
  await expect(work.locator(".checking")).toBeInViewport();
  await push(page, { type: "complete", data: { feedback: { records }, usage: {} } }, true);
  await expect(page.locator(".check-bar")).toContainText("Evaluation complete");
  await work.getByRole("link", { name: "Story 1" }).press("Enter");
  const edit = stories.first().locator("button");
  await expect(edit).toBeInViewport();
  await expect(stories.last().locator("button")).toBeHidden();
  await work.getByText("Guide me through this role").click();
  await expect(stories.first()).toHaveJSProperty("open", true);
  await stories.last().locator("summary").press("Enter");
  await work.getByText("Cancel guide").click();
  await expect(stories.last().locator("button")).toBeVisible();
  await edit.press("Enter");
  const field = work.getByRole("textbox", { name: "Story 1" });
  await field.fill("Edited release tools." + detail);
  await first.click();
  await expect(first).toBeFocused();
  await expect(edit).toBeHidden();
  await first.press("Enter");
  await expect(edit).toHaveText("Edited release tools." + detail);
  await edit.press("Enter");
  await field.fill("Revised release tools." + detail);
  await field.press("Enter");
  await expect(edit).toBeFocused();
  await work.locator("summary").first().press("Space");
  await page.getByRole("link", { name: "Work Experience" }).press("Enter");
  await expect(edit).toBeVisible();
  await expect(edit).toHaveText("Revised release tools." + detail);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

for (const key of ["Tab", "Shift+Tab", "Shorten then Shift+Tab", "Shorten across views", "Tab from role summary", "Click another story"]) {
  test(key + " preserves the adjacent target after editing evaluated experience", async ({ page }) => {
    const detail = " Documented rollback steps with engineers and coordinated staged deployments.".repeat(3);
    await upload(page, rich.replace("Built release tools.", "Built release tools." + detail)
      .replace("Reduced build time.", "Reduced build time." + detail));
    const records = outcomes(await start(page));
    await push(page, { type: "complete", data: { feedback: { records }, usage: {} } }, true);
    await expect(page.locator(".check-bar")).toContainText("Evaluation complete");
    await page.getByRole("link", { name: "Story 1" }).press("Enter");
    const stories = page.locator("details.long-story");
    if (key === "Tab from role summary") {
      await page.getByRole("button", { name: "Edit Role summary" }).first().click();
      const summary = page.getByRole("textbox", { name: "Role summary" });
      await summary.fill("Owned the release tooling.");
      await summary.press("Tab");
      await expect(stories.first().locator("summary")).toBeFocused();
      return;
    }
    if (key === "Click another story") await stories.last().locator("summary").click();
    await stories.first().locator("button").press("Enter");
    const field = page.getByRole("textbox", { name: "Story 1" });
    if (key === "Shorten then Shift+Tab" || key === "Shorten across views") {
      await field.fill("Shortened release story.");
      if (key === "Shorten across views") {
        const original = page.getByRole("tab", { name: "Original" });
        await original.click();
        await original.press("ArrowLeft");
        await expect(field).toHaveValue("Shortened release story.");
        await stories.first().locator("summary").press("Enter");
      } else {
        await field.press("Shift+Tab");
      }
      await expect(page.getByRole("button", { name: "Edit Story 1, Shortened release story." })).toBeFocused();
      return;
    }
    await field.fill("Revised release tools." + detail);
    if (key === "Click another story") {
      await stories.last().locator("button").click();
      await expect(page.getByRole("textbox", { name: "Story 2" })).toBeFocused();
    } else {
      await field.press(key);
      await expect(stories.nth(key === "Tab" ? 1 : 0).locator("summary")).toBeFocused();
    }
    await expect(stories.first().locator("button")).toHaveText("Revised release tools." + detail);
  });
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
  await expect(row).toHaveText(/Built the index/);
  await expect(row).toHaveCount(1);
  expect(
    await row.evaluate((e) => getComputedStyle(e, "::before").animationName),
  ).toBe("none");
  await expect(page.locator(".review-role").first()).toContainText(
    "Which release step",
  );
  await expect(page.locator("#section-profile .check-count")).toHaveCount(0);
  await expect(page.locator("#section-experience .check-count")).toContainText(
    "1/2",
  );
  await expect
    .poll(() =>
      row.evaluate((e) =>
        Math.abs(scrollY - Math.min(
          document.documentElement.scrollHeight - innerHeight,
          scrollY + e.getBoundingClientRect().top + e.clientHeight / 2 -
            (innerHeight + document.querySelector(".check-bar")!.clientHeight +
              Math.max(0, document.querySelector("header")!.getBoundingClientRect().bottom)) / 2,
        )),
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
  await expect(page.locator(".check-bar")).toContainText("1/5");
  await page.getByText("Resume updates").click();
  await expect(page.locator(".check-bar")).toContainText("5/5");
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
  await expect(page.locator(".check-bar")).toContainText("5/5");
  await expect(page.getByText("Evaluate again", { exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Edit Full name" }).click();
  await page.getByLabel("Full name", { exact: true }).fill("New Name");
  await page.getByLabel("Full name", { exact: true }).press("Enter");
  await expect(page.locator('.role-review[data-state="gap"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Edit Story 1" }).first().click();
  await page.getByLabel("Story 1", { exact: true }).fill("Updated tools.");
  await page.getByLabel("Story 1", { exact: true }).press("Enter");
  await expect(page.locator('.role-review[data-state="gap"]')).toHaveCount(0);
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
    "Partial evaluation · 1/5",
  );
  await start(page, "Retry unchecked", 2);
  await push(page, { type: "evaluation", records, active: null });
  await expect(page.locator('.role-review[data-state="gap"]')).toHaveCount(1);
  await page.getByText("Stop evaluation").click();
  await expect(page.locator(".check-bar")).toContainText("stopped · 1/5");
  await start(page, "Retry unchecked", 3);
  await push(page, { type: "evaluation", records, active: null });
  await expect(page.locator('.role-review[data-state="gap"]')).toHaveCount(1);
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("stopped · 1/5");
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
  await expect(page.locator('.role-review[data-state="gap"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Edit Story 1" }).first().click();
  await page.getByLabel("Story 1", { exact: true }).fill("Changed evidence.");
  await page.getByLabel("Story 1", { exact: true }).press("Enter");
  await expect(page.locator(".check-bar")).toHaveCount(0);
  await push(
    page,
    { type: "complete", data: { feedback: { records }, usage: {} } },
    true,
  );
  await expect(page.locator('.role-review[data-state="gap"]')).toHaveCount(0);
  await start(page, "Evaluate resume", 2);
  await page.getByText("Pause updates").click();
  await push(page, { type: "evaluation", records, active: null });
  await page.getByText("Stop evaluation").click();
  await expect(page.locator(".check-bar")).toContainText("stopped · 0/5");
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
    .setInputFiles("tests/fixtures/rich.markdown");
  await expect(page.locator("#section-summary")).toContainText(
    "accessible sites",
  );
  await expect(
    page.getByText("Evaluate resume", { exact: true }),
  ).toBeEnabled();
  expect(calls).toEqual(["scan"]);
  await page.getByText("Evaluate resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("5/5");
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator('.role-review[data-state="gap"]')).toHaveCount(1);
  expect(calls).toEqual(["scan", "evaluate"]);
});

test("mapped text, tables, stacked roles and assignments preserve every eligible story", () => {
  for (const file of [
    "plain.txt",
    "table.markdown",
    "stacked.markdown",
    "comma.markdown",
    "rows.markdown",
    "assignments.markdown",
    "compact-assignments.markdown",
  ]) {
    const { fields } = normalizeImport(
      readFileSync("tests/fixtures/" + file, "utf8"),
    );
    const { task } = checkSelection(
      { ...fields, receipts: [], revision: 0, findings: [] },
      false,
    );
    expect(JSON.stringify(task)).not.toMatch(
      /Morgan Lee|Riley Stone|Casey Brook|Jordan Willow|Taylor Quinn|example.test|willow.test|Unclear placement|Uncertain ownership|Unclear ownership|Authorized to work|Maple, OR/,
    );
    expect(
      task.items
        .flatMap(i => (i.stories ?? []).map(s => [i.roleId, s.storyId, s.fields[0].text])),
      file,
    ).toEqual(
      fields.companies.flatMap((c) =>
        c.roles.flatMap((r) =>
          r.stories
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
      records[0].review!.recommendations[0].reason = "Adoption is unclear.";
      records[0].review!.recommendations[0].question = "Which teams adopted the release tools?";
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
  await expect(page.locator('.role-review[data-state="gap"]')).toContainText(
    "Which release step became easier?",
  );
  await page.getByText("Resume tools", { exact: true }).click();
  await page
    .getByText("Resume evaluation runbook · Resume review v1", { exact: true })
    .click();
  await page.getByRole("textbox", { name: "Impact", exact: true }).fill(rule);
  await page.getByText("Save new version", { exact: true }).click();
  await page.getByText("Back to review", { exact: true }).click();
  await expect(page.locator('.role-review[data-state="gap"]')).toHaveCount(0);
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
  await expect(page.locator('.role-review[data-state="gap"]')).toContainText(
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

test("the approved evaluation follows the unchanged v7 and leaves existing overrides pinned", () => {
  const history = versions(undefined, evaluationFile);
  const digest = (text: string) => createHash("sha256").update(text).digest("hex");
  expect(digest(history[6])).toBe("142721e864a2a47885957b749087dab604c7a5b23b253243046859d93cf896ed");
  expect(digest(history[7])).toBe("b1677cffb72aea58fa8005442c529acce8fcb4e5ff8b561b1ac6d22d1f018320");
  const custom = [...history.slice(0, 7), "My review instructions."];
  expect(activeDocument({ [evaluationFile]: custom }, evaluationFile))
    .toEqual({ filename: evaluationFile, version: 8, markdown: custom[7] });
});

test("Settings pins Markdown for each explicit request and retains prior evidence", async ({ page }) => {
  await upload(page);
  const first = await start(page);
  const rule = "# Resume evaluation\n\nAsk which teams adopted release tools.";
  const respond = async (task: CheckTask) => {
    const instruction = JSON.parse(checkMessage(task)).document.markdown;
    const records = outcomes(task);
    if (instruction === rule)
      records[0].review!.recommendations[0].question = "Which teams adopted release tools?";
    await push(page, { type: "complete", data: { feedback: { records }, usage: {} } }, true);
  };
  expect(first.document).toEqual(activeDocument(undefined, evaluationFile));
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
  await expect(page.getByText("resume-evaluation.md saved as v9.")).toBeVisible();
  await expect(row).toBeFocused();
  await page.goBack();
  await respond(first);
  await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v8");
  await expect(page.locator('.role-review[data-state="gap"]')).toContainText("Which release step");
  const earlier = page.locator(".role-review").first();
  await earlier.getByText("Help me rewrite").click();
  await expect(earlier).toContainText("This earlier finding will be checked against resume-evaluation.md v9");
  await earlier.getByText("Cancel",{exact:true}).click();
  const second = await start(page, "Evaluate again", 2);
  expect(second.items).toEqual(first.items);
  expect(second.document).toEqual({ filename: "resume-evaluation.md", markdown: rule, version: 9 });
  await respond(second);
  await expect(page.locator('.role-review[data-state="gap"]')).toContainText("Which teams adopted");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v9");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Earlier evaluations (1)", { exact: true }).click();
  await page.locator("summary").filter({ hasText: /Resume review v1 · Revision/ }).click();
  await expect(page.getByText("resume-evaluation.md · v8", { exact: true })).toBeVisible();
  await expect(page.getByText(/Which release step became easier/).first()).toBeVisible();

  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await row.click();
  await expect(field).toHaveValue(rule);
  await dialog.getByText("Load defaults").click();
  await expect(field).toHaveValue(first.document.markdown);
  await dialog.getByText("Save changes").click();
  await expect(page.getByText("resume-evaluation.md saved as v10.")).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "Back to review" }).click();
  await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v9");
  await controlProvider(page);
  const restored = await start(page, "Evaluate again");
  expect(restored.document).toEqual({ ...first.document, version: 10 });
});

test("legacy per-story findings reopen under the original Markdown", async ({page}) => {
  const remit = "Our team owns deployment for merchants. I own release checks.";
  const stories = ["Built release tools.", "Added release gates.", "Automated rollback."];
  await upload(page,rich.replace("Owned the release platform.",remit)
    .replace("- Reduced build time.","- Added release gates.\n- Automated rollback."));
  const task = await start(page);
  await push(page,{type:"complete",data:{feedback:{records:outcomes(task)},usage:{}}},true);
  await expect(page.locator(".check-bar")).toContainText("5/5");
  await page.getByText("Save resume",{exact:true}).click();
  await expect(page.getByText("Open resume",{exact:true})).toBeVisible();
  const document = {filename:evaluationFile, version:4, markdown:versions(undefined,evaluationFile)[3]} as const;
  const draft = await page.evaluate(async () => {
    const db = indexedDB.open("offerbound-resumes");
    return new Promise<ReturnType<typeof fixture>>(resolve => {
      db.onsuccess = () => {
        const read = db.result.transaction("drafts").objectStore("drafts").getAll();
        read.onsuccess = () => resolve(read.result[0]);
      };
    });
  });
  const old = checkSelection(draft,true,document,3).task;
  const records = legacyOutcomes(old);
  records[0].secondGap = {...records[0].gap!,criterion:"Scope",reason:"Unclear ownership.",question:"Which deployment change did you own?"};
  await page.evaluate(async ({old,records}) => {
    const db = indexedDB.open("offerbound-resumes");
    await new Promise<void>(resolve => {
      db.onsuccess = () => {
        const tx = db.result.transaction("drafts","readwrite");
        const cursor = tx.objectStore("drafts").openCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result!;
          const value = entry.value;
          Object.assign(value.evaluation,{records,document:old.document,version:3,snapshot:JSON.stringify({...old,version:3})});
          entry.update(value);
        };
        tx.oncomplete = () => resolve();
      };
    });
  },{old,records});
  await page.reload();
  await controlProvider(page);
  await page.getByText("Open resume",{exact:true}).click();
  await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v4");
  await expect(page.locator('.role-review[data-state="saved"]').first()).toContainText("Which deployment change");
  await expect(page.locator('.role-review[data-state="saved"]').first()).toContainText("Which release step");
  await expect(page.locator(".check-bar")).toContainText("Saved story review");
  await expect(page.locator(".review-role").first().locator(".role-review + .role-summary + ul")).toHaveCount(1);
  await expect(page.locator(".role-summary .check-gap, .role-summary + ul .check-gap")).toHaveCount(0);
  const fresh = await start(page,"Evaluate again");
  const message = JSON.parse(checkMessage(fresh));
  expect(message.document).toEqual(activeDocument(undefined,evaluationFile));
  expect(message.document.version).toBe(8);
  expect(message.ruleBySection.role).toContain("one verdict per position");
  expect(message.overrides).toEqual({});
  expect(message.items.map((i:{section:string})=>i.section)).toEqual(["role","role","skills","education","summary"]);
  const [role] = fresh.items;
  expect(role.fields).toEqual([{fieldId:"roleSummary",text:remit},{fieldId:"heading",text:expect.stringContaining("Platform Team")}]);
  expect(role.stories!.map(s=>s.fields[0].text)).toEqual(stories);
  const evidence = role.stories!.map(s=>({storyId:s.storyId,fieldId:"contribution",quote:s.fields[0].text}));
  const verdict = "Release ownership is clear. Two launch stories overlap and rollback lacks an outcome.";
  const current = outcomes(fresh);
  current[0].review = {verdict,summaryState:"pass",recommendations:[
    {action:"combine",evidence:evidence.slice(0,2),reason:"Both describe deployment safeguards.",question:null},
    {action:"refine",evidence:[evidence[2]],reason:"The recovery outcome is missing.",question:"What improved for merchants?"}
  ]};
  await push(page,{type:"complete",data:{feedback:{records:current},usage:{}}},true);
  const card = page.locator(".review-role").first();
  await expect(card.locator(".role-review > p")).toHaveText(verdict);
  await expect(card.locator(".role-review li").first()).toContainText("Both describe deployment safeguards.");
  await expect(card).not.toContainText("Which deployment change");
  await expect(card.locator(".role-review li").first().locator("a")).toHaveText(["Story 1","Story 2"]);
  await expect(card.locator(".role-review li").last()).toContainText("What improved for merchants?");
  await card.getByText("Guide me through this role",{exact:true}).click();
  await expect(card.getByRole("textbox")).toHaveAccessibleName("What improved for merchants?");
  await expect(card.locator("blockquote")).toHaveText(stories[2]);
  await card.getByRole("textbox").fill("Merchants recovered without waiting for support.");
  const guide = await start(page,"Confirm and continue",2);
  expect(guide).toMatchObject({verdict,evaluation:{items:[role],document:fresh.document},recommendations:current[0].review.recommendations});
  expect(JSON.stringify(guide)).not.toContain("Which deployment change");
  await push(page,{type:"failed",usage:{}},true);
  await expect(card.getByText("Retry",{exact:true})).toBeVisible();
  expect(await start(page,"Retry",3)).toEqual(guide);
  await push(page,{type:"complete",data:{feedback:{roleId:role.roleId,status:"missing",message:"Clarify the change for merchants.",
    next:{operation:"refine",index:1,question:"Which recovery step changed?"},edits:[]},usage:{}}},true);
  await expect(card.getByRole("textbox")).toHaveAccessibleName("Which recovery step changed?");
  await expect(card.locator("blockquote")).toHaveText(stories[2]);
  await card.getByText("Cancel guide").click();
  await page.getByText("Resume tools",{exact:true}).click();
  await page.getByText("Earlier evaluations (1)",{exact:true}).click();
  await page.locator("summary").filter({hasText:/Resume review v1 · Revision/}).click();
  await expect(page.getByText("resume-evaluation.md · v4",{exact:true})).toBeVisible();
  await expect(page.getByText(/Which deployment change did you own/).first()).toBeVisible();
});

test("independent validation retains only grounded, distinct story findings", () => {
  const { task } = checkSelection(fixture(), true, undefined, 3);
  const [first] = legacyOutcomes(task);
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
  expect(validate({ ...section, secondGap: { ...gap, question: "Which product?" } })).toEqual([]);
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
  const { task } = checkSelection(draft, true, undefined, 3);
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

test("two positions share one employer, one role has linked advice and the other passes cleanly", async ({page}) => {
  const weak = "Worked on several projects.";
  const source = rich.replace("Owned the release platform.", weak)
    .replace("- Built release tools.\n- Reduced build time.", "- Migrated builds to CI, halving wait time.\n- Automated deployment checks.\n- Added checks to deployment.")
    .replace("- Built the index.\n- Maintained search.", "Role summary: I owned catalog search for buyers.\n- Rebuilt indexing to show new products immediately.");
  await upload(page,source);
  if (test.info().project.name === "mobile") {
    await page.getByRole("navigation").getByRole("link", {name:"Settings"}).click();
    await page.getByLabel("Appearance").selectOption("dark");
    await page.goBack();
    await expect(page.locator("html")).toHaveCSS("color-scheme","dark");
  }
  const task = await start(page);
  expect(task.items.map(i=>i.section)).toEqual(["role","role","skills","education","summary"]);
  expect(JSON.stringify(task)).not.toMatch(canary);
  const roles = page.locator(".review-role");
  await expect(page.locator(".review-company")).toHaveCount(1);
  await expect(roles.locator(".role-summary + ul")).toHaveCount(2);
  const records = task.items.map(pass);
  const [role] = task.items;
  const refs = role.stories!.map(s=>({storyId:s.storyId,fieldId:"contribution",quote:s.fields[0].text}));
  records[0].state = "gap";
  records[0].review = {summaryState:"gap",verdict:"The migration is convincing. Deployment ownership is unclear.", recommendations:[
    {action:"rework",evidence:[{storyId:null,fieldId:"roleSummary",quote:weak}],reason:"The team boundary is unclear.",question:"Which part of deployment did the team own?"},
    {action:"keep",evidence:[refs[0]],reason:"Shows a distinct improvement in wait time.",question:null},
    {action:"combine",evidence:refs.slice(1),reason:"Both describe the same deployment checks.",question:null},
  ]};
  await push(page,{type:"evaluation",records:[records[1]],active:null});
  await expect(page.locator(".check-bar")).toContainText("1 received out of order");
  await expect(page.locator(".checking")).toHaveCount(0);
  await push(page,{type:"evaluation",records:[records[0]],active:{itemId:records[1].itemId,roleId:records[1].roleId}});
  await expect(page.locator(".review-role.checking")).toBeInViewport();
  await expect(page.locator("#section-experience .check-count")).toContainText("1/2");
  await push(page,{type:"complete",data:{feedback:{records:records.reverse()},usage:{}}},true);
  await expect(page.locator(".check-bar")).toContainText("2/2 roles");
  const assessment = roles.first().locator(".role-review");
  await expect(assessment).toBeVisible();
  await expect(assessment).toContainText("Which part of deployment");
  await expect(assessment.getByRole("link",{name:"Role summary"})).toHaveAttribute("href","#role-summary-"+role.itemId);
  await expect(roles.locator(".role-summary :is(.check-gap,.check-result), .role-summary + ul .check-gap")).toHaveCount(0);
  await expect(roles.first().locator(".role-guide + .role-summary + ul")).toHaveCount(1);
  await expect(roles.last().locator(".role-review + .role-summary + ul")).toHaveCount(1);
  await expect(roles.first().locator(".role-review li")).toHaveCount(3);
  await expect(roles.last().locator(".role-review")).toContainText("Clear remit");
  await expect(roles.last().locator(".role-review li")).toHaveCount(0);
  await expect(roles.last()).toContainText("Clear remit");
  await expect(roles.first().locator(".role-review button")).toHaveCount(0);
  const combine = roles.first().locator(".role-review li").last();
  for (const [i,ref] of refs.slice(1).entries()) await expect(combine.locator("a").nth(i)).toHaveAttribute("href","#story-"+ref.storyId);
  await expect(roles.first().locator(".role-summary")).toContainText(weak);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.evaluate(()=>(window as Harness & typeof globalThis).calls.length)).toBe(1);
  await roles.first().scrollIntoViewIfNeeded();
  await page.screenshot({path:test.info().outputPath("role-review.png"),fullPage:true});
  await page.getByText("Save resume",{exact:true}).click();
  await page.getByText("Open resume",{exact:true}).click();
  await expect(roles.first()).toContainText("Which part of deployment");
  await expect(roles.first().locator(".role-summary + ul > li")).toHaveCount(3);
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
  expect(JSON.stringify(requests)).not.toMatch(/Alex Rivera|alex@example|555-0131|Seattle|US citizen|https:|Northern Lights/);
  const searchItem = requests.flatMap(r => r.task.items).find(i => i.itemId === search.id)!;
  expect(searchItem.stories![1].fields).toContainEqual({ fieldId: "contribution", text: "Pacific" });
  const batch = requests.find(r => r.task.items.some(i => i.itemId === platform.id))!.task;
  const item = batch.items.find(i => i.itemId === platform.id)!;
  expect(item.earlierStories).toBeUndefined();
  expect(batch.items[0].stories![0].fields[0].text).toBe(platform.stories[0].contribution);
  expect(JSON.stringify(item)).not.toContain("Built search tools.");
  platform.stories[1].contribution = "Reviewed releases." + "z".repeat(7650);
  const long = planChecks(checkSelection(draft, true), destination);
  expect(long.oversized).toContain("Role 1");
  expect(long.requests.flatMap(r => r.task.items).filter(i => i.itemId === platform.id)).toHaveLength(0);
  expect(long.requests.every(r => checkRequest.safeParse(r).success)).toBe(true);
  platform.summary = "Pacific";
  search.summary = " ";
  const summaries = checkSelection(draft, true).task.items.flatMap(i => i.fields.filter(f => f.fieldId === "roleSummary"));
  expect(summaries).toEqual([{ fieldId: "roleSummary", text: "Pacific" }]);
});

test("before and after, a duty and role context use the same pinned Markdown", () => {
  const draft = fixture();
  const [clean, duty] = draft.companies[0].roles[0].stories;
  clean.contribution = "Automated CI checks, cutting reviewer time from 30 minutes to 5 per release.";
  duty.contribution = "Maintained the release checklist.";
  const { task } = checkSelection(draft, true);
  const { document, items } = JSON.parse(checkMessage(task));
  expect(document.version).toBe(8);
  for (const phrase of ["问题、职责边界、本人行动和方法", "受益对象和可核实的变化", "具体的定性成果同样有效", "同一个事实只问一次"])
    expect(document.markdown).toContain(phrase);
  expect(items[0].stories[0].fields[0].text).toBe(clean.contribution);
  expect(items[0].stories[1].fields[0].text).toBe(duty.contribution);
});

test("legacy story-only results stay attributable without passing a newly eligible summary", () => {
  const draft = fixture();
  const { task } = checkSelection(draft, true, undefined, 3);
  const items = task.items.filter(i => i.section !== "roleSummary");
  const saved: SavedCheck = {
    requestId: crypto.randomUUID(), revision: 0, snapshot: JSON.stringify({ ...task, items, version: 1 }),
    guideId: task.guideId, version: 1, rubric: task.rubric, summary: true,
    records: legacyOutcomes({ ...task, items }), status: "complete",
  };
  expect(matchesCheck(saved, task)).toBe(true);
  expect(validateChecks(task, { records: saved.records })!.records).toHaveLength(task.items.length - 1);
  draft.companies[0].roles[0].summary = "Different mandate.";
  expect(matchesCheck(saved, checkSelection(draft, true, undefined, 3).task)).toBe(false);
});

test("invalid role and missing Summary retry in order with disclosed context", async ({page}) => {
  await upload(page);
  const initial = await start(page);
  const records = outcomes(initial);
  await push(page,{type:"complete",data:{feedback:{records:[records[0],{...records[1],review:null},records[2],records[3]]},usage:{}}},true);
  await expect(page.locator(".check-bar")).toContainText("Partial evaluation · 3/5");
  await expect(page.locator(".review-role").last()).toContainText("couldn’t be verified");
  await expect(page.locator("#section-summary")).toContainText("No result returned");
  await expect(page.locator(".check-options")).toContainText("Supporting evidence is resent");
  const retry = await start(page,"Retry unchecked",2);
  expect(retry.items.map(i=>i.itemId)).toEqual([initial.items[1].itemId,"summary"]);
  expect(retry.items[1].careerEvidence).toContain("Built release tools.");
  expect(JSON.stringify(retry)).not.toMatch(canary);
  await push(page,{type:"complete",data:{feedback:{records:retry.items.map(pass)},usage:{}}},true);
  await expect(page.locator(".check-bar")).toContainText("5/5 checked");
  await expect(page.locator(".review-role").first()).toContainText("Which release step");
});

test("item kinds retain their section mapping and old all-stories snapshots", () => {
  const { task } = checkSelection(fixture(), true);
  const { ruleBySection, document } = JSON.parse(checkMessage(task));
  expect(ruleBySection.role).toContain("one verdict per position");
  expect(ruleBySection.summary).toContain("Professional positioning");
  expect(document.markdown).toContain("岗位经历按任职段归纳，技能、教育和其他栏目按证据、矛盾与重复检查，最后核对职业摘要");
  expect(document.markdown).toContain("没有职位描述也可以完成评估");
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
  const old = checkSelection(fixture(),true,undefined,3).task;
  const items = [...old.items.filter(i => i.section === "experience"), old.items[2], ...old.items.filter(i => !i.roleId)];
  const saved: SavedCheck = {
    requestId: crypto.randomUUID(), revision: 0, snapshot: JSON.stringify({ ...old, items, version: 2 }),
    guideId: old.guideId, version: 2, rubric: old.rubric, summary: true, records:legacyOutcomes(old), status: "complete",
  };
  expect(matchesCheck(saved, old)).toBe(true);
  expect(matchesCheck({ ...saved, version: 3 }, old)).toBe(false);
});

test("many short stories stay inside their position", () => {
  const draft = fixture();
  const [platform] = draft.companies[0].roles;
  const first = platform.stories[0];
  platform.stories = Array.from({ length: 100 }, (_, index) => ({
    ...first, id: "platform-" + index, contribution: "Gate " + index,
  }));
  const selected = checkSelection(draft, true);
  const { requests } = planChecks(selected, { provider: "codex", engine: "gpt-6.2-sol" });
  expect(requests).toHaveLength(1);
  expect(requests[0].task.items[0].stories).toHaveLength(100);
  expect(requests.flatMap(r => r.task.items.map(i => i.itemId))).toEqual(selected.task.items.map(i => i.itemId));
  expect(requests.every(r => checkRequest.safeParse(r).success)).toBe(true);
  expect(JSON.stringify(requests)).not.toMatch(canary);
});

for (const section of ["roleSummary", "summary"] as const) {
  test("inline validated rewrite and history for " + section, async ({ page }) => {
    const role = section === "roleSummary";
    const longStory = "界".repeat(5500);
    await upload(page, role ? rich : rich.replace("Built the index.", "Built the index. " + longStory)
      .replace("Maintained search.", "Maintained search. " + longStory));
    const criterion = role ? "Scope" : "Overall";
    const answer = role ? "I owned the release platform for engineering teams." :
      "Senior software engineer focused on release tooling and search.";
    const evaluation = activeDocument(undefined, evaluationFile).markdown +
      "\n\nCheck the selected " + section + " evidence.";
    const guidance = role ? "# Rewrite\nPreserve the candidate’s " + section + " vocabulary." : "文".repeat(12000);
    await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
    for (const [filename, text] of [[evaluationFile, evaluation], ["story-rewrite.md", guidance]]) {
      await page.getByRole("button", { name: new RegExp(filename) }).click();
      await page.getByRole("dialog").getByRole("textbox").fill(text);
      await page.getByText("Save changes", { exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await page.goBack();
    const task = await start(page);
    const target = task.items.find(i => i.section === (role ? "role" : section))!;
    const {itemId, roleId} = target;
    const gap = {criterion, fieldId: section, quote: target.fields[0].text,
      reason: "Clarify the focus.", question: role ? "Who used the platform?" : "Which strengths span both roles?"};
    function finding(quote: string, question: string) {
      return role ? {itemId, roleId, state:"gap",gap:null,review:{summaryState:"gap",verdict:"Clarify the remit.",recommendations:[
        {action:"rework",evidence:[{storyId:null,fieldId:section,quote}],reason:gap.reason,question},
      ]}} : {itemId,roleId,state:"gap",gap:{...gap,quote,question}};
    }
    const records = task.items.map(i => i === target ? finding(gap.quote,gap.question) : pass(i));
    const complete = (feedback: unknown) => push(page, {type: "complete", data: {feedback, usage: {}}}, true);
    await complete({records});
    const region = page.locator(role ? ".review-role" : "#section-summary").first();
    const wording = region.locator(role ? ".role-summary .inline-value" : ".inline-value");
    const checked = role ? "Clear remit" : "Checked · No gap found";
    const original = page.locator(".review-role li .inline-value");
    const stories = await original.allTextContents();
    await expect(region.locator(role ? ".role-review" : ".check-gap")).toContainText(role ? "Who used the platform?" : "Professional positioning");
    if (role) {
      await expect(region.getByRole("button",{name:/Guide me through/})).toHaveCount(1);
      await region.getByText("Guide me through this role",{exact:true}).click();
      await expect(region.locator("blockquote")).toHaveText(gap.quote);
      await expect(region.getByRole("textbox")).toHaveAccessibleName(gap.question);
      await region.getByRole("textbox").fill(answer);
      const input = await start(page,"Confirm and continue",2);
      expect(input).toMatchObject({section:"role",document:{version:4,markdown:guidance},
        evaluation:{document:{version:9,markdown:evaluation},items:[target]},
        pending:{operation:"summary",index:0,question:gap.question,answer}});
      const proposal = {roleId,status:"proposal",message:"Check your remit.",next:null,
        edits:[{operation:"summary",index:0,includeOriginal:false,support:null}]};
      await complete({...proposal,roleId:"other"});
      await expect(region.getByRole("alert")).toContainText("Could not verify");
      expect(await start(page,"Retry",3)).toEqual(input);
      await complete(proposal);
      await expect(region.locator(".role-summary del")).toHaveText(gap.quote);
      await expect(region.locator(".role-summary ins")).toHaveText(answer);
      const check = await start(page,"Check selected changes",4);
      expect(check.document).toEqual(task.document);
      expect(check.recheck).toEqual({storyIds:[]});
      expect(check.items[0]).toEqual({...target,fields:[{fieldId:section,text:answer},...target.fields.slice(1)]});
      expect(check.items.slice(1).map(i => i.section)).toEqual(["summary"]);
      const overview = pass(check.items[1]);
      await complete({records:[finding(answer,"Which boundary is confirmed?"), overview]});
      await expect(region.getByText("Apply selected changes")).toHaveCount(0);
      expect(await start(page,"Follow up",5)).toMatchObject({validationFeedback:"Which boundary is confirmed?"});
      await complete({...proposal,status:"question",edits:[],next:{index:0,operation:"summary",question:"Which boundary is confirmed?"}});
      await expect(region.getByRole("textbox")).toHaveAccessibleName("Which boundary is confirmed?");
      await region.getByText("Back",{exact:true}).click();
      await start(page,"Check selected changes",6);
      await complete({records:[pass(target), overview]});
      await expect(region).toContainText("Summary still matches this role.");
      await region.getByText("Apply selected changes").click();
    } else {
      await region.getByText("Guide me through this summary").click();
      await expect(region.locator(".focused-guide blockquote")).toHaveText(target.fields[0].text);
      await expect(region.getByRole("textbox")).toHaveAccessibleName(gap.question);
      const field = region.getByRole("textbox");
      await field.fill("Alex Rivera");
      await expect(region.getByText("Confirm and continue")).toBeDisabled();
      await field.fill(answer);
      const send = async (count: number) => {
        return start(page, count===3 || count===4 ? "Retry" : "Confirm and continue", count);
      };
      await expect(region.getByText("Confirm and continue")).toBeEnabled();
      const input = await send(2);
      expect(input).toMatchObject({kind: "resumeRewrite", section, answer,
        document: {version: 4, markdown: guidance},
        evaluation: {document: {version: 9, markdown: evaluation}, items: [{itemId, section:target.section}]}});
      expect(JSON.stringify(input)).not.toMatch(canary);
      expect(JSON.stringify(input)).toContain("Built release tools.");
      expect(JSON.stringify(input)).not.toContain("Built the index.");
      const response = {itemId, section, criterion, safe: true, passages: [answer], question: null};
      await complete({...response, section: "roleSummary"});
      await expect(region.getByText(/No verified proposal/)).toBeVisible();
      await expect(region.getByText("Proposed wording")).toHaveCount(0);
      await send(3);
      await complete({...response, passages: [answer, "Led 35 people."]});
      await expect(region.getByText("Retry",{exact:true})).toBeVisible();
      await expect(region.getByText("Apply to working draft")).toHaveCount(0);
      const validation = async (count: number) => {
        await send(count);
        await complete(response);
        await expect.poll(() => page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(count + 1);
        const request = await page.evaluate(() => (window as Harness & typeof globalThis).calls.at(-1)!);
        expect(request.kind).toBe("evaluate");
        expect(request.items[0].careerEvidence?.join(" ")).toContain("Built the index.");
        expect(request.document.markdown).toBe(evaluation);
        expect(request.items).toHaveLength(1);
        expect(request.items[0]).toMatchObject({section:target.section, itemId, roleId});
        expect(request.items[0].fields[0]).toEqual({fieldId:section,text:answer});

        expect(JSON.stringify(request)).not.toMatch(canary);
        await expect(region.getByText("Proposed wording")).toHaveCount(0);
      };
      await validation(4);
      await complete({records: [finding(answer,"Which boundary is confirmed?")]});
      await expect(field).toHaveAccessibleName("Which boundary is confirmed?");
      await expect(region.getByText("Apply to working draft")).toHaveCount(0);
      await validation(6);
      await complete({records: [pass(target)]});
      await expect(region.getByText("Proposed wording")).toBeVisible();
      await expect(wording).toHaveText(target.fields[0].text);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await region.getByText("Apply to working draft").click();
    }
    await expect(wording).toHaveText(answer);
    await expect(region).toContainText(checked);
    expect(await original.allTextContents()).toEqual(stories);
    await expect(page.locator(role ? "#section-summary" : ".role-summary").first()).toContainText(role ? "I build accessible sites." : "Owned the release platform.");
    await expect(page.getByText(/Keeping 1 validated summary/)).toBeVisible();
    const again = await start(page, "Evaluate again", role ? 7 : 8);
    expect(again.items.find(i => i.itemId === itemId)?.fields[0].text).toBe(answer);
    await complete({records: again.items.map(i => i.itemId === itemId ? finding(answer,gap.question) : pass(i))});
    await expect(page.locator(".check-bar")).toContainText("Evaluation complete");
    await expect(region).toContainText(checked);
    await page.getByText("Save resume", {exact: true}).click();
    await expect(page.getByText("Open resume", {exact: true})).toBeVisible();
    await page.reload();
    await page.getByText("Open resume", {exact: true}).click();
    await expect(wording).toHaveText(answer);
    await expect(region).toContainText(checked);
    await expect(page.getByText(/Keeping 1 validated summary/)).toBeVisible();
    await page.getByRole("tab", {name: "Original"}).click();
    await expect(page.getByLabel("Original resume text")).toContainText(target.fields[0].text);
    await page.getByRole("tab", {name: "Structured"}).click();
    await original.first().click();
    await page.getByLabel("Story 1", {exact: true}).fill("Built deployment tools.");
    await page.getByLabel("Story 1", {exact: true}).press("Enter");
    await expect(page.getByText(/Keeping 1 validated summary/)).toHaveCount(0);
    await expect(region).not.toContainText(checked);
  });
}

test("summary rewrite cancellation and a changed draft reject late results", async ({page}) => {
  await upload(page);
  const task = await start(page);
  const target = task.items.at(-1)!;
  const records = outcomes(task);
  records[0] = pass(task.items[0]);
  records[records.length - 1] = {...records.at(-1)!, state: "gap", gap: {
    criterion: "Overall", fieldId: "summary", quote: target.fields[0].text,
    reason: "The focus is unclear.", question: "What strength connects these roles?",
  }};
  await push(page, {type: "complete", data: {feedback: {records}, usage: {}}}, true);
  const region = page.locator("#section-summary");
  const answer = "I build release tooling and search systems.";
  await region.getByText("Guide me through this summary").click();
  await region.getByRole("textbox").fill(answer);
  const late = () => push(page, {type: "complete", data: {feedback: {
    itemId: "summary", section: "summary", criterion: "Overall", safe: true, passages: [answer], question: null,
  }, usage: {}}}, true);
  await start(page, "Confirm and continue", 2);
  await region.getByText("Stop",{exact:true}).click();
  await late();
  await expect(region.getByText(/Canceled/)).toBeVisible();
  await expect(region.getByRole("textbox")).toHaveValue(answer);
  await start(page, "Retry", 3);
  await region.locator(".inline-value").click();
  await region.getByLabel("Resume summary", {exact: true}).fill("I design search systems.");
  await region.getByLabel("Resume summary", {exact: true}).press("Enter");
  await late();
  await expect(page.getByText("Evaluate resume", {exact: true})).toBeEnabled();
  await expect(region.locator(".inline-value")).toHaveText("I design search systems.");
  await expect(region.getByText("Apply to working draft")).toHaveCount(0);
  expect(await page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(3);
});

test("work product labels and contact details remain intact in evaluated fields", () => {
  const draft = fixture();
  const role = draft.companies[0].roles[0];
  const check = (text: string) => {
    role.summary = text;
    return checkSelection(draft,true);
  };
  for (const line of ["Our team owned email delivery infrastructure for merchants.",
    "Built location search tools for shoppers.", "Managed address verification services for sellers.",
    "Maintained 200 endpoints to drive adoption.", "Processed 1234567890 events per day.",
    "Built location-based alerts with GitHub Actions.", "Updated the website to address accessibility issues."]) {
    expect(check(line).task.items.find(i=>i.section==="role")?.fields.find(f=>f.fieldId==="roleSummary")?.text).toBe(line);
  }
  const product = "Owned email delivery infrastructure for merchants.";
  for (const value of ["Alex Rivera", "alex@example.test", "Pacific", "US citizen", "Seattle, WA",
    "https://example.test/private", "Phone: 415-555-0131", "GitHub (username): hidden-handle", "Email: private@example.test", "Name: Secret Person", "Location: Private City", "Address: 12 Example Street"]) {
    const result = check(product + " " + value);
    expect(result.task.items[0].fields[0].text).toBe(product + " " + value);
  }
  const text = product + "\nEmail: private@example.test";
  expect(check(text).task.items[0].fields[0].text).toBe(text);
  const historical = checkSelection(draft, true, undefined, 5).task;
  expect(historical.items[0].fields[0].text).toBe(product);
  expect(checkMessage(historical)).not.toContain("private@example.test");
});

test("evaluation keeps supported sections even when they overlap Profile", () => {
  const draft = fixture();
  const role = draft.companies[0].roles[0];
  role.title = "Senior Account Manager";
  role.team = "Pacific";
  role.skills = ["SQL", "GitHub: @team"];
  role.stories[0].context = "Support via alex@example.test";
  role.stories[0].outcome = "Migrated (415) 555-0131";
  draft.template.education = "Seattle, WA";
  draft.template.skills[0].value = "https://github.com/example";
  draft.template.summary = "Reach @team for support.";
  draft.template.sections.at(-1)!.value = "Issued to Alex Rivera";
  const { task } = checkSelection(draft, true);
  const message = checkMessage(task);
  for (const text of [role.title, role.team, ...role.skills, role.stories[0].context, role.stories[0].outcome,
    draft.template.education, draft.template.skills[0].value, draft.template.summary, draft.template.sections.at(-1)!.value])
    expect(message).toContain(text);
  expect(message).not.toMatch(/US citizen|Northern Lights/);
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
  const summary = task.items.find(i=>i.section==="summary")!;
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

test("normal intake keeps location, contact products and GitHub work without a privacy warning", async ({page}) => {
  const summary = "Led location intelligence and email routing for merchants.";
  const first = "Built a contact management platform for sales teams.";
  const second = "Automated GitHub checks for production deployments.";
  const source = rich.replace("Platform Team","Location Team").replace("Owned the release platform.",summary)
    .replace("Built release tools.",first).replace("Reduced build time.",second);
  await upload(page,source);
  const role = page.locator(".review-role").first();
  await expect(role.locator(".role-summary")).toContainText(summary);
  await expect(role).not.toContainText(/Kept local|private text|Private details/);
  const task = await start(page);
  expect(task.items[0].fields[0].text).toBe(summary);
  expect(task.items[0].fields[1].text).toContain("Location Team");
  expect(task.items[0].stories!.map(s=>s.fields[0].text)).toEqual([first,second]);
  expect(checkMessage(task)).not.toMatch(canary);
  await push(page,{type:"complete",data:{feedback:{records:task.items.map(pass)},usage:{}}},true);
  await expect(role.locator(".role-review")).toContainText("Clear remit");
  await expect(page.locator(".check-bar")).not.toContainText("Limited context");
  await expect(page.locator(".review-role").last().locator(".role-summary .check-result")).toHaveCount(0);
});

test("verbatim summaries and stories keep distinct context and contribution findings through retry and reopen", async ({page}) => {
  const scope = "Our team ran location search for shoppers.";
  const product = "Built a contact management platform";
  const github = "Automated GitHub checks";
  const source = rich.replace("Owned the release platform.",scope+" Email: scope-canary@work.test.")
    .replace("Built release tools.", product+" with work-canary@work.test for sellers.")
    .replace("Reduced build time.",github+" for releases. Phone: (212) 555-9876.")
    .replace("- Built the index.","Role summary: I owned catalog indexing for retailers on our search team.\n- Built the index.");
  const privateData = /scope-canary|work-canary|555-9876|Alex Rivera|alex@example|Pacific|Northern Lights/i;
  const scan = prepare(source,{provider:"codex",engine:"gpt-6.2-sol",current:()=>true,profile:false},undefined,true);
  expect(scan.approval).toBeDefined();
  expect(JSON.stringify(scan.approval!.input)).not.toMatch(privateData);
  const logs: string[] = [];
  page.on("console",msg=>logs.push(msg.text()));
  await upload(page,source);
  const roles = page.locator(".review-role");
  await expect(roles).toHaveCount(2);
  await expect(roles.first().locator(".role-summary")).toContainText(scope);
  const task = await start(page);
  expect(task.items.map(i=>i.section)).toEqual(["role","role","skills","education","summary"]);
  expect(task.document.markdown).toContain("排除联系方式和 Profile 数据");
  expect(task.document.markdown).toContain("个人贡献和团队成果");
  expect(checkMessage(task)).not.toMatch(canary);
  expect(checkMessage(task)).toContain("scope-canary@work.test");
  const [first] = task.items;
  expect(first.fields[0].text).toContain(scope);
  expect(first.stories!.map(s=>s.fields[0].text)).toEqual([expect.stringContaining("for sellers."),expect.stringContaining(github)]);
  const records = task.items.map(pass);
  records[0].state = "gap";
  records[0].review = {summaryState:"gap",verdict:"The team mission is clear. Personal ownership is hard to see.",recommendations:[
    {action:"rework",evidence:[{storyId:null,fieldId:"roleSummary",quote:scope}],
      reason:"The summary describes the team only.",question:"Which search component did you own?"},
    {action:"refine",evidence:[{storyId:first.stories![0].storyId,fieldId:"contribution",quote:"for sellers."}],
      reason:"The original problem is unclear.",question:"Which seller problem prompted the work?"},
    {action:"refine",evidence:[{storyId:first.stories![1].storyId,fieldId:"contribution",quote:github}],
      reason:"The outcome is unclear.",question:"Which defects did the checks catch?"},
  ]};
  const complete = async (rows:unknown[])=>push(page,{type:"complete",data:{feedback:{records:rows},usage:{}}},true);
  const untrusted = structuredClone(records[0]);
  untrusted.review!.recommendations[0].evidence[0].quote = "A passage missing from the role";
  await push(page,{type:"evaluation",records:[untrusted],active:null});
  await expect(page.locator(".check-bar")).toContainText("0/5 checked");
  await complete([untrusted,...records.slice(1,-1)]);
  await expect(roles.first()).toContainText("couldn’t be verified");
  await expect(roles.first().locator(".role-review")).toHaveCount(0);
  const retry = await start(page,"Retry unchecked",2);
  expect(retry.items.map(i=>i.section)).toEqual(["role","summary"]);
  expect(retry.items[0]).toEqual(first);
  expect(checkMessage(retry)).not.toMatch(canary);
  expect(checkMessage(retry)).toContain("scope-canary@work.test");
  await complete([records[0]]);
  await expect(roles.first().locator(".role-review")).toContainText("Which search component");
  await expect(roles.first().locator(".role-review li")).toHaveCount(3);
  const overview = await start(page,"Retry unchecked",3);
  expect(overview.items[0].careerEvidence?.join(" ")).toContain(github);
  expect(checkMessage(overview)).not.toMatch(canary);
  expect(checkMessage(overview)).toContain("scope-canary@work.test");
  await complete([records.at(-1)]);
  await expect(page.locator(".check-bar")).toContainText("5/5 checked");
  await expect(page.locator(".check-bar")).not.toContainText("Limited context");
  await expect(roles.first().getByText("Guide me through this role summary")).toHaveCount(0);
  await expect(roles.first().getByText("Help me rewrite")).toHaveCount(2);
  await expect(roles.last().locator(".role-review")).toContainText("Clear remit");
  await expect(roles.last().locator(".role-review li")).toHaveCount(0);
  await page.getByText("Save resume",{exact:true}).click();
  await expect(page.getByText("Open resume",{exact:true})).toBeVisible();
  await page.reload();
  await page.getByText("Open resume",{exact:true}).click();
  await expect(roles.first().locator(".role-review")).toContainText("Which search component");
  await expect(roles.first().locator(".role-review li")).toHaveCount(3);
  for (const [index,story] of first.stories!.entries())
    await expect(roles.first().locator('.role-review a[href^="#story-"]').nth(index)).toHaveAttribute("href","#story-"+story.storyId);
  await expect(roles.first().locator(".role-review")).not.toContainText(privateData);
  const history = await page.evaluate(async () => new Promise<string>(resolve=>{
    const db = indexedDB.open("offerbound-resumes");
    db.onsuccess = () => {
      const rows = db.result.transaction("drafts").objectStore("drafts").getAll();
      rows.onsuccess = () => {
        const {evaluation,earlierEvaluations,receipts} = rows.result[0];
        resolve(JSON.stringify({evaluation,earlierEvaluations,receipts}));
      };
    };
  }));
  expect(history).not.toMatch(canary);
  expect(history).toContain("scope-canary@work.test");
  await controlProvider(page);
  await roles.first().getByText("Guide me through this role",{exact:true}).click();
  await expect(roles.first().getByRole("textbox")).toHaveAccessibleName("Which search component did you own?");
  await expect(roles.first().locator(".role-guide")).toContainText("scope-canary@work.test");
  await roles.first().getByRole("textbox").fill("Sellers lost access to contacts.");
  const guide = await start(page,"Confirm and continue");
  expect(JSON.stringify(guide)).not.toMatch(canary);
  expect(JSON.stringify(guide)).toContain("scope-canary@work.test");
  await push(page,{type:"failed",usage:{}},true);
  await roles.first().getByText("Cancel guide").click();
  expect(logs.join(" ")).not.toMatch(privateData);
  await page.getByRole("tab",{name:"Original"}).click();
  await expect(page.getByLabel("Original resume text")).toContainText("scope-canary@work.test");
  await expect(page.getByLabel("Original resume text")).toContainText("555-9876");
});

test("evaluation accepts grounded quotes and contact-like wording", () => {
  const draft = fixture();
  draft.companies[0].roles[0].stories[0].contribution = "Owned email delivery infrastructure for merchants.";
  const selected = checkSelection(draft, true);
  const [record] = outcomes(selected.task);
  const recommendation = record.review!.recommendations[0];
  recommendation.evidence[0].quote = "email delivery infrastructure";
  const validate = () => validateChecks(selected.task, { records: [record] })!.records;
  expect(validate()).toHaveLength(1);
  recommendation.reason = "Social media: hidden-handle";
  expect(validate()).toHaveLength(1);
});

test("quotes must match intact fields and cannot authorize a silent summary pass", () => {
  const draft = fixture();
  const role = draft.companies[0].roles[0];
  const story = role.stories[0];
  story.contribution = "Built tooling with demo@hidden.test for merchants.";
  const selected = checkSelection(draft,true);
  const task = selected.task;
  const [record] = outcomes(task);
  const review = record.review!;
  const [ref] = review.recommendations[0].evidence;
  const validate = () => validateChecks(task,{records:[record]})!.records;
  for (const quote of [story.contribution, "demo@hidden.test"]) {
    ref.quote = quote;
    expect(validate()).toHaveLength(1);
  }
  for (const quote of ["Built tooling with for merchants.","Built tooling with █ for merchants."]) {
    ref.quote=quote;
    expect(validate()).toHaveLength(0);
  }
  ref.quote = "for merchants.";
  expect(validate()).toHaveLength(1);
  for (const summaryState of [undefined,null,"gap"] as const) {
    review.summaryState = summaryState;
    expect(validate()).toHaveLength(0);
  }
  review.summaryState = "pass";
  review.verdict = "   ";
  expect(validate()).toHaveLength(0);
  expect(validateChecks(task,{records:[]})!.records).toHaveLength(0);
  role.summary = "Email: demo@hidden.test";
  story.contribution = "demo@hidden.test";
  role.stories = [story];
  const current = checkSelection(draft,true).task;
  expect(current.items[0].fields[0].text).toBe(role.summary);
  expect(current.items[0].stories![0].fields[0].text).toBe(story.contribution);
});

test("verbatim evidence stays bounded across sequential batches, summary context and retry", () => {
  const draft = fixture();
  const [first, second] = draft.companies[0].roles;
  first.summary = "Our team ran location search. Email: synthetic@hidden.test for account inquiries.";
  first.stories[0].context = "On call at (323) 555-0185 for launch.";
  first.stories[0].outcome = "Helped people at https://hidden.test/report find orders.";
  first.stories[1].contribution = "Processed events. " + "a".repeat(6800);
  second.stories[0].contribution = "Fixed indexing. " + "b".repeat(7400);
  const selected = checkSelection(draft,true);
  const {requests,limited} = planChecks(selected,{provider:"codex",engine:"gpt-6.2-sol"});
  expect(requests).toHaveLength(2);
  expect(limited).toContain("overall Summary");
  const retry = retryChecks(requests,selected.task.items.filter(i=>i.roleId).map(pass));
  expect(retry).toHaveLength(1);
  for (const request of [...requests,...retry]) {
    expect(checkRequest.safeParse(request).success).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThanOrEqual(65536);
    expect(checkMessage(request.task)).not.toMatch(/Alex Rivera|Pacific/);
  }
  const context = summaryCheck(selected.task,"summary", checkEnvelope)!;
  for (const projection of [context, rewriteCheck(selected.task, "summary", checkEnvelope, undefined, "I build tools.")!]) {
    expect(checkRequest.safeParse({...requests[0], task: projection}).success).toBe(true);
    expect(projection.document).toEqual(selected.task.document);
  }
  expect(checkMessage(context)).not.toMatch(/Alex Rivera|Pacific/);
  expect(checkMessage(context)).toContain("synthetic@hidden.test for account inquiries.");
  expect(checkMessage(context)).toContain("for launch.");
  expect(checkMessage(context)).toContain("find orders.");
  const legacy = checkSelection(draft,true,undefined,4);
  expect(legacy.task.items[0].fields.some(f => f.fieldId==="roleSummary")).toBe(false);
});

test("long engineering career uses the approved checks through a grounded proposal before Apply", async ({ page }) => {
  const source = rich.replace("2019 - 2022", "1999 - 2022")
    .replace("Reduced build time.", "Reduced build time from 30 to 5 minutes in simulations.")
    .replace("JavaScript, Go", "JavaScript, Go, Copilot");
  await upload(page, source);
  const task = await start(page);
  expect(task.items.map(i => i.section)).toEqual(["role", "role", "skills", "education", "summary"]);
  expect(checkMessage(task)).not.toMatch(canary);
  expect(checkMessage(task)).toContain("1999 - 2022");
  const { markdown } = task.document;
  expect(markdown.match(/^### .+$/gm)).toEqual([
    "### 1. 全篇连贯性", "### 2. 改写中的事实与数字", "### 3. 全篇修改优先级",
    "### 4. 单条表述精炼", "### 5. 工程师的 AI 能力证据", "### 6. 经历权重与篇幅",
  ]);
  expect(markdown.match(/^\d\. \*\*.+?。\*\*/gm)).toEqual([
    "1. **先给全篇判断。**", "2. **再给优先动作。**", "3. **再给栏目与岗位明细。**", "4. **最后集中列待确认事实。**",
  ]);
  for (const phrase of ["最多三项", "保留的亮点", "同一个事实只问一次", "20 年以上", "应用前复评"])
    expect(markdown).toContain(phrase);

  const records = outcomes(task);
  const [role, earlier, skills] = task.items;
  const [target, strength] = role.stories!;
  const reference = (story: typeof target) => ({
    storyId: story.storyId, fieldId: "contribution", quote: story.fields[0].text,
  });
  records[0].review!.recommendations.push({
    action: "keep", evidence: [reference(strength)], reason: "Keep the simulation qualifier.", question: null,
  });
  records[1].state = "gap";
  records[1].review = { summaryState: null, verdict: "The index is more specific than maintenance.", recommendations: [{
    action: "omit", evidence: [reference(earlier.stories![1])], reason: "Compress routine maintenance to foreground indexing.", question: null,
  }] };
  records[2].state = "gap";
  records[2].gap = { criterion: "Overall", fieldId: skills.fields[0].fieldId, quote: "Copilot",
    reason: "A tool name alone does not show AI practice.", question: "How did you verify Copilot output?" };
  const complete = (feedback: unknown) => push(page, { type: "complete", data: { feedback, usage: {} } }, true);
  await complete({ records });
  await expect(page.locator(".check-bar")).toContainText("5/5 checked");
  await expect(page.getByText(/Keep the simulation qualifier/).first()).toBeAttached();
  await expect(page.getByText(/Compress routine maintenance/).first()).toBeAttached();
  await expect(page.getByText(/How did you verify Copilot output/).first()).toBeAttached();

  const region = page.locator(".role-review li").filter({ hasText: "Which release step became easier?" });
  const bullets = page.locator(".review-role li .inline-value");
  const before = await bullets.allTextContents();
  const answer = "The tools caught missing keys before deployment.";
  await region.getByText("Help me rewrite").click();
  await region.getByRole("textbox").fill(answer);
  await region.getByRole("checkbox").check();
  const request = await start(page, "Approve and draft rewrite", 2);
  expect(request).toMatchObject({ answer, evaluation: { document: task.document, items: [role] } });
  const original = target.fields[0].text;
  await complete({ roleId: role.roleId, storyId: target.storyId, safe: true, question: null, passages: [original, answer] });
  await expect.poll(() => page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(3);
  const recheck = await page.evaluate(() => (window as Harness & typeof globalThis).calls[2]);
  expect(recheck.document).toEqual(task.document);
  const edited = structuredClone(role);
  edited.stories![0].fields.push({ fieldId: "wording", text: original + " " + answer });
  expect(recheck.items[0]).toEqual(edited);
  const [, overview] = recheck.items;
  expect(overview).toMatchObject({ section: "summary", fields: task.items.at(-1)!.fields });
  expect(overview.careerEvidence!.join(" ")).toContain("1999 - 2022");
  expect(overview.careerEvidence!.join(" ")).toContain("Copilot");
  expect(checkMessage(recheck)).not.toMatch(canary);
  const apply = region.getByText("Apply to working draft");
  await expect(apply).toHaveCount(0);
  await complete({ records: recheck.items.map(pass) });
  await expect(apply).toBeVisible();
  await expect(region).toContainText(original + " " + answer);
  expect(await bullets.allTextContents()).toEqual(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

function fullReport(task: CheckTask): Report {
  const [role, earlier] = task.items;
  const cite = (item: typeof role, index: number) => ({ itemId: item.itemId, storyId: item.stories![index].storyId,
    fieldId: "contribution", quote: item.stories![index].fields[0].text });
  const skills = task.items.find(i => i.section === "skills")!;
  return {
    assessment: "The resume proves release tooling work. The missing result for users hinders it most.",
    priorities: [
      { evidence: cite(role, 0), problem: "The strongest story has no result.", nextStep: "Add who benefited from the tools." },
      { evidence: cite(earlier, 1), problem: "Routine upkeep takes space from recent work.", nextStep: "Compress this story." },
      { evidence: { itemId: "summary", storyId: null, fieldId: "summary", quote: "I build accessible sites." },
        problem: "The positioning does not match either role.", nextStep: "Lead with release tooling." },
    ],
    strengths: [{ evidence: cite(role, 1), reason: "A clear result in few words." }],
    questions: [
      { question: "Who used the release tools?", resolves: "The missing result in the first priority.", evidence: cite(role, 0) },
      { question: "Have you used AI in engineering work?", resolves: "The resume shows no AI practice.",
        evidence: { itemId: "skills", storyId: null, fieldId: skills.fields[0].fieldId, quote: skills.fields[0].text } },
      { question: "Which audience should this resume reach?", resolves: "The positioning in Summary.", evidence: null },
    ],
  };
}

test("a report keeps ranked, cited entries and counts the ones it cannot verify", () => {
  const task: CheckTask = { ...checkSelection(fixture(), true).task, report: true };
  const records = task.items.map(pass);
  const report = fullReport(task);
  const read = (value: unknown, source = task) => validateChecks(source, { records, report: value });
  expect(read(report)).toEqual({ records, report });
  expect(checkOutput.safeParse({ records: [], report }).success).toBe(true);
  // An output without a report, or one nobody requested, still yields records.
  expect(read(null)).toEqual({ records });
  expect(validateChecks(task, { records })).toEqual({ records });
  expect(read(report, { ...task, report: undefined })).toEqual({ records });
  for (const assessment of ["", "x".repeat(401), "One\nTwo", "Claims “tripled revenue” without support."])
    expect(read({ ...report, assessment })).toEqual({ records });

  const [first, second, third] = report.priorities;
  const invented = { ...first, evidence: { ...first.evidence, quote: "Led 50 engineers." } };
  const borrowed = { ...first, evidence: { ...first.evidence, itemId: task.items[1].itemId } };
  expect(read({ ...report, priorities: [invented, borrowed, second, { problem: "No evidence" }] })!.report)
    .toMatchObject({ priorities: [second], omitted: 3 });
  expect(read({ ...report, priorities: [first, second, third, first] })!.report!.priorities).toEqual([first, second, third]);
  expect(read({ ...report, strengths: Array(3).fill(report.strengths[0]) })!.report!.strengths).toHaveLength(2);
  const [ask] = report.questions;
  const repeated = read({ ...report, questions: [ask, { ...ask, question: ask.question.toUpperCase() }] })!.report!;
  expect(repeated.questions).toEqual([ask]);
  expect(repeated.omitted).toBeUndefined();
  expect(read({ ...report, questions: [{ ...ask, question: "Tell me more." }] })!.report).toMatchObject({ questions: [], omitted: 1 });
  // The omitted count comes from the server, never from a provider.
  expect(read({ ...report, omitted: 4 })!.report).toBeUndefined();
  expect(validateChecks(task, { records, report: { ...report, omitted: 4 } }, true)!.report!.omitted).toBe(4);
});

test("only the last request reports, citing verified results from earlier requests", () => {
  const draft = fixture();
  for (const role of draft.companies.flatMap(c => c.roles)) role.stories[0].contribution += " " + "Documented each release. ".repeat(290);
  const selected = checkSelection(draft, true);
  const { requests } = planChecks(selected, { provider: "codex", engine: "gpt-6.2-sol" });
  expect(requests.map(r => r.task.report)).toEqual([undefined, true]);
  expect(JSON.parse(checkMessage(requests[0].task)).report).toBeUndefined();
  const [role] = selected.task.items;
  const quote = "Built release tools.";
  const story = { storyId: role.stories![0].storyId, fieldId: "contribution", quote };
  const done: CheckRecord[] = requests[0].task.items.map(pass);
  done[0] = { ...done[0], state: "gap", review: { summaryState: "pass", verdict: "The result is unclear.",
    recommendations: [{ action: "refine", evidence: [story], reason: "Adoption is unclear.", question: "Who used it?" }] } };
  expect(withPriorFindings(requests[0], selected.task.items, [])).toEqual({ input: requests[0], limited: false });
  const { input, limited } = withPriorFindings(requests[1], selected.task.items, done);
  expect(limited).toBe(false);
  expect(checkRequest.safeParse(input).success).toBe(true);
  expect(JSON.parse(checkMessage(input.task))).toMatchObject({ report: true, priorFindings: [{ itemId: role.itemId,
    heading: expect.stringContaining("Cedar Labs"), verdict: "The result is unclear.", findings: [{ action: "refine", evidence: [story] }] }] });
  expect(withPriorFindings(requests[1], selected.task.items, []).limited).toBe(true);
  const report = { assessment: "Release tooling is clear.", priorities: [], strengths: [], questions: [] };
  const priority = (evidence: object) => validateChecks(input.task, { records: [], report: { ...report, priorities: [
    { evidence: { itemId: role.itemId, ...evidence }, problem: "The result is missing.", nextStep: "Add the audience." }] } })!.report!;
  expect(priority(story).priorities).toHaveLength(1);
  expect(priority({ storyId: null, fieldId: "heading", quote: "Cedar Labs" }).priorities).toHaveLength(1);
  const skills = selected.task.items.find(i => i.section === "skills")!;
  const last = { ...requests[1], task: { ...requests[1].task, items: requests[1].task.items.filter(i => i.itemId !== "skills") } };
  const labeled = withPriorFindings(last, [skills], [pass(skills)]).input;
  expect(checkRequest.safeParse(labeled).success).toBe(true);
  expect(labeled.task.priorFindings).toMatchObject([{ itemId: "skills", section: "skills" }]);
  for (const quote of ["Skills", ""])
    expect(validateChecks(labeled.task, { records: [], report: { ...report, priorities: [
      { evidence: { itemId: "skills", storyId: null, fieldId: "heading", quote }, problem: "AI practice is missing.", nextStep: "Add it." }] } })!.report)
      .toMatchObject({ priorities: [], omitted: 1 });
  expect(validateChecks(labeled.task, { records: [], report: { ...report, assessment: "The “Skills” text is thin." } })!.report).toBeUndefined();
  const assessed = (section: "role" | "skills", reason: string) => validateChecks({ ...input.task, priorFindings: [{
    ...input.task.priorFindings![0], section, findings: [{ action: "gap", evidence: [story], reason, question: null }] }] },
    { records: [], report: { ...report, assessment: "The “release platform” claim is the main obstacle.", priorities: [
      { evidence: { itemId: role.itemId, storyId: null, fieldId: "roleSummary", quote: "release platform" }, problem: "It is broad.", nextStep: "Narrow it." }] } })!.report;
  expect(assessed("role", "The “release platform” claim needs scope.")).toMatchObject({ priorities: [], omitted: 1 });
  expect(assessed("role", "The claim needs scope.")).toBeUndefined();
  expect(assessed("skills", "The “release platform” claim needs scope.")).toBeUndefined();
  // Text the last request never saw cannot be cited.
  expect(priority({ ...story, quote: "Documented each release." })).toMatchObject({ priorities: [], omitted: 1 });
  // A retry reports again, even when the original last batch already finished.
  const retry = retryChecks(requests, requests[1].task.items.map(pass));
  expect(retry.map(r => r.task.report)).toEqual([true]);
});

test("a rewrite rechecks Summary with its role or says why it could not", () => {
  const recheck = (edit: (draft: ReturnType<typeof fixture>) => void = () => {}) => {
    const draft = fixture();
    edit(draft);
    const selected = checkSelection(draft, true);
    return relatedRecheck(selected, { ...selected.task, items: [selected.task.items[0]] }, [], checkEnvelope);
  };
  const roles = (draft: ReturnType<typeof fixture>) => draft.companies.flatMap(c => c.roles);
  const both = recheck();
  const { check, unchecked, limited } = both;
  expect({ unchecked, limited }).toEqual({ unchecked: undefined, limited: false });
  expect(checkRequest.safeParse(checkEnvelope(check)).success).toBe(true);
  expect(check.items.map(i => i.section)).toEqual(["role", "summary"]);
  expect(check.items[1].careerEvidence!.join(" ")).toContain("Built the index.");
  expect(check.items[1].careerEvidence!.join(" ")).not.toContain("Built release tools.");
  expect(relatedResult(both, pass(check.items[1])).unchecked).toBeUndefined();
  expect(relatedResult(both).unchecked).toBe("unverified");

  const absent = recheck(d => { d.template.summary = ""; });
  expect(absent.check.items).toHaveLength(1);
  expect(relatedResult(absent)).toMatchObject({ unchecked: undefined, limited: false });
  for (const repeat of [300, 400]) {
    const long = recheck(d => {
      roles(d)[0].stories[0].contribution = "Built release tools. ".repeat(370);
      d.template.summary = "I build accessible sites. ".repeat(repeat);
    });
    expect(long.check.items).toHaveLength(1);
    expect(relatedResult(long).unchecked).toBe("length");
  }
  for (const repeat of [290, 400]) {
    const partial = recheck(d => {
      roles(d)[0].stories[0].contribution = "Built release tools. ".repeat(370);
      roles(d)[1].stories[0].contribution = "Built the index again. ".repeat(repeat);
    });
    expect(partial).toMatchObject({ limited: true, check: { items: [{ section: "role" }, { section: "summary" }] } });
    expect(partial.unchecked).toBeUndefined();
  }
});

test("a Summary recheck reports limited context when another role has no Contribution", () => {
  const draft = fixture();
  const story = draft.companies.flatMap(c => c.roles)[1].stories[0];
  Object.assign(story, { wording: story.contribution, contribution: "", approved: true });
  const selected = checkSelection(draft, true);
  const summary = summaryCheck(selected.task, "summary", checkEnvelope)!;
  for (const edited of [{ ...selected.task, items: [selected.task.items[0]] }, summary]) {
    const { check, unchecked, limited } = relatedRecheck(selected, edited, [], checkEnvelope);
    expect(JSON.stringify(check)).not.toContain("Built the index.");
    expect({ unchecked, limited }).toEqual({ unchecked: undefined, limited: true });
  }
});

for (const [name, source, notice, action, count] of [
  ["an unverified Summary", rich, "Summary was not rechecked. The reply had no verified Summary result. Compare them yourself before applying.", "Apply anyway", "4/5 checked"],
  ["an oversized Summary", rich.replace("I build accessible sites.", "I build accessible sites. ".repeat(320).trim()),
    "Summary was not rechecked. This role and Summary are too long to check together. Compare them yourself before applying.", "Apply anyway", "Partial evaluation"],
  ["no Summary", rich.replace("## Summary\nI build accessible sites.\n\n", ""), "", "Apply to working draft", "Evaluation complete"],
  ["limited context", rich.replace("Built the index.", "Built the index again. ".repeat(320).trim())
    .replace("Maintained search.", "Maintained search daily. ".repeat(200).trim())
    .replace("Reduced build time.", "Reduced build time again. ".repeat(120).trim()),
    "Limited context. Some other roles or skills could not be included.", "Apply to working draft", "checked"],
]) test("a story rewrite applies with " + name, async ({ page }) => {
  await upload(page, source);
  const task = await start(page);
  const complete = (records: unknown[], rejected?: string[]) =>
    push(page, { type: "complete", data: { feedback: { records, rejected }, usage: {} } }, true);
  await complete(outcomes(task));
  if (name === "limited context") {
    await expect.poll(() => page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(2);
    await complete((await page.evaluate(() => (window as Harness & typeof globalThis).calls.at(-1)!)).items.map(pass));
  }
  await expect(page.locator(".check-bar")).toContainText(name === "an oversized Summary" ? "Partial evaluation" : "Evaluation complete");
  const calls = () => page.evaluate(() => (window as Harness & typeof globalThis).calls);
  const before = (await calls()).length;
  const role = task.items[0];
  const { storyId, fields } = role.stories![0];
  const answer = "Release engineers used the tools daily.";
  const region = page.locator(".role-review").first();
  await region.getByText("Help me rewrite").click();
  await region.getByRole("textbox").fill(answer);
  await region.getByRole("checkbox").check();
  await start(page, "Approve and draft rewrite", before + 1);
  await push(page, { type: "complete", data: { usage: {}, feedback:
    { roleId: role.roleId, storyId, safe: true, question: null, passages: [fields[0].text, answer] } } }, true);
  await expect.poll(async () => (await calls()).length).toBe(before + 2);
  const { items } = (await calls()).at(-1)!;
  if (name === "an unverified Summary") await complete([pass(items[0])], ["summary"]);
  else await complete(items.map(pass));
  await expect(region.getByText("Proposed wording")).toBeVisible();
  if (notice) await expect(region).toContainText(notice);
  else await expect(region).not.toContainText("Summary");
  await region.screenshot({ path: test.info().outputPath("proposal.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await region.getByText(action, { exact: true }).click();
  await expect(page.locator(".review-role").first()).toContainText(fields[0].text + " " + answer);
  await expect(page.locator(".check-bar")).toContainText(count);
});

test("the full report opens in the approved order and follows an applied rewrite", async ({ page }) => {
  await upload(page);
  const task = await start(page);
  expect(task.report).toBe(true);
  const report = fullReport(task);
  const records = outcomes(task);
  const complete = (feedback: unknown) => push(page, { type: "complete", data: { feedback, usage: {} } }, true);
  await complete({ records, report });
  const top = page.getByRole("region", { name: "Full report" });
  const facts = page.getByRole("region", { name: "Facts to confirm" });
  await expect(top).toContainText(report.assessment);
  await expect(top.getByRole("heading")).toHaveText(["Overall assessment", "Fix first", "Worth keeping"]);
  await expect(top.locator("ol > li")).toHaveCount(3);
  await expect(top.locator("ol > li").first()).toContainText("Senior Software Engineer, Cedar Labs · Story 1 · “Built release tools.”");
  await expect(facts.locator("li")).toHaveCount(3);
  const place = (selector: string) => page.locator(selector).first().evaluate(e => e.getBoundingClientRect().top + scrollY);
  const order = await Promise.all(["[aria-label='Full report']", "#section-experience", "#report-questions"].map(place));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("report.png"), fullPage: true });
  await page.locator("#section-experience > details > summary").click();
  await top.getByRole("link", { name: /Story 1/ }).click();
  await expect(page.locator(".review-role li").filter({ hasText: "Built release tools." }).first()).toBeInViewport();
  await page.getByRole("navigation", { name: "Resume sections" }).getByText("Facts to confirm").click();
  await expect(facts.getByRole("heading")).toBeInViewport();

  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.reload();
  await controlProvider(page);
  await page.getByText("Open resume", { exact: true }).click();
  await expect(top.locator("ol > li")).toHaveCount(3);

  // The proposal passes its role, but leaves Summary contradicting it.
  const role = task.items[0];
  const { storyId, fields } = role.stories![0];
  const answer = "Release engineers used the tools daily.";
  const region = page.locator(".role-review").first();
  const rewrite = async (count: number) => {
    await region.getByText("Help me rewrite").click();
    await region.getByRole("textbox").fill(answer);
    await region.getByRole("checkbox").check();
    await start(page, "Approve and draft rewrite", count);
    await complete({ roleId: role.roleId, storyId, safe: true, question: null, passages: [fields[0].text, answer] });
    await expect.poll(() => page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(count + 1);
    return page.evaluate(() => (window as Harness & typeof globalThis).calls.at(-1)!);
  };
  const recheck = await rewrite(1);
  expect(recheck.recheck).toEqual({ storyIds: [storyId] });
  const gap = { criterion: "Overall" as const, fieldId: "summary", quote: "I build accessible sites.",
    reason: "The release work contradicts this focus.", question: "Which focus is current?" };
  await complete({ records: [pass(recheck.items[0]), { itemId: "summary", roleId: null, state: "gap", gap }] });
  await expect(region.getByRole("alert")).toContainText("Summary needs attention");
  await expect(region.getByRole("alert")).toContainText(gap.reason);
  await expect(region.getByText("Apply to working draft")).toHaveCount(0);
  await region.screenshot({ path: test.info().outputPath("summary-recheck.png") });
  await region.getByText("Apply anyway").click();
  await expect(page.locator("#section-summary")).toContainText(gap.reason);
  await expect(page.locator(".check-bar")).toContainText("5/5 checked");
  // Advice about the rewritten story is settled. The rest still stands.
  await expect(top).toContainText("Written before your last applied change");
  await expect(top.locator("ol > li")).toHaveCount(2);
  await expect(top).not.toContainText("The strongest story has no result.");
  await expect(facts.locator("li")).toHaveCount(2);

  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText("Earlier evaluations (1)", { exact: true }).click();
  const earlier = page.locator("details[open] details").filter({ hasText: "Resume review v1 · Revision" });
  await earlier.locator("summary").click();
  await expect(earlier).toContainText("Fix first 1 · “Built release tools.” · The strongest story has no result.");
  await expect(earlier).toContainText("Fact to confirm · Who used the release tools?");
});

test("a rewrite carries a saved report but never the reason one is missing", () => {
  const { task } = checkSelection(fixture(), true);
  expect(carryReport(fullReport(task), task, task)).toMatchObject({ revised: true });
  expect(carryReport(null, task, task)).toBeUndefined();
});

test("a missing report is explained and evaluations in the earlier format stay as they were", async ({ page }) => {
  await upload(page);
  const task = await start(page);
  await push(page, { type: "complete", data: { feedback: { records: outcomes(task), report: null }, usage: {} } }, true);
  const note = page.getByText(/The full report could not be verified/);
  await expect(note).toBeVisible();
  await expect(page.locator(".check-bar")).toContainText("Evaluation complete · 5/5 checked");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => {
    const db = indexedDB.open("offerbound-resumes");
    db.onsuccess = () => {
      const tx = db.result.transaction("drafts", "readwrite");
      const cursor = tx.objectStore("drafts").openCursor();
      cursor.onsuccess = () => {
        const entry = cursor.result!;
        delete entry.value.evaluation.report;
        entry.update(entry.value);
      };
      tx.oncomplete = () => { db.result.close(); resolve(); };
    };
  }));
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".check-bar")).toContainText("Evaluation complete · 5/5 checked");
  await expect(page.locator(".role-review").first()).toContainText("Which release step became easier?");
  await expect(note).toHaveCount(0);
  await expect(page.locator(".report")).toHaveCount(0);
});

test("a rewrite evaluated under the previous default opens unchanged after the default updates", async ({ page }) => {
  await upload(page);
  const task = await start(page);
  const records = outcomes(task);
  const complete = (feedback: unknown) => push(page, { type: "complete", data: { feedback, usage: {} } }, true);
  await complete({ records });
  const role = task.items[0];
  const { storyId, fields: [{ text }] } = role.stories![0];
  const answer = "The checks caught missing deployment keys.";
  const region = page.locator(".role-review li").filter({ hasText: "Story 1" });
  await region.getByText("Help me rewrite").click();
  await region.getByRole("textbox").fill(answer);
  await region.getByRole("checkbox").check();
  await start(page, "Approve and draft rewrite", 2);
  await complete({ roleId: role.roleId, storyId, safe: true, question: null, passages: [text, answer] });
  await expect.poll(() => page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(3);
  const recheck = await page.evaluate(() => (window as Harness & typeof globalThis).calls[2]);
  const verdict = "Clear remit and distinct work.";
  const rows = recheck.items.map(pass);
  rows[0].review!.verdict = verdict;
  await complete({ records: rows });
  await region.getByText("Apply to working draft").click();
  await expect(page.locator(".check-bar")).toContainText("5/5 checked");
  await page.getByText("Save resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  // The same saved evaluation, as written while v7 was the bundled default.
  const document = { filename: evaluationFile, version: 7, markdown: versions(undefined, evaluationFile)[6] };
  await page.evaluate(document => new Promise<void>(resolve => {
    const db = indexedDB.open("offerbound-resumes");
    db.onsuccess = () => {
      const tx = db.result.transaction("drafts", "readwrite");
      const cursor = tx.objectStore("drafts").openCursor();
      cursor.onsuccess = () => {
        const entry = cursor.result!;
        const saved = entry.value.evaluation;
        delete saved.report;
        saved.document = document;
        saved.snapshot = JSON.stringify({ ...JSON.parse(saved.snapshot), document });
        entry.update(entry.value);
      };
      tx.oncomplete = () => { db.result.close(); resolve(); };
    };
  }), document);
  await page.reload();
  await controlProvider(page);
  await page.getByText("Open resume", { exact: true }).click();
  const bar = page.locator(".check-bar");
  await expect(bar).toContainText("resume-evaluation.md v7");
  await expect(bar).toContainText("5/5 checked · 2/2 roles");
  await expect(page.locator(".review-role").first()).toContainText(verdict);
  await expect(page.getByText(/Evidence changed/)).toHaveCount(0);
  // The new rules have not checked this rewrite, so its pass is not reused.
  await expect(page.getByText(/Keeping 1 validated rewrite/)).toHaveCount(0);
  const again = await start(page, "Evaluate again");
  expect(again.document?.version).toBe(8);
  await complete({ records: outcomes(again) });
  await expect(page.locator(".role-review").first()).toContainText("Which release step became easier?");
});

test("Refine Story 3 checks only its role and applies only the confirmed story", async ({page}) => {
  const original = "Automated release checks.";
  const answer = "The checks caught missing deployment keys.";
  const question = "Which failures did the checks catch?";
  await upload(page, rich.replace("- Reduced build time.", "- Reduced build time.\n- " + original));
  const evaluation = activeDocument(undefined, evaluationFile).markdown + "\nCheck launch claims.";
  const guidance = "# Rewrite\nKeep the candidate’s vocabulary.";
  await page.getByRole("navigation").getByRole("link", {name:"Settings"}).click();
  for (const [file, value] of [[evaluationFile, evaluation], ["story-rewrite.md", guidance]]) {
    await page.getByRole("button", {name:new RegExp(file)}).click();
    await page.getByRole("dialog").getByRole("textbox").fill(value);
    await page.getByText("Save changes", {exact:true}).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.goBack();
  const task = await start(page);
  const [role, other] = task.items;
  const {storyId} = role.stories![2];
  const records = outcomes(task);
  const advice = {action:"refine" as const, evidence:[{storyId, fieldId:"contribution", quote:original}],
    reason:"The outcome is unclear.", question};
  records[0].review!.recommendations = [advice];
  const complete = (feedback: unknown) => push(page, {type:"complete",data:{feedback,usage:{}}}, true);
  await complete({records});
  const region = page.locator(".role-review li").filter({hasText:"Story 3"});
  await expect(region).toContainText(question);
  await expect(region.getByText("Help me rewrite")).toBeVisible();
  const bullets = page.locator(".review-role li .inline-value");
  const before = await bullets.allTextContents();
  const after = [...before];
  after[2] = original + " " + answer;
  const open = async () => {
    await region.getByText("Help me rewrite").click();
    await expect(region).toContainText(original);
    await expect(region.getByText("Approve and draft rewrite")).toBeDisabled();
    const field = region.getByRole("textbox",{name:question});
    await field.fill("Alex Rivera");
    await expect(region.getByRole("checkbox")).toHaveCount(0);
    await field.fill(answer);
    await expect(region.getByText("Approve and draft rewrite")).toBeDisabled();
  };
  await open();
  const send = async (count:number) => {
    await region.getByRole("checkbox").check();
    const input = await start(page,"Approve and draft rewrite",count);
    expect(input).toMatchObject({kind:"resumeRewrite",section:"story",answer,recommendation:advice,
      document:{version:4,markdown:guidance}, evaluation:{document:{version:9,markdown:evaluation},items:[role]}});
    expect(JSON.stringify(input)).not.toMatch(canary);
    expect(JSON.stringify(input)).not.toContain("Built the index.");
  };
  const response = {roleId:role.roleId, storyId, safe:true, question:null, passages:[original,answer]};
  await send(2);
  await complete({...response, storyId:other.stories![0].storyId});
  await expect(region.getByText(/No verified proposal/)).toBeVisible();
  await send(3);
  await complete({...response, passages:[original,"Led a team of 50."]});
  await expect(region.getByRole("checkbox")).toBeVisible();
  const check = async (count:number) => {
    await send(count);
    await complete(response);
    await expect.poll(() => page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(count+1);
    const recheck = await page.evaluate(() => (window as Harness & typeof globalThis).calls.at(-1)!);
    const expected = structuredClone(role);
    expected.stories![2].fields.push({fieldId:"wording",text:after[2]});
    expect(recheck.items[0]).toEqual(expected);
    expect(recheck.items.slice(1).map(i => i.section)).toEqual(["summary"]);
    expect(recheck.document).toEqual(task.document);
    expect(JSON.stringify(recheck)).not.toMatch(canary);
    await expect(region.getByText("Apply to working draft")).toHaveCount(0);
  };
  const overview = pass(task.items.at(-1)!);
  await check(4);
  await complete({records:[pass(other), overview]});
  await expect(region.getByText(/No verified proposal/)).toBeVisible();
  await check(6);
  await complete({records:[pass(role), overview]});
  await region.getByText("Dismiss proposal").click();
  expect(await bullets.allTextContents()).toEqual(before);
  await open();
  await check(8);
  await complete({records:[pass(role)]});
  await expect(region.getByRole("alert")).toContainText("The reply had no verified Summary result.");
  await expect(region.getByText("Apply anyway")).toBeVisible();
  await expect(region.getByText("Apply to working draft")).toHaveCount(0);
  await region.getByText("Dismiss proposal").click();
  await open();
  await check(10);
  await complete({records:[pass(role), overview]});
  await expect(region.getByText("Proposed wording")).toBeVisible();
  await expect(region).toContainText(after[2]);
  await region.screenshot({path:test.info().outputPath("story-proposal.png")});
  expect(await bullets.allTextContents()).toEqual(before);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await region.getByText("Apply to working draft").click();
  await expect(bullets).toHaveText(after);
  await expect(page.getByText(/Keeping 1 validated rewrite/)).toBeVisible();
  await expect(page.locator(".check-bar")).toContainText("5/5 checked");
  const again = await start(page,"Evaluate again",12);
  expect(again.items[0].stories![2].fields.at(-1)).toEqual({fieldId:"wording",text:after[2]});
  const report = fullReport(again);
  await complete({records, report});
  await expect(page.locator(".check-bar")).toContainText("Evaluation complete");
  const full = page.getByRole("region",{name:"Full report"});
  await expect(full).toContainText(report.assessment);
  await expect(full.locator("ol > li")).toHaveCount(2);
  await expect(full).not.toContainText(report.priorities[0].problem);
  await expect(full).toContainText(report.strengths[0].reason);
  await expect(full).not.toContainText(/could not be verified|left out/);
  const facts = page.getByRole("region",{name:"Facts to confirm"});
  await expect(facts.locator("li")).toHaveCount(2);
  await expect(facts).not.toContainText(report.questions[0].question);
  await expect(region).toHaveCount(0);
  await page.getByText("Save resume",{exact:true}).click();
  await expect(page.getByText("Open resume",{exact:true})).toBeVisible();
  await page.reload();
  await page.getByText("Open resume",{exact:true}).click();
  await expect(bullets).toHaveText(after);
  await expect(page.getByText(/Keeping 1 validated rewrite/)).toBeVisible();
  await bullets.first().click();
  await page.getByLabel("Story 1",{exact:true}).fill("Built deployment tools.");
  await page.getByLabel("Story 1",{exact:true}).press("Enter");
  await expect(page.getByText(/Keeping 1 validated rewrite/)).toHaveCount(0);
});

test("story projection follows identity after reordering and rejects a move across roles", () => {
  const draft = fixture();
  const [a,b] = draft.companies[0].roles;
  const story = a.stories.pop()!;
  a.stories.unshift(story);
  const project = () => rewriteCheck(checkSelection(draft,true).task, a.id!, checkEnvelope, story.id, "Updated.");
  const selected = project()!.items[0].stories!;
  expect(selected[0]).toMatchObject({storyId:story.id, fields:[{text:story.contribution},{text:"Updated."}]});
  expect(selected[1].fields).toHaveLength(1);
  b.stories.push(a.stories.shift()!);
  expect(project()).toBeUndefined();
});

test("cancel and edit invalidate a late story rewrite in a role without a summary", async ({page}) => {
  await upload(page);
  const task = await start(page);
  const records = task.items.map(pass);
  const role = task.items[1];
  const story = role.stories![1];
  const original = story.fields[0].text;
  records[1].state = "gap";
  records[1].review!.recommendations = [{action:"refine",reason:"Clarify the audience.",question:null,
    evidence:[{storyId:story.storyId,fieldId:"contribution",quote:original}]}];
  const complete = (feedback:unknown) => push(page,{type:"complete",data:{feedback,usage:{}}},true);
  await complete({records});
  const region = page.locator(".review-role").last();
  const answer = "I supported the operations team.";
  const response = {roleId:role.roleId, storyId:story.storyId, safe:true, question:null, passages:[original, answer]};
  await region.getByText("Help me rewrite").click();
  await region.getByRole("textbox").fill(answer);
  await region.getByRole("checkbox").check();
  await start(page,"Approve and draft rewrite",2);
  await region.getByText("Cancel rewrite").click();
  await complete(response);
  await expect(region.getByText(/Canceled/)).toBeVisible();
  await region.getByRole("checkbox").check();
  await start(page,"Approve and draft rewrite",3);
  await region.locator("li .inline-value").last().click();
  const field = region.getByLabel("Story 2",{exact:true});
  await field.fill("Maintained product search.");
  await field.press("Enter");
  await complete(response);
  await expect(page.getByText("Evaluate resume",{exact:true})).toBeEnabled();
  await expect(region.getByText("Help me rewrite")).toHaveCount(0);
  await expect(region.getByText("Apply to working draft")).toHaveCount(0);
  await expect(region.locator("li .inline-value").last()).toHaveText("Maintained product search.");
  expect(await page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(3);
});

const architecture = "Designed the membership architecture.";
const third = rich.replace("- Reduced build time.", "- Reduced build time.\n- " + architecture);
const architectureQuestion = "Which architecture decision did you make and why?";
const nested = readFileSync("tests/fixtures/compact-assignments.markdown","utf8").replace("Added family passes.",architecture);
for (const [kind,source] of [
  ["nested", nested],
  ["table", readFileSync("tests/fixtures/table.markdown","utf8").replace("Tuned queries. |","Tuned queries. |\n| Cedar Labs | Engineer | Search | 2020 - 2023 | " + architecture + " |")],
  ["clean", third],
  ["legacy", third],
  ["contact in sibling", third.replace("Built release tools.","Built release tools for ops-canary@work.test.")],
  ["contact in story", third.replace(architecture, architecture + " Shared designs with ops-canary@work.test.")],
] as const) {
  test("architecture guidance on fresh and reopened Story 3 " + kind, async ({page}) => {
    await upload(page,source);
    const task = await start(page);
    const [role] = task.items;
    const {storyId} = role.stories![2];
    const records = outcomes(task);
    const advice = {action:"refine" as const, evidence:[{storyId,fieldId:"contribution",quote:architecture}],
      reason:"Clarify the architectural trade-off.", question:architectureQuestion};
    records[0].review!.verdict = "The system design is clear, but the key decision is missing.";
    records[0].review!.recommendations = [advice];
    const complete = (feedback:unknown) => push(page,{type:"complete",data:{feedback,usage:{}}},true);
    await complete({records});
    const region = page.locator(".role-review").first();
    const guide = region.getByRole("button",{name:/rewrite Story 3/});
    await expect(region).toContainText(architectureQuestion);
    await expect(region).toContainText("Role assessment");
    await expect(region.locator("a")).toHaveAttribute("href","#story-"+storyId);
    await expect(guide).toHaveText("Help me rewrite");
    await expect(guide).toBeEnabled();
    await region.screenshot({path:test.info().outputPath("guide.png")});
    await guide.click();
    await expect(region.getByRole("textbox",{name:architectureQuestion})).toBeVisible();
    await region.getByText("Cancel",{exact:true}).click();
    await page.getByText("Save resume",{exact:true}).click();
    await expect(page.getByText("Open resume",{exact:true})).toBeVisible();
    if (kind === "legacy") {
      const document = {filename:evaluationFile,version:5,markdown:versions(undefined,evaluationFile)[4]};
      await page.evaluate(async document => new Promise<void>(resolve => {
        const db = indexedDB.open("offerbound-resumes");
        db.onsuccess = () => {
          const tx = db.result.transaction("drafts","readwrite");
          const cursor = tx.objectStore("drafts").openCursor();
          cursor.onsuccess = () => {
            const entry = cursor.result!;
            const value = entry.value;
            const review = value.evaluation;
            review.version = 4;
            review.document = document;
            review.snapshot = JSON.stringify({...JSON.parse(review.snapshot),document,version:4});
            for (const row of review.records) if (row.review) delete row.review.summaryState;
            entry.update(value);
          };
          tx.oncomplete = () => resolve();
        };
      }),document);
    }
    await page.reload();
    await controlProvider(page);
    await page.getByText("Open resume",{exact:true}).click();
    await expect(region).toContainText(architectureQuestion);
    if (kind === "legacy") await expect(page.locator(".check-bar")).toContainText("resume-evaluation.md v5");
    const bullets = page.locator(".review-role li .inline-value");
    const before = await bullets.allTextContents();
    const summaries = page.locator("#section-summary .inline-value, .role-summary .inline-value");
    const unchanged = await summaries.allTextContents();
    await guide.click();
    const answer = "I isolated renewal processing to keep signups available.";
    const field = region.getByRole("textbox",{name:architectureQuestion});
    await field.fill("Contact ops-canary@work.test.");
    await expect(region.getByRole("checkbox")).toHaveCount(0);
    await field.fill(answer);
    await expect(region.getByText("Approve and draft rewrite")).toBeDisabled();
    await region.getByRole("checkbox").check();
    const input = await start(page,"Approve and draft rewrite");
    expect(input).toMatchObject({section:"story",recommendation:advice,answer,
      evaluation:{document:task.document, items:[role]}, document:{filename:"story-rewrite.md"}});
    const privateText = /Alex Rivera|Casey Brook|alex@example|Northern Lights/;
    expect(JSON.stringify(input)).not.toMatch(privateText);
    expect(JSON.stringify(input)).not.toContain("Built the index");
    const shown = role.stories![2].fields[0].text;
    await complete({roleId:role.roleId,storyId,safe:true,question:null,passages:[shown,answer]});
    await expect.poll(() => page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(2);
    const validation = await page.evaluate(() => (window as Harness & typeof globalThis).calls[1]);
    expect(JSON.stringify(validation)).not.toMatch(privateText);
    if (kind.startsWith("contact")) {
      expect(JSON.stringify(input)).toContain("ops-canary@work.test");
      expect(JSON.stringify(validation)).toContain("ops-canary@work.test");
    }
    expect(validation.document).toEqual(task.document);
    expect(validation.items[0].stories![2].fields.at(-1)).toEqual({fieldId:"wording",text:shown+" "+answer});
    await complete({records:validation.items.map(pass)});
    await expect(region.getByText("Proposed wording")).toBeVisible();
    await expect(region).not.toContainText(privateText);
    expect(await bullets.allTextContents()).toEqual(before);
    await region.getByText("Apply to working draft").click();
    const after = [...before];
    after[2] += " " + answer;
    await expect(bullets).toHaveText(after);
    await page.getByText("Save resume",{exact:true}).click();
    await expect(page.getByText("Open resume",{exact:true})).toBeVisible();
    await page.reload();
    await page.getByText("Open resume",{exact:true}).click();
    await expect(bullets).toHaveText(after);
    expect(await summaries.allTextContents()).toEqual(unchanged);
    await expect(page.getByText(/Keeping 1 validated rewrite/)).toBeVisible();
  });
}

test("incomplete sources explain recovery beside the recommendation without sharing", async ({page}) => {
  const source = "Experience\nCedar Labs | Engineer\n- Built a dashboard for\n users at https://example.test";
  await upload(page,source);
  const task = await start(page);
  const records = outcomes(task);
  await push(page,{type:"complete",data:{feedback:{records},usage:{}}},true);
  const card = page.locator(".role-review");
  await expect(card).toContainText("The full source passage could not be verified");
  await expect(card.getByText("this story")).toHaveAttribute("href","#story-"+task.items[0].stories![0].storyId);
  await expect(card.getByRole("button")).toHaveCount(0);
  expect(await page.evaluate(() => (window as Harness & typeof globalThis).calls.length)).toBe(1);
});

test("guided role checks selected changes and preserves the prior version", async ({page}) => {
  const stories = ["Migrated checkout, cutting wait time in half.", "Built deployment checks.",
    "Added release gates.", "Attended weekly meetings.", "Automated rollback."];
  const source = rich.replace("- Built release tools.\n- Reduced build time.",stories.map(s=>"- "+s).join("\n"));
  await upload(page,source);
  const guidance = "# Role interview\nAsk about personal deployment remit first.";
  await page.getByRole("navigation").getByRole("link",{name:"Settings"}).click();
  await page.getByRole("button",{name:/story-rewrite.md/}).click();
  await page.getByRole("dialog").getByRole("textbox").fill(guidance);
  await page.getByText("Save changes",{exact:true}).click();
  await page.goBack();
  const task = await start(page);
  const [role,other] = task.items;
  const refs = role.stories!.map(s=>({storyId:s.storyId,fieldId:"contribution",quote:s.fields[0].text}));
  const records = outcomes(task);
  records[0].review = {summaryState:"gap",verdict:"Clarify remit and consolidate deployment work.",recommendations:[
    {action:"rework",evidence:[{storyId:null,fieldId:"roleSummary",quote:"Owned the release platform."}],reason:"Personal remit is unclear.",question:"Which part was yours?"},
    {action:"combine",evidence:refs.slice(1,3),reason:"These describe one release process.",question:null},
    {action:"omit",evidence:[refs[3]],reason:"A generic duty adds little.",question:null},
    {action:"refine",evidence:[refs[4]],reason:"Clarify the result for users.",question:"What improved?"},
  ]};
  const complete = (feedback:unknown)=>push(page,{type:"complete",data:{feedback,usage:{}}},true);
  await complete({records});
  const card = page.locator(".review-role").first();
  const bullets = card.locator(".role-summary + ul li .inline-value");
  await expect(bullets).toHaveText(stories);
  await page.getByText("Save resume",{exact:true}).click();
  await page.getByText("Open resume",{exact:true}).click();
  await expect(card.locator(".role-review")).toHaveCount(1);
  await expect(card.locator(".role-summary .check-gap, .role-summary + ul .check-gap")).toHaveCount(0);
  await expect(card.locator(".role-review").getByText(/Which part was yours/)).toBeVisible();
  await expect(card.getByRole("button",{name:"Help me rewrite Story 5"})).toBeVisible();
  await expect(card.locator(".role-review a")).toHaveText(["Role summary","Story 2","Story 3","Story 4","Story 5"]);
  await card.screenshot({path:test.info().outputPath("role-plan.png")});
  await card.getByRole("button",{name:"Help me rewrite Story 5"}).click();
  await expect(card.getByRole("textbox",{name:"What improved?"})).toBeVisible();
  await expect(card.locator(".role-review .summary-rewrite")).toContainText(stories[4]);
  await expect(card.getByRole("button",{name:"Guide me through this role"})).toHaveCount(0);
  await card.getByText("Cancel",{exact:true}).click();
  await expect(bullets).toHaveText(stories);
  expect(await page.evaluate(()=>(window as Harness & typeof globalThis).calls.length)).toBe(1);
  const stored = () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve=>{
      const request = indexedDB.open("offerbound-resumes");
      request.onsuccess = ()=>resolve(request.result);
    });
    function all(store:string) {
      return new Promise<unknown[]>(resolve=>{
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = ()=>resolve(request.result);
      });
    }
    const snapshot = {versions:await all("versions"),originals:await all("originals")};
    db.close();
    return snapshot;
  });
  const before = await stored();
  expect(before.versions).toHaveLength(1);
  await expect(card.getByText("Review what you’ll share")).toHaveCount(0);
  await expect(card.getByRole("button",{name:/Guide me through/})).toHaveCount(1);
  await card.getByText("Guide me through this role",{exact:true}).click();
  await expect(card.locator(".role-guide")).toContainText("Profile stays local");
  const ask = (operation:string,index:number,question:string,status="question")=>complete({
    roleId:role.roleId,status,message:"Explain the missing evidence.",next:{operation,index,question},edits:[]});
  const field = card.getByRole("textbox");
  const answer = async (value:string,n:number)=>{
    await field.fill(value);
    return start(page,"Confirm and continue",n);
  };
  await expect(field).toHaveAccessibleName("Which part was yours?");
  await expect(card.getByText("Which part was yours?",{exact:true})).toHaveCount(1);
  await expect(card.locator("blockquote")).toHaveText("Owned the release platform.");
  await expect(card.locator(".role-review, .check-gap")).toHaveCount(0);
  await field.fill("Alex Rivera");
  await expect(card.getByText("Confirm and continue")).toBeDisabled();
  const first = await answer("I helped.",2);
  expect(first).toMatchObject({verdict:records[0].review!.verdict,recommendations:records[0].review!.recommendations});
  expect(first).toMatchObject({section:"role",document:{version:4,markdown:guidance},evaluation:{document:task.document,items:[role]}});
  expect(JSON.stringify(first)).not.toMatch(canary);
  expect(JSON.stringify(first)).not.toContain(other.roleId!);
  await ask("summary",0,"Which deployment step did you own?","missing");
  await expect(field).toHaveAccessibleName("Which deployment step did you own?");
  await card.screenshot({path:test.info().outputPath("role-question.png")});
  const summary = "I owned deployment gates for checkout engineers.";
  expect(JSON.stringify(await answer(summary,3))).not.toContain("I helped.");
  await ask("remove",2,"Should this duty stay?");
  await start(page,"Add missing evidence",4);
  await ask("refine",2,"Which decision did you make?");
  await card.getByText("Back",{exact:true}).click();
  await start(page,"Keep unchanged",5);
  await ask("refine",3,"What improved for users?");
  await card.getByText("Back",{exact:true}).click();
  await start(page,"Agree to remove",6);
  await ask("refine",3,"What improved for users?");
  const result = "Releases recovered without manual intervention.";
  await answer(result,7);
  await ask("add",0,"What separate launch problem did you solve?");
  const action = "When releases stalled, I built a queue inspector.";
  await answer(action,8);
  await ask("add",0,"What changed for operators?");
  const outcome = "Operators could identify stuck jobs.";
  await answer(outcome,9);
  await complete({roleId:role.roleId,status:"proposal",message:"Review the supported changes.",next:null,
    edits:[{index:0,operation:"summary",includeOriginal:false,support:null},{index:1,operation:"combine",includeOriginal:true,support:null},
      {index:2,operation:"remove",includeOriginal:false,support:null},{index:3,operation:"refine",includeOriginal:true,support:null},
      {index:0,operation:"add",includeOriginal:false,support:{situation:3,action:3,result:4}}]});
  await expect(card.locator(".role-diff input")).toHaveCount(5);
  await expect(card.locator("ins")).toHaveText([summary,stories[1]+" "+stories[2],stories[4]+" "+result,action+" "+outcome]);
  expect(await card.locator(".role-diff .choice").evaluateAll(labels=>labels.every(l=>l.scrollWidth<=l.clientWidth))).toBe(true);
  await card.screenshot({path:test.info().outputPath("role-diff.png")});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const full = await start(page,"Check selected changes",10);
  expect(full.items.map(i => i.section)).toEqual(["role", "summary"]);
  expect(full.recheck!.storyIds).toEqual([refs[1].storyId, refs[4].storyId, full.items[0].stories![3].storyId]);
  expect(full.items[0].stories!.map(s=>s.storyId)).toEqual([refs[0].storyId,refs[1].storyId,refs[4].storyId,expect.any(String)]);
  await complete({records:full.items.map(pass)});
  await expect(card.getByText("Apply selected changes")).toBeVisible();
  await card.getByLabel(/Remove from this draft/).uncheck();
  await expect(card.getByText("Apply selected changes")).toHaveCount(0);
  const partial = await start(page,"Check selected changes",11);
  expect(partial.items[0].stories![2].storyId).toBe(refs[3].storyId);
  const unquoted = {itemId:"summary",roleId:null,state:"gap",gap:{criterion:"Overall",fieldId:"summary",
    quote:"Text that is not in Summary.",reason:"The focus is unclear.",question:"Which focus is current?"}};
  await complete({records:[pass(partial.items[0]),unquoted]});
  await expect(card.getByRole("alert")).toContainText("The reply had no verified Summary result.");
  await expect(card.getByText("Apply selected changes")).toHaveCount(0);
  await card.getByText("Apply anyway").click();
  await expect(page.locator(".check-bar")).toContainText("4/5 checked");
  const expected = [stories[0],stories[1]+" "+stories[2],stories[3],stories[4]+" "+result,action+" "+outcome];
  await expect(bullets).toHaveText(expected);
  await card.screenshot({path:test.info().outputPath("role-applied.png")});
  await expect(card.locator(".role-diff")).toHaveCount(0);
  await expect(card.locator(".role-summary")).toContainText(summary);
  await expect(page.locator(".review-role").last()).toContainText("Built the index.");
  await page.getByText("Save resume",{exact:true}).click();
  await expect(page.getByText("Version 2",{exact:true})).toBeVisible();
  await page.reload();
  await page.getByText("Open resume",{exact:true}).click();
  await expect(bullets).toHaveText(expected);
  const after = await stored();
  expect(after.originals).toEqual(before.originals);
  expect(after.versions).toHaveLength(2);
  expect(after.versions).toContainEqual(before.versions[0]);
});

test("one-role guide skips unsupported examples, rejects overlapping edits and cancels late replies", async ({page})=>{
  await upload(page,"Experience\nCedar Labs | Engineer | 2022 - Present\n- Built release tools.\n- Coordinated releases.");
  const task = await start(page);
  expect(task.items).toHaveLength(1);
  const [role] = task.items;
  const records = outcomes(task);
  records[0].review!.recommendations[0].question = null;
  const complete = (feedback:unknown)=>push(page,{type:"complete",data:{feedback,usage:{}}},true);
  await complete({records});
  const card = page.locator(".review-role");
  const first = await start(page,"Guide me through this role",2);
  expect(first.document).toMatchObject({version:3,markdown:expect.stringContaining("## Guide a role")});
  const question = {roleId:role.roleId,status:"question",message:"Consider a separate project.",edits:[],
    next:{index:0,operation:"add",question:"What problem led to another change?"}};
  await complete(question);
  await start(page,"Skip",3);
  const edit = {operation:"add",index:0,includeOriginal:false,support:{action:0,result:0,situation:0}};
  const proposal = {...question,status:"proposal",next:null,edits:[edit]};
  await complete(proposal);
  await expect(card.getByRole("alert")).toContainText("Could not verify");
  await start(page,"Retry",4);
  await complete({...question,status:"complete",next:null,message:"No more supported changes."});
  await expect(card.getByText("No changes proposed")).toBeVisible();
  await card.getByText("Cancel guide").click();
  await start(page,"Guide me through this role",5);
  await complete({...question,next:{operation:"refine",index:0,question:"Who used the tools?"}});
  await card.getByRole("textbox").fill("Operators used the tools.");
  await start(page,"Confirm and continue",6);
  const update = {index:0,operation:"refine",includeOriginal:true,support:null};
  await complete({...proposal,edits:[update,update]});
  await expect(card.getByRole("alert")).toContainText("Could not verify");
  await expect(card.getByRole("textbox")).toHaveValue("Operators used the tools.");
  await page.evaluate(()=>{(window as Harness & typeof globalThis).hang=true;});
  const stopped = await start(page,"Retry",7);
  await expect(card.getByRole("status").filter({hasText:"Checking your answer"})).toBeVisible();
  await card.getByText("Stop",{exact:true}).click();
  await expect(card.getByRole("textbox")).toHaveValue("Operators used the tools.");
  expect(await start(page,"Retry",8)).toEqual(stopped);
  await complete({invalid:true});
  await expect(card.getByRole("alert")).toContainText("Could not verify");
  expect(await start(page,"Retry",9)).toEqual(stopped);
  await card.getByText("Stop",{exact:true}).click();
  await complete({...proposal,edits:[update]});
  await expect(card.getByRole("textbox")).toHaveValue("Operators used the tools.");
  await card.getByText("Cancel guide").click();
  await expect(card.getByText("Guide me through this role")).toBeEnabled();
  await expect(card.locator(".role-diff")).toHaveCount(0);
  await expect(card.locator(".role-summary + ul li .inline-value")).toHaveText(["Built release tools.","Coordinated releases."]);
});

test("focused role summary accepts clear scope despite an independent story gap", async ({page})=>{
  await upload(page,rich.replace("Reduced build time.","Reduced build time. Email: sibling@work.test."));
  const task = await start(page);
  const role = task.items[0];
  const records = outcomes(task);
  const storyOnly = structuredClone(records[0]);
  const question = "Which part of release delivery did you own?";
  const original = role.fields[0].text;
  const summary = {action:"rework" as const,reason:"Personal scope is unclear.",question,
    evidence:[{storyId:null,fieldId:"roleSummary",quote:original}]};
  records[0].review!.summaryState = "gap";
  records[0].review!.recommendations[0].question = null;
  records[0].review!.recommendations.push(summary);
  const complete = (feedback:unknown)=>push(page,{type:"complete",data:{feedback,usage:{}}},true);
  await complete({records});
  const card = page.locator(".review-role").first();
  const answer = "I owned preflight checks for product teams.";
  await expect(card.locator(".role-summary [title]")).toHaveCount(0);
  await expect(card.getByRole("button",{name:/Guide me through/})).toHaveCount(1);
  await page.evaluate(()=>{(window as Harness & typeof globalThis).hang=true;});
  const started = Date.now();
  await card.getByText("Guide me through this role",{exact:true}).click();
  const field = card.getByRole("textbox");
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleName(question);
  await expect(card.locator("blockquote")).toHaveText(original);
  test.info().annotations.push({type:"Local guide opening in ms",description:String(Date.now()-started)});
  expect(await page.evaluate(()=>(window as Harness & typeof globalThis).calls.length)).toBe(1);
  await field.fill("I helped.");
  const weak = await start(page,"Confirm and continue",2);
  expect(JSON.stringify(weak)).toContain("sibling@work.test");
  expect(weak).toMatchObject({section:"role",pending:{index:1,operation:"summary",question,answer:"I helped."},evaluation:{items:[role]}});
  await card.getByText("Stop",{exact:true}).click();
  expect(await start(page,"Retry",3)).toEqual(weak);
  const follow = "Which preflight checks did you own?";
  await complete({roleId:role.itemId,status:"missing",message:"Clarify your remit.",edits:[],next:{operation:"summary",index:1,question:follow}});
  await expect(field).toHaveAccessibleName(follow);
  await field.fill(answer);
  await card.screenshot({path:test.info().outputPath("summary-question.png")});
  const full = await start(page,"Confirm and continue",4);
  expect(full).toMatchObject({pending:{question:follow,answer}});
  expect(JSON.stringify(full)).not.toContain("I helped.");
  await complete({roleId:role.itemId,status:"proposal",message:"Review the summary.",next:null,
    edits:[{operation:"summary",index:1,includeOriginal:false,support:null}]});
  await expect(card.locator("del")).toHaveText(original);
  await expect(card.locator("ins")).toHaveText(answer);
  const check = await start(page,"Check selected changes",5);
  expect(check.items[0].stories).toEqual(role.stories);
  expect(check.document).toEqual(task.document);
  await complete({records:[storyOnly, pass(check.items[1])]});
  await card.getByText("Apply selected changes").click();
  await expect(card.locator(".role-summary .inline-value")).toHaveText(answer);
  await expect(card.locator(".role-diff")).toHaveCount(0);
  await expect(card).toContainText(storyOnly.review!.verdict);
});

for (const action of ["combine","omit"] as const) {
  test("immediate guide for " + action + " alone",async({page})=>{
    await upload(page);
    const task = await start(page);
    const records = outcomes(task);
    const role = task.items[0];
    const evidence = role.stories!.slice(0,action==="combine"?2:1).map(s=>({
      storyId:s.storyId,fieldId:"contribution",quote:s.fields[0].text,
    }));
    records[0].review!.recommendations = [{action,evidence,reason:"This repeats release work.",question:null}];
    await push(page,{type:"complete",data:{feedback:{records},usage:{}}},true);
    const card = page.locator(".review-role").first();
    await card.getByText("Guide me through this role",{exact:true}).click();
    await expect(card.locator(".role-guide")).toContainText("Profile stays local");
    expect(await page.evaluate(()=>(window as Harness & typeof globalThis).calls.length)).toBe(1);
    if (action==="combine") {
      await expect(card.locator("ins")).toHaveText("Built release tools. Reduced build time.");
      await expect(card.getByText("Apply selected changes")).toHaveCount(0);
      const check = await start(page,"Check selected changes",2);
      expect(check.items.map(i => i.itemId)).toEqual([role.itemId, "summary"]);
      await push(page,{type:"complete",data:{feedback:{records:check.items.map(pass)},usage:{}}},true);
      await expect(card.getByText("Apply selected changes")).toBeEnabled();
    } else {
      await expect(card.locator("blockquote")).toHaveText(evidence[0].quote);
      await expect(card.getByText("Add missing evidence")).toBeVisible();
      await expect(card.getByText("Agree to remove")).toBeVisible();
      const input = await start(page,"Keep unchanged",2);
      expect(input).toMatchObject({pending:{operation:"remove",choice:"keep",index:0}});
      await push(page,{type:"complete",data:{feedback:{roleId:role.roleId,status:"complete",
        message:"Kept the original.",next:null,edits:[]},usage:{}}},true);
    }
    await card.getByText("Cancel guide").click();
    await expect(card.locator(".role-summary + ul .inline-value")).toHaveText(["Built release tools.","Reduced build time."]);
  });
}

test("changed guide rules require a bounded request and support stop and retry",async({page})=>{
  await upload(page);
  const task = await start(page);
  await push(page,{type:"complete",data:{feedback:{records:outcomes(task)},usage:{}}},true);
  await expect(page.locator(".check-bar")).toContainText("5/5");
  const markdown = "# Interview\nCheck which audience benefited.";
  await page.getByRole("navigation").getByRole("link",{name:"Settings"}).click();
  await page.getByRole("button",{name:/story-rewrite.md/}).click();
  await page.getByRole("dialog").getByRole("textbox").fill(markdown);
  await page.getByText("Save changes",{exact:true}).click();
  await page.goBack();
  const card = page.locator(".review-role").first();
  await expect(card.locator(".role-guide")).toContainText("Profile stays local");
  await page.clock.install();
  await page.evaluate(()=>{(window as Harness & typeof globalThis).hang=true;});
  const request = await start(page,"Guide me through this role",2);
  expect(request.document.markdown).toBe(markdown);
  await expect(card.getByText(/Preparing a question/)).toBeVisible();
  await page.clock.fastForward(31000);
  await expect(card.getByRole("alert")).toContainText("30 seconds");
  expect(await start(page,"Retry",3)).toEqual(request);
  await card.getByText("Stop",{exact:true}).click();
  await push(page,{type:"complete",data:{feedback:{roleId:task.items[0].roleId,status:"question",
    message:"Identify who benefited.",next:{index:0,operation:"refine",question:"Which team benefited?"},edits:[]},usage:{}}},true);
  await expect(card.getByRole("alert")).toContainText("Stopped");
  await expect(card.getByRole("textbox")).toHaveCount(0);
  await card.getByText("Cancel guide").click();
});

test("immediate guide preserves evaluation order and a later summary question",async({page})=>{
  await upload(page);
  const task = await start(page);
  const records = outcomes(task);
  const role = task.items[0];
  const question = "Which part of the platform did you own?";
  const review = records[0].review!;
  review.summaryState = "gap";
  review.recommendations.push({action:"rework",reason:"Clarify personal remit.",question,
    evidence:[{storyId:null,fieldId:"roleSummary",quote:role.fields[0].text}]});
  await push(page,{type:"complete",data:{feedback:{records},usage:{}}},true);
  const card = page.locator(".review-role").first();
  await card.getByText("Guide me through this role",{exact:true}).click();
  await expect(card.getByRole("textbox")).toHaveAccessibleName(review.recommendations[0].question!);
  await start(page,"Skip",2);
  await push(page,{type:"complete",data:{feedback:{roleId:role.roleId,status:"question",message:"Clarify personal remit.",
    next:{operation:"summary",index:1,question:"Which component was yours?"},edits:[]},usage:{}}},true);
  await expect(card.getByRole("textbox")).toHaveAccessibleName(question);
  await expect(card.getByText(question,{exact:true})).toHaveCount(1);
  await expect(card.locator("blockquote")).toHaveText(role.fields[0].text);
  await expect(card.locator(".role-summary + ul > li")).toHaveCount(2);
  await card.getByText("Cancel guide").click();
  await expect(card.locator(".role-review")).toContainText(question);
});

for (const format of ["current", "filtered v5", "grouped v5", "grouped v4", "summary-only v4", "per-item v3"] as const) {
  test("reopened role assessment layout " + format, async ({page}) => {
    await upload(page, readFileSync("tests/fixtures/assignments.markdown","utf8"));
    const task = await start(page);
    const roles = task.items.filter(i => i.section === "role");
    expect(roles).toHaveLength(3);
    const questions = ["Which part of check-in did you own?", "Which archive feature did you own?", "Which planning step did you own?"];
    const records = task.items.map(pass);
    for (const [i, role] of roles.entries()) {
      const summary = role.fields.find(f=>f.fieldId==="roleSummary")!;
      const story = role.stories![0];
      records[i] = {...records[i],state:"gap",review:{summaryState:"gap",verdict:"Clarify personal remit and results.",recommendations:[
        {action:"rework",reason:"The summary describes the product only.",question:questions[i],
          evidence:[{storyId:null,fieldId:"roleSummary",quote:summary.text}]},
        {action:"refine",reason:"Clarify the outcome.",question:"What changed for users?",
          evidence:[{storyId:story.storyId,fieldId:story.fields[0].fieldId,quote:story.fields[0].text}]}
      ]}};
    }
    await push(page,{type:"complete",data:{feedback:{records},usage:{}}},true);
    await expect(page.locator(".role-review")).toHaveCount(3);
    await page.getByText("Save resume",{exact:true}).click();
    await expect(page.getByText("Open resume",{exact:true})).toBeVisible();
    const read = () => page.evaluate(async () => new Promise<ReturnType<typeof fixture> & {evaluation: SavedCheck}>(resolve=>{
      const db = indexedDB.open("offerbound-resumes");
      db.onsuccess=()=>{
        const request = db.result.transaction("drafts").objectStore("drafts").getAll();
        request.onsuccess=()=>{resolve(request.result[0]);db.result.close();};
      };
    }));
    const draft = await read();
    const saved = draft.evaluation;
    if (format !== "current") {
      const version = format === "per-item v3" ? 3 : format.endsWith("v5") ? 5 : 4;
      const ruleVersion = version === 5 ? 6 : 4;
      const file = {filename:evaluationFile,version:ruleVersion,markdown:versions(undefined,evaluationFile)[ruleVersion - 1]} as const;
      if (format === "filtered v5") {
        const hidden = draft.companies[0].roles[0].stories[1];
        hidden.contribution = hidden.wording = "jordan@example.test";
        (draft.template.schools ??= []).push({
          school:"jordan@example.test", degree:"", subject:"", dates:"", location:"", details:"",
        });
        draft.template.skills.push({label:"Other", value:"jordan@example.test"});
        draft.template.summary += "\nEmail: jordan@example.test";
      }
      const old = checkSelection(draft,true,file,version).task;
      const rows = old.items.map((item):CheckRecord=>{
        const {itemId,roleId} = item;
        const index = roles.findIndex(r=>r.itemId===itemId);
        if (index<0) return {itemId,roleId,state:"pass",gap:null};
        if (version === 5) return records[index];
        if (format==="grouped v4") {
          const row = structuredClone(records[index]);
          delete row.review!.summaryState;
          return row;
        }
        return {itemId,roleId,state:"gap",gap:{criterion:"Scope",fieldId:"roleSummary",quote:item.fields[0].text,
          reason:"The summary describes the product only.",question:questions[index]}};
      });
      Object.assign(saved,{version,document:file,snapshot:JSON.stringify({...old,version}),records:rows});
      await page.evaluate(async draft=>new Promise<void>(resolve=>{
        const db = indexedDB.open("offerbound-resumes");
        db.onsuccess=()=>{
          const tx=db.result.transaction("drafts","readwrite");
          const request=tx.objectStore("drafts").openCursor();
          request.onsuccess=()=>request.result!.update(draft);
          tx.oncomplete=()=>{db.result.close();resolve();};
        };
      }),draft);
    }
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Network.setCacheDisabled",{cacheDisabled:true});
    await page.reload();
    await controlProvider(page);
    await page.getByText("Open resume",{exact:true}).click();
    const cards = page.locator(".review-role");
    await expect(cards).toHaveCount(3);
    if (format === "filtered v5") {
      await expect(page.locator(".check-bar")).toContainText("Partial evaluation");
      await expect(cards.first().locator(".role-review")).toContainText("Limited context");
      await expect(cards.nth(1).locator(".role-review")).not.toContainText("Limited context");
      for (const section of ["summary", "skills", "education"]) {
        const region = page.locator("#section-" + section);
        await expect(region).toContainText("Limited context");
        await expect(region.locator(".check-count")).toContainText("Incomplete");
      }
      await expect(page.locator("#section-experience .check-count")).toContainText("2/3 fully checked");
    } else if (format === "grouped v5") {
      await expect(page.locator(".check-bar")).toContainText("Evaluation complete");
    }
    for (const [index, role] of roles.entries()) {
      const card = cards.nth(index);
      await card.screenshot({path:test.info().outputPath("role-"+index+".png")});
      await expect(card.locator(".role-review")).toContainText(questions[index]);
      await expect(card.locator(".check-gap")).toHaveCount(0);
      await expect(card.locator(".role-summary + ul")).toHaveCount(1);
      if (format === "grouped v4" || format === "grouped v5" || format === "current") {
        await expect(card.getByRole("button",{name:"Help me rewrite Story 1"})).toBeVisible();
      }
      const link = card.getByRole("link",{name:"Role summary"});
      await expect(link).toHaveAttribute("href","#role-summary-"+role.itemId);
      await link.click();
      await expect(card.locator(".role-summary")).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
    }
    await page.getByText("Resume tools",{exact:true}).click();
    await page.getByRole("button",{name:/^Version 1 ·/}).click();
    const version = page.getByRole("article",{name:"Version 1"});
    await expect(version).toContainText("Delivered accessible check-in");
    await expect(version.locator(".check-gap")).toHaveCount(0);
    await page.getByText("Back to review",{exact:true}).click();
    await expect(cards.first().locator(".role-review")).toContainText(questions[0]);
    expect((await read()).evaluation).toEqual(saved);
    if (format === "grouped v4") {
      const first = cards.first();
      await first.locator(".role-summary .inline-value").click();
      const field = first.getByRole("textbox",{name:"Role summary",exact:true});
      await field.fill("I owned the check-in workflow.");
      await field.press("Enter");
      await expect(first.locator(".role-review")).toHaveCount(0);
      await expect(page.getByText("Evaluate resume",{exact:true})).toBeEnabled();
      await page.getByText("Resume tools",{exact:true}).click();
      await page.getByText("Earlier evaluations (1)",{exact:true}).click();
      await page.locator("summary").filter({hasText:/Resume review v1 · Revision/}).click();
      await expect(page.getByText(/Which part of check-in did you own/)).toBeVisible();
      await page.getByText("Back to review",{exact:true}).click();
      await expect(first).not.toContainText(questions[0]);
    }
    expect(await page.evaluate(()=>(window as Harness & typeof globalThis).calls)).toEqual([]);
  });
}

test("evaluation preserves assignment skills across import and legacy splits", () => {
  const source = readFileSync("tests/fixtures/assignments.markdown", "utf8")
    .replace("**Tech Stack:** TypeScript, CSS", "**Tech Stack:** Rust, References: Dr. Casey Brook; Dr. Morgan Lee");
  const { fields } = normalizeImport(source);
  const role = fields.companies[0].roles[0];
  expect(role.skills?.join(" ")).toContain("Morgan Lee");
  const client = normalizeImport(source.replace("References: Dr. Casey Brook; Dr. Morgan Lee", "Client references for this role, Avery Finch, Casey Brook"));
  const imported = client.fields.companies[0].roles[0].skills;
  expect(imported?.join(" ")).toContain("Avery Finch");
  for (const skills of [role.skills, imported, ["Rust", "References: Dr. Casey Brook", "Dr. Morgan Lee"],
    ["Rust", "References", "Dr. Casey Brook", "Dr. Morgan Lee"],
    ["Rust", "Client contacts for this role, Avery Finch; Casey Brook."],
    ["Rust", "Contact", "Dr. Casey Brook", "Dr. Morgan Lee"],
    ["Rust", "Client references for this role.", "Dr. Casey Brook", "Dr. Morgan Lee"],
    ["Rust", "Client contact for this role.", "Dr. Casey Brook", "Dr. Morgan Lee"],
    ["Rust", "Professional references for this role", "Dr. Casey Brook", "Dr. Morgan Lee"],
    ["Rust", "Contact person: Dr. Casey Brook", "Dr. Morgan Lee"]]) {
    role.skills = skills;
    const draft = { ...fields, revision: 0, receipts: [], findings: [] };
    const original = structuredClone(draft);
    const { task } = checkSelection(draft, true);
    for (const request of [task, summaryCheck(task, "summary", checkEnvelope)!]) {
      expect(checkMessage(request)).toContain("Rust");
      for (const skill of skills!) expect(checkMessage(request)).toContain(skill);
    }
    expect(draft).toEqual(original);
  }
});

test("evaluation and summary context retain identifiers in supported fields", () => {
  const draft = fixture();
  const role = draft.companies[0].roles[0];
  for (const row of ["CAD Account developer-123", "CAD Handle mira_dev", "IT Handles mira-dev",
    "Updated Social Media\nHandle: mira-dev", "CAD | User ID: mira-dev", "CAD URL mira-dev"]) {
    role.summary = row;
    role.stories[0].context = row;
    draft.template.skills = [{label:"Tools", value:row}];
    const {task} = checkSelection(draft, true);
    expect(task.items[0].fields[0].text).toBe(row);
    expect(task.items[0].stories![0].fields).toContainEqual({fieldId:"context",text:row});
    expect(task.items.find(i => i.section === "skills")!.fields[0].text).toBe(row);
    expect(summaryCheck(task, "summary", checkEnvelope)!.items[0].careerEvidence).toContain("Skills · " + row);
  }
});

for (const label of ["Account ID", "Account-ID", "Account_ID", "Account–ID", "Account\nID"]) {
  test(`${label.replace("\n", " wrapped ")} stays local during scans and remains verbatim in explicit evaluation`, () => {
    const source = "Skills\nRust\n" + label + ": mira-dev";
    const { fields } = normalizeImport(source);
    const destination = { provider: "codex" as const, engine: "gpt-6.2-sol", current: () => true, profile: false };
    for (const scan of [prepare(source, destination), prepare(source, destination, fields.template, true)]) {
      expect.soft(scan.approval!.input.task.skills).toEqual([{ label: "", value: "Rust" }]);
      expect.soft(JSON.stringify(scan.approval!.input)).not.toContain("mira-dev");
    }
    const draft = fixture();
    draft.template.skills = fields.template.skills;
    draft.companies[0].roles[0].summary = label + ": mira-work";
    const { task } = checkSelection(draft, true);
    expect(task.items.find(item => item.section === "skills")!.fields.map(field => field.text))
      .toEqual(label.includes("\n") ? ["Rust", "Account", "mira-dev"] : ["Rust", "mira-dev"]);
    expect(checkMessage(task)).toContain(JSON.stringify(label + ": mira-work"));
  });
}

test("wrapped and standalone account labels stay local only for scans", () => {
  for (const field of ["Account\tID\tmira-dev", "Account ID mira-dev", "Account ID\nmira-dev",
    "Account_ID mira-dev", "**Account-ID** mira-dev", "Account\nID mira-dev",
    "Updated Social Media\nHandle: mira-dev", "Updated Social Media\nHandle\nmira-dev",
    "Updated Social Media\nHandle mira-dev", "**Handle** mira-dev", "Username mira-dev", "Handle mira-dev",
    "Updated Social Media\n**Username:**\n  mira-dev", "Handle: mira-dev", "Account:\nmira-dev",
    "User ID: mira-dev", "Username\nmira-dev", "Updated Social Media User\nName: mira-dev"]) {
    const source = "Skills\nCAD\n" + field + "\n**Tools:** SQL";
    const imported = normalizeImport(source).fields.template;
    const destination = { provider: "codex" as const, engine: "gpt-6.2-sol", current: () => true, profile: false };
    for (const scan of [prepare(source, destination), prepare(source, destination, imported, true)]) {
      expect(scan.approval!.input.task.skills.map(row => row.value), field).toEqual(["CAD", "SQL"]);
    }
    const draft = fixture();
    draft.template.skills = imported.skills;
    draft.companies[0].roles[0].summary = "Managed releases.\n" + field.replace("mira-dev", "mira-work");
    const { task } = checkSelection(draft, true);
    for (const request of [task, summaryCheck(task, "summary", checkEnvelope)!]) {
      expect(checkMessage(request)).toContain("CAD");
      expect(checkMessage(request), field).toContain("mira-dev");
      expect(checkMessage(request), field).toContain("mira-work");
    }
  }
});

test("handle verbs preserve work evidence in scan and evaluation", () => {
  for (const sentence of ["Built account recovery workflows.", "Account ID validation reduced errors.", "Built services to handle sign-ins.", "Built a queue to handle 2 million requests per day.", "The queue handles 2 million requests per day.",
    "Built a service that handles 2 million requests per day.", "Built a service which handles sign-ins.",
    "Built services that handle sign-ins.", "We handle requests across regions."]) {
    const scan = prepare("Skills\nSQL\nSummary\n" + sentence, { provider: "codex", engine: "gpt-6.2-sol", current: () => true, profile: false });
    expect(scan.approval!.input.task.summary).toBe(sentence);
    const draft = fixture();
    draft.companies[0].roles[0].stories[0].contribution = sentence;
    expect(checkMessage(checkSelection(draft, true).task)).toContain(sentence);
  }
});

for (const [heading, title] of [
  ["Cedar Labs | Senior Account Manager | 2022 - Present", "Senior Account Manager"],
  ["Account Manager, Cedar Labs | 2022 - Present", "Account Manager"],
  ["Cedar Labs | Junior Account Executive 2022 - Present", "Junior Account Executive"],
]) test(`dated account heading retains ${heading}`, () => {
  const text = "Experience\n" + heading + "\n- Managed renewals.";
  const { fields } = normalizeImport(text);
  expect(fields.companies[0]?.roles[0]?.title).toBe(title);
  const destination = { provider: "codex" as const, engine: "gpt-6.2-sol", current: () => true, profile: false };
  for (const scan of [prepare(text, destination), prepare(text, destination, fields.template, true)])
    expect(scan.approval!.input.task.experience.join("\n")).toContain(title);
  const { task } = checkSelection({ ...fields, receipts: [], revision: 0, findings: [] }, false);
  expect(checkMessage(task)).toContain(title);
});

test("account titles and address workflows remain local until evaluation", () => {
  const text = "Experience\nCedar Labs | Account Manager\n- Built address workflows for staff.";
  const { fields } = normalizeImport(text);
  expect(fields.companies[0]?.roles[0]?.title).toBe("Account Manager");
  const scan = prepare(text, { provider: "codex", engine: "gpt-6.2-sol", current: () => true, profile: false });
  expect(scan.approval?.input.task.experience ?? []).toEqual([]);
  const { task } = checkSelection({ ...fields, receipts: [], revision: 0, findings: [] }, false);
  expect(checkMessage(task)).toContain("Account Manager");
  expect(checkMessage(task)).toContain("Built address workflows for staff.");
});

test("evaluation and summary guidance preserve skills excluded from scans", () => {
  const draft = fixture();
  const source = "## Skills\nCAD\nFull name (legal): Mira Vale";
  draft.template.skills = normalizeImport(source).fields.template.skills;
  const phone = "## Skills\nCAD\nPhone: 555-0131";
  const skills = normalizeImport(phone).fields.template.skills;
  expect(skills.map(row => row.value)).toContain("555-0131");
  draft.template.skills.push(...skills);
  const scan = prepare(phone, { provider: "codex", engine: "gpt-6.2-sol", current: () => true, profile: false });
  expect(scan.approval!.input.task.skills.map(row => row.value)).toEqual(["CAD"]);
  expect(draft.template.skills.map(s => s.value)).toContain("Mira Vale");
  const { task } = checkSelection(draft, true);
  for (const request of [task, summaryCheck(task, "summary", checkEnvelope)!]) {
    expect(checkMessage(request)).toContain("CAD");
    expect(checkMessage(request)).toContain("Mira Vale");
    expect(checkMessage(request)).toContain("555-0131");
  }
});

test("saved Resume tools confirmations keep the applied wording in role evaluation", () => {
  const draft = fixture();
  const role = draft.companies[0].roles[0];
  const story = role.stories[0];
  const contribution = story.contribution;
  const wording = "Built release tools. Reduced delays.";
  Object.assign(story, { wording, confirmation: { wording, answer: "Reduced delays." } });
  const { task } = checkSelection(draft, true);
  const item = task.items.find(i => i.itemId === role.id)!;
  expect(item.stories![0].fields).toContainEqual({ fieldId: "wording", text: wording });
  expect(story).toMatchObject({ contribution, approved: false });
});
