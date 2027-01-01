import { savedPlan } from "./workspace";
import { dictation, dictatedDraft, listedDraft, unclearDuration, sentenceDraft, sentenceList, typedList, typedDraft, typedRounds } from "./dictation";
import { expectControlEdge, luminance } from "./controlEdge";
import { setDefault } from "./profiles";
import { test, expect, type Page } from "@playwright/test";
const key = "offerbound.plan.v2";
async function seed(page: Page) {
  const roles = ["Platform", "Backend"].map((title) => ({
    id: crypto.randomUUID(),
    title,
    level: "",
    location: "",
  }));
  const company = { id: crypto.randomUUID(), name: "Harbor Labs", roles };
  const legacy = JSON.stringify({
    companies: [company],
    selected: company.id,
    selectedRole: roles[0].id,
    attempts: [
      {
        id: crypto.randomUUID(),
        company: company.id,
        question: "incident",
        response: "Check the queue",
        prompt: "Rollback?",
        date: "2026-01-02T20:00:00Z",
        assessments: [
          {
            id: crypto.randomUUID(),
            date: "2026-01-02T20:03:00Z",
            provider: "codex",
            engine: "synthetic",
            outcome: "Completed",
            usage: {},
            version: "1",
            assistance: "Unaided",
            evidence: {
              question: "Rollback?",
              answer: "Check the queue",
              rubric: "Verify safety",
            },
            feedback: { finding: "Checked backlog", exercise: "Try again" },
          },
        ],
      },
    ],
  });
  await page.goto("/targets");
  await page.evaluate(
    ([key, legacy]) => localStorage.setItem(key, legacy),
    [key, legacy],
  );
  await page.goto("/targets?company=" + company.id + "&role=" + roles[0].id);
  await expect(
    page.getByRole("heading", { name: "Harbor Labs" }),
  ).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(legacy);
  return roles;
}
function controls(page: Page) {
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const view = (name: string) =>
    (name === "Openings" || name === "Applications" ? page.getByRole("navigation", { name: "Company views" }) : page)
      .getByRole("link", { name, exact: true }).click();
  const dialog = page.getByRole("dialog");
  const field = (name: string) => dialog.getByLabel(name);
  const state = async () => (await savedPlan(page)).companies[0];
  return { click, view, field, dialog, state };
}
test("shared library, all-role watch preferences and explicit question links survive reload", async ({
  page,
}) => {
  const roles = await seed(page);
  const { click, view, field, state, dialog } = controls(page);
  await view("Runbook");
  await click("Add signal");
  await field("Culture").fill("Own outcomes");
  await field("Source").fill("Public handbook");
  await field("Private notes").fill("  Follow up\n  Tomorrow\n");
  await click("Save signal");
  const status = page.getByRole("status");
  await expect(status).toHaveText("Saved in this browser.");
  await view("Questions");
  await expect(status).toBeEmpty();
  await click("Add question");
  await field("Question type").selectOption("Coding");
  await field("Problem statement").fill("Merge intervals");
  await field("Format, examples").fill("Empty ranges");
  for (const role of ["Platform","Backend"]) {
    await field("Find a role").fill(role);
    await field("Find a role").press("Enter");
  }
  await click("Save question");
  expect((await state()).questions[0].roles).toEqual(roles.map((r) => r.id));
  await click("Add question");
  await field("Prompt").fill("Lead a project");
  await click("Save question");
  await view("Overview");
  await view("Role: Backend");
  await view("Questions");
  await expect(page.getByText("Merge intervals")).toBeVisible();
  await page.getByLabel("Filter by role").selectOption(roles[1].id);
  await expect(page.getByText("Lead a project")).toBeVisible();
  await view("Runbook");
  await click("Edit signal");
  await expect(field("Private notes")).toHaveValue("  Follow up\n  Tomorrow\n");
  await dialog.press("Escape");
  await view("Openings");
  await page.getByLabel("Role: Platform").check();
  await expect(status).toHaveText("Saved in this browser.");
  await view("Runbook");
  await expect(status).toBeEmpty();
  await view("Openings");
  await page.reload();
  await expect(page.getByLabel("Role: Platform")).toBeChecked();
  await expect(page.getByLabel("Role: Backend")).not.toBeChecked();
  await expect(
    page.getByText(/monitoring and alerts are unavailable/),
  ).toBeVisible();
  await click("Add opening");
  await field("Opening title").fill("Core");
  await field("Target role").selectOption(roles[0].id);
  await field("Source").fill("Official board");
  await click("Save opening");
  await click("Record application");
  await field("Notes").fill("  Follow up\n  Tomorrow\n");
  await click("Save application");
  await expect(dialog).toBeVisible();
  await field("I applied").check();
  await click("Save application");
  await view("Applications");
  await expect(page.getByText("Core · Applied")).toBeVisible();
  await click("Edit application");
  await expect(field("Notes")).toHaveValue("  Follow up\n  Tomorrow\n");
});
test("ordered groups, practice before applying, prior evidence and actual schedules stay role scoped", async ({
  page,
}, info) => {
  const roles = await seed(page);
  const { click, view, field, state, dialog } = controls(page);
  await view("Questions");
  await click("Add question");
  await field("Question type").selectOption("System design");
  await field("Design prompt").fill("Design a queue");
  await field("Constraints").fill("Bound latency");
  await click("Save question");
  await view("Interview Process");
  await click("Build manually");
  await page.getByLabel("Stage name").fill("Intro");
  await page.getByLabel("Round name").fill("Intro");
  await click("+ Add stage");
  await page.getByText("+ Add round").last().click();
  await page.getByLabel("Stage name").last().fill("Onsite");
  await page.getByLabel("Group order").selectOption("Flexible");
  await page.getByLabel("Round name").nth(1).fill("Architecture");
  await page.getByLabel("Round type").nth(1).selectOption("System design");
  await page.getByLabel("Round name").nth(2).fill("Pairing");
  await click("Save process");
  const id = (await state()).roles[0].stages[1].interviews[0].id;
  await click("Edit process");
  await click("Move stage 2");
  await click("Move up");
  await click("Move round 1 in stage 1");
  await click("Move down");
  await click("Save process");
  expect((await state()).roles[0].stages[0].interviews[1].id).toBe(id);
  const round = (name: string) =>
    page.getByRole("article").filter({ hasText: name });
  await round("Architecture").getByText("Practice round").click();
  await expect(dialog.getByText(/Bound latency/)).toBeVisible();
  await field("Response").fill("Measure backlog");
  await click("Save draft");
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await expect(page.getByText(/0 of 3 expected/)).toBeVisible();
  await round("Architecture").getByText("Resume practice").click();
  await expect(field("Response")).toHaveValue("Measure backlog");
  await click("Log practice");
  await expect(page.getByText(/1 of 3 expected/)).toBeVisible();
  await round("Intro").getByText("Practice round").click();
  await field("Activity").selectOption("Reuse saved attempt");
  await dialog.locator("select[name=attempt]").selectOption({ index: 2 });
  await expect(dialog.getByText("Check the queue")).toBeVisible();
  await click("Log practice");
  await round("Pairing").getByText("Practice round").click();
  await field("Activity").selectOption("External practice");
  await field("Source").fill("Study group");
  await click("Log practice");
  await expect(page.getByText(/3 of 3 expected/)).toBeVisible();
  await expect(page.getByText("Checked backlog")).toHaveCount(0);
  expect(
    await page.evaluate(
      (k) =>
        JSON.parse(localStorage.getItem(k)!).attempts[0].assessments[0].feedback
          .finding,
      key,
    ),
  ).toBe("Checked backlog");
  expect((await state()).practice[0].question).toBeUndefined();
  await click("Edit process");
  await expect(page.getByLabel("Round type").first()).toBeDisabled();
  await click("Cancel");
  await view("Applications");
  await click("Record application");
  await field("Application title").fill("Payments");
  await field("Target role").selectOption(roles[0].id);
  await field("I applied").check();
  await click("Save application");
  await click("Schedule interview");
  await field("Expected interview").selectOption({ label: "Intro" });
  await field("Scheduled date").fill("2035-10-11");
  await click("Save interview");
  await page.reload();
  await click("Reschedule");
  await expect(field("Recruiter’s label")).toHaveValue("");
  await field("Expected interview").selectOption(id);
  await click("Save interview");
  await expect(page.getByText("2035-10-11 · Architecture")).toBeVisible();
  await view("Interview Process");
  await page.reload();
  const prior = await state();
  await click("Edit process");
  await page.getByLabel("Round duration").nth(1).selectOption("45");
  await click("Save process");
  await page.reload();
  const after = await state();
  expect(after.applications).toEqual(prior.applications);
  expect(after.practice).toEqual(prior.practice);
  expect(after.roles[0].stages[0].interviews[1]).toEqual({
    ...prior.roles[0].stages[0].interviews[1], minutes: 45,
  });
  const next = page.locator(".process .next-up");
  await expect(next).toContainText("Architecture");
  await expect(round("Architecture")).toContainText(
    "2035-10-11 · Payments · Architecture",
  );
  await round("Architecture")
    .getByText(/Practice history/)
    .click();
  await expect(round("Architecture")).toContainText("Measure backlog");
  await page.screenshot({
    path: info.outputPath("process.png"),
    fullPage: true,
  });
  await view("Applications");
  await click("Schedule interview");
  await field("Recruiter’s label").fill("Team match");
  await field("Scheduled date").fill("2035-10-10");
  await click("Save interview");
  await view("Interview Process");
  await expect(next).toContainText("Team match");
  for (const source of ["Coach", "Peer"]) {
    await click("Start practice");
    await field("Activity").selectOption("External practice");
    await field("Source").fill(source);
    await click("Log practice");
  }
  await round("Intro").getByText("Practice round").click();
  await field("Activity").selectOption("Reuse saved attempt");
  const picker = dialog.locator("select[name=attempt]");
  const coach = picker.getByRole("option", { name: /External practice · Coach/ });
  await expect(coach).toContainText("Payments · 2035-10-10");
  await expect(picker).toContainText("External practice · Peer");
  await picker.selectOption({ label: await coach.innerText() });
  await expect(dialog.locator("small").filter({ hasText: "Coach" })).toContainText(
    "External practice · Coach · Unspecified · Payments · 2035-10-10",
  );
  await click("Log practice");
  await round("Intro").getByText(/Practice history/).click();
  await expect(round("Intro")).toContainText(
    "External practice · Coach · Unspecified · Payments · 2035-10-10",
  );
  await view("Role: Backend");
  await expect(page.getByText("Team match")).toHaveCount(0);
  await view("Role: Platform");
  await view("Today");
  await expect(page.locator(".hero")).toContainText("Team match");
  await view("Open preparation");
  await view("Applications");
  await page.locator("article .actions.spread").filter({ hasText: "Team match" }).getByText("Reschedule").click();
  await field("Interview cancelled").check();
  await click("Save interview");
  await view("Interview Process");
  await expect(next).toContainText("Architecture");
  await expect(page.getByText(/Cancelled · 2035-10-10/)).toBeVisible();
  await view("Applications");
  await page.locator("article .actions.spread").filter({ hasText: "Team match" }).getByText("Reschedule").click();
  await field("Interview cancelled").uncheck();
  await field("Expected interview").selectOption(id);
  await click("Save interview");
  await view("Interview Process");
  await expect(next).toContainText("2035-10-10");
  await expect(next).toContainText("Architecture");
  await expect(page.getByText(/Historical round · Linked to/)).toBeVisible();
  await expect(round("Architecture").filter({ hasText: "Measure backlog" }))
    .toContainText("2035-10-10 · Payments · Team match");
  await view("Role: Backend");
  await expect(page.getByText("Team match")).toHaveCount(0);
  await view("Role: Platform");
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await click("Edit process");
  expect(await page.getByRole("form", { name: "Edit interview process" }).evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(
    true,
  );
});

test("partial goals, parallel interviews and draft-safe outside practice", async ({
  page,
}) => {
  await seed(page);
  const { click, field, dialog, state } = controls(page);
  await click("Set a goal");
  await click("Save goal");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await field("Hours per week").fill("2");
  await click("Save goal");
  await expect(page.getByText(/Flexible date/)).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Preparation goal saved.");
  await click("Build manually");
  await click("+ Add round");
  await page.getByLabel("Stage name").fill("Final");
  await page.getByLabel("Round name").first().fill("Coding");
  await page.getByLabel("Round name").last().fill("Review");
  await click("Save process");
  await expect(page.getByText(/Stage 1 · Parallel/)).toBeVisible();
  await click("Start practice");
  await field("Response").fill("Partial solution");
  await click("Save draft");
  await page
    .locator(".process article")
    .first()
    .getByText("Resume practice")
    .click();
  await field("Response").fill("In-progress revision");
  await field("Activity").selectOption("Previous practice");
  await expect(field("Response")).toHaveValue("");
  await field("Activity").selectOption("New practice");
  await expect(field("Response")).toHaveValue("In-progress revision");
  await field("Activity").selectOption("Previous practice");
  await expect(field("Response")).toHaveValue("");
  await field("Source").fill("Mock lab");
  await click("Log practice");
  expect((await state()).practice).toHaveLength(2);
  await page.reload();
  await page
    .locator(".process article")
    .first()
    .getByText("Resume practice")
    .click();
  await expect(field("Response")).toHaveValue("Partial solution");
});

test("dialog edits stay with their activity and exercise", async ({ page }) => {
  await seed(page);
  const { click, view, field, state } = controls(page);
  await view("Questions");
  for (const prompt of ["Lead a project", "Resolve a conflict"]) {
    await click("Add question");
    await field("Prompt").fill(prompt);
    await click("Save question");
  }
  await view("Interview Process");
  await click("Build manually");
  await page.getByLabel("Stage name").fill("Intro");
  await page.getByLabel("Round name").fill("Intro");
  await click("Save process");
  await click("Start practice");
  const activity = field("Activity");
  const question = field("Practice question");
  const response = field("Response");
  await question.selectOption({ label: "Lead a project" });
  await response.fill("Led a migration");
  await question.selectOption({ label: "Resolve a conflict" });
  await expect(response).toHaveValue("");
  await response.fill("Negotiated a deadline");
  await activity.selectOption("External practice");
  await page.getByRole("textbox", { name: "Exercise" }).fill("Mock screen");
  await field("Source").fill("Peer group");
  await field("Practice date").fill("2025-01-02");
  await field("Assistance").selectOption("Unaided");
  await response.fill("Peer notes");
  await activity.selectOption("Previous practice");
  await expect(field("Source")).toHaveValue("");
  await expect(response).toHaveValue("");
  await activity.selectOption("Reuse saved attempt");
  await page.locator("dialog[open] select[name=attempt]").selectOption({ index: 1 });
  await activity.selectOption("External practice");
  await expect(page.getByRole("textbox", { name: "Exercise" })).toHaveValue("Mock screen");
  await expect(field("Source")).toHaveValue("Peer group");
  await expect(field("Practice date")).toHaveValue("2025-01-02");
  await expect(field("Assistance")).toHaveValue("Unaided");
  await expect(response).toHaveValue("Peer notes");
  await activity.selectOption("New practice");
  const { questions } = await state();
  const conflict = questions.find(
    (q: { text: string }) => q.text === "Resolve a conflict",
  );
  await expect(question).toHaveValue(conflict.id);
  await expect(response).toHaveValue("Negotiated a deadline");
  await question.selectOption({ label: "Own exercise" });
  await expect(response).toHaveValue("");
  await question.selectOption({ label: "Lead a project" });
  await expect(response).toHaveValue("Led a migration");
  await question.selectOption(conflict.id);
  await click("Log practice");
  expect((await state()).practice[0]).toMatchObject({
    question: conflict.id,
    prompt: "Resolve a conflict",
    notes: "Negotiated a deadline",
    kind: "New practice",
  });
});

test("closed application rounds keep their dates and separate histories", async ({
  page,
}) => {
  const roles = await seed(page);
  const { click, view, field } = controls(page);
  const applications = [
    ["Payments", "2035-10-10"],
    ["Search", "2035-10-11"],
  ];
  for (const [title, date] of applications) {
    await view("Applications");
    await click("Record application");
    await field("Application title").fill(title);
    await field("Target role").selectOption(roles[0].id);
    await field("I applied").check();
    await click("Save application");
    const app = page.getByRole("article").filter({ hasText: title });
    await app.getByText("Schedule interview").click();
    await field("Recruiter’s label").fill("Team match");
    await field("Scheduled date").fill(date);
    await click("Save interview");
    await view("Interview Process");
    await click("Start practice");
    await field("Response").fill(title + " answer");
    await click("Log practice");
    await view("Applications");
    await app.getByText("Edit application").click();
    await field("Status").selectOption("Closed");
    await click("Save application");
    await view("Interview Process");
  }
  await page.reload();
  for (const [title, date] of applications) {
    const round = page.getByRole("article").filter({ hasText: date });
    await expect(
      round.getByText(date + " · " + title + " · Team match · Closed"),
    ).toBeVisible();
    await round.getByText(/Practice history/).click();
    await expect(round.getByText(title + " answer")).toBeVisible();
  }
  await expect(page.locator(".process .next-up")).toHaveCount(0);
});

test("shared question history identifies the role of each attempt", async ({
  page,
}) => {
  await seed(page);
  const { click, view, field } = controls(page);
  await view("Questions");
  await click("Add question");
  await field("Prompt").fill("Lead a project");
  await click("Save question");
  await view("Interview Process");
  for (const role of ["Platform", "Backend"]) {
    if (role === "Backend") await view("Role: Backend");
    await click("Build manually");
    await page.getByLabel("Stage name").fill("Intro");
    await page.getByLabel("Round name").fill("Intro");
    await click("Save process");
    await click("Start practice");
    await field("Practice date").fill("2025-01-02");
    await field("Response").fill("Led a migration");
    await click("Log practice");
  }
  await view("Questions");
  await page.reload();
  await page.getByText("Practice history (2)").click();
  const history = page.locator("details");
  for (const role of ["Platform", "Backend"]) {
    await expect(
      history.getByText("2025-01-02 · Intro · Role: " + role),
    ).toBeVisible();
  }
});

test("repeated interviews retain their stage and position when reused", async ({
  page,
}) => {
  const roles = await seed(page);
  const { click, view, field, dialog, state } = controls(page);
  await view("Questions");
  await click("Add question");
  await field("Prompt").fill("Explain the solution");
  await click("Save question");
  await view("Interview Process");
  await click("Build manually");
  for (const group of ["Screening", "Onsite"]) {
    if (group === "Onsite") await click("+ Add stage");
    await page.getByText("+ Add round").last().click();
    await page.getByLabel("Stage name").last().fill(group);
  }
  for (const input of await page.getByLabel("Round name").all())
    await input.fill("Coding");
  await click("Save process");
  const rounds = page.locator(".process article");
  for (const index of [0, 3]) {
    await rounds.nth(index).getByText("Practice round").click();
    await field("Activity").selectOption("External practice");
    await field("Practice question").selectOption({ label: "Explain the solution" });
    await field("Source").fill("Study group");
    await field("Practice date").fill("2025-01-02");
    await click("Log practice");
  }
  const first = "Stage 1 · Screening · Interview 1";
  const last = "Stage 2 · Onsite · Interview 2";
  await expect(page.getByText(first, { exact: false }).first()).toBeVisible();
  await rounds.nth(1).getByText("Practice round").click();
  await field("Activity").selectOption("Reuse saved attempt");
  const picker = dialog.locator("select[name=attempt]");
  await expect(picker).toContainText(first);
  const option = picker.getByRole("option", { name: new RegExp(last) });
  await picker.selectOption({ label: await option.innerText() });
  await expect(dialog.locator("small").filter({ hasText: last })).toBeVisible();
  await click("Log practice");
  await rounds.nth(1).getByText(/Practice history/).click();
  await expect(rounds.nth(1)).toContainText(last);
  await view("Questions");
  await page.getByText("Practice history (2)").click();
  await expect(page.locator("article details")).toContainText(first);
  await expect(page.locator("article details")).toContainText(last);
  await view("Applications");
  await click("Record application");
  await field("Application title").fill("Payments");
  await field("Target role").selectOption(roles[0].id);
  await field("I applied").check();
  await click("Save application");
  await click("Schedule interview");
  const label = "Coding · " + last;
  await field("Expected interview").selectOption({ label });
  await field("Scheduled date").fill("2035-10-10");
  await click("Save interview");
  const saved = await state();
  expect(saved.applications[0].schedule[0].expected).toBe(
    saved.roles[0].stages[1].interviews[1].id,
  );
  await expect(page.getByText("Linked to " + label)).toBeVisible();
  await view("Interview Process");
  await expect(rounds.nth(3).locator("strong").first()).toHaveText(label);
  await expect(page.locator(".process .next-up h2")).toHaveText(label);
  await click("Start practice");
  await expect(dialog).toHaveAccessibleName("Practice · " + label);
  await click("Cancel");
  await view("Today");
  await expect(page.locator(".hero")).toContainText(label);
});

test("a cancelled recommendation keeps the open practice and refuses stale saves", async ({
  page,
  context,
}) => {
  const roles = await seed(page);
  const { click, view, field, dialog, state } = controls(page);
  await view("Applications");
  await click("Record application");
  await field("Application title").fill("Payments");
  await field("Target role").selectOption(roles[0].id);
  await field("I applied").check();
  await click("Save application");
  await click("Schedule interview");
  await field("Recruiter’s label").fill("Team match");
  await field("Scheduled date").fill("2035-10-10");
  await click("Save interview");
  const other = await context.newPage();
  await other.goto(page.url());
  await view("Interview Process");
  await click("Start practice");
  await field("Response").fill("Keep this answer");
  const second = controls(other);
  await second.click("Reschedule");
  await second.field("Interview cancelled").check();
  await second.click("Save interview");
  await expect(page.locator(".process .next-up")).toHaveCount(0);
  await expect(dialog).toHaveAccessibleName("Practice · Team match");
  await click("Save draft");
  await expect(dialog.getByRole("alert")).toContainText("another tab");
  await expect(field("Response")).toHaveValue("Keep this answer");
  expect((await state()).applications[0].schedule[0].cancelled).toBe(true);
  await click("Cancel");
  await expect(dialog).toHaveCount(0);
  await click("Practice round");
  await field("Response").fill("Keep this answer");
  await click("Save draft");
  await expect(page.getByRole("status")).toContainText("Saved in this browser.");
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("a filtered question stays editable when another tab changes its type", async ({
  page,
  context,
}) => {
  await seed(page);
  const { click, view, field, dialog } = controls(page);
  await view("Questions");
  await click("Add question");
  await field("Prompt").fill("Original");
  await click("Save question");
  await page.getByLabel("Filter by type").selectOption("Behavioral");
  const other = await context.newPage();
  await other.goto(page.url());
  await click("Edit question");
  await field("Prompt").fill("Local draft");
  const second = controls(other);
  await second.click("Edit question");
  await second.field("Question type").selectOption("Coding");
  await second.field("Problem statement").fill("Remote change");
  await second.click("Save question");
  await expect(page.getByText("No questions in this view.")).toBeVisible();
  await click("Save question");
  await expect(dialog.getByRole("alert")).toContainText("another tab");
  await expect(field("Prompt")).toHaveValue("Local draft");
  await dialog.press("Escape");
  await page.getByLabel("Filter by type").selectOption("Coding");
  await expect(page.getByText("Remote change")).toBeVisible();
});

test("coding prompts, examples and responses preserve whitespace through resume", async ({
  page,
}) => {
  await seed(page);
  const { click, view, field, dialog, state } = controls(page);
  const text = "    def solve(self):\n        pass\n";
  const detail = "    assert solve() == 1  \n";
  const answer = "    value = 1\n    return value\n";
  await view("Questions");
  await click("Add question");
  await field("Question type").selectOption("Coding");
  await field("Problem statement").fill("   \n");
  await click("Save question");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await field("Problem statement").fill(text);
  await field("Format, examples").fill(detail);
  await click("Save question");
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await click("Edit question");
  await expect(field("Problem statement")).toHaveValue(text);
  await expect(field("Format, examples")).toHaveValue(detail);
  await click("Cancel");
  await view("Interview Process");
  await click("Build manually");
  await page.getByLabel("Stage name").fill("Pairing");
  await page.getByLabel("Round name").fill("Pairing");
  await page.getByLabel("Round type").selectOption("Coding");
  await click("Save process");
  await click("Start practice");
  await field("Response").fill("  \n");
  await click("Save draft");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await field("Response").fill(answer);
  await click("Save draft");
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await page.locator(".process .next-up").getByText("Resume practice").click();
  await expect(field("Response")).toHaveValue(answer);
  await expect(dialog.locator(".response")).toHaveJSProperty(
    "textContent",
    text + "\n" + detail,
  );
  await click("Log practice");
  expect((await state()).practice[0]).toMatchObject({
    prompt: text + "\n" + detail,
    notes: answer,
    paused: false,
  });
  await expect(page.locator(".process .next-up")).toContainText(
    "Revisit this round.",
  );
  await view("Today");
  await expect(page.locator(".hero")).toContainText("Revisit this round.");
});

test("same-day application interviews keep distinct labels and evidence", async ({
  page,
}) => {
  const roles = await seed(page);
  const { click, view, field, dialog, state } = controls(page);
  await view("Applications");
  for (const count of [2, 1]) {
    await click("Record application");
    await field("Application title").fill("Core");
    await field("Target role").selectOption(roles[0].id);
    await field("I applied").check();
    await click("Save application");
    const app = page.getByRole("article").last();
    for (let i = 0; i < count; i++) {
      await app.getByText("Schedule interview").click();
      await field("Recruiter’s label").fill("Coding");
      await field("Scheduled date").fill("2035-10-10");
      await click("Save interview");
    }
  }
  const first = "Core · Application 1 · Interview 1";
  const second = "Core · Application 1 · Interview 2";
  const third = "Core · Application 2 · Interview 1";
  await expect(page.getByText("2035-10-10 · Coding · " + second)).toBeVisible();
  await page.getByText("Reschedule").nth(1).click();
  await expect(dialog).toContainText(second);
  await click("Cancel");
  await view("Interview Process");
  const cards = page.locator(".process article");
  for (const [index, label] of [first, second].entries()) {
    await cards.nth(index).getByText("Practice round").click();
    await expect(dialog).toHaveAccessibleName("Practice · Coding · " + label);
    await field("Activity").selectOption("External practice");
    await field("Source").fill("Coach");
    await click("Log practice");
    if (index === 0) {
      await view("Overview");
      const overview = page.locator("section").filter({ hasText: "Next interview" });
      await expect(overview.locator("small")).toHaveText(second);
      await expect(overview.getByRole("link", { name: /Open round/ })).toHaveAttribute(
        "href", new RegExp("interview=" + (await state()).applications[0].schedule[1].id),
      );
      await page.goBack();
    }
  }
  await expect(page.locator(".process .next-up h2")).toHaveText(
    "Coding · " + third,
  );
  await view("Today");
  await expect(page.locator(".hero h2")).toHaveText("Coding");
  await expect(page.locator(".hero p")).toContainText(third);
  await view("Open preparation");
  await click("Start practice");
  await field("Activity").selectOption("Reuse saved attempt");
  const picker = dialog.locator("select[name=attempt]");
  await expect(picker).toContainText(first);
  const option = picker.getByRole("option", { name: new RegExp(second) });
  await picker.selectOption({ label: await option.innerText() });
  await expect(dialog.locator("small").filter({ hasText: second })).toBeVisible();
  await click("Log practice");
  const saved = await state();
  const reused = saved.practice.find(
    (p: { id: string }) => p.id === saved.reuse[0].attempt,
  );
  expect(reused.round).toBe(saved.applications[0].schedule[1].id);
  expect(saved.reuse[0].round).toBe(saved.applications[1].schedule[0].id);
  await cards.nth(2).getByText(/Practice history/).click();
  await expect(cards.nth(2).locator("details")).toContainText(second);
});

test("a saved draft explains priority over an unpracticed round", async ({
  page,
}) => {
  await seed(page);
  const { click, view, field } = controls(page);
  await click("Build manually");
  await click("+ Add round");
  await page.getByLabel("Stage name").fill("Onsite");
  await page.getByLabel("Round name").first().fill("Design");
  await page.getByLabel("Round name").last().fill("Coding");
  await click("Save process");
  for (const action of ["Log practice", "Log practice", "Save draft"]) {
    await page
      .locator(".process article")
      .first()
      .getByText("Practice round")
      .click();
    await field("Response").fill("Sketch the queue");
    await click(action);
  }
  const next = page.locator(".process .next-up");
  await expect(next.locator("h2")).toHaveText("Design");
  await expect(next).toContainText("Resume your saved draft.");
  await view("Today");
  await expect(page.locator(".hero h2")).toContainText("Design");
  await expect(page.locator(".hero")).toContainText("Resume your saved draft.");
});

test("a relinked interview keeps its own identity beside its namesake", async ({
  page,
}) => {
  const roles = await seed(page);
  const { click, view, field, dialog } = controls(page);
  await click("Build manually");
  await page.getByLabel("Stage name").fill("Coding");
  await page.getByLabel("Round name").fill("Coding");
  await click("Save process");
  await view("Applications");
  await click("Record application");
  await field("Application title").fill("Core");
  await field("Target role").selectOption(roles[0].id);
  await field("I applied").check();
  await click("Save application");
  await click("Schedule interview");
  await field("Recruiter’s label").fill("Coding");
  await field("Scheduled date").fill("2035-10-10");
  await click("Save interview");
  await view("Interview Process");
  await click("Start practice");
  await field("Response").fill("Original work");
  await click("Log practice");
  await view("Applications");
  await click("Reschedule");
  await field("Expected interview").selectOption({ label: "Coding" });
  await click("Save interview");
  await view("Interview Process");
  await page.reload();
  const historical = page
    .getByRole("article")
    .filter({ hasText: "Historical round" });
  const label = "Coding · Core · Interview 1";
  await expect(historical.locator("strong").first()).toHaveText(label);
  await historical.getByText("Practice round").click();
  await expect(dialog).toHaveAccessibleName("Practice · " + label);
  await click("Cancel");
  await expect(page.locator(".process .next-up h2")).toHaveText("Coding");
  await click("Start practice");
  await expect(dialog).toHaveAccessibleName("Practice · Coding");
  await field("Activity").selectOption("Reuse saved attempt");
  await expect(dialog.locator("select[name=attempt]")).toContainText(
    "Core · Interview 1 · 2035-10-10",
  );
  await click("Cancel");
  await view("Today");
  await expect(page.locator(".hero h2")).toHaveText("Coding");
  await expect(page.locator(".hero")).toContainText("Core · Interview 1");
  await page.getByRole("navigation", { name: "Sections" }).getByText("Applications").click();
  await page.getByRole("link", { name: /2035-10-10/ }).click();
  const expected = page.getByRole("article").filter({
    has: page.getByRole("link", { name: "Browse questions" }),
  });
  for (const [link, round, firstControl] of [
    ["Practice and history", expected, "Browse questions"],
    ["Original interview history", historical, "Practice round"],
  ] as const) {
    await page.getByText(link, { exact: false }).press("Enter");
    await expect(round).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(round.getByText(firstControl, { exact: true })).toBeFocused();
    await page.reload();
    await expect(round).toBeFocused();
    await expect(round).toBeInViewport();
    await expect(historical).toContainText("Historical round · Linked to Coding");
    await expect(historical).toContainText(
      "2035-10-10 · Core · Interview 1 · Coding · Scheduled · Applied",
    );
    await page.goBack();
  }
});

test.describe("local day changes", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("untouched evidence dates stay on the day the editor opened", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2035-10-10T23:55:00-07:00") });
    const roles = await seed(page);
    const { click, view, field, state } = controls(page);
    await click("Build manually");
    await page.getByLabel("Stage name").fill("Intro");
    await page.getByLabel("Round name").fill("Intro");
    await click("Save process");
    await click("Start practice");
    await field("Response").fill("My answer");
    await expect(field("Practice date")).toHaveValue("2035-10-10");
    await page.clock.fastForward("10:00");
    await expect(field("Practice date")).toHaveAttribute("max", "2035-10-11");
    for (const activity of ["Previous practice", "External practice", "New practice"]) {
      await field("Activity").selectOption(activity);
      await expect(field("Practice date")).toHaveValue("2035-10-10");
    }
    await click("Save draft");
    expect((await state()).practice[0].date).toBe("2035-10-10");
    await page.locator(".process .next-up").getByText("Resume practice").click();
    await expect(field("Practice date")).toHaveValue("2035-10-10");
    await click("Log practice");
    expect((await state()).practice[0].date).toBe("2035-10-10");
    await view("Openings");
    await click("Add opening");
    await field("Opening title").fill("Core");
    await field("Target role").selectOption(roles[0].id);
    await field("Source").fill("Official board");
    await expect(field("Date seen")).toHaveValue("2035-10-11");
    await page.clock.fastForward("24:00:00");
    await expect(field("Date seen")).toHaveAttribute("max", "2035-10-12");
    await expect(field("Date seen")).toHaveValue("2035-10-11");
    await click("Save opening");
    expect((await state()).openings[0].date).toBe("2035-10-11");
    await click("Add opening");
    await expect(field("Date seen")).toHaveValue("2035-10-12");
  });

  test("midnight and returning to the tab refresh schedules without losing edits", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2035-10-10T23:55:00-07:00") });
    const roles = await seed(page);
    const { click, view, field, dialog } = controls(page);
    await view("Applications");
    await click("Record application");
    await field("Application title").fill("Core");
    await field("Target role").selectOption(roles[0].id);
    await field("I applied").check();
    await click("Save application");
    for (const [name, date] of [
      ["Intro", "2035-10-10"],
      ["Design", "2035-10-11"],
      ["Coding", "2035-10-12"],
    ]) {
      await click("Schedule interview");
      await field("Recruiter’s label").fill(name);
      await field("Scheduled date").fill(date);
      await click("Save interview");
    }
    await view("Interview Process");
    const next = page.locator(".process .next-up h2");
    await expect(next).toHaveText("Intro");
    await click("Start practice");
    await field("Response").fill("My draft");
    await field("Practice date").fill("2035-10-09");
    await page.clock.fastForward("10:00");
    await expect(next).toHaveText("Design");
    await expect(page.getByText(/Past · 2035-10-10/)).toBeVisible();
    await expect(dialog).toHaveAccessibleName("Practice · Intro");
    await expect(field("Response")).toHaveValue("My draft");
    await expect(field("Practice date")).toHaveValue("2035-10-09");
    await expect(field("Practice date")).toHaveAttribute("max", "2035-10-11");
    await click("Save draft");
    await click("Start practice");
    await expect(field("Practice date")).toHaveValue("2035-10-11");
    await click("Cancel");
    await view("Today");
    const hero = page.locator(".hero h2");
    await expect(hero).toContainText("Design");
    await page.clock.setSystemTime(new Date("2035-10-12T09:00:00-07:00"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(hero).toContainText("Coding");
    await view("Open preparation");
    await view("Openings");
    await click("Add opening");
    await expect(field("Date seen")).toHaveValue("2035-10-12");
    await field("Date seen").fill("2035-10-08");
    await page.clock.fastForward("16:00:00");
    await expect(field("Date seen")).toHaveAttribute("max", "2035-10-13");
    await expect(field("Date seen")).toHaveValue("2035-10-08");
    await click("Cancel");
    await click("Add opening");
    await expect(field("Date seen")).toHaveValue("2035-10-13");
  });
});

test.describe("UTC device", () => {
  test.use({ timezoneId: "UTC" });

  test("a saved practice draft keeps its date when the browser clock moves back a day", async ({ page }) => {
    await page.clock.install({ time: new Date("2035-10-11T06:55:00Z") });
    await page.goto("/agents");
    await expect(page.getByText(/Today is 2035-10-11/)).toBeVisible();
    await seed(page);
    const target = page.url();
    const { click, field, state } = controls(page);
    await click("Build manually");
    await page.getByLabel("Stage name").fill("Intro");
    await page.getByLabel("Round name").fill("Intro");
    await click("Save process");
    await click("Start practice");
    await field("Response").fill("My answer");
    await click("Save draft");
    await page.clock.setSystemTime(new Date("2035-10-10T23:55:00Z"));
    await page.goto("/agents");
    await expect(page.getByText(/Today is 2035-10-10/)).toBeVisible();
    await page.goto(target);
    await page.locator(".process .next-up").getByText("Resume practice").click();
    const date = field("Practice date");
    await expect(date).toHaveValue("2035-10-11");
    expect(await date.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(true);
    await date.fill("2035-10-12");
    expect(await date.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(true);
    await date.fill("2035-10-11");
    await click("Log practice");
    expect((await state()).practice[0].date).toBe("2035-10-11");
    expect((await state()).practice[0].paused).toBeFalsy();
  });
});

function processSiblings(page: Page) {
  return page.locator("main").evaluate((el) => {
    const clone = el.cloneNode(true) as HTMLElement;
    clone.querySelector(".process > .panel")?.remove();
    clone
      .querySelectorAll('[style=""]')
      .forEach((node) => node.removeAttribute("style"));
    return clone.innerHTML;
    });
}

test("a typed description uses the displayed default immediately and needs a separate save", async ({
  page,
}) => {
  await seed(page);
  const { click, state } = controls(page);
  const text =
    "Recruiter call (30 min), then onsite: Coding, System design (60 min)";
  const description = page.getByLabel("Describe the interview process");
  const requests: unknown[] = [];
  await page.route("**/local-assessment", async (route) => {
    requests.push(route.request().postDataJSON());
    const data = {
      feedback: {
        stages: [
          {
            name: "Recruiter call",
            rounds: [
              { source: "Recruiter call (30 min)", type: "Recruiter" },
            ],
          },
          {
            name: "onsite",
            rounds: [
              { source: "Coding", type: "Coding" },
              { source: "System design (60 min)", type: "System design" },
            ],
          },
        ],
      },
      usage: {},
    };
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data }) + "\n",
    });
  });
  await description.fill(text);
  await click("Draft with AI");
  await expect(page.getByText(/Choose a tested default model/)).toBeVisible();
  await expect(description).toHaveValue(text);
  const roleUrl = page.url();
  const original = await state();
  const siblings = await processSiblings(page);
  await page.getByRole("alert").getByRole("link", { name: "Settings" }).press("Enter");
  await expect(page).toHaveURL(/\/agents$/);
  expect(page.context().pages()).toHaveLength(1);
  const setupRequests: unknown[] = [];
  await page.route("**/local-assessment", (route) => {
    setupRequests.push(route.request().postDataJSON());
    return route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
    });
  }, { times: 1 });
  await click("Connect Codex");
  await expect(page.getByText("Codex test passed.")).toBeVisible();
  expect(setupRequests).toEqual([{ provider: "codex", engine: "gpt-6.2-sol" }]);
  await setDefault(page, "Codex");
  await page.goBack();
  await expect(page).toHaveURL(roleUrl);
  expect(await state()).toEqual(original);
  await expect(page.getByText(/Choose a tested default model/)).toHaveCount(0);
  expect(await processSiblings(page)).toBe(siblings);
  await expect(description).toHaveValue(text);
  await expect(page.getByRole("alert").getByRole("link")).toHaveCount(0);
  await expect(page.getByText(/Sends this description and interview-process.md v1 to Codex · gpt-6.2-sol/)).toBeVisible();
  expect(requests).toEqual([]);
  await click("Draft with AI");
  await expect(page.getByLabel("Stage name").first()).toHaveValue("Recruiter call");
  await expect(page.getByLabel("Stage name").last()).toHaveValue("onsite");
  expect(requests).toEqual([
    {
      provider: "codex",
      engine: "gpt-6.2-sol",
      coach: { kind: "process", description: text },
    },
  ]);
  await page.getByLabel("Round name").first().fill("Intro");
  expect((await state()).roles[0].stages).toBeUndefined();
  await click("Save process");
  await page.reload();
  const [intro, onsite] = (await state()).roles[0].stages;
  expect(intro.interviews[0]).toMatchObject({
    name: "Intro",
    specialty: "Recruiter",
    minutes: 30,
  });
  expect(onsite.order).toBe("Parallel");
  expect(onsite.interviews[0].minutes).toBeUndefined();
  expect(onsite.interviews[1].minutes).toBe(60);
});

test("pasting into a cleared saved round preserves its ID after reload", async ({
  page,
}) => {
  await seed(page);
  const { click, state } = controls(page);
  const stage = async () => (await state()).roles[0].stages[0];
  const names = page.getByLabel("Round name");
  await click("Build manually");
  await page.getByLabel("Stage name").fill("Screen");
  await names.fill("Intro");
  await click("Save process");
  const original = await stage();
  for (const pasted of [["Meet"], ["Call", "Design"]]) {
    await click("Edit process");
    await names.fill("");
    await click("Paste rounds");
    await page.getByLabel("Enter one interview per line").fill(pasted.join("\n"));
    await click("Add rounds");
    await expect(names.first()).toBeFocused();
    await click("Save process");
    await page.reload();
    const saved = await stage();
    expect(saved.id).toBe(original.id);
    expect(saved.interviews[0]).toEqual({
      ...original.interviews[0],
      name: pasted[0],
    });
    expect(saved.interviews.map((r: { name: string }) => r.name)).toEqual(pasted);
    expect(new Set(saved.interviews.map((r: { id: string }) => r.id)).size).toBe(pasted.length);
  }
});

test("manual paste, scoped undo, drag and accessible movement preserve the role", async ({
  page,
}, info) => {
  const dark = info.project.name === "mobile";
  await page.goto("/agents");
  await page.getByLabel("Appearance").selectOption(dark ? "dark" : "light");
  await seed(page);
  const { click, state } = controls(page);
  const before = await state();
  const panel = page.locator(".process > .panel");
  const original = await processSiblings(page);
  await panel.screenshot({ path: info.outputPath("intake.png") });
  await click("Build manually");
  const stages = page.getByLabel("Stage name");
  const names = page.getByLabel("Round name");
  await stages.fill("Onsite");
  await click("Paste rounds");
  await page
    .getByLabel("Enter one interview per line")
    .fill("Design\nCoding\nCoding probably 45 min");
  await click("Add rounds");
  await expect(names.last()).toHaveValue("Coding probably 45 min");
  await expect(page.getByLabel("Round duration").last()).toHaveValue("");
  await page.getByLabel("Round duration").first().selectOption("custom");
  const minutes = page.getByLabel("Custom round duration in minutes");
  await minutes.fill("480");
  await expectControlEdge(minutes);
  await expectControlEdge(names.first());
  const interactive = dark ? "rgb(255, 173, 187)" : "rgb(161, 39, 56)";
  for (const [label, previous] of [
    ["Remove stage Onsite", page.getByLabel("Group order")],
    ["Remove round Design", minutes],
  ] as const) {
    const remove = page.getByRole("button", { name: label, exact: true });
    await page.mouse.move(0, 0);
    await previous.focus();
    const resting = await remove.evaluate((button) => getComputedStyle(button).color);
    if (dark) {
      const brightness = (color: string) => luminance(color.match(/\d+/g)!.map(Number));
      expect(brightness(resting)).toBeLessThan(brightness(interactive));
    } else {
      expect(resting).toBe(interactive);
    }
    await previous.press("Tab");
    await expect(remove).toBeFocused();
    await expect(remove).toHaveCSS("color", interactive);
    await remove.press("Shift+Tab");
    await expect(remove).toHaveCSS("color", resting);
    await remove.hover();
    await expect(remove).toHaveCSS("color", interactive);
  }
  await expect(minutes).toHaveCSS("font-variant-numeric", "tabular-nums");
  const unit = panel.getByText("min", { exact: true });
  await expect(unit).toBeVisible();
  const durationFields = [page.getByLabel("Round duration", { exact: true }).first(), minutes, unit];
  const boxes = await Promise.all(durationFields.map((control) => control.boundingBox()));
  const centers = boxes.map((box) => box!.y + box!.height / 2);
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1);
  await minutes.fill("37");
  await click("Remove round Coding");
  await names.last().fill("Leadership");
  await click("Undo");
  await expect(names.nth(1)).toBeFocused();
  await expect(names.last()).toHaveValue("Leadership");
  await click("+ Add stage");
  await stages.last().fill("Screen");
  await names.last().fill("Intro");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  if (info.project.name === "desktop") {
    await button("Move stage 2").dragTo(button("Move round 1 in stage 1"));
    await expect(stages.first()).toHaveValue("Screen");
    await button("Move round 2 in stage 2").dragTo(
      button("Move round 1 in stage 1"),
    );
  } else {
    await button("Move stage 2").tap();
    await button("Move up").tap();
    await button("Move round 2 in stage 2").press("Enter");
    await button("Move to stage 1 · Screen").press("Enter");
    await button("Move round 2 in stage 1").tap();
    await button("Move up").tap();
  }
  await expect(names.first()).toHaveValue("Coding");
  await click("Remove stage Screen");
  await click("Undo");
  await expect(stages.first()).toHaveValue("Screen");
  expect(await processSiblings(page)).toBe(original);
  expect(await state()).toEqual(before);
  await panel.screenshot({ path: info.outputPath("manual.png") });
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await click("Save process");
  const saved = await state();
  expect(saved.roles[1]).toEqual(before.roles[1]);
  expect(saved.roles[0].stages[1].interviews[0].minutes).toBe(37);
  await page.reload();
  await click("Edit process");
  await expect(names.first()).toHaveValue("Coding");
  await expect(page.getByLabel("Custom round duration in minutes")).toHaveValue(
    "37",
  );
});

test("a new practice link protects a round already removed from an open draft", async ({
  page,
}) => {
  await seed(page);
  const { click, state, field } = controls(page);
  await click("Build manually");
  await page.getByLabel("Stage name").fill("Screen");
  await page.getByLabel("Round name").fill("Intro");
  await click("Save process");
  const prior = await state();
  await click("Edit process");
  await click("Remove stage Screen");
  await click("Start practice");
  await field("Response").fill("A new practice answer");
  await click("Save draft");
  await click("Save process");
  await expect(page.getByText(/linked interviews changed/)).toBeVisible();
  const current = await state();
  expect(current.roles).toEqual(prior.roles);
  expect(current.practice[0].round).toBe(
    prior.roles[0].stages[0].interviews[0].id,
  );
});

const description63 =
  "Recruiter screen, for about thirty minutes, then virtual on-site with five different rounds of interview, including two system designs, two leadership interviews, one business partner and one project deep dive. Each round is 60 minutes.";
const screen63 = {
  name: "Recruiter screen",
  rounds: [{ source: "Recruiter screen", type: "Recruiter" }],
};
const onsite63 = {
  name: "virtual on-site",
  rounds: [
    { source: "two system designs", type: "System design" },
    { source: "two leadership interviews", type: "Behavioral" },
    { source: "one business partner", type: "Cross-functional" },
    { source: "one project deep dive", type: "Other" },
  ],
};

async function startDraft(page: Page) {
  await seed(page);
  return connectDraft(page);
}

async function connectDraft(page: Page) {
  await page.goto("/agents");
  await page.route("**/local-assessment", route => route.fulfill({
    json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
  }), { times: 1 });
  await controls(page).click("Connect Codex");
  await setDefault(page, "Codex");
  await page.goBack();
  await page.getByLabel("Describe the interview process").fill(description63);
  return page.evaluateHandle(() => {
    const fetch = window.fetch;
    const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
    window.fetch = async (input, init) => {
      if (input !== "/local-assessment") return fetch(input, init);
      if (new Headers(init?.headers).get("Accept") !== "application/x-ndjson") throw Error();
      const body = new ReadableStream<Uint8Array>({ start(c) { streams.push(c); } });
      return new Response(body, { headers: { "Content-Type": "application/x-ndjson" } });
    };
    return (index: number, event: unknown, close = false) => {
      streams[index].enqueue(new TextEncoder().encode(JSON.stringify(event) + "\n"));
      if (close) streams[index].close();
    };
  });
}

for (const appearance of ["light", "dark"]) {
  test("live interview rounds, timing and explicit save in " + appearance, async ({ page }) => {
    await page.addInitScript(appearance => localStorage.setItem(
      "offerbound.preferences.v1", JSON.stringify({ appearance }),
    ), appearance);
    const stream = await startDraft(page);
    const { click, state } = controls(page);
    await click("Draft with AI");
    const form = page.getByRole("form", { name: "Edit interview process" });
    await expect(form).toContainText("Waiting for the agent");
    await expect(form).toContainText("0 stages · 0 rounds");
    await expect(form.getByText("1 round", { exact: true })).toHaveCount(0);
    await expect(form.getByText("Save process")).toBeDisabled();
    const names = page.getByLabel("Round name");
    await expect(names).toHaveCount(0);
    await stream.evaluate((send, first) => send(0, { type: "process", draft: { stages: [first] } }), screen63);
    await expect(names).toHaveValue("Recruiter screen");
    await expect(form.locator(".scan-active")).toHaveCSS("animation-name", "beam");
    await expect(form).toContainText("1 stage · 1 round ready");
    await expect(form.locator(".scan-active")).toHaveAttribute("aria-label", "Stage 1");
    await click("Following draft");
    const paused = await page.evaluate(() => window.scrollY);
    await expect(form.getByText("Follow draft")).toHaveAttribute("aria-pressed", "false");
    const stages = [screen63, onsite63];
    await stream.evaluate((send, stages) => send(0, { type: "process", draft: { stages } }), stages);
    await expect(names).toHaveCount(7);
    await expect(form).toContainText("2 stages · 7 rounds ready");
    // The tail of the interrupted smooth scroll can still settle by one pixel.
    expect(Math.abs(await page.evaluate(() => window.scrollY) - paused)).toBeLessThanOrEqual(1);
    await expect(form.locator(".scan-active")).toHaveAttribute("aria-label", "Stage 2");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(form.locator(".scan-active")).toHaveCSS("animation-name", "none");
    await click("Follow draft");
    await expect(form.getByText("Following draft")).toBeVisible();
    await expect(names.last()).toBeInViewport({ ratio: 1 });
    await page.mouse.wheel(0, -80);
    await expect(form.getByText("Follow draft")).toHaveAttribute("aria-pressed", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await stream.evaluate((send, stages) => send(0, {
      type: "complete", data: { feedback: { stages }, usage: {} },
    }, true), stages);
    await expect(form).toContainText("about 30 minutes");
    await expect(form).toContainText("5 rounds for virtual on-site. The initial draft had 6");
    await expect(form.locator(".scan-active")).toHaveCount(0);
    expect((await state()).roles[0].stages).toBeUndefined();
    await click("Save process");
    await page.reload();
    const [screen, onsite] = (await state()).roles[0].stages;
    expect(screen.interviews[0].minutes).toBe(30);
    expect(onsite.interviews.map((r: { name: string }) => r.name)).toEqual([
      "system designs", "system designs", "leadership interviews",
      "leadership interviews", "business partner", "project deep dive",
    ]);
    for (const round of onsite.interviews) expect(round.minutes).toBe(60);
  });
}

async function saveDraftGoal(page: Page, hours: string, action = "Set a goal") {
  const { click } = controls(page);
  await click(action);
  await page.getByLabel("Hours per week").fill(hours);
  await click("Save goal");
  await expect(page.getByText("Preparation goal saved.")).toBeVisible();
}

test("initial draft notes remain accurate after corrections and resume", async ({ page }) => {
  const stream = await startDraft(page);
  const { click } = controls(page);
  await click("Draft with AI");
  const processTab = page.getByRole("navigation", { name: "Company views" })
    .getByRole("link", { name: "Interview Process" });
  const currentRole = page.getByRole("link", { name: "Role: Platform", exact: true });
  await expect(page.getByText(/Waiting for the agent/)).toBeVisible();
  await processTab.click();
  await currentRole.click();
  await saveDraftGoal(page, "2");
  await stream.evaluate((send, first) => send(0, { type: "process", draft: { stages: [first] } }), screen63);
  await expect(page.getByLabel("Round name")).toHaveValue("Recruiter screen");
  await processTab.press("Enter");
  await currentRole.press("Enter");
  await saveDraftGoal(page, "3", "Edit goal");
  await stream.evaluate((send, stages) => send(0, {
    type: "complete", data: { feedback: { stages }, usage: {} },
  }, true), [screen63, onsite63]);
  const form = page.getByRole("form", { name: "Edit interview process" });
  const onsite = form.getByRole("region", { name: "Stage 2" });
  const duration = form.getByLabel("Round duration", { exact: true }).first();
  await expect(onsite.getByLabel("Round name")).toHaveCount(6);
  await click("Remove round project deep dive");
  await duration.selectOption("45");
  for (const resume of [false, true]) {
    if (resume) {
      await click("Back to description");
      await click("Resume AI draft");
    }
    await expect(onsite.getByLabel("Round name")).toHaveCount(5);
    await expect(duration).toHaveValue("45");
    await expect(form).toContainText("The original estimate for Recruiter screen was about 30 minutes.");
    await expect(form).toContainText("The original description stated 5 rounds for virtual on-site. The initial draft had 6.");
  }
});

test("a goal save cannot revive a process draft after another workspace edit", async ({ page }) => {
  const stream = await startDraft(page);
  const { click, state } = controls(page);
  await click("Draft with AI");
  await expect(page.getByText(/Waiting for the agent/)).toBeVisible();
  await click("Priority ▾");
  await page.getByRole("dialog").getByLabel("Priority").selectOption("High");
  await click("Save priority");
  await saveDraftGoal(page, "2");
  await stream.evaluate((send, stages) => send(0, {
    type: "complete", data: { feedback: { stages }, usage: {} },
  }, true), [screen63, onsite63]);
  await expect(page.getByText(/Your workspace changed/)).toBeVisible();
  expect((await state()).roles[0].goal.hours).toBe(2);
});

test("stopped, invalid and stale interview drafts preserve the source and manual edits", async ({ page }) => {
  const stream = await startDraft(page);
  const { click, state } = controls(page);
  await click("Build manually");
  await page.getByLabel("Stage name").fill("Keep this");
  await click("Back to description");
  await click("Draft with AI");
  await stream.evaluate((send, first) => send(0, {
    type: "process", draft: { stages: [first] },
  }), screen63);
  await expect(page.getByLabel("Round name")).toHaveValue("Recruiter screen");
  await click("Stop");
  await expect(page.getByLabel("Round name")).toHaveCount(0);
  await click("Draft with AI");
  const complete = { type: "complete", data: { feedback: { stages: [screen63] }, usage: {} } };
  await stream.evaluate((send, event) => send(0, event, true), complete);
  await expect(page.getByText("Following draft")).toBeVisible();
  await stream.evaluate((send, stage) => send(1, {
    type: "process", draft: { stages: [{ ...stage, name: "Invented" }] },
  }, true), screen63);
  await expect(page.getByText(/Could not verify a draft/)).toBeVisible();
  await click("Draft with AI");
  await stream.evaluate((send, event) => send(2, event, true), complete);
  await expect(page.getByText(/Some interviews may be missing/)).toBeVisible();
  await page.getByLabel("Stage name").fill("Keep AI edit");
  await click("Back to description");
  await click("Draft with AI");
  await stream.evaluate((send, event) => send(3, event, true), complete);
  await expect(page.getByLabel("Stage name")).toHaveValue("Recruiter screen");
  await click("Back to description");
  await click("Resume AI draft");
  await expect(page.getByLabel("Stage name")).toHaveValue("Keep AI edit");
  await click("Back to description");
  await click("Draft with AI");
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/agents$/);
  await page.goBack();
  await expect(page.getByText(/Stopped. Already sent/)).toBeVisible();
  await click("Draft with AI");
  await stream.evaluate((send, stages) => send(5, { type: "process", draft: { stages } }), [screen63, onsite63]);
  await expect(page.getByLabel("Round name")).toHaveCount(7);
  await stream.evaluate((send, event) => send(5, event, true), complete);
  await expect(page.getByText(/Could not verify a draft/)).toBeVisible();
  await click("Draft with AI");
  await saveDraftGoal(page, "2");
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...plan, destinationRevision: crypto.randomUUID() }));
  }, key);
  await stream.evaluate((send, event) => send(6, event, true), complete);
  await expect(page.getByText(/Your workspace changed/)).toBeVisible();
  await expect(page.getByLabel("Describe the interview process")).toHaveValue(description63);
  await click("Build manually");
  await expect(page.getByLabel("Stage name")).toHaveValue("Keep this");
  expect((await state()).roles[0].stages).toBeUndefined();
});

test("streamed custom minutes stay visible and editable", async ({ page }) => {
  const stream = await startDraft(page);
  await page.getByLabel("Describe the interview process").fill("Onsite: Coding and Design, each 50 minutes");
  await controls(page).click("Draft with AI");
  const rounds = ["Coding", "Design"].map(source => ({ source, type: "Other" }));
  const stages = [{ name: "Onsite", rounds }];
  await stream.evaluate((send, first) => send(0, {
    type: "process", draft: { stages: [first] },
  }), { name: "Onsite", rounds: rounds.slice(0, 1) });
  await expect(page.getByLabel("Round name")).toHaveValue("Coding");
  const select = page.getByLabel("Round duration", { exact: true }).first();
  await expect(select).toHaveValue("");
  await stream.evaluate((send, stages) => send(0, { type: "process", draft: { stages } }), stages);
  const custom = page.getByLabel("Custom round duration in minutes");
  await expect(select).toHaveValue("custom");
  await expect(custom).toHaveCount(2);
  await expect(custom.first()).toHaveValue("50");
  await stream.evaluate((send, stages) => send(0, {
    type: "complete", data: { feedback: { stages }, usage: {} },
  }, true), stages);
  await expect(page.getByRole("button", { name: "Save process" })).toBeVisible();
  await select.selectOption("45");
  await select.selectOption("custom");
  await custom.first().fill("60");
  await expect(select).toHaveValue("custom");
  await custom.first().clear();
  await expect(custom.first()).toHaveValue("");
});

test("dictated rounds reset on redraft and retain distinct IDs on save", async ({ page }) => {
  const stream = await startDraft(page);
  const { click, state } = controls(page);
  await page.getByLabel("Describe the interview process").fill(dictation.description);
  const names = page.getByLabel("Round name");
  for (const index of [0, 1]) {
    await click("Draft with AI");
    await stream.evaluate((send, { index, draft }) => {
      send(index, { type: "process", draft: { stages: draft.stages.slice(0, 1) } });
      send(index, { type: "process", draft });
      send(index, { type: "complete", data: { feedback: draft, usage: {} } }, true);
    }, { index, draft: dictatedDraft });
    await expect(names).toHaveCount(6);
    await expect(names.nth(4)).toHaveValue("unclear, interview with Project Dive Deep");
    await expect(page.getByText(/Confirm the estimate/)).toBeVisible();
    expect((await state()).roles[0].stages).toBeUndefined();
    if (!index) {
      await names.nth(4).fill("Edited");
      await click("Back to description");
    }
  }
  await click("Save process");
  await page.reload();
  const [screen, onsite] = (await state()).roles[0].stages;
  expect(screen.interviews[0].minutes).toBe(30);
  expect(new Set(onsite.interviews.map((row: { id: string }) => row.id)).size).toBe(5);
  expect(onsite.interviews.map((row: { minutes: number }) => row.minutes)).toEqual([60, 60, 60, 60, 60]);
  await click("Edit process");
  await expect(names).toHaveCount(6);
  await expect(names.last()).toHaveValue("cross team collaboration with XY or designer");
});

test("a typed multiline process drafts, edits, saves and reopens", async ({ page }) => {
  const stream = await startDraft(page);
  const { click, state } = controls(page);
  const description = page.getByLabel("Describe the interview process");
  await description.fill(typedList);
  const names = page.getByLabel("Round name");
  const times = page.getByLabel("Round duration", { exact: true });
  const events = [
    { type: "failed", usage: {}, cause: "group" },
    { type: "complete", data: { feedback: typedDraft, usage: {} } },
  ];
  for (const [index, event] of events.entries()) {
    await click("Draft with AI");
    await stream.evaluate((send, { index, first }) => send(index, { type: "process", draft: { stages: [first] } }),
      { index, first: typedDraft.stages[0] });
    await expect(names).toHaveValue("recruiter screen");
    await stream.evaluate((send, { index, event }) => send(index, event, true), { index, event });
    await expect(names).toHaveCount(7);
    await expect(page.getByText(/extracted locally/)).toHaveCount(index ? 0 : 1);
    for (const [i, name] of typedRounds.entries()) {
      await expect(names.nth(i + 1)).toHaveValue(name);
      await expect(times.nth(i + 1)).toHaveValue("60");
    }
    await expect(times.first()).toHaveValue("30");
    await expect(page.getByLabel("Stage name").last()).toHaveValue("virtual on-site");
    expect((await state()).roles[0].stages).toBeUndefined();
    if (!index) await click("Back to description");
  }
  await expect(description).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await names.last().fill("Project deep dive");
  await times.last().selectOption("45");
  await click("Save process");
  await page.reload();
  const [screen, onsite] = (await state()).roles[0].stages;
  expect(screen).toMatchObject({ order: "Single", interviews: [{ name: "recruiter screen", minutes: 30 }] });
  expect(onsite.interviews.map((row: { name: string; type: string; specialty?: string; minutes: number }) =>
    [row.name, row.specialty ?? row.type, row.minutes])).toEqual([
    [typedRounds[0], "System design", 60], [typedRounds[1], "System design", 60],
    [typedRounds[2], "Behavioral", 60], [typedRounds[3], "Behavioral", 60],
    [typedRounds[4], "Cross-functional", 60], ["Project deep dive", "Other", 45],
  ]);
  expect(new Set(onsite.interviews.map((row: { id: string }) => row.id)).size).toBe(6);
  await click("Edit process");
  await expect(names).toHaveCount(7);
  await expect(names.last()).toHaveValue("Project deep dive");
  await expect(times.last()).toHaveValue("45");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a failed draft keeps the description and shows what went wrong", async ({ page }) => {
  const stream = await startDraft(page);
  const { click, state } = controls(page);
  const description = page.getByLabel("Describe the interview process");
  const text = "Coding or System design";
  await description.fill(text);
  const rounds = ["Coding", "System design"].map(source => ({ source, type: "Other" }));
  for (const [index, [event, reason]] of ([
    [{ type: "failed", usage: {}, cause: "choice" }, /alternatives or excluded rounds/],
    [{ type: "complete", data: { feedback: { stages: [{ name: "Coding", rounds }] }, usage: {} } }, /alternatives or excluded rounds/],
    [{ type: "failed", usage: {}, cause: "quote" }, /wording that is not in your description/],
    [{ type: "failed", usage: {} }, /agent did not return a draft.*Check the local agent/],
    [{ type: "started" }, /agent response was incomplete/],
  ] as const).entries()) {
    await click("Draft with AI");
    await stream.evaluate((send, { index, event }) => send(index, event, true), { index, event });
    const alert = page.getByRole("alert").filter({ hasText: "Your description is unchanged." });
    await expect(alert).toHaveText(reason);
    await expect(alert).not.toContainText("revise");
    await expect(description).toHaveValue(text);
  }
  expect((await state()).roles[0].stages).toBeUndefined();
});

test("only the saved interview Markdown travels with a draft", async ({ page }) => {
  await seed(page);
  const roleUrl = page.url();
  const { click } = controls(page);
  await page.goto("/agents");
  await page.route("**/local-assessment", route => route.fulfill({
    json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
  }), { times: 1 });
  await click("Connect Codex");
  await setDefault(page, "Codex");
  const dialog = page.getByRole("dialog");
  const field = dialog.getByRole("textbox", { name: "Markdown", exact: true });
  const documents = () => page.evaluate(
    key => JSON.parse(localStorage.getItem(key)!).documents, key,
  );
  for (const file of ["resume-evaluation.md", "story-rewrite.md"]) {
    await page.getByRole("button", { name: new RegExp(file) }).click();
    await field.fill("Private resume rule for " + file);
    await click("Save changes");
    await expect(dialog).toHaveCount(0);
  }
  const prior = await documents();
  const row = page.getByRole("button", { name: /interview-process.md/ });
  await row.click();
  await expect(dialog).toContainText("Used in Targets");
  const original = await field.inputValue();
  expect(original).toContain("## Stages and rounds");
  const markdown = original + "\n\nPreserve synthetic panel wording.";
  await field.fill(markdown);
  await click("Save changes");
  await expect(page.getByText("interview-process.md saved as v2.")).toBeVisible();
  await page.reload();
  await row.click();
  await expect(field).toHaveValue(markdown);
  await click("Load defaults");
  await expect(field).toHaveValue(original);
  await dialog.getByText("Version history").click();
  await expect(dialog).toContainText("Version 2 · Active");
  await click("Close");
  expect(await documents()).toEqual({ ...prior, "interview-process.md": [original, markdown] });
  await page.goto(roleUrl);
  await page.getByLabel("Describe the interview process").fill(dictation.description);
  await expect(page.getByText(/interview-process.md v2 to Codex/)).toBeVisible();
  await page.route("**/local-assessment", route => route.fulfill({
    contentType: "application/x-ndjson",
    body: JSON.stringify({ type: "complete", data: { feedback: dictatedDraft, usage: {} } }) + "\n",
  }));
  const request = page.waitForRequest("**/local-assessment");
  await click("Draft with AI");
  expect((await request).postDataJSON()).toEqual({
    provider: "codex", engine: "gpt-6.2-sol",
    coach: { ...dictation, runbook: { version: 2, markdown } },
  });
  await expect(page.getByLabel("Round name")).toHaveCount(6);
});

test("an unusable agent result recovers listed rounds and saves only manual timing edits", async ({ page }) => {
  const stream = await startDraft(page);
  const { click, state } = controls(page);
  await page.getByLabel("Describe the interview process").fill(unclearDuration);
  const first = { stages: listedDraft.stages.slice(0, 1) };
  const cases = [
    { type: "failed", usage: {} },
    { type: "process", draft: first },
    { type: "complete", data: { feedback: first, usage: {} } },
    { type: "complete", data: { feedback: { stages: [] }, usage: {} } },
  ];
  const times = page.getByLabel("Round duration", { exact: true });
  for (const [index, event] of cases.entries()) {
    await click("Draft with AI");
    await expect(page.getByText("Following draft")).toBeVisible();
    if (!index) await saveDraftGoal(page, "2");
    await stream.evaluate((send, { index, event }) => send(index, event, true), { index, event });
    await expect(page.getByText(/extracted locally/)).toBeVisible();
    await expect(times).toHaveCount(6);
    await expect(times.first()).toHaveValue("30");
    await expect(page.locator("option:checked").filter({ hasText: "Add duration" })).toHaveCount(5);
    expect((await state()).roles[0].stages).toBeUndefined();
    if (index < cases.length - 1) await click("Back to description");
  }
  await times.nth(2).selectOption("custom");
  await page.getByLabel("Custom round duration in minutes").fill("52");
  expect((await state()).roles[0].stages).toBeUndefined();
  await click("Save process");
  await page.reload();
  await expect(page.getByRole("button", { name: "Draft with AI" })).toHaveCount(0);
  await click("Edit process");
  await expect(page.getByLabel("Custom round duration in minutes")).toHaveValue("52");
  await expect(times.last()).toHaveValue("");
});

test("accepted interview cells stay mounted through review", async ({ page }) => {
  await seed(page);
  await page.goto("/targets");
  await page.getByRole("link", { name: /Harbor Labs/ }).first().click();
  await controls(page).view("Role: Platform");
  const stream = await connectDraft(page);
  await controls(page).click("Draft with AI");
  await stream.evaluate((send, first) => send(0, {
    type: "process", draft: { stages: [first] },
  }), screen63);
  const row = page.getByLabel("Round name").first();
  await expect(row).toHaveValue("Recruiter screen");
  const input = await row.elementHandle();
  const stage = await page.getByLabel("Stage name").first().elementHandle();
  await expect(row).toBeDisabled();
  await stream.evaluate((send, stages) => send(0, {
    type: "complete", data: { feedback: { stages }, usage: {} },
  }, true), [screen63, onsite63]);
  await expect(page.getByRole("button", { name: "Save process" })).toBeEnabled();
  await expect(row).toBeEditable();
  await expect(page.getByLabel("Stage name").first()).not.toBeFocused();
  expect(await input!.evaluate(node => node.isConnected)).toBe(true);
  expect(await stage!.evaluate(node => node.isConnected)).toBe(true);
});

test("stalled provider can be replaced by the grounded local list", async ({ page }) => {
  const stream = await startDraft(page);
  const { click, state } = controls(page);
  await page.getByLabel("Describe the interview process").fill(unclearDuration);
  await click("Draft with AI");
  await stream.evaluate((send, draft) => send(0, {
    type: "process", draft: { stages: draft.stages.slice(0, 1) },
  }), listedDraft);
  await expect(page.getByText("1 stage · 1 round ready")).toBeVisible();
  await saveDraftGoal(page, "2");
  await click("Use local draft");
  await expect(page.getByText(/extracted locally/)).toBeVisible();
  await expect(page.getByText("2 stages · 6 rounds ready")).toBeVisible();
  await expect(page.getByText("5 rounds have no duration.")).toBeVisible();
  await stream.evaluate(send => send(0, { type: "failed", usage: {} }, true));
  await expect(page.getByLabel("Round name")).toHaveCount(6);
  expect((await state()).roles[0].stages).toBeUndefined();
});

test("final-only interview draft shows no speculative rows", async ({ page }) => {
  const stream = await startDraft(page);
  await page.getByLabel("Describe the interview process").fill(unclearDuration);
  await controls(page).click("Draft with AI");
  await stream.evaluate(send => send(0, { type: "started" }));
  await expect(page.getByText("0 stages · 0 rounds ready")).toBeVisible();
  await expect(page.getByLabel("Round name")).toHaveCount(0);
  await stream.evaluate((send, feedback) => send(0, {
    type: "complete", data: { feedback, usage: {} },
  }, true), listedDraft);
  await expect(page.getByText("Draft ready to review")).toBeVisible();
  await expect(page.getByText("2 stages · 6 rounds ready")).toBeVisible();
  await expect(page.getByLabel("Round name").last()).toBeEditable();
  await expect(page.getByLabel("Stage name").first()).not.toBeFocused();
});

test("a conflicting sentence list remains editable after streaming or recovery", async ({ page }) => {
  const stream = await startDraft(page);
  const { click, state } = controls(page);
  await page.getByLabel("Describe the interview process").fill(sentenceList);
  const names = page.getByLabel("Round name");
  const times = page.getByLabel("Round duration", { exact: true });
  const original = await state();
  for (const index of [0, 1, 2]) {
    await click("Draft with AI");
    await expect(page.getByText("Following draft")).toBeVisible();
    await stream.evaluate((send, { index, stages }) =>
      send(index, { type: "process", draft: { stages: stages.slice(0, 1) } }),
      { index, stages: sentenceDraft.stages });
    await expect(names).toHaveValue("Screening");
    await expect(times).toHaveValue("30");
    const event = index === 1 ? { type: "failed", usage: {} } : {
      type: "complete", data: {
        feedback: index === 0 ? sentenceDraft : { stages: sentenceDraft.stages.slice(0, 1) }, usage: {},
      },
    };
    await stream.evaluate((send, { index, event }) => send(index, event, true), { index, event });
    await expect(page.getByText(/extracted locally/)).toHaveCount(index === 0 ? 0 : 1);
    await expect(page.getByText("Description says five onsite rounds; six are listed. Review the draft.")).toBeVisible();
    await expect(names).toHaveCount(7);
    await expect(names.nth(5)).toHaveValue(/PM or designer/);
    await expect(names.last()).toHaveValue("Product deep dive");
    for (let i = 1; i <= 6; i++) await expect(times.nth(i)).toHaveValue("60");
    if (index < 2) await click("Back to description");
  }
  await page.getByLabel("Remove round Behavioral interview").last().click();
  await names.last().fill("Product review");
  expect(await state()).toEqual(original);
  await click("Save process");
  await page.reload();
  await click("Edit process");
  await expect(names).toHaveCount(6);
  await expect(names.last()).toHaveValue("Product review");
  await expect(times.last()).toHaveValue("60");
});

test("onsite groups stay within one application and explicit zones order actual interviews", async ({ page }) => {
  const [role] = await seed(page);
  const { click, view, field, state } = controls(page);
  await view("Applications");
  for (const title of ["Payments", "Identity"]) {
    await click("Record application");
    await field("Application title").fill(title);
    await field("Target role").selectOption(role.id);
    await field("I applied").check();
    await click("Save application");
    const app = page.getByRole("article").last();
    for (const [name, time, zone, group] of [
      ["West", "09:00", "America/Los_Angeles", "Panel"],
      ["East", "11:00", "America/New_York", "Panel"],
      ["Team", "18:00", "UTC", "Team visits"],
    ]) {
      await app.getByText("Schedule interview").click();
      await field("Recruiter’s label").fill(name);
      await field("Scheduled date").fill("2035-01-03");
      await field("Local time").fill(time);
      await field("Time zone").selectOption(zone);
      await field("Time zone").focus();
      await page.keyboard.press("Tab");
      await expect(field("Onsite group")).toBeFocused();
      await page.keyboard.type(group);
      await page.keyboard.press("Tab");
      await expect(field("Recruiter notes")).toBeFocused();
      await page.keyboard.type("Private " + title);
      await click("Save interview");
      if (title === "Identity") break;
    }
  }
  await page.reload();
  await expect(page.getByText("Onsite: Panel · 2 in group")).toHaveCount(2);
  await expect(page.getByText("Onsite: Panel · 1 in group")).toHaveCount(1);
  await expect(page.getByText("Onsite: Team visits · 1 in group")).toBeVisible();
  const app = page.getByRole("article").first();
  await expect(app).toContainText(/11:00 · America\/New_York · East.*09:00 · America\/Los_Angeles · West.*18:00 · UTC · Team/s);
  await app.getByText("Reschedule").first().click();
  await expect(field("Recruiter notes")).toHaveValue("Private Payments");
  await field("Time zone").selectOption("UTC");
  await click("Save interview");
  const [payments, identity] = (await state()).applications;
  expect(payments.schedule[1].previous).toEqual([{ date: "2035-01-03", time: "11:00", timeZone: "America/New_York" }]);
  expect(identity.schedule[0].timeZone).toBe("America/Los_Angeles");
  await view("Today");
  await expect(page.locator(".hero time")).toContainText("11:00 · UTC");
  await expect(page.locator("main")).not.toContainText("Private Payments");
});

test("restored unresolved timing survives notes and cancellation without a reschedule", async ({ page }) => {
  const [role] = await seed(page);
  const { click, view, field, state, dialog } = controls(page);
  const slot = {
    id: crypto.randomUUID(), name: "Panel", date: "2035-01-03", time: "09:00", timeZone: "Unknown/Zone",
    previous: [{ date: "2035-01-02" }],
  };
  const app = { id: crypto.randomUUID(), role: role.id, title: "Payments", status: "Interviewing", next: "", notes: "", schedule: [slot] };
  await page.evaluate(({ key, app }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].applications = [app];
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, app });
  await page.reload();
  await view("Applications");
  await click("Reschedule");
  await field("Recruiter notes").fill("Private note");
  await field("Interview cancelled").check();
  await field("Local time").fill("10:00");
  await click("Save interview");
  await expect(dialog).toContainText("This zone is unavailable");
  await field("Local time").fill(slot.time);
  await click("Save interview");
  await expect(dialog).toHaveCount(0);
  expect((await state()).applications[0].schedule[0]).toMatchObject({
    ...slot, cancelled: true, recruiterNotes: "Private note",
  });
});
