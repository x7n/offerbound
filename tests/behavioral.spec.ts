import { savedPlan } from "./workspace";
import { restorePractice } from "./practiceBackup";
import { setDefault, manageConnections, namedProfiles, changeDefault, recoverModel } from "./profiles";
import { test, expect, type Page } from "@playwright/test";
import { session, type Prompt } from "../interviews";
import { defaultModel, testedModels, type Plan } from "../plan";
import { anchors } from "../runbook";
import { coaching, rewrite, validateCoach } from "../coaching";

const live = process.env.OFFERBOUND_LIVE === "1";
const key = "offerbound.plan.v2";
const answer = "I paused the rollout.";
const context = "I checked the error rate with the on-call engineer.";
const question = {
  id: crypto.randomUUID(),
  type: "Behavioral" as const,
  text: "Describe a difficult decision.",
  detail: "An incident",
  roles: [],
  criteria: ["Personal ownership"],
};
const round = () => ({
  id: crypto.randomUUID(),
  name: "Leadership",
  type: "Behavioral",
});
async function seed(page: Page, named = false, debrief?: string) {
  const stages = [
    {
      id: crypto.randomUUID(),
      name: "Onsite",
      order: "Parallel",
      interviews: [round(), round()],
    },
  ];
  const roles = ["Senior", "Junior"].map((level) => ({
    id: crypto.randomUUID(),
    title: "Platform Engineer",
    level,
    location: "",
    stages: level === "Senior" ? stages : [],
  }));
  const company = {
    id: crypto.randomUUID(),
    name: "Harbor Labs",
    roles,
    applications: debrief ? [{
      id: crypto.randomUUID(), role: roles[0].id, title: "Platform",
      status: "Interviewing", next: "", notes: "",
      schedule: [{
        id: crypto.randomUUID(), expected: stages[0].interviews[0].id,
        date: "2025-01-02", completed: true, debrief,
      }],
    }] : undefined,
    questions: [
      question,
      {
        ...question,
        id: crypto.randomUUID(),
        text: "Other team",
        roles: [roles[1].id],
      },
      {
        ...question,
        id: crypto.randomUUID(),
        text: "Design a queue",
        type: "System design",
        criteria: undefined,
      },
      {
        ...question,
        id: crypto.randomUUID(),
        text: "Merge lists",
        type: "Coding",
        criteria: undefined,
      },
    ],
  };
  await page.goto("/targets");
  const data = {
    companies: [company],
    selected: company.id,
    selectedRole: roles[0].id,
    attempts: [],
    connections: ["codex"],
    defaultProfile: "codex",
    profiles: [{ id: "codex", name: "Codex", provider: "codex", engine: "gpt-6.2-sol" }],
    tests: [
      {
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        provider: "codex",
        engine: "gpt-6.2-sol",
        outcome: "Completed",
        usage: {},
      },
    ],
  };
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [key, JSON.stringify(data)],
  );
  const alternate = named ? await namedProfiles(page) : undefined;
  const url = "/targets?company=" + company.id + "&role=" + roles[0].id;
  await page.goto(url + "&view=Questions");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const state = async () => (await savedPlan(page)).companies[0];
  return { click, state, roles, url, stages, alternate };
}
test("Today pairs the newest saved question with the paused round", async ({ page }) => {
  const { roles, stages, url } = await seed(page);
  const sessions = ["First", "Second", "Third"].map(text => ({
    id: crypto.randomUUID(), role: roles[0].id, label: "Standalone",
    question: { ...question, id: crypto.randomUUID(), text },
    answer: text + " answer", revision: 1, evaluations: [], changes: [],
  }));
  const round = stages[0].interviews[1];
  const paused = {
    id: crypto.randomUUID(), role: roles[0].id, round: round.id, name: round.name,
    kind: "New practice", source: "Self", prompt: "A difficult decision", notes: "My draft",
    date: "2026-01-01", paused: true, assistance: "",
  };
  await page.evaluate(({ key, sessions, paused }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    Object.assign(plan.companies[0], { sessions, practice: [paused] });
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, sessions, paused });
  await page.goto("/");
  const drafts = page.getByRole("link", { name: "Resume draft" });
  await expect(drafts).toHaveCount(2);
  await expect(drafts.first()).toHaveAttribute("href", url + "&view=Questions&draft=" + sessions[2].id);
  await expect(drafts.last()).toHaveAttribute("href", url + "#round-" + round.id);
  await drafts.first().click();
  await expect(page.getByLabel("Your response")).toHaveValue("Third answer");
});

test("leaving a standalone draft from Today retains the role filter", async ({ page }) => {
  const { roles, click } = await seed(page);
  await page.getByLabel("Filter by role").selectOption(roles[1].id);
  await page.getByText("Other team").locator("..").getByText("Practice question").click();
  await page.getByLabel("Your response").fill("Standalone answer");
  await page.goto("/");
  await page.getByRole("link", { name: "Resume draft" }).click();
  await expect(page.getByLabel("Your response")).toHaveValue("Standalone answer");
  await click("Back to questions");
  await expect(page.getByLabel("Filter by role")).toHaveValue(roles[1].id);
  await click("Resume practice");
  await expect(page.getByLabel("Your response")).toHaveValue("Standalone answer");
});

test("Today returns to the exact question draft and clears its link on finish", async ({ page }) => {
  const { url, stages, click } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").last().click();
  await click("Practice question");
  await page.getByLabel("Your response").fill("Second round only");
  await page.goto("/");
  await page.getByRole("link", { name: "Resume draft" }).click();
  await expect(page.getByLabel("Your response")).toHaveValue("Second round only");
  await page.reload();
  await expect(page.getByLabel("Your response")).toHaveValue("Second round only");
  await click("Submit answer");
  await expect(page).toHaveURL(url + "&view=Questions&round=" + stages[0].interviews[1].id);
  await page.reload();
  await expect(page.getByText("Practice history (1)")).toBeVisible();
});

test("QB and PH: aligned filters, exact draft scope, standalone and round history", async ({
  page,
}) => {
  const { click, state, roles, url, stages } = await seed(page);
  const type = page.getByLabel("Filter by type"),
    role = page.getByLabel("Filter by role");
  await expect(type).toHaveValue("");
  await expect(role).toHaveValue("");
  expect((await type.boundingBox())?.y).toBe((await role.boundingBox())?.y);
  await page
    .getByText("Design a queue")
    .locator("..")
    .getByText("Practice question")
    .click();
  await page.getByLabel("Design notes").fill("A bounded queue");
  await click("Back to questions");
  await type.selectOption("Behavioral");
  await role.selectOption(roles[0].id);
  await expect(page.getByText("Other team")).toHaveCount(0);
  await expect(page.getByText("Merge lists")).toHaveCount(0);
  await click("Practice question");
  await page.getByLabel("Your response").fill(answer);
  await page.reload();
  await expect(page.getByLabel("Your response")).toHaveValue(answer);
  await click("Back to questions");
  await expect(role).toHaveValue(roles[0].id);
  await expect(type).toHaveValue("Behavioral");
  await click("Resume practice");
  await expect(page.getByLabel("Your response")).toHaveValue(answer);
  await click("Submit answer");
  await page.getByText("Practice history (1)").click();
  await expect(page.getByText(/Standalone · Unassessed/)).toBeVisible();
  await page.goto(url);
  await expect(page.getByText(/0 of 2 expected/)).toBeVisible();
  const browse = page.getByText("Browse questions");
  await browse.first().click();
  await expect(type).toHaveValue("Behavioral");
  await expect(role).toHaveValue(roles[0].id);
  await click("Practice question");
  await page.getByLabel("Your response").fill("First round");
  await page.goto(url);
  await browse.last().click();
  await click("Practice question");
  await expect(page.getByLabel("Your response")).toHaveValue("");
  await page.getByLabel("Your response").fill("Second round");
  await click("Submit answer");
  expect((await state()).practice[0].round).toBe(stages[0].interviews[1].id);
  await page.goto(url);
  await expect(page.getByText(/1 of 2 expected/)).toBeVisible();
  await browse.first().click();
  await click("Resume practice");
  await expect(page.getByLabel("Your response")).toHaveValue("First round");
  await click("Submit answer");
  expect((await state()).practice[0]).toMatchObject({
    round: stages[0].interviews[0].id,
    prompt: "Describe a difficult decision.\nAn incident",
    notes: "First round",
  });
});
test("practice keeps the response and blocks evaluation when a default disappears", async ({ page }) => {
  const { roles, click } = await seed(page, true);
  await page.getByLabel("Filter by type").selectOption("Behavioral");
  await page.getByLabel("Filter by role").selectOption(roles[0].id);
  await click("Practice question");
  const draft = page.getByLabel("Your response");
  await draft.fill(answer);
  let requests = 0;
  await page.route("**/local-assessment", route => {
    requests++;
    return route.fulfill({ status: 502, json: { usage: {} } });
  });
  await expect(page.getByText(/sends 1 request to Preferred · Codex/)).toBeVisible();
  const other = await page.context().newPage();
  await other.goto("/agents");
  await other.getByLabel("Default agent and model").selectOption("");
  await expect(page.getByText(/sends 1 request/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Evaluate answer" })).toBeDisabled();
  await other.close();
  await page.getByRole("main").getByRole("link", { name: "Settings" }).press("Enter");
  await setDefault(page, "Preferred");
  await page.goBack();
  await expect(draft).toHaveValue(answer);
  await expect(page.getByText(/sends 1 request to Preferred · Codex/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Evaluate answer" })).toBeEnabled();
  expect(requests).toBe(0);
});

test("BP: Evaluate answer starts once, shows progress and recovers from cancellation and failure", async ({ page }, info) => {
  const { click, state, url } = await seed(page);
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].questions[0].criteria.push("Judgment");
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  const requests: { provider: string; engine: string; coach: Record<string, string> }[] = [];
  const held = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  await page.route("**/local-assessment", async route => {
    const count = requests.push(route.request().postDataJSON());
    if (count < 3) await held[count - 1].promise;
    if (count === 2) return route.fulfill({ status: 502, json: { usage: { input: 9 } } });
    return route.fulfill({ json: { usage: {}, feedback: {
      evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
      reason: "Owned the decision.", followUp: "What happened next?",
    } } }).catch(() => {}); // The canceled request is already gone.
  });
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  const response = page.getByLabel("Your response");
  await response.fill("I paused");
  await response.fill(answer);
  await page.reload();
  await expect(response).toHaveValue(answer);
  await click("Back to questions");
  await click("Resume practice");
  await expect(response).toHaveValue(answer);

  const evaluate = page.getByRole("button", { name: "Evaluate answer", exact: true });
  await expect(evaluate).toHaveAccessibleDescription(
    /sends 2 requests to Codex · gpt-6\.2-sol\. Each shares this question, your answer and one rubric expectation\. Your provider may charge for each request\./);
  const sheet = page.locator("div", { has: page.getByRole("heading", { name: "Your answer" }) }).last();
  await sheet.getByText("Preview exact text").click();
  const preview = await sheet.locator("details .response").allTextContents();
  await sheet.getByText("Preview exact text").click();
  expect(preview).toHaveLength(4);
  expect(requests).toHaveLength(0);

  try {
    await evaluate.dblclick();
    const progress = sheet.getByRole("status");
    await expect(progress).toHaveText("Evaluation in progress · 1 of 2");
    await expect(progress).toBeInViewport();
    await expect(evaluate).toBeDisabled();
    await expect(page.getByText("Review before sharing")).toHaveCount(0);
    await evaluate.dispatchEvent("click");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toEqual({ provider: "codex", engine: "gpt-6.2-sol", coach: {
      kind: "criterion", question: preview[0], answer: preview[1], expectation: preview[2],
    } });
    await page.screenshot({ path: info.outputPath("progress.png") });
    await click("Cancel request");
    await expect(sheet.getByText(/Canceled. Sent text cannot be recalled/)).toBeInViewport();

    await click("Evaluate answer");
    await expect(progress).toBeVisible();
    held[1].resolve();
    await expect(sheet.getByText(/Request failed/)).toBeInViewport();
  } finally {
    held.forEach(request => request.resolve());
  }
  await expect(response).toHaveValue(answer);
  await expect(evaluate).toBeEnabled();
  expect(requests).toHaveLength(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("failed.png") });

  await click("Evaluate answer");
  await expect(page.getByText("Overall · 3.0 / 3").first()).toBeVisible();
  await expect(sheet.getByText(/Request failed/)).toHaveCount(0);
  expect(requests).toHaveLength(4);
  expect(requests[3].coach.expectation).toBe(preview[3]);
  const [draft] = (await state()).sessions;
  expect(draft.evaluations.map((e: { complete: boolean }) => e.complete)).toEqual([false, false, true]);
  expect(draft.evaluations.slice(0, 2).map((e: { findings: { receipt: { outcome: string } }[] }) =>
    e.findings[0].receipt.outcome)).toEqual(["Canceled", "Failed"]);
  await click("Submit answer");
  expect((await state()).sessions[0].evaluated).toBe(true);
});

test("BP: a double click sends one request even when it fails at once", async ({ page }) => {
  const { click } = await seed(page);
  await click(question.text);
  await page.getByLabel("Situation").fill(answer);
  let requests = 0;
  await page.route("**/local-assessment", route => {
    requests++;
    return route.fulfill({ status: 502, json: { usage: {} } });
  });
  const evaluate = page.getByRole("button", { name: "Evaluate answer", exact: true });
  await evaluate.dblclick({ delay: 100 });
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await expect(evaluate).toBeEnabled();
  expect(requests).toBe(1);
});

test("BP: private story, consent, retry and evidence-only rewrite approval", async ({
  page,
}, info) => {
  test.setTimeout(live ? 300000 : 45000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const debrief = "Private panel feedback";
  const { click, state, roles, alternate } = await seed(page, true, debrief);
  const requests: unknown[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/local-assessment")) requests.push(r.postDataJSON());
  });
  await page.route("**/local-assessment", async (route) => {
    if (requests.length === 1)
      return route.fulfill({ status: 502, json: { usage: {} } });
    if (live) return route.continue();
    await route.fulfill({
      json: {
        usage: { input: 2 },
        feedback:
          requests.length === 2
            ? {
                evidence: answer,
                relationship: "inconclusive",
                verdict: "Insufficient evidence",
                reason: "Decision scope unclear.",
                followUp: "How did you verify the result?",
              }
            : { order: [0, 1] },
      },
    });
  });
  await page.getByLabel("Filter by type").selectOption("Behavioral");
  await page.getByLabel("Filter by role").selectOption(roles[0].id);
  await click("Practice question");
  await page.getByText("Start from a private story").click();
  await page.getByLabel("Paste a Work Experience story").fill(answer);
  await click("Use this story");
  await expect(page.getByText(/No documented company signal/)).toBeVisible();
  await changeDefault(page);
  await expect(page.getByText(/sends 1 request to Alternate · Codex/)).toBeVisible();
  const settings = await page.context().newPage();
  await settings.route("**/local-assessment", (route) =>
    route.fulfill({ json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} } }),
  );
  await settings.goto("/agents");
  await recoverModel(settings);
  await settings.reload();
  await expect(page.getByText(/Default model · Alternate · Codex · gpt-6.2-sol/)).toBeVisible();
  await manageConnections(settings);
  await settings.getByText("Test Alternate", { exact: true }).click();
  await expect(page.getByText(/Default model · Alternate · Codex · gpt-6.2-sol/)).toBeVisible();
  await settings.close();
  expect(requests).toHaveLength(0);
  await click("Evaluate answer");
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await click("Evaluate answer");
  await expect(page.getByText("Improve with agent")).toBeVisible({
    timeout: 100000,
  });
  await click("Improve with agent");
  await page.getByLabel(/Additional evidence/).fill(context);
  await click("Propose rewrite");
  expect(requests).toHaveLength(2);
  await click("Approve and send");
  await expect(page.getByText("Apply rewrite")).toBeVisible({
    timeout: 100000,
  });
  await expect(page.getByLabel("Your response")).toHaveValue(answer);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  if (live)
    await page.screenshot({
      path: info.outputPath("proposal.png"),
      fullPage: true,
    });
  expect(JSON.stringify(requests)).not.toContain(debrief);
  await click("Apply rewrite");
  await expect(page.getByLabel("Your response")).toHaveValue(
    new RegExp("error rate"),
  );
  await click("Submit answer");
  const [s] = (await state()).sessions;
  for (const request of requests)
    expect(Object.keys(request as object).sort()).toEqual(["coach", "engine", "provider"]);
  expect(s.receipts).toHaveLength(3);
  for (const receipt of s.receipts)
    expect(receipt).toMatchObject({ profileId: alternate, profileName: "Alternate" });
  expect(s.story).toBe(answer);
  expect(s.rewritten).toBe(true);
  expect(s.evaluations).toEqual([]);
  expect(s.evaluated).toBe(false);
  expect(s.revision).toBe(2);
});
test("RB: level anchors, missing evidence and unsupported claims", () => {
  const role = {
    id: crypto.randomUUID(),
    title: "Software Engineer",
    location: "",
  };
  const anchor = (level: string) =>
    anchors(question, { ...role, level })[0].expectation;
  expect(anchor("Junior")).toContain("guidance");
  expect(anchor("Senior")).toContain("Independently");
  expect(anchor("Staff")).toContain("across teams");
  expect(anchor("")).toContain("General baseline");
  for (const title of ["Application Developer", "SRE", "Platform Engineer"]) {
    expect(anchors(question, { ...role, title, level: "Senior" })[0].expectation)
      .toContain("Independently");
  }
  for (const title of [
    "Platform Product Manager",
    "Software Sales Representative",
    "Backend Analyst",
    "Frontend Designer",
    "Developer Relations Manager",
    "Developer Marketing Manager",
    "Engineer Recruiter",
    "SRE Manager",
  ]) {
    expect(anchors(question, { ...role, title, level: "Senior" })[0].expectation)
      .toContain("General baseline");
  }
  const task = {
    question: question.text,
    answer,
    expectation: anchor("Junior"),
  };
  expect(
    validateCoach(
      { ...task, kind: "criterion" },
      {
        evidence: "invented",
        relationship: "demonstrates",
        verdict: "Meets bar",
        reason: "OK",
        followUp: "Why?",
      },
    ),
  ).toBeUndefined();
  expect(
    rewrite(
      { ...task, kind: "rewrite", context, followUp: "Why?" },
      { order: [0, 2] },
    ),
  ).toBeUndefined();
});
test("RB: separate company checks retain their own runbook and core evidence", async ({
  page,
}) => {
  const { click, state, roles } = await seed(page);
  const requests: string[] = [];
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/local-assessment", async (route) => {
    const input = route.request().postDataJSON();
    requests.push(input.coach.expectation);
    if (requests.length === 2) await wait;
    await route.fulfill({
      json: {
        usage: {},
        feedback: {
          verdict: "Insufficient evidence",
          relationship: "inconclusive",
          reason: "No scope.",
          evidence: answer,
          followUp: "Who was affected?",
        },
      },
    });
  });
  for (const [i, signal] of ["Escalate early", "Follow through"].entries()) {
    await page.getByRole("link", { name: "Runbook" }).click();
    await click(i ? "Edit signal" : "Add signal");
    await page.getByLabel("Culture or evaluation signal").fill(signal);
    await page.getByLabel("Private notes").fill("Candidate observation");
    await page.getByLabel("Example in action").fill("Call on-call");
    await click("Save signal");
    await page.getByRole("link", { name: "Questions", exact: true }).click();
    await page.getByLabel("Filter by type").selectOption("Behavioral");
    await page.getByLabel("Filter by role").selectOption(roles[0].id);
    await click(i ? "Resume practice" : "Practice question");
    if (!i) await page.getByLabel("Your response").fill(answer);
    else {
      await expect(page.getByText(/Feedback is out of date/)).toBeVisible();
      await expect(page.getByText(/Draft saved locally · Unassessed/)).toBeVisible();
    }
    await click("Evaluate answer");
    if (!i) {
      await expect(page.getByText("Evaluating 2 of 2")).toBeVisible();
      await expect(page.locator(".running .orb3")).toHaveCSS(
        "animation-name",
        "none",
      );
      await expect(page.getByText("Who was affected?")).toBeVisible();
      release();
    }
    await expect(page.getByText("Improve with agent")).toHaveCount(2);
    await click("Back to questions");
  }
  expect(requests[0]).toBe(requests[2]);
  expect(requests[0]).not.toContain("Candidate observation");
  expect(requests[1]).toContain("Escalate early");
  expect(requests[3]).toContain("Follow through");
  const [old, latest] = (await state()).sessions[0].evaluations;
  expect(old.runbook).toBe(2);
  expect(latest.runbook).toBe(3);
  expect(old.findings[1].signal.name).toBe("Escalate early");
  await page.getByRole("link", { name: "Runbook" }).click();
  await click("Edit signal");
  await click("Save signal");
  expect((await state()).runbookVersion).toBe(3);
  await page.getByRole("link", { name: "Questions", exact: true }).click();
  await page.getByLabel("Filter by type").selectOption("Behavioral");
  await page.getByLabel("Filter by role").selectOption(roles[0].id);
  await click("Resume practice");
  await expect(page.getByText("Improve with agent")).toHaveCount(2);
  await click("Submit answer");
  await page.getByRole("link", { name: "Runbook" }).click();
  await click("Edit signal");
  await page.getByLabel("Private notes").fill("Updated observation");
  await click("Save signal");
  await page.getByRole("link", { name: "Questions", exact: true }).click();
  await page.getByText("Practice history (1)").click();
  await expect(page.getByText(/Standalone · Evaluated/)).toBeVisible();
});
test("BP: only a confirmed saved story enters practice", async ({ page }) => {
  await page.goto("/experience");
  await page.getByRole("button", { name: "Paste text" }).click();
  await page
    .getByLabel("Paste resume")
    .fill(
      "Riley Chen\nriley@example.test\nExperience\nCedar Labs\nSoftware Engineer\n2020 - Present\n- Built a dashboard for 12 teams.\nEducation\nPacific College",
    );
  await page.getByText("Scan text").click();
  await page.getByRole("button", { name: "Save resume" }).click();
  await expect(page.getByText("Open resume")).toBeVisible();
  const { click, state, roles } = await seed(page);
  await page.getByLabel("Filter by type").selectOption("Behavioral");
  await page.getByLabel("Filter by role").selectOption(roles[0].id);
  await click("Practice question");
  await page.getByText("Start from a private story").click();
  await click("Browse saved stories");
  await expect(page.getByLabel("Your response")).toHaveValue("");
  await click("Confirm and use story");
  await expect(page.getByLabel("Your response")).toHaveValue(
    /Built a dashboard/,
  );
  const [s] = (await state()).sessions;
  expect(s.origin.versionId).toBeTruthy();
  expect(JSON.stringify(s)).not.toContain("riley@example.test");
  const response = page.getByLabel("Your response");
  const library = await page.context().newPage();
  await library.goto("/experience");
  await response.selectText();
  await response.press("Backspace");
  await page.getByText("Start from a private story").click();
  await click("Browse saved stories");
  await expect(page.getByText("Confirm and use story")).toBeVisible();
  await library.getByText("Delete resume").click();
  await library.getByText("Delete permanently").click();
  await expect(page.getByText("No stories in saved versions.")).toBeVisible();
  await expect(page.getByText("Confirm and use story")).toHaveCount(0);
  await expect(page.getByText(/Built a dashboard/)).toHaveCount(0);
  await library.close();
  await response.focus();
  await response.evaluate(() => document.execCommand("undo"));
  expect((await state()).sessions[0].origin).toEqual(s.origin);
  const groupedEdit = (inputType: string, value: string) =>
    response.evaluate((field: HTMLTextAreaElement, change) => {
      field.setRangeText(change.value, 0, field.value.length);
      field.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        inputType: change.inputType,
      }));
    }, { inputType, value });
  async function checkGroupedDeletion(value: string) {
    for (const key of ["Backspace", "Delete"]) {
      await response.focus();
      await response.evaluate((field: HTMLTextAreaElement, position: number) => {
        field.setSelectionRange(position, position);
      }, key === "Backspace" ? value.length : 0);
      for (let i = 0; i < value.length; i++) await page.keyboard.press(key);
      await expect(response).toHaveValue("");
      expect((await state()).sessions).toHaveLength(0);
      await groupedEdit("historyUndo", value);
      await expect(response).toHaveValue(value);
      expect((await state()).sessions[0]).toMatchObject({
        story: s.story,
        origin: s.origin,
      });
      await groupedEdit("historyRedo", "");
      expect((await state()).sessions).toHaveLength(0);
      await groupedEdit("historyUndo", value);
      expect((await state()).sessions[0].origin).toEqual(s.origin);
    }
  }
  await checkGroupedDeletion(s.answer);
  await response.selectText();
  await response.press("Backspace");
  await page.keyboard.insertText("Unrelated");
  await response.selectText();
  await response.press("Backspace");
  await groupedEdit("historyUndo", "Unrelated");
  expect((await state()).sessions[0].story).toBeUndefined();
  await groupedEdit("historyUndo", "");
  await groupedEdit("historyUndo", s.answer);
  expect((await state()).sessions[0].origin).toEqual(s.origin);
  await groupedEdit("historyRedo", "");
  await groupedEdit("historyRedo", "Unrelated");
  expect((await state()).sessions[0].origin).toBeUndefined();
  await groupedEdit("historyUndo", "");
  await groupedEdit("historyUndo", s.answer);
  await response.press("End");
  await page.keyboard.insertText(" I checked adoption.");
  expect((await state()).sessions[0].origin).toEqual(s.origin);
  const edited = await response.inputValue();
  await checkGroupedDeletion(edited);
  await response.selectText();
  await response.press("Backspace");
  expect((await state()).sessions).toHaveLength(0);
  await response.evaluate(() => document.execCommand("undo"));
  await expect(response).toHaveValue(edited);
  expect((await state()).sessions[0]).toMatchObject({
    story: s.story,
    origin: s.origin,
  });
  await response.selectText();
  await page.keyboard.type("An unrelated response.");
  expect((await state()).sessions[0].origin).toBeUndefined();
  await groupedEdit("historyUndo", edited);
  await expect(response).toHaveValue(edited);
  expect((await state()).sessions[0]).toMatchObject({
    story: s.story,
    origin: s.origin,
  });
  await groupedEdit("historyUndo", s.answer);
  await groupedEdit("historyRedo", edited);
  expect((await state()).sessions[0].origin).toEqual(s.origin);
  await groupedEdit("historyRedo", "An unrelated response.");
  await expect(response).toHaveValue("An unrelated response.");
  await click("Submit answer");
  const [replacement] = (await state()).sessions;
  expect(replacement.story).toBeUndefined();
  expect(replacement.origin).toBeUndefined();
});

test("BP: rewrites preserve qualifications and verdicts must match evidence relationships", () => {
  const task = {
    question: question.text,
    expectation: "Personal ownership",
    answer: "I did not\nlead the migration.",
    kind: "criterion" as const,
  };
  const revision = {
    ...task,
    kind: "rewrite" as const,
    context: "I reviewed the plan. Only as an observer.",
    followUp: "What did you do?",
  };
  expect(rewrite(revision, { order: [1, 2] })).toBeUndefined();
  expect(rewrite(revision, { order: [1, 0] })).toBe(
    "I reviewed the plan. Only as an observer.\n\nI did not\nlead the migration.",
  );
  const feedback = {
    reason: "Ownership is unclear.",
    followUp: "What did you own?",
    relationship: "inconclusive",
    verdict: "Insufficient evidence",
    evidence: task.answer,
  };
  expect(validateCoach(task, feedback)).toEqual(feedback);
  for (const verdict of ["Meets bar", "Below bar"]) {
    expect(validateCoach(task, { ...feedback, verdict })).toBeUndefined();
    for (const evidence of ["migration", "lead the migration."])
      expect(validateCoach(task, {
        ...feedback,
        relationship: verdict === "Meets bar" ? "demonstrates" : "contradicts",
        verdict,
        evidence,
      })).toBeUndefined();
  }
  const outcome = {
    ...feedback,
    evidence: "I verified that no orders were lost.",
    relationship: "demonstrates",
    verdict: "Meets bar",
    reason: "Checked the outcome.",
  };
  expect(validateCoach({
    ...task,
    expectation: "Verify the result.",
    answer: outcome.evidence,
  }, outcome)).toEqual(outcome);
  const contrary = {
    ...feedback,
    evidence: "I passed responsibility on without a handoff.",
    relationship: "contradicts",
    verdict: "Below bar",
    reason: "Abandoned responsibility.",
  };
  expect(validateCoach({ ...task, answer: contrary.evidence }, contrary)).toEqual(contrary);
  expect(validateCoach({ ...task, answer: contrary.evidence }, {
    ...contrary,
    verdict: "Meets bar",
  })).toBeUndefined();
});

test("BP: both orders must fit before sharing a rewrite", () => {
  const request = (length: number) => coaching.safeParse({
    provider: "codex",
    engine: "gpt-6.2-sol",
    coach: {
      kind: "rewrite",
      question: question.text,
      expectation: "Ownership",
      answer: " " + "a".repeat(7900),
      context: "b".repeat(length) + " ",
      followUp: "What did you own?",
    },
  });
  expect(request(98).success).toBe(true);
  expect(request(99).success).toBe(false);
});

test("BP: retry saves the proposal and replacement retires assistance", async ({ page }) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  const response = page.getByLabel("Your response");
  const original = "A".repeat(7900);
  await response.fill(original);
  let requests = 0;
  await page.route("**/local-assessment", async (route) => {
    requests++;
    const feedback = route.request().postDataJSON().coach.kind === "rewrite"
      ? { order: [0, 1] }
      : {
          relationship: "inconclusive",
          verdict: "Insufficient evidence",
          evidence: "",
          reason: "No ownership shown.",
          followUp: "What did you do?",
        };
    await route.fulfill({ json: { usage: {}, feedback } });
  });
  await click("Evaluate answer");
  await click("Improve with agent");
  const additional = page.getByLabel(/Additional evidence/);
  await expect(page.getByText("98 characters remaining for additional evidence.")).toBeVisible();
  await additional.fill("B".repeat(200));
  await expect(page.getByText("Remove 102 characters to fit the rewrite.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Propose rewrite" })).toBeDisabled();
  await additional.fill(context);
  await click("Propose rewrite");
  await page.evaluate((key) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) {
        Storage.prototype.setItem = write;
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      write.call(this, name, value);
    };
  }, key);
  await click("Approve and send");
  const apply = page.getByRole("button", { name: "Apply rewrite" });
  await expect(apply).toBeDisabled();
  await click("Retry saving");
  await expect(apply).toBeEnabled();
  await expect(response).toHaveValue(original);
  expect((await state()).sessions[0].changes[0].applied).toBe(false);
  await click("Apply rewrite");
  await expect(response).toHaveValue(original + "\n\n" + context);
  expect(requests).toBe(2);
  expect((await state()).sessions[0].rewritten).toBe(true);
  await response.selectText();
  await response.press("Backspace");
  const [cleared] = (await state()).sessions;
  expect(cleared.answer).toBe("");
  expect(cleared.rewritten).toBeUndefined();
  expect(cleared.changes[0].applied).toBe(true);
  expect(cleared.evaluations).toHaveLength(1);
  await page.keyboard.insertText("Unrelated");
  await response.selectText();
  await response.press("Backspace");
  await response.evaluate(() => document.execCommand("undo"));
  await expect(response).toHaveValue("Unrelated");
  expect((await state()).sessions[0].rewritten).toBeUndefined();
  await response.evaluate(() => document.execCommand("undo"));
  await expect(response).toHaveValue("");
  await response.evaluate(() => document.execCommand("undo"));
  await expect(response).toHaveValue(original + "\n\n" + context);
  expect((await state()).sessions[0].rewritten).toBe(true);
  await response.press("ArrowRight");
  await page.keyboard.insertText(" I checked again.");
  await expect(response).toHaveValue(original + "\n\n" + context + " I checked again.");
  expect((await state()).sessions[0].rewritten).toBe(true);
  await response.selectText();
  await page.keyboard.insertText("I wrote a different response.");
  expect((await state()).sessions[0].rewritten).toBeUndefined();
  await response.evaluate(() => document.execCommand("undo"));
  expect((await state()).sessions[0].rewritten).toBe(true);
  await response.evaluate(() => document.execCommand("undo"));
  await expect(response).toHaveValue(original + "\n\n" + context);
  await response.evaluate(() => document.execCommand("redo"));
  expect((await state()).sessions[0].rewritten).toBe(true);
  await response.evaluate(() => document.execCommand("redo"));
  await expect(response).toHaveValue("I wrote a different response.");
  await click("Submit answer");
  const saved = await state();
  expect(saved.sessions[0].receipts).toHaveLength(2);
  expect(saved.practice[0].assistance).toBe("Unassessed");
});

test("BP: only the latest successful test for a connected model qualifies", () => {
  const receipt = {
    id: crypto.randomUUID(),
    date: new Date().toISOString(),
    provider: "codex" as const,
    engine: "gpt-6.2-sol",
    outcome: "Completed" as const,
    usage: {},
  };
  const other = { ...receipt, id: crypto.randomUUID(), engine: "gpt-6.2-astra" };
  expect(testedModels({
    connections: ["codex"],
    tests: [
      { ...receipt, id: crypto.randomUUID(), outcome: "Failed" },
      receipt,
      other,
      { ...receipt, engine: "unavailable" },
      { ...receipt, provider: "claude", engine: "claude-sonnet-5-6" },
    ],
  })).toEqual([other]);
  const claude = {
    ...receipt,
    id: crypto.randomUUID(),
    provider: "claude" as const,
    engine: "claude-sonnet-5-6",
  };
  const connected: Pick<Plan, "connections" | "profiles" | "tests" | "defaultProfile"> = {
    connections: ["codex", "claude"],
    profiles: [
      { id: "codex", name: "Codex", provider: "codex", engine: receipt.engine },
      { id: "claude", name: "Claude", provider: "claude", engine: claude.engine },
    ],
    defaultProfile: "codex",
    tests: [claude, receipt],
  };
  expect(testedModels(connected)).toEqual([claude, receipt]);
  expect(defaultModel(connected)?.id).toBe(receipt.id);
  expect(testedModels({
    ...connected,
    tests: [
      { ...receipt, id: crypto.randomUUID(), outcome: "Failed" },
      claude,
      receipt,
      other,
    ],
  })).toEqual([claude, other]);
});

test("PH: a changed interview cannot accept a stale draft's first edit", async ({ page }) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  const other = await page.context().newPage();
  await other.goto(url);
  await other.evaluate((key) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].roles[0].stages[0].interviews[0].type = "Coding";
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await expect(page.getByLabel("Your response")).not.toBeEditable();
  await expect(page.getByRole("button", { name: "Submit answer" })).toBeDisabled();
  await click("Back to questions");
  await expect(page.getByLabel("Filter by type")).toHaveValue("Coding");
  await expect(page.getByText("Merge lists")).toBeVisible();
  expect((await state()).sessions).toBeUndefined();
  expect((await state()).practice).toBeUndefined();
});

test("BP: failed reassessment and rewrite retain usage and completed feedback", async ({
  page,
}) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByText("Start from a private story").click();
  await page.getByLabel("Paste a Work Experience story").fill(answer);
  await click("Use this story");
  await page.getByLabel("Your response").clear();
  expect((await state()).sessions).toHaveLength(0);
  await page.getByLabel("Your response").fill(answer);
  let requests = 0;
  const assessmentUsage = { input: 38, output: 12, cacheRead: 8, cost: 0.003 };
  const rewriteUsage = { input: 52, output: 19, cacheWrite: 6, cost: 0.005 };
  await page.route("**/local-assessment", (route) => {
    if (++requests > 1)
      return route.fulfill({
        status: 502,
        json: {
          usage: route.request().postDataJSON().coach.kind === "rewrite"
            ? rewriteUsage
            : assessmentUsage,
        },
      });
    return route.fulfill({
      json: {
        usage: {},
        feedback: {
          relationship: "inconclusive",
          verdict: "Insufficient evidence",
          evidence: answer,
          reason: "Scope unclear.",
          followUp: "What was the impact?",
        },
      },
    });
  });
  await click("Evaluate answer");
  await expect(page.getByText("Improve with agent")).toBeVisible();
  await click("Evaluate answer");
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await expect(page.getByText(/Draft saved locally · Evaluated/)).toBeVisible();
  await click("Improve with agent");
  await page.getByLabel(/Additional evidence/).fill(context);
  await click("Propose rewrite");
  await click("Approve and send");
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await expect(page.getByText("Apply rewrite")).toHaveCount(0);
  await click("Keep my response");
  await click("Submit answer");
  const saved = await state();
  expect(saved.practice[0].assistance).toBe("Evaluated");
  await page.getByText("Practice history (1)").click();
  await expect(page.getByText(/Leadership.* · Evaluated/)).toBeVisible();
  const [record] = saved.sessions;
  expect(record.evaluations).toHaveLength(1);
  const [completed] = record.evaluations;
  expect(completed.findings[0].receipt.outcome).toBe("Completed");
  expect(record.receipts[0]).toMatchObject({
    outcome: "Failed",
    usage: assessmentUsage,
  });
  expect(record.receipts[1]).toMatchObject({
    outcome: "Failed",
    usage: rewriteUsage,
  });
  expect(session.safeParse(record).success).toBe(true);
  delete completed.findings[0].feedback.relationship;
  expect(session.safeParse(record).success).toBe(false);
});

test("Today distinguishes matching design drafts by saved constraints without revealing notes", async ({ page }) => {
  const sessions = ["FIFO delivery", "Priority delivery"].map(detail => ({
    id: crypto.randomUUID(), label: "Standalone",
    question: { ...question, id: crypto.randomUUID(), type: "System design", text: "Design a queue", detail },
    answer: "Private notes for " + detail, revision: 1, evaluations: [], changes: [],
  }));
  await page.goto("/");
  const showDrafts = async () => {
    await page.evaluate(({ key, sessions }) => localStorage.setItem(key, JSON.stringify({
      companies: [], selected: null, attempts: [], sessions,
    })), { key, sessions });
    await page.goto("/");
  };
  await showDrafts();
  const drafts = page.getByRole("region", { name: "Pick up where you left off" });
  await expect(drafts.locator("small")).toHaveText([/Priority delivery$/, /FIFO delivery$/]);
  await expect(drafts).not.toContainText("Private notes");
  await drafts.getByRole("article").filter({ hasText: "FIFO delivery" }).getByRole("link").click();
  await expect(page.getByLabel("Design notes")).toHaveValue("Private notes for FIFO delivery");

  sessions[1].question.detail = "FIFO delivery";
  await showDrafts();
  await expect(drafts.locator("small")).toHaveText([/Draft 1$/, /Draft 2$/]);
  await expect(drafts).not.toContainText("Private notes");
  await expect(drafts.getByRole("link").first()).toHaveAttribute("href", "/practice?draft=" + sessions[1].id);
});

test("QB: changing type keeps distinct drafts for the same question", async ({
  page,
}) => {
  const { click, state } = await seed(page);
  const card = page.locator("article").filter({ hasText: question.text });
  const type = page.getByLabel("Filter by type");
  await card.getByText("Practice question").click();
  await page.getByLabel("Your response").fill(answer);
  await click("Back to questions");
  await card.getByText("Edit question").click();
  await page.getByLabel("Question type").selectOption("System design");
  await click("Save question");
  await expect(card.getByText("Resume practice")).toHaveCount(0);
  const original = page.getByRole("button", { name: /Resume Describe.*Behavioral/ });
  await expect(original).toHaveCount(1);
  await type.selectOption("System design");
  await expect(original).toHaveCount(0);
  await card.getByText("Practice question").click();
  await page.getByLabel("Design notes").fill("Partition by region.");
  await click("Back to questions");
  await type.selectOption("Behavioral");
  await original.click();
  await expect(page.getByLabel("Your response")).toHaveValue(answer);
  await page.getByLabel("Your response").fill("Updated answer.");
  await click("Back to questions");
  await type.selectOption("System design");
  await card.getByText("Resume practice").click();
  await expect(page.getByLabel("Design notes")).toHaveValue("Partition by region.");
  expect((await state()).sessions).toHaveLength(2);
  await page.goto("/");
  const drafts = page.getByRole("region", { name: "Pick up where you left off" });
  await expect(drafts.locator("strong")).toHaveText([question.text, question.text]);
  await expect(drafts.locator("small")).toHaveText([
    /Standalone · System design$/, /Standalone · Behavioral$/,
  ]);
  await drafts.getByRole("link", { name: "Resume draft" }).last().click();
  await expect(page.getByLabel("Your response")).toHaveValue("Updated answer.");
});

test("PH: reordered interviews use their position at finish", async ({ page }) => {
  const { click, state, url, stages } = await seed(page);
  const browse = page.getByText("Browse questions");
  const reorder = async () => {
    await page.goto(url);
    await click("Edit process");
    await click("Move round 1 in stage 1");
    await click("Move down");
    await click("Save process");
  };
  await page.goto(url);
  await browse.first().click();
  await click("Practice question");
  await page.getByLabel("Your response").fill(answer);
  await reorder();
  const label = "Leadership · Stage 1 · Onsite · Interview 2";
  await page.goto("/");
  const drafts = page.getByRole("region", { name: "Pick up where you left off" });
  await expect(drafts).toContainText(label);
  await drafts.getByRole("link", { name: "Resume draft" }).click();
  await expect(page.getByLabel("Your response")).toHaveValue(answer);
  await page.goto(url);
  await browse.last().click();
  await click("Resume practice");
  await expect(page.locator(".practice-session")).toContainText(label);
  await click("Submit answer");
  const saved = await state();
  expect(saved.sessions[0].label).toBe(label);
  expect(saved.practice[0]).toMatchObject({
    round: stages[0].interviews[0].id,
    name: label,
  });
  await reorder();
  const activity = page.getByRole("heading", { name: "Role activity" }).locator("..");
  await expect(activity).toContainText(label);
  await expect(activity).not.toContainText("Interview 1");
  await browse.first().click();
  await page.getByText("Practice history (1)").click();
  await expect(page.getByText(/Interview 2 · Unassessed/)).toBeVisible();
});

test("QB: cleared notes release the draft for an updated prompt", async ({ page }) => {
  const { click, state } = await seed(page);
  const card = page.locator("article").filter({ hasText: "Design a queue" });
  await card.getByText("Practice question").click();
  const notes = page.getByLabel("Design notes");
  const formatted = "  Bound queue depth.\n";
  await notes.fill(formatted);
  expect((await state()).sessions[0].answer).toBe(formatted);
  await notes.fill("  \n\t");
  await click("Back to questions");
  await card.getByText("Edit question").click();
  await page.getByLabel("Design prompt").fill("Design a scheduler");
  await click("Save question");
  const updated = page.locator("article").filter({ hasText: "Design a scheduler" });
  await updated.getByText("Practice question").click();
  await expect(page.getByRole("heading", { name: "Design a scheduler" })).toBeVisible();
  await expect(notes).toHaveValue("");
  expect((await state()).sessions).toHaveLength(0);
});

test("RB: an empty example preserves a legacy signal until it changes", async ({
  page,
}) => {
  const { click, state, url } = await seed(page);
  await page.evaluate((key) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].signals = [{
      id: crypto.randomUUID(),
      name: "Ownership",
      source: "Briefing",
      notes: "First line\r\nSecond line",
    }];
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.goto(url + "&view=Runbook");
  await click("Edit signal");
  await page.getByLabel("Source", { exact: true }).fill(" Briefing ");
  await click("Save signal");
  await expect(page.getByRole("heading", { name: "Runbook · v1" })).toBeVisible();
  expect((await state()).signals[0].example).toBeUndefined();
  await click("Edit signal");
  await page.getByLabel("Example in action").fill("Follow up after launch");
  await click("Save signal");
  expect((await state()).runbookVersion).toBe(2);
});

test("PH: Overview recommends the saved question in the second round", async ({
  page,
}) => {
  const { click, url, stages } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").last().click();
  await click("Practice question");
  await page.getByLabel("Your response").fill(answer);
  await page.goto(url);
  const next = page.locator(".process .next-up");
  await expect(next.locator("h2")).toContainText("Interview 2");
  await expect(next).toContainText("Resume your saved draft.");
  await expect(next).toContainText("Draft · Describe a difficult decision.");
  await next.getByRole("link", { name: "Resume question practice" }).click();
  expect(new URL(page.url()).searchParams.get("round")).toBe(stages[0].interviews[1].id);
  await click("Resume practice");
  await expect(page.getByLabel("Your response")).toHaveValue(answer);
  await click("Submit answer");
  await page.goto(url);
  await expect(next.locator("h2")).toContainText("Interview 1");
  await expect(next.getByRole("button", { name: "Start practice" })).toBeVisible();
});

test("BP: rewrite receipts distinguish identically named findings", async ({ page }) => {
  const { click, url, state } = await seed(page);
  await page.evaluate((key) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].signals = ["First", "Second"].map((notes) => ({
      id: crypto.randomUUID(),
      name: "Personal ownership",
      notes,
      source: "",
    }));
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.route("**/local-assessment", (route) => {
    const feedback = route.request().postDataJSON().coach.kind === "rewrite"
      ? { order: [0, 1] }
      : {
          relationship: "inconclusive",
          verdict: "Insufficient evidence",
          evidence: answer,
          reason: "Scope unclear.",
          followUp: "What did you own?",
        };
    return route.fulfill({ json: { usage: {}, feedback } });
  });
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByLabel("Your response").fill(answer);
  await click("Evaluate answer");
  const improve = page.getByRole("button", { name: "Improve with agent" });
  await expect(improve).toHaveCount(3);
  await improve.last().click();
  await page.getByLabel(/Additional evidence/).fill(context);
  await click("Propose rewrite");
  await click("Approve and send");
  await expect(page.getByText("Proposed rewrite")).toBeVisible();
  await click("Keep my response");
  await click("Submit answer");
  const [submitted] = (await state()).sessions;
  expect(JSON.stringify(submitted)).not.toContain(context);
  expect(submitted.receipts[0].rewrite).toBe(
    "Company signal · 3 · Personal ownership",
  );
  await page.getByText("Practice history (1)").click();
  await page.getByText("Earlier request receipts").click();
  await expect(page.getByText("Rewrite · Company signal · 3 · Personal ownership · Completed")).toBeVisible();
});

for (const kind of ["criterion", "rewrite"]) {
  test(`BP: leave a conflicting ${kind} result without overwriting the saved draft`, async ({ page }) => {
    const { click, state, url } = await seed(page);
    await page.goto(url);
    await page.getByText("Browse questions").first().click();
    await click("Practice question");
    const response = page.getByLabel("Your response");
    await response.fill(answer);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/local-assessment", async (route) => {
      const coach = route.request().postDataJSON().coach;
      if (coach.kind === kind) await pending;
      const feedback = coach.kind === "rewrite"
        ? { order: [0, 1] }
        : {
            relationship: "inconclusive",
            verdict: "Insufficient evidence",
            evidence: answer,
            reason: "Scope unclear.",
            followUp: "What did you own?",
          };
      await route.fulfill({ json: { usage: {}, feedback } });
    });
    if (kind === "rewrite") {
      await click("Evaluate answer");
      await click("Improve with agent");
      await page.getByLabel(/Additional evidence/).fill(context);
      await click("Propose rewrite");
    }
    const other = await page.context().newPage();
    await other.goto(page.url());
    await expect(other.getByLabel("Your response")).toHaveValue(answer);
    await click(kind === "rewrite" ? "Approve and send" : "Evaluate answer");
    await expect(page.getByText("Cancel request")).toBeVisible();
    await other.getByLabel("Your response").fill("Newer saved answer.");
    await expect(page.getByText(/This draft changed elsewhere/)).toBeVisible();
    release();
    await expect(page.getByText(/Unsaved ·/)).toBeVisible();
    await expect(response).toHaveValue(answer);
    await expect(response).toBeEnabled();
    await expect(response).not.toBeEditable();
    await expect(page.getByText("Retry saving")).toHaveCount(0);
    await click("Discard local copy and return to questions");
    await click("Resume practice");
    await expect(response).toHaveValue("Newer saved answer.");
    const [saved] = (await state()).sessions;
    expect(saved.changes).toHaveLength(0);
    expect(saved.evaluations).toHaveLength(kind === "rewrite" ? 1 : 0);
  });
}

test("RB: streaming feedback never appears under revised company checks", async ({ page }) => {
  const { click, url } = await seed(page);
  await page.evaluate((key) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].signals = ["First", "Second"].map((name) => ({
      id: crypto.randomUUID(),
      name,
      notes: "Original expectation",
      source: "",
    }));
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByLabel("Your response").fill(answer);
  const other = await page.context().newPage();
  await other.goto(url + "&view=Runbook");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/local-assessment", async (route) => {
    const { expectation } = route.request().postDataJSON().coach;
    if (expectation.includes("Company signal: Second")) await pending;
    await route.fulfill({ json: {
      usage: {},
      feedback: {
        relationship: "inconclusive",
        verdict: "Insufficient evidence",
        evidence: answer,
        reason: expectation.includes("Company signal: First") ? "First assessment" : "Other assessment",
        followUp: "What did you own?",
      },
    } });
  });
  await click("Evaluate answer");
  await expect(page.getByText("Evaluating 3 of 3")).toBeVisible();
  await expect(page.getByText("First assessment")).toBeVisible();
  await other.getByRole("button", { name: "Edit signal" }).first().click();
  await other.getByLabel("Private notes").fill("Revised expectation");
  await other.getByRole("button", { name: "Save signal" }).click();
  await expect(page.getByText(/Revised expectation/).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("First assessment")).toHaveCount(0);
  await expect(page.locator(".running")).toHaveCount(0);
  await expect(page.getByText("Cancel request")).toBeVisible();
  release();
  await click("Retry saving");
  await expect(page.getByText(/Draft saved locally · Unassessed/)).toBeVisible();
  await page.getByText(/Evaluation · Response/).click();
  await expect(page.getByText("First assessment")).toBeVisible();
});

test("BP: persistent quota failure allows discarding only the unsaved evaluation", async ({
  page,
}) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  const response = page.getByLabel("Your response");
  await response.fill(answer);
  const saved = await state();
  await page.route("**/local-assessment", (route) =>
    route.fulfill({
      json: {
        usage: {},
        feedback: {
          relationship: "inconclusive",
          verdict: "Insufficient evidence",
          evidence: answer,
          reason: "Scope unclear.",
          followUp: "What did you own?",
        },
      },
    }),
  );
  await page.evaluate((key) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key)
        throw new DOMException("Storage full", "QuotaExceededError");
      write.call(this, name, value);
    };
  }, key);
  await click("Evaluate answer");
  await expect(page.getByText(/Unsaved · Evaluated/)).toBeVisible();
  await click("Retry saving");
  await expect(page.getByText("Retry saving")).toBeVisible();
  await click("Discard local copy and return to questions");
  await click("Resume practice");
  await expect(response).toHaveValue(answer);
  await expect(page.getByText(/Draft saved locally · Unassessed/)).toBeVisible();
  expect(await state()).toEqual(saved);
});

for (const change of ["runbook change", "response edit"]) {
  test(`BP: stale follow-up evidence stays copyable after a ${change}`, async ({
    page,
  }) => {
    const { click, url, state } = await seed(page);
    await page.goto(url);
    await page.getByText("Browse questions").first().click();
    await click("Practice question");
    const response = page.getByLabel("Your response");
    const longAnswer = (answer + " ").padEnd(7998, "a");
    await response.fill(change === "response edit" ? longAnswer : answer);
    const requests: unknown[] = [];
    await page.route("**/local-assessment", (route) => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          usage: {},
          feedback: {
            relationship: "inconclusive",
            verdict: "Insufficient evidence",
            evidence: answer,
            reason: "Scope unclear.",
            followUp: "What did you own?",
          },
        },
      });
    });
    await click("Evaluate answer");
    await click("Improve with agent");
    const evidence = page.getByLabel(/Additional evidence/);
    const privateText = "I checked the report.\n  Only the first page.";
    await evidence.fill(privateText);
    if (change === "response edit") {
      await expect(page.getByText(/Shorten your response/)).toBeVisible();
      await response.press("Backspace");
      await expect(response).toHaveValue(longAnswer.slice(0, -1));
      await expect(evidence).not.toBeEditable();
      await expect(evidence).toHaveValue(privateText);
      await response.fill(answer);
    } else {
      await click("Propose rewrite");
      await expect(page.getByText("Approve and send")).toBeVisible();
      const other = await page.context().newPage();
      await other.goto(url + "&view=Runbook");
      await other.getByRole("button", { name: "Add signal" }).click();
      await other.getByLabel("Culture or evaluation signal").fill("Ownership");
      await other.getByLabel("Private notes").fill("Verify impact.");
      await other.getByRole("button", { name: "Save signal" }).click();
    }
    await expect(page.getByText(/Copy this text before leaving/)).toBeVisible();
    await expect(evidence).toHaveValue(privateText);
    await expect(evidence).toBeEnabled();
    await expect(evidence).not.toBeEditable();
    await expect(page.getByText("Approve and send")).toHaveCount(0);
    await expect(page.getByText("Propose rewrite")).toHaveCount(0);
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(await state())).not.toContain("Only the first page.");
    await click("Return to evaluation");
    await click("Evaluate answer");
    const improve = page.getByRole("button", { name: "Improve with agent" });
    await expect(improve).toHaveCount(change === "response edit" ? 1 : 2);
    await expect(evidence).toHaveCount(0);
    expect(JSON.stringify(requests)).not.toContain("Only the first page.");
    await improve.last().click();
    await expect(evidence).toHaveValue("");
    await expect(evidence).toBeEditable();
  });
}

test("guided answers keep independent targets and score only the submitted revision", async ({ page }, info) => {
  const { click, state } = await seed(page);
  const calls: string[] = [];
  await page.route("**/local-assessment", route => {
    const { coach } = route.request().postDataJSON();
    calls.push(coach.answer);
    if (calls.length === 2) return route.fulfill({ status: 502, json: { usage: { input: 42 } } });
    return route.fulfill({ json: { usage: {}, feedback: {
      evidence: "I isolated retries by tenant.", relationship: "demonstrates",
      verdict: "Meets bar", reason: "You separated noisy tenants.",
      followUp: "How did you validate the change?",
    } } });
  });
  await click(question.text);
  const target = page.getByLabel("Target level");
  await expect(target).toHaveValue("Senior");
  await page.getByLabel("Situation").fill("Two teams shared a delivery queue.");
  await page.getByLabel("Behavior", { exact: true }).fill("I isolated retries by tenant.");
  const impact = page.getByRole("textbox", { name: "Impact", exact: true });
  await impact.fill("We shipped on time.");
  await page.screenshot({ path: info.outputPath("guided.png") });
  expect(calls).toEqual([]);
  await click("Evaluate answer");
  await expect(page.getByText("Overall · 3.0 / 3").first()).toBeVisible();
  await target.selectOption("Staff");
  await impact.fill("Two teams adopted the new queue.");
  await target.selectOption("Senior");
  await expect(impact).toHaveValue("We shipped on time.");
  await impact.fill("Escalations fell by 20%.");
  await click("Submit answer");
  const snapshot = (await state()).sessions.find((s: { finished?: string }) => s.finished);
  expect(snapshot.evaluations).toEqual([]);
  expect(snapshot.answer).toContain("Escalations fell by 20%.");
  await click(question.text);
  await expect(target).toHaveValue("Staff");
  const resumed = new URL(page.url());
  await expect(impact).toHaveValue("Two teams adopted the new queue.");
  await click("History (1)");
  await click("View answer");
  await click("Score this submission");
  await click("Approve and send");
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await click("Score this submission");
  await click("Approve and send");
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  expect(calls.slice(1)).toEqual([snapshot.answer, snapshot.answer]);
  const saved = (await state()).sessions.find((s: { finished?: string }) => s.finished);
  expect(saved.evaluations).toMatchObject([
    { complete: true, answer: snapshot.answer, revision: snapshot.revision },
  ]);
  expect(saved.receipts).toMatchObject([...snapshot.receipts, { outcome: "Failed", usage: { input: 42 } }]);
  await click("Restart from this version");
  await expect(target).toHaveValue("Senior");
  await expect(impact).toHaveValue("Escalations fell by 20%.");
  await expect.poll(() => new URL(page.url()).searchParams.get("resume")).not.toBe(resumed.searchParams.get("resume"));
  await page.reload();
  await expect(target).toHaveValue("Senior");
  await impact.fill("A different outcome.");
  await click("History (1)");
  await click("View answer");
  page.once("dialog", dialog => dialog.dismiss());
  await click("Restart from this version");
  await click("Draft");
  await expect(impact).toHaveValue("A different outcome.");
  await click("History (1)");
  await click("View answer");
  page.once("dialog", dialog => dialog.accept());
  await click("Restart from this version");
  await expect(impact).toHaveValue("Escalations fell by 20%.");
  await expect(page.getByText(/Overall ·/)).toHaveCount(0);
  expect((await state()).sessions).toHaveLength(3);
  await target.selectOption("Staff");
  await expect(page).toHaveURL(resumed.href);
  await page.reload();
  await expect(impact).toHaveValue("Two teams adopted the new queue.");
  await page.goBack();
  await expect(page.getByLabel("Filter by role")).toBeVisible();
});

test("runbook weights only affect the configured question and level", async () => {
  const { overall } = await import("../answer");
  const rows = [{ name: "Collaboration", score: 3 }, { name: "Judgment", score: 1 }];
  const weighted = { ...question, criteria: ["Collaboration", "Judgment"], weights: { Staff: { Collaboration: 3 } } };
  expect(overall(rows, { ...question, criteria: weighted.criteria }, "Staff")).toBe("2.0");
  expect(overall(rows, weighted, "Staff")).toBe("2.5");
  expect(overall(rows, weighted, "Junior")).toBe("2.0");
  const mapped: Prompt = { ...question, categoryIds: ["judgment", "collaboration"],
    weights: { Senior: { "Judgment & trade-offs": 3 } } };
  const checks = anchors(mapped, undefined, "Senior");
  expect(checks.map(c => c.name)).toEqual(["Judgment & trade-offs", "Collaboration"]);
  expect(overall(checks.map((c, i) => ({ name: c.name, score: i ? 3 : 1 })), mapped, "Senior")).toBe("1.5");
});

test("replacing a story while other guided fields are populated removes its attribution", async ({ page }) => {
  const { click, state } = await seed(page);
  await click(question.text);
  await page.getByText("Start from a private story").click();
  await page.getByLabel("Paste a Work Experience story").fill("Private example.");
  await click("Use this story");
  await page.getByLabel("Behavior", { exact: true }).fill("I measured retry rates.");
  const field = page.getByLabel("Situation");
  await field.selectText();
  await page.keyboard.insertText("A delivery service was failing.");
  await click("Submit answer");
  const [saved] = (await state()).sessions;
  expect(JSON.stringify(saved)).not.toContain("Private example.");
  expect(saved.answer).toContain("I measured retry rates.");
  await page.getByText("Practice history (1)").click();
  await click("Restart from this version");
  await click("Resume practice");
  await expect(field).toHaveValue("A delivery service was failing.");
});

for (const evaluated of [false, true]) test("clearing a resumed answer then switching to a new level keeps the URL usable · " +
  (evaluated ? "evaluated" : "unassessed"), async ({ page }) => {
  const { click } = await seed(page);
  await click(question.text);
  const field = page.getByLabel("Situation");
  await field.fill("Senior draft.");
  if (evaluated) {
    await page.route("**/local-assessment", route => route.fulfill({ json: { usage: {}, feedback: {
      evidence: "Senior draft.", relationship: "inconclusive", verdict: "Insufficient evidence",
      reason: "Missing action.", followUp: "What did you do?",
    } } }));
    await click("Evaluate answer");
    await expect(page.getByText("Improve with agent")).toBeVisible();
  }
  await click("Back to questions");
  await click(question.text);
  await field.fill("");
  await page.getByLabel("Target level").selectOption("Staff");
  await expect(page.getByLabel("Target level")).toHaveValue("Staff");
  await field.fill("Staff draft.");
  await page.reload();
  await expect(field).toHaveValue("Staff draft.");
  await expect(page.getByLabel("Target level")).toHaveValue("Staff");
});

test("legacy drafts keep their inferred level and request history when switching targets", async ({ page }) => {
  const { click, state } = await seed(page);
  await click(question.text);
  await page.getByLabel("Situation").fill("I stopped a rollout.");
  await page.route("**/local-assessment", route => route.fulfill({ json: { usage: {}, feedback: {
    evidence: "I stopped a rollout.", relationship: "inconclusive", verdict: "Insufficient evidence",
    reason: "Missing context.", followUp: "What was at stake?",
  } } }));
  await click("Evaluate answer");
  await expect(page.getByText("Improve with agent")).toBeVisible();
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const company = plan.companies[0];
    const draft = company.sessions[0];
    delete draft.practiceLevel;
    delete draft.practiceRole;
    delete draft.evaluations[0].practiceLevel;
    for (const role of company.roles) role.level = "";
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  const target = page.getByLabel("Target level");
  await target.selectOption("Senior");
  expect((await state()).sessions[0].evaluations).toHaveLength(1);
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const company = plan.companies[0];
    delete company.sessions[0].practiceLevel;
    company.roles[0].level = "Senior";
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  await target.selectOption("Staff");
  const drafts = (await state()).sessions;
  expect(drafts.find((d: { practiceLevel: string }) => d.practiceLevel === "Senior").evaluations).toHaveLength(1);
  expect(drafts).toContainEqual(expect.objectContaining({ practiceLevel: "Staff" }));
});

for (const fromList of [true, false]) test("unassigned draft survives restart from " +
  (fromList ? "list" : "workspace"), async ({ page }) => {
  const { click } = await seed(page);
  await click(question.text);
  const field = page.getByLabel("Situation");
  await field.fill("Senior submission");
  await click("Submit answer");
  await expect(field).not.toBeVisible();
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    for (const role of plan.companies[0].roles) role.level = "";
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  await click(question.text);
  await field.fill("Unassigned answer");
  if (fromList) {
    await click("Back to questions");
    await page.getByText("Practice history (1)").click();
  } else {
    await click("History (1)");
    await click("View answer");
  }
  await click("Restart from this version");
  if (fromList) await click(question.text);
  await expect(field).toHaveValue("Senior submission");
  await page.getByLabel("Target level").selectOption("");
  await expect(field).toHaveValue("Unassigned answer");
  await page.getByLabel("Target level").selectOption("Senior");
  await expect(field).toHaveValue("Senior submission");
});

for (const prepend of [true, false]) test("guided rewrite preserves fields when evidence is " +
  (prepend ? "first" : "last"), async ({ page }) => {
  const { click, state } = await seed(page);
  await page.route("**/local-assessment", route => {
    const feedback = route.request().postDataJSON().coach.kind === "rewrite"
      ? { order: prepend ? [1, 0] : [0, 1] }
      : { evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
          reason: "Owned the decision.", followUp: "What did you check?" };
    return route.fulfill({ json: { usage: {}, feedback } });
  });
  await click(question.text);
  await page.getByLabel("Situation").fill("Traffic spiked.");
  await page.getByLabel("Behavior", { exact: true }).fill(answer);
  await page.getByRole("textbox", { name: "Impact", exact: true }).fill("Errors fell.");
  for (const action of ["Evaluate answer", "Improve with agent"]) await click(action);
  await page.getByLabel(/Additional evidence/).fill(context);
  for (const action of ["Propose rewrite", "Approve and send", "Apply rewrite", "Submit answer"]) await click(action);
  const [saved] = (await state()).sessions;
  expect(saved.parts).toEqual(prepend
    ? [context + "\n\nTraffic spiked.", answer, "Errors fell."]
    : ["Traffic spiked.", answer, "Errors fell.\n\n" + context]);
  expect(saved.answer).toBe(saved.parts.join("\n\n"));
});

for (const unassigned of [false, true]) test("unchanged legacy feedback survives submission with " +
  (unassigned ? "a first level choice" : "an inferred level"), async ({ page }) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByLabel("Situation").fill(answer);
  await page.route("**/local-assessment", route => route.fulfill({ json: { usage: {}, feedback: {
    evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
    reason: "Owned the decision.", followUp: "What happened next?",
  } } }));
  await click("Evaluate answer");
  await expect(page.getByText("Improve with agent")).toBeVisible();
  await page.evaluate(({ key, unassigned, expectation }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const draft = plan.companies[0].sessions[0];
    if (unassigned) {
      plan.companies[0].roles[0].level = "";
      draft.evaluations[0].target = "Role: Platform Engineer";
      draft.evaluations[0].findings[0].expectation = expectation;
    }
    delete draft.practiceLevel;
    delete draft.practiceRole;
    delete draft.evaluations[0].practiceLevel;
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, unassigned, expectation: anchors(question)[0].expectation });
  await page.reload();
  const [legacy] = (await state()).sessions[0].evaluations;
  if (unassigned) {
    const level = page.getByLabel("Target level");
    await expect(level).toHaveValue("");
    await expect(page.getByText("Owned the decision.", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Owned the decision.", { exact: true }).first()).toHaveCSS("white-space", "pre-wrap");
    await expect(page.getByText(/Overall ·|Personal ownership · [123] \/ 3/)).toHaveCount(0);
    await level.selectOption("Senior");
  }
  await click("Submit answer");
  const saved = await state();
  expect(saved.sessions[0].evaluations).toEqual([legacy]);
  expect(saved.practice[0].assistance).toBe("Unassessed");
  await click("Practice question");
  await click("History (1)");
  await click("View answer");
  await expect(page.getByText("Score this submission")).toBeEnabled();
  await expect(page.getByText(/Overall ·/)).toHaveCount(0);
  const restored = await restorePractice(page);
  expect(restored.evaluated).toBe(false);
  expect(restored.evaluations).toMatchObject([{ id: legacy.id, revision: restored.revision,
    findings: [{ feedback: { reason: "Owned the decision." } }] }]);
});

for (const name of ["Behavior", "Impact"]) test("rewrite attribution follows edits and undo in " + name, async ({ page }) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  const field = page.getByRole("textbox", { name, exact: true });
  const situation = page.getByLabel("Situation");
  if (name === "Impact") await situation.fill("Traffic spiked.");
  await field.fill(answer);
  await page.route("**/local-assessment", route => {
    const feedback = route.request().postDataJSON().coach.kind === "rewrite"
      ? { order: [0, 1] }
      : { evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
          reason: "Owned the decision.", followUp: "What did you check?" };
    return route.fulfill({ json: { usage: {}, feedback } });
  });
  for (const action of ["Evaluate answer", "Improve with agent"]) await click(action);
  await page.getByLabel(/Additional evidence/).fill(context);
  for (const action of ["Propose rewrite", "Approve and send", "Apply rewrite"]) await click(action);
  const activeDraft = async () => (await state()).sessions.find(
    (d: { practiceLevel: string }) => d.practiceLevel === (name === "Impact" ? "Staff" : "Senior"),
  );
  if (name === "Impact") {
    await page.getByLabel("Target level").selectOption("Staff");
    await situation.fill("");
    expect((await activeDraft()).rewritten).toBe(true);
  }
  await field.selectText();
  await page.keyboard.insertText("Unrelated answer.");
  expect((await activeDraft()).rewritten).toBeUndefined();
  await field.evaluate(() => document.execCommand("undo"));
  await expect(field).toHaveValue(answer + "\n\n" + context);
  expect((await activeDraft()).rewritten).toBe(true);
  await field.evaluate(() => document.execCommand("redo"));
  await click("Submit answer");
  expect((await state()).practice[0].assistance).toBe("Unassessed");
});

for (const prompt of [question.text, "Design a queue"]) test("a stale approval cannot rescore " + prompt, async ({ page }) => {
  const { click } = await seed(page);
  await click(prompt);
  await page.getByLabel(prompt === question.text ? "Situation" : "Design notes").fill(answer);
  await page.getByLabel("Target level").selectOption("Staff");
  await click("Submit answer");
  await click(prompt);
  await click("History (1)");
  await click("View answer");
  await click("Score this submission");
  const approve = page.getByRole("button", { name: "Approve and send" });
  await expect(approve).toBeEnabled();
  const other = await page.context().newPage();
  const pending = Promise.withResolvers<void>();
  let requests = 0;
  await page.context().route("**/local-assessment", async route => {
    requests++;
    await pending.promise;
    const task = route.request().postDataJSON().coach;
    if (task.kind === "design") {
      const feedback = { evidence: answer, judgment: "Supported", strength: "Clear decision.",
        next: "What happened next?", score: 3 };
      return route.fulfill({ contentType: "application/x-ndjson",
        body: JSON.stringify({ type: "complete", data: { feedback, usage: {} } }) + "\n" });
    }
    return route.fulfill({ json: { usage: {}, feedback: { evidence: answer, relationship: "demonstrates",
      verdict: "Meets bar", reason: "Owned the decision.", followUp: "What happened next?" } } });
  });
  await other.goto(page.url());
  for (const name of ["History (1)", "View answer", "Score this submission", "Approve and send"])
    await other.getByRole("button", { name, exact: true }).click();
  const restart = other.getByRole("button", { name: "Restart from this version" });
  try {
    await expect(restart).toBeDisabled();
  } finally {
    pending.resolve();
  }
  await expect(other.getByText("Score this submission")).toHaveCount(0);
  await expect(restart).toBeEnabled();
  if (prompt === question.text) {
    await expect(other.getByText(/No role · Staff · Written response/)).toBeVisible();
    await other.getByText(/^Evaluation · Response/).click();
    await expect(other.getByText(/No role · Staff · Question/)).toBeVisible();
    await expect(other.getByText(/No role · General baseline/)).toHaveCount(0);
  }
  await expect(page.getByText(/submission changed elsewhere/)).toBeVisible();
  await expect(approve).toBeDisabled();
  await expect(page.getByText("Score this submission")).toBeDisabled();
  expect(requests).toBe(prompt === question.text ? 1 : 4);
  await other.close();
});

for (const change of ["first level", "role rename"]) test("partial reassessment supports an applied rewrite after " + change, async ({ page }) => {
  const { click, state, url } = await seed(page);
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].questions[0].criteria.push("Judgment");
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByLabel("Situation").fill(answer);
  let count = 0;
  await page.route("**/local-assessment", route => {
    if (++count === 4) return route.fulfill({ status: 502, json: { usage: {} } });
    const feedback = route.request().postDataJSON().coach.kind === "rewrite"
      ? { order: [0, 1] }
      : { evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
          reason: "Owned the decision.", followUp: "What happened next?" };
    return route.fulfill({ json: { usage: {}, feedback } });
  });
  await click("Evaluate answer");
  await expect(page.getByText("Overall · 3.0 / 3").first()).toBeVisible();
  await page.evaluate(({ key, change }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const company = plan.companies[0];
    if (change === "first level") {
      const draft = company.sessions[0];
      delete draft.practiceLevel;
      delete draft.practiceRole;
      delete draft.evaluations[0].practiceLevel;
      draft.needsLevel = true;
    } else company.roles[0].title = "Reliability Engineer";
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, change });
  await page.reload();
  if (change === "first level") await page.getByLabel("Target level").selectOption("Senior");
  await expect(page.getByText("Feedback is out of date. Evaluate again.")).toBeVisible();
  await click("Evaluate answer");
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await click("Improve with agent");
  await page.getByLabel(/Additional evidence/).fill(context);
  await click("Propose rewrite");
  await click("Approve and send");
  await click("Apply rewrite");
  const [draft] = (await state()).sessions;
  expect(draft.evaluations[1].revision).toBe(draft.evaluations[0].revision);
  const restored = await restorePractice(page);
  expect(restored.answer).toBe(answer + "\n\n" + context);
  expect(restored.changes).toMatchObject([{ evaluation: draft.evaluations[1].id, applied: true }]);
});

for (const [prompt, stale] of [[question.text, false], ["Design a queue", false], [question.text, true]] as const)
test("deferred scoring retries only storage for " + prompt + (stale ? " unless replaced" : ""), async ({ page }) => {
  const { click, state } = await seed(page);
  const design = prompt !== question.text;
  await click(prompt);
  await page.getByLabel(design ? "Design notes" : "Situation").fill(answer);
  await click("Submit answer");
  await click(prompt);
  await click("History (1)");
  await click("View answer");
  let requests = 0;
  await page.route("**/local-assessment", route => {
    if (++requests === 1) return route.fulfill({ status: 502, json: { usage: {} } });
    const usage = { input: 72, output: 19 };
    if (!design) return route.fulfill({ json: { usage, feedback: {
      evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
      reason: "Owned the decision.", followUp: "What happened next?",
    } } });
    const feedback = { evidence: answer, judgment: "Supported", strength: "Clear decision.",
      next: "What happened next?", score: 3 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage } }) + "\n" });
  });
  await click("Score this submission");
  await click("Approve and send");
  await expect(page.getByText(/Request failed/)).toBeVisible();
  const [original] = (await state()).sessions;
  expect(original.evaluated).toBe(false);
  await click("Score this submission");
  await page.evaluate(key => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) {
        Storage.prototype.setItem = write;
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      write.call(this, name, value);
    };
  }, key);
  await click("Approve and send");
  await expect(page.getByText("Retry saving")).toBeVisible();
  await expect(page.getByText("Restart from this version")).toBeDisabled();
  expect((await state()).sessions[0]).toEqual(original);
  if (stale) {
    const other = await page.context().newPage();
    await other.goto("/targets");
    await other.evaluate(key => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].sessions = [];
      localStorage.setItem(key, JSON.stringify(plan));
    }, key);
    await expect(page.getByText(/submission changed elsewhere/)).toBeVisible();
    await expect(page.getByText("Retry saving")).toHaveCount(0);
    expect((await state()).sessions).toEqual([]);
    await other.close();
    return;
  }
  await click("Retry saving");
  await expect(page.getByText("Retry saving")).toHaveCount(0);
  await expect(page.getByText("Restart from this version")).toBeEnabled();
  const [saved] = (await state()).sessions;
  expect(saved.evaluated).toBe(true);
  const cards = design ? saved.design.reports[0].cards : saved.evaluations[0].findings;
  expect(cards).toHaveLength(design ? 4 : 1);
  expect(cards[0].receipt).toMatchObject({ outcome: "Completed", usage: { input: 72, output: 19 } });
  expect(requests).toBe(design ? 5 : 2);
  const restored = await restorePractice(page);
  expect(restored.design?.reports ?? restored.evaluations).toHaveLength(1);
  expect(restored.receipts).toMatchObject([{ outcome: "Failed" }]);
});

async function renamePracticeRole(page: Page, title: string) {
  await page.evaluate(({ key, title }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].roles[0].title = title;
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, title });
  await page.reload();
}

test("renaming a role retires draft scores and preserves the submitted target", async ({ page }) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByLabel("Situation").fill(answer);
  await page.route("**/local-assessment", route => route.fulfill({ json: { usage: {}, feedback: {
    evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
    reason: "Owned the decision.", followUp: "What happened next?",
  } } }));
  await click("Evaluate answer");
  await expect(page.getByText("Improve with agent")).toBeVisible();
  await renamePracticeRole(page, "Reliability Engineer");
  const picker = page.getByLabel("Target level");
  await expect(picker).toHaveAccessibleName("Target level Reliability Engineer");
  await picker.selectOption("Staff");
  await expect(picker).toHaveAccessibleName("Target level Reliability Engineer");
  await picker.selectOption("Senior");
  await expect(picker).toHaveAccessibleName("Target level Reliability Engineer");
  await expect(page.getByText("Improve with agent")).toHaveCount(0);
  await click("Submit answer");
  const saved = (await state()).sessions.find((s: { finished?: string }) => s.finished);
  expect(saved.practiceRole).toBe("Reliability Engineer");
  expect(saved.evaluated).toBe(false);
  expect(saved.evaluations).toEqual([]);
  expect(saved.submittedTarget.label).toBe("Role: Reliability Engineer · Level: Senior");
  await expect(page.getByText("Practice history (1)")).toBeVisible();
  await renamePracticeRole(page, "Systems Engineer");
  await click("Resume practice");
  await click("History (1)");
  await click("View answer");
  const identity = page.getByText(/^Role: Reliability Engineer/);
  await expect(identity).toHaveCount(1);
  await expect(identity).not.toContainText("Platform Engineer");
  await expect(identity).not.toContainText(/Reliability Engineer.*Reliability Engineer/);
  await click("Score this submission");
  await click("Approve and send");
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  await click("Restart from this version");
  await expect(picker).toHaveAccessibleName("Target level Systems Engineer");
  await expect(picker).toHaveValue("Senior");
  const restored = await restorePractice(page, saved.id);
  expect(restored.evaluations[0].target).toBe(saved.submittedTarget.label);
  expect(restored.submittedTarget).toEqual(saved.submittedTarget);
});

test("rewrites survive backup when returning to an earlier role title", async ({ page }) => {
  const { click, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByLabel("Situation").fill(answer);
  await page.route("**/local-assessment", route => {
    const feedback = route.request().postDataJSON().coach.kind === "rewrite"
      ? { order: [0, 1] }
      : { evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
          reason: "Owned the decision.", followUp: "What happened next?" };
    return route.fulfill({ json: { usage: {}, feedback } });
  });
  for (const title of ["Platform Engineer", "Reliability Engineer"]) {
    await renamePracticeRole(page, title);
    await click("Evaluate answer");
    await expect(page.getByText("Improve with agent")).toBeVisible();
  }
  for (const action of ["Keep my response", "Apply rewrite"]) {
    if (action === "Apply rewrite") await renamePracticeRole(page, "Platform Engineer");
    await click("Improve with agent");
    await page.getByLabel(/Additional evidence/).fill(context);
    await click("Propose rewrite");
    await click("Approve and send");
    await expect(page.getByText("Apply rewrite")).toBeVisible();
    await click(action);
  }
  const restored = await restorePractice(page);
  expect(restored.changes.map(c => c.evaluation)).toEqual([restored.evaluations[1].id, restored.evaluations[0].id]);
  expect(restored.changes[1].applied).toBe(true);
  expect(restored.answer).toBe(answer + "\n\n" + context);
});

test("new guided fields stay independent of a legacy copied rewrite", async ({ page }) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  const situation = page.getByLabel("Situation");
  await situation.fill(answer);
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    Object.assign(plan.companies[0].sessions[0], { rewritten: true, copiedRewrite: true });
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  await page.getByLabel("Behavior", { exact: true }).fill("I organized the response.");
  await page.getByRole("textbox", { name: "Impact", exact: true }).fill("We recovered.");
  expect((await state()).sessions[0].rewriteFields).toEqual([0]);
  await situation.fill("");
  await click("Submit answer");
  expect((await state()).practice[0].assistance).toBe("Unassessed");
  expect((await restorePractice(page)).rewritten).toBeUndefined();
});

for (const prompt of [question.text, "Design a queue"]) test("cancel deferred scoring and approve a fresh retry for " + prompt, async ({ page }) => {
  const { click, state } = await seed(page);
  const design = prompt !== question.text;
  if (!design) {
    await page.evaluate(key => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].questions[0].criteria.push("Judgment", "Collaboration");
      localStorage.setItem(key, JSON.stringify(plan));
    }, key);
    await page.reload();
  }
  await click(prompt);
  await page.getByLabel(design ? "Design notes" : "Situation").fill(answer);
  await click("Submit answer");
  await click(prompt);
  await click("History (1)");
  await click("View answer");
  const pending = Promise.withResolvers<void>();
  let requests = 0;
  await page.route("**/local-assessment", async route => {
    if (++requests === 2) await pending.promise;
    const usage = { input: 17, output: 9 };
    if (!design) return route.fulfill({ json: { usage, feedback: {
      evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
      reason: "Owned the decision.", followUp: "What happened next?",
    } } });
    const feedback = { evidence: answer, judgment: "Supported", strength: "Clear decision.",
      next: "What happened next?", score: 3 };
    return route.fulfill({ contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback, usage } }) + "\n" });
  });
  await click("Score this submission");
  await click("Approve and send");
  try {
    await expect.poll(() => requests).toBe(2);
    await click("Cancel request");
    await expect(page.getByText(/Canceled. Sent text cannot be recalled/)).toBeVisible();
  } finally {
    pending.resolve();
  }
  const [saved] = (await state()).sessions;
  expect(saved.evaluated).toBe(false);
  const cards = design ? saved.design.reports[0].cards : saved.evaluations[0].findings;
  expect(cards).toMatchObject([
    { receipt: { outcome: "Completed", usage: { input: 17, output: 9 } } },
    { receipt: { outcome: "Canceled" } },
  ]);
  await click("Score this submission");
  await expect(page.getByText("Review before sharing")).toBeVisible();
  expect(requests).toBe(2);
  await click("Approve and send");
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  expect(requests).toBe(design ? 6 : 5);
  const restored = await restorePractice(page);
  expect(restored.evaluated).toBe(true);
  expect(restored.receipts).toMatchObject([
    { outcome: "Completed", usage: { input: 17, output: 9 } }, { outcome: "Canceled" },
  ]);
});

for (const stale of [false, true]) test("legacy behavioral scoring after role changes · " +
  (stale ? "older answer" : "same answer"), async ({ page }) => {
  const { click, state, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByLabel("Situation").fill(answer);
  let requests = 0;
  await page.route("**/local-assessment", route => {
    if (++requests < 3) return route.fulfill({ status: 502, json: { usage: { input: 12 } } });
    return route.fulfill({ json: { usage: {}, feedback: {
      evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
      reason: "Owned the decision.", followUp: "What happened next?",
    } } });
  });
  await click("Evaluate answer");
  await expect(page.getByText(/Request failed/)).toBeVisible();
  const [evaluation] = (await state()).sessions[0].evaluations;
  delete evaluation.practiceLevel;
  await click("Submit answer");
  await page.evaluate(({ key, evaluation, stale }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const company = plan.companies[0];
    const saved = company.sessions[0];
    delete saved.submittedTarget;
    delete saved.practiceLevel;
    delete saved.practiceRole;
    delete saved.receipts;
    saved.evaluations = [evaluation];
    if (stale) {
      saved.answer = "I changed the delivery plan.";
      saved.revision++;
    }
    Object.assign(company.roles[0], { title: "Reliability Engineer", level: "Staff" });
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, evaluation, stale });
  await page.reload();
  if (stale) {
    await click("Practice question");
    await click("History (1)");
    await click("View answer");
    await expect(page.getByText("Score this submission")).toHaveCount(0);
    await expect(page.getByText(/Restart this version to score/)).toBeVisible();
    return;
  }
  const snapshot = { company: "Harbor Labs", role: "Platform Engineer", label: "Role: Platform Engineer · Level: Senior" };
  for (const retry of [false, true]) {
    await click("Practice question");
    await click("History (1)");
    await click("View answer");
    await expect(page.getByText("Scoring level · Senior")).toBeVisible();
    await click("Score this submission");
    await expect(page.getByText(/Independently own a team outcome/).filter({ visible: true })).toBeVisible();
    expect(requests).toBe(retry ? 2 : 1);
    await click("Approve and send");
    if (retry) break;
    await expect(page.getByText(/Request failed/)).toBeVisible();
    const [saved] = (await state()).sessions;
    expect(saved.submittedTarget).toEqual(snapshot);
    expect(saved.evaluations).toMatchObject([evaluation, { complete: false, target: snapshot.label, practiceLevel: "Senior" }]);
    await page.goto(url);
    await page.getByText("Browse questions").first().click();
    await renamePracticeRole(page, "Systems Engineer");
  }
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  const restored = await restorePractice(page);
  expect(restored.submittedTarget).toEqual(snapshot);
  expect(restored.evaluations).toMatchObject([
    { id: evaluation.id }, { complete: true, target: snapshot.label, practiceLevel: "Senior" },
  ]);
  expect(restored.receipts).toMatchObject([{ outcome: "Failed", usage: { input: 12 } }]);
});

for (const type of ["Behavioral", "System design"]) test("text-only history restarts with no inferred target for " + type, async ({ page }) => {
  const { roles, click, state } = await seed(page);
  await page.evaluate(({ key, type }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const company = plan.companies[0];
    Object.assign(company.roles[0], { level: "", title: "Renamed role" });
    const q = company.questions[0];
    q.type = type;
    if (type === "System design") delete q.criteria;
    company.sessions = [{ id: crypto.randomUUID(), question: q, role: company.roles[0].id,
      label: "Standalone", answer: "Original submission", revision: 1,
      finished: "2026-01-01", changes: [], evaluations: [] }];
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, type });
  await page.reload();
  await page.getByLabel("Filter by role").selectOption(roles[0].id);
  await click(question.text);
  await click("History (1)");
  await click("View answer");
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  await click("Restart from this version");
  await expect(page.getByLabel("Target level")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Submit answer" })).toBeDisabled();
  await page.getByLabel("Target level").selectOption("Senior");
  await expect(page.getByRole("button", { name: "Submit answer" })).toBeEnabled();
  expect((await state()).sessions.find((s: {finished?: string}) => s.finished).submittedTarget).toBeUndefined();
});

test("legacy history retains the completed target after a failed retry", async ({ page }) => {
  const { click, url } = await seed(page);
  await page.goto(url);
  await page.getByText("Browse questions").first().click();
  await click("Practice question");
  await page.getByLabel("Situation").fill(answer);
  await page.route("**/local-assessment", route => route.fulfill({ json: { usage: {}, feedback: {
    evidence: answer, relationship: "demonstrates", verdict: "Meets bar",
    reason: "Owned the decision.", followUp: "What happened next?",
  } } }));
  await click("Evaluate answer");
  await expect(page.getByText("Improve with agent")).toBeVisible();
  await click("Submit answer");
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const saved = plan.companies[0].sessions[0];
    delete saved.submittedTarget;
    delete saved.practiceLevel;
    delete saved.practiceRole;
    const [completed] = saved.evaluations;
    delete completed.practiceLevel;
    const retry = structuredClone(completed);
    Object.assign(retry, { id: crypto.randomUUID(), target: "Role: Platform Engineer · Level: Staff", complete: false });
    delete retry.findings[0].feedback;
    Object.assign(retry.findings[0].receipt, { id: crypto.randomUUID(), outcome: "Failed" });
    saved.evaluations.push(retry);
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  await click("Practice question");
  await click("History (1)");
  await expect(page.getByText("Version 1 · Senior")).toBeVisible();
  await click("View answer");
  await click("Restart from this version");
  await expect(page.getByLabel("Target level")).toHaveValue("Senior");
});

test("restart identifies the saved level and version across both entry points", async ({ page }) => {
  const { click, state } = await seed(page);
  await click(question.text);
  await page.getByLabel("Situation").fill(answer);
  await click("Submit answer");
  await page.getByText("Practice history (1)").click();
  await page.evaluate(key => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].questions[0].version = 2;
    localStorage.setItem(key, JSON.stringify(plan));
  }, key);
  await page.reload();
  await click(question.text);
  await page.getByLabel("Situation").fill("Keep this Senior draft.");
  await page.getByLabel("Target level").selectOption("Staff");
  await page.getByLabel("Situation").fill("Keep this Staff draft.");
  const before = (await state()).sessions;
  await click("History (1)");
  await click("View answer");
  for (const list of [false, true]) {
    if (list) {
      await click("Back to questions");
      await page.getByText("Practice history (1)").click();
    }
    const dialog = page.waitForEvent("dialog");
    const restart = click("Restart from this version");
    const confirmation = await dialog;
    await confirmation.dismiss();
    await restart;
    expect(confirmation.message()).toMatch(/Senior draft.*question v2.*question v1/i);
    expect((await state()).sessions).toEqual(before);
  }
  page.once("dialog", dialog => dialog.accept());
  await click("Restart from this version");
  await click("Resume practice");
  await expect(page.getByLabel("Situation")).toHaveValue(answer);
  await expect(page.getByLabel("Target level")).toHaveValue("Senior");
  const after = (await state()).sessions;
  expect(after.map((s: { id: string }) => s.id)).toEqual(before.map((s: { id: string }) => s.id));
  await page.getByLabel("Target level").selectOption("Staff");
  await expect(page.getByLabel("Situation")).toHaveValue("Keep this Staff draft.");
});

for (const design of [false, true]) test("score directly from " + (design ? "past questions" : "changed format history"), async ({ page }) => {
  const { click, state } = await seed(page);
  const prompt = design ? "Design a queue" : question.text;
  await click(prompt);
  await page.getByLabel(design ? "Design notes" : "Situation").fill(answer);
  await click("Submit answer");
  await page.getByText("Practice history (1)").click();
  const [original] = (await state()).sessions;
  await page.evaluate(({ key, design }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const questions = plan.companies[0].questions;
    if (design) questions.splice(2, 1);
    else Object.assign(questions[0], { type: "Coding", text: "Sort a list", version: 2, criteria: undefined });
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, design });
  const filter = design ? "System design" : "Coding";
  await page.goto(page.url() + "&type=" + encodeURIComponent(filter));
  const url = page.url();
  await page.getByText(design ? "Past questions (1)" : "Practice history (1)").click();
  let sent = 0;
  await page.route("**/local-assessment", route => {
    sent++;
    const feedback = design
      ? { evidence: answer, judgment: "Supported", strength: "Clear decision.", next: "Why?", score: 3 }
      : { evidence: answer, relationship: "demonstrates", verdict: "Meets bar", reason: "Owned it.", followUp: "Why?" };
    const data = { feedback, usage: { input: 17, output: 9 } };
    return route.fulfill(design ? { contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data }) + "\n" } : { json: data });
  });
  await click("View submission");
  await expect(page.getByRole("heading", { name: prompt })).toBeVisible();
  await click("Score this submission");
  await expect(page.getByText("Review before sharing")).toBeVisible();
  expect(sent).toBe(0);
  expect((await state()).sessions).toEqual([original]);
  await click("Approve and send");
  await expect(page.getByText("Score this submission")).toHaveCount(0);
  expect(sent).toBe(design ? 4 : 1);
  await click("Back to questions");
  await expect(page).toHaveURL(url);
  await expect(page.getByLabel("Filter by type")).toHaveValue(filter);
  expect((await state()).sessions).toMatchObject([{ id: original.id, question: original.question,
    answer: original.answer, submittedTarget: original.submittedTarget, evaluated: true }]);
});

test("Today offers the newest two of three drafts saved through practice", async ({ page }) => {
  const { click, state, roles } = await seed(page);
  await page.getByLabel("Filter by role").selectOption(roles[1].id);
  for (const prompt of [question.text, "Other team", "Design a queue"]) {
    await click(prompt);
    await page.getByLabel(prompt === "Design a queue" ? "Design notes" : "Situation").fill(prompt + " answer");
    await click("Back to questions");
  }
  const sessions = (await state()).sessions;
  const draftId = (text: string) => sessions.find((s: { question: Prompt }) => s.question.text === text).id;
  await page.goto("/");
  const links = page.getByRole("link", { name: "Resume draft" });
  await expect(links).toHaveCount(2);
  await expect(links.first()).toHaveAttribute("href", new RegExp("draft=" + draftId("Design a queue") + "$"));
  await expect(links.last()).toHaveAttribute("href", new RegExp("draft=" + draftId("Other team") + "$"));
  await links.last().click();
  const picker = page.getByLabel("Target level");
  await picker.selectOption("Staff");
  await expect.poll(() => new URL(page.url()).searchParams.get("draft")).not.toBe(draftId("Other team"));
  await page.getByLabel("Situation").fill("Staff answer");
  await picker.selectOption("Junior");
  await expect.poll(() => new URL(page.url()).searchParams.get("draft")).toBe(draftId("Other team"));
  await page.reload();
  await expect(page.getByLabel("Situation")).toHaveValue("Other team answer");
  await click("Back to questions");
  await click("Other team");
  await expect(page.getByLabel("Situation")).toHaveValue("Staff answer");
  await page.goBack();
  await expect(page.getByLabel("Filter by role")).toHaveValue(roles[1].id);
});

test("submission history follows completion order through confirmed restart", async ({ page }) => {
  const { click, state } = await seed(page);
  await click(question.text);
  const field = page.getByLabel("Situation");
  const picker = page.getByLabel("Target level");
  await field.fill("Senior submission");
  await picker.selectOption("Staff");
  await field.fill("Staff submission");
  await click("Submit answer");
  await click(question.text);
  await click("Submit answer");
  await click(question.text);
  await field.fill("Replace me");
  await picker.selectOption("Staff");
  await field.fill("Keep me");
  const before = (await state()).sessions;
  await click("History (2)");
  await expect(page.getByText(/^Version [12] ·/)).toHaveText(["Version 2 · Senior", "Version 1 · Staff"]);
  await page.getByRole("button", { name: "View answer" }).first().click();
  page.once("dialog", dialog => dialog.accept());
  await click("Restart from this version");
  await expect(field).toHaveValue("Senior submission");
  await page.reload();
  await expect(field).toHaveValue("Senior submission");
  const after = (await state()).sessions;
  expect(after.map((s: { id: string }) => s.id)).toEqual(before.map((s: { id: string }) => s.id));
  expect(after.filter((s: { finished?: string }) => s.finished)).toEqual(before.filter((s: { finished?: string }) => s.finished));
  await picker.selectOption("Staff");
  await expect(field).toHaveValue("Keep me");
});

for (const roleOnly of [false, true]) test("fresh launch reload keeps the selected level for " +
  (roleOnly ? "a role-only question" : "a company question"), async ({ page }) => {
  const { click, state } = await seed(page);
  if (roleOnly) await page.goto("/practice");
  const list = page.url();
  if (roleOnly) {
    await click("Practice: Other team");
    await page.getByRole("button", { name: /^Role: Platform Engineer/ }).click();
  }
  else await click(question.text);
  const field = page.getByLabel("Situation");
  const picker = page.getByLabel("Target level");
  await field.fill("Original draft");
  const url = page.url();
  const original = await picker.inputValue();
  await picker.selectOption("Staff");
  await field.fill("Staff draft");
  await picker.selectOption(original);
  await expect(field).toHaveValue("Original draft");
  await expect(page).toHaveURL(url);
  await page.reload();
  await expect(picker).toHaveValue(original);
  await expect(field).toHaveValue("Original draft");
  const other = await page.context().newPage();
  await other.goto(list);
  await other.evaluate(({ key, roleOnly }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    const company = plan.companies[0];
    const q = company.questions[roleOnly ? 1 : 0];
    if (roleOnly) q.roles = [company.roles[0].id];
    else Object.assign(q, { type: "Coding", criteria: undefined });
    Object.assign(q, { text: "Updated prompt", version: 2 });
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, roleOnly });
  await other.close();
  await page.reload();
  await expect(picker).toHaveValue(original);
  await expect(field).toHaveValue("Original draft");
  await expect(page.getByRole("heading", { name: roleOnly ? "Other team" : question.text })).toBeVisible();
  expect((await state()).sessions.map((s: { answer: string }) => s.answer)).toEqual(["Original draft", "Staff draft"]);
  await page.goBack();
  await expect(page).toHaveURL(list);
  if (!roleOnly) {
    await page.evaluate(key => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      Object.assign(plan.companies[0].questions[0], { type: "System design", version: 3 });
      localStorage.setItem(key, JSON.stringify(plan));
    }, key);
    await page.reload();
    await click("Updated prompt");
    await expect(page.getByLabel("Design notes")).toHaveValue("");
    await click("Back to questions");
    await expect(page).toHaveURL(list);
    await page.getByRole("button", { name: /Resume Describe a difficult decision/ }).last().click();
    await expect(field).toHaveValue("Staff draft");
  }
});

test("fresh design practice still saves when tab storage is unavailable", async ({ page }) => {
  const { click, state } = await seed(page);
  await page.evaluate(() => {
    Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("Blocked", "SecurityError"); } });
  });
  await click("Design a queue");
  const notes = page.getByLabel("Design notes");
  await notes.fill("First design");
  await page.getByLabel("Target level").selectOption("Staff");
  await notes.fill("Second design");
  await click("Back to questions");
  await click("Design a queue");
  await expect(notes).toHaveValue("Second design");
  expect((await state()).sessions).toMatchObject([
    { practiceLevel: "Senior", answer: "First design" },
    { practiceLevel: "Staff", answer: "Second design" },
  ]);
});

for (const past of [false, true]) test("confirmed question bank restart selects the original " +
  (past ? "independent past question" : "role-only draft"), async ({ page }) => {
  const { click, state } = await seed(page);
  const company = await state();
  const prompt = past ? question.text : "Other team";
  const list = past ? "/practice" : "/practice?company=" + company.id + "&role=" + company.roles[1].id;
  await page.goto(list);
  const field = page.getByLabel("Situation");
  await click("Practice: " + prompt);
  await field.fill(answer);
  await click("Submit answer");
  await click("Practice: " + prompt);
  await field.fill("Replace this");
  await page.getByLabel("Target level").selectOption("Staff");
  await field.fill("Keep this");
  await click("Back to questions");
  await expect(page).toHaveURL(list);
  if (past) {
    await page.evaluate(key => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      plan.companies[0].questions.shift();
      localStorage.setItem(key, JSON.stringify(plan));
    }, key);
    await page.reload();
  }
  if (!past) await page.getByRole("button", { name: /^Details: Other team/ }).click();
  await page.getByText(past ? "Past questions (1)" : "Practice history (1)").click();
  page.once("dialog", dialog => dialog.accept());
  await click("Restart from this version");
  if (past) {
    await page.getByText("Other drafts (2)").click();
    await page.getByRole("button", { name: /Resume Describe.*Restarted/ }).click();
  } else {
    await page.goto("/practice");
    await click("Practice: " + prompt);
    await page.getByRole("button", { name: /^Role: Platform Engineer/ }).click();
  }
  await expect(field).toHaveValue(answer);
  if (!past) {
    await field.fill("Edited after restart");
    const other = await page.context().newPage();
    await other.goto(list);
    await other.evaluate(key => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      Object.assign(plan.companies[0].questions[1], { roles: [], text: "Changed prompt", version: 2 });
      localStorage.setItem(key, JSON.stringify(plan));
    }, key);
    await other.close();
    await page.reload();
    await expect(page.getByRole("heading", { name: prompt })).toBeVisible();
    await expect(field).toHaveValue("Edited after restart");
  }
  await page.getByLabel("Target level").selectOption("Staff");
  await expect(field).toHaveValue("Keep this");
});

test("fresh launches without the Navigation API respect the current format", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined }));
  const { click } = await seed(page);
  await click(question.text);
  await page.getByLabel("Situation").fill(answer);
  await click("Back to questions");
  const card = page.locator("article").filter({ hasText: question.text });
  await card.getByText("Edit question").click();
  await page.getByLabel("Question type").selectOption("System design");
  await click("Save question");
  await click(question.text);
  await expect(page.getByLabel("Design notes")).toHaveValue("");
  await page.getByLabel("Design notes").fill("Design draft");
  const picker = page.getByLabel("Target level");
  await picker.selectOption("Staff");
  await page.getByLabel("Design notes").fill("Staff design");
  await picker.selectOption("Senior");
  await page.reload();
  await expect(picker).toHaveValue("Senior");
  await expect(page.getByLabel("Design notes")).toHaveValue("Design draft");
  await picker.selectOption("Staff");
  await expect(page.getByLabel("Design notes")).toHaveValue("Staff design");
  await click("Back to questions");
  await page.getByRole("button", { name: /Resume Describe.*Behavioral/ }).click();
  await expect(page.getByLabel("Situation")).toHaveValue(answer);
});

for (const scope of ["independent", "role", "round"] as const) {
  test("selected level survives reload without the Navigation API for " + scope, async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, "navigation", { value: undefined }));
    const { click, url, stages } = await seed(page);
    if (scope === "round") await page.goto(url + "&view=Questions&round=" + stages[0].interviews[1].id);
    else await page.goto("/practice");
    if (scope === "role") {
      await click("Practice: Other team");
      await page.getByRole("button", { name: /^Role: Platform Engineer/ }).click();
    } else await click((scope === "round" ? "" : "Practice: ") + question.text);
    const field = page.getByLabel("Situation");
    const picker = page.getByLabel("Target level");
    const original = await picker.inputValue();
    await field.fill(answer);
    await picker.selectOption("Staff");
    await field.fill("Staff draft");
    await picker.selectOption(original);
    await expect(field).toHaveValue(answer);
    await page.reload();
    await expect(picker).toHaveValue(original);
    await expect(field).toHaveValue(answer);
    await picker.selectOption("Staff");
    await expect(field).toHaveValue("Staff draft");
  });
}

for (const route of ["draft", "resume"]) {
  test("opening survives level switches and history restart via " + route, async ({ page }) => {
    const { roles, stages, url, click } = await seed(page);
    const role = roles[0].id;
    const round = stages[0].interviews[0].id;
    const openings = [123, 124].map(id => ({
      id: crypto.randomUUID(), role, title: "Platform", date: "2026-01-01",
      source: "https://job-boards.greenhouse.io/harbor/jobs/" + id,
    }));
    const draft = {
      id: crypto.randomUUID(), role, round, question, label: "Leadership", practiceLevel: "Senior",
      answer, revision: 1, evaluations: [], changes: [],
    };
    const previous = { ...draft, id: crypto.randomUUID(), practiceLevel: "Junior", finished: "2026-01-02" };
    await page.evaluate(({ key, openings, sessions }) => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      Object.assign(plan.companies[0], { openings, sessions });
      localStorage.setItem(key, JSON.stringify(plan));
    }, { key, openings, sessions: [draft, previous] });
    const origin = openings[1].id;
    await page.goto(url + "&view=Questions&fromOpening=" + origin + "&round=" + round +
      (route === "draft" ? "&draft=" : "&answer=" + question.id + "&resume=") + draft.id);
    const picker = page.getByLabel("Target level");
    await expect(picker).toHaveValue("Senior");
    await picker.selectOption("Staff");
    await expect(page).not.toHaveURL(new RegExp(draft.id));
    await page.reload();
    await expect(picker).toHaveValue("Staff");
    await expect(page.getByText("Return to opening")).toHaveAttribute("href", new RegExp("#opening-" + origin + "$"));
    const staff = page.url();
    await click("History (1)");
    await click("View answer");
    await click("Restart from this version");
    await expect(page).not.toHaveURL(staff);
    await page.reload();
    await expect(picker).toHaveValue("Junior");
    await page.getByText("Return to opening").click();
    await expect(page.locator("#opening-" + origin)).toBeFocused();
  });
}

test("submission history drops unrelated opening links but keeps the answer accessible", async ({ page }) => {
  const { url, roles, click } = await seed(page);
  const opening = { id: crypto.randomUUID(), role: roles[0].id, title: "Platform",
    source: "https://job-boards.greenhouse.io/harbor/jobs/123", date: "2026-01-01" };
  const sessions = roles.map(role => ({
    id: crypto.randomUUID(), role: role.id, question, label: "Standalone", finished: "2026-01-02",
    answer: role.level + " answer", revision: 1, evaluations: [], changes: [],
  }));
  await page.evaluate(({ key, opening, sessions }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    Object.assign(plan.companies[0], { openings: [opening], sessions });
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, opening, sessions });
  await page.goto(url + "&view=Questions&fromOpening=" + opening.id);
  for (const [index, entry] of sessions.entries()) {
    await page.getByText("Practice history (2)").click();
    await page.getByRole("button", { name: "View submission" }).nth(index).click();
    await expect(page.getByRole("heading", { name: question.text })).toBeVisible();
    await expect(page.getByText(entry.answer, { exact: true })).toBeVisible();
    await expect(page.getByText(index ? "Find openings" : "Return to opening")).toBeVisible();
    await click("Back to questions");
    await expect(page.getByLabel("Filter by role")).toBeVisible();
  }
  await expect(page).not.toHaveURL(/fromOpening/);
});

test("a bookmarked answer keeps its opening only for eligible practice or a saved snapshot", async ({ page }) => {
  const { roles, stages, url, click } = await seed(page);
  const opening = { id: crypto.randomUUID(), role: roles[0].id, title: "Platform",
    source: "https://job-boards.greenhouse.io/harbor/jobs/124", date: "2026-01-01" };
  const questions = url + "&view=Questions&fromOpening=" + opening.id;
  const round = questions + "&round=" + stages[0].interviews[0].id;
  async function setQuestion(prompt: Prompt) {
    await page.evaluate(({ key, opening, prompt }) => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      const company = plan.companies[0];
      company.openings = [opening];
      company.questions[0] = prompt;
      localStorage.setItem(key, JSON.stringify(plan));
    }, { key, opening, prompt });
  }
  await setQuestion(question);
  await page.goto(round);
  await click(question.text);
  await expect(page.getByLabel("Situation")).toBeVisible();
  await expect(page.getByText("Return to opening")).toBeVisible();
  const bookmark = page.url();
  const filtered = questions + "&bankRole=" + roles[0].id + "&answer=" + question.id;
  const stale: [string, Prompt][] = [
    [bookmark, { ...question, roles: [roles[1].id] }],
    [bookmark, { ...question, type: "System design", criteria: undefined }],
    [bookmark, { ...question, companies: [crypto.randomUUID()] }],
    [filtered + "&category=ownership", question],
    [filtered + "&type=Coding", question],
  ];
  for (const [link, prompt] of stale) {
    await setQuestion(prompt);
    await page.goto(link);
    await expect(page.getByText(/Draft unavailable/)).toBeVisible();
    await expect(page.getByText("Find openings")).toBeVisible();
    await click("Back to questions");
    await expect(page).not.toHaveURL(/fromOpening/);
  }
  await page.goto(bookmark);
  await page.getByLabel("Situation").fill(answer);
  await setQuestion({ ...question, roles: [roles[1].id] });
  await page.reload();
  await expect(page.getByLabel("Situation")).toHaveValue(answer);
  await expect(page.getByText("Return to opening")).toHaveAttribute("href", new RegExp("#opening-" + opening.id + "$"));
});

test("only role-scoped practice keeps an opening after launch or discard", async ({ page }) => {
  const { roles, stages, url, click, state } = await seed(page);
  const role = roles[0].id;
  const round = stages[0].interviews[0].id;
  const openings = [123, 124].map(id => ({
    id: crypto.randomUUID(), role, title: "Platform", date: "2026-01-01",
    source: "https://job-boards.greenhouse.io/harbor/jobs/" + id,
  }));
  const questions = url + "&view=Questions&fromOpening=" + openings[1].id;
  for (const route of ["draft", "resume"]) {
    const draft = {
      id: crypto.randomUUID(), role, round, question, label: "Leadership", practiceLevel: "Staff",
      answer, revision: 1, evaluations: [], changes: [],
    };
    const senior = { ...draft, id: crypto.randomUUID(), practiceLevel: "Senior", answer: "Earlier answer" };
    await page.evaluate(({ key, openings, draft, senior }) => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      Object.assign(plan.companies[0], { openings, sessions: [senior, draft] });
      localStorage.setItem(key, JSON.stringify(plan));
    }, { key, openings, draft, senior });
    const saved = questions + "&round=" + round +
      (route === "draft" ? "&draft=" : "&answer=" + question.id + "&resume=") + draft.id;
    await page.goto(saved);
    const field = page.getByLabel("Situation");
    await field.clear();
    expect((await state()).sessions).toEqual([senior]);
    await expect(page.getByText("Return to opening")).toBeVisible();
    await expect(page.getByLabel("Target level")).toHaveValue("Staff");
    await field.fill("New Staff answer");
    expect((await state()).sessions).toMatchObject([senior, { id: draft.id, answer: "New Staff answer" }]);
    await field.clear();
    await click("Back to questions");
    await expect(page).not.toHaveURL(/[?&](draft|resume)=/);
    await expect(page.getByLabel("Filter by role")).toHaveValue(role);
    await page.reload();
    await page.getByText("Return to opening").click();
    await expect(page.locator("#opening-" + openings[1].id)).toBeFocused();
    await page.goto(saved);
    await expect(page.getByText("Draft unavailable.", { exact: false })).toBeVisible();
    await expect(page.getByText("Find openings")).toBeVisible();
  }
  const [senior] = (await state()).sessions;
  const otherRound = stages[0].interviews[1].id;
  for (const stale of [
    "&round=" + crypto.randomUUID(),
    "&round=" + otherRound + "&draft=" + senior.id,
    "&round=" + otherRound + "&answer=" + question.id + "&resume=" + senior.id,
    "&round=" + round + "&answer=" + crypto.randomUUID() + "&resume=" + senior.id,
    "&submission=" + senior.id,
  ]) {
    await page.goto(questions + stale);
    await expect(page.getByText("Find openings")).toBeVisible();
    await expect(page.getByRole("link", { name: "Interview Process" })).not.toHaveAttribute("href", /fromOpening/);
  }
  const resume = questions + "&round=" + round + "&answer=" + question.id + "&resume=" + senior.id;
  await page.goto(resume);
  await click("Submit answer");
  await expect(page.getByLabel("Filter by role")).toBeVisible();
  await expect(page.getByText("Return to opening")).toBeVisible();
  for (const stale of [resume, questions + "&round=" + round + "&draft=" + senior.id]) {
    await page.goto(stale);
    await expect(page.getByText(/Draft unavailable/)).toBeVisible();
    await expect(page.getByText("Find openings")).toBeVisible();
  }
  await page.goto(questions + "&submission=" + senior.id);
  await expect(page.getByText("Find openings")).toBeVisible();
  for (const filter of ["", "&companyWide=1"]) {
    await page.goto(questions + filter);
    await expect(page.getByText("Return to opening")).toBeVisible();
    await click(question.text);
    await expect(page.getByLabel("Situation")).toBeVisible();
    await expect(page).not.toHaveURL(/fromOpening/);
    await page.goto(questions + filter + "&answer=" + question.id);
    await expect(page.getByText("Find openings")).toBeVisible();
  }
});

test("preparation and divergent practice history show the appointment zone", async ({ page }) => {
  const { roles, url } = await seed(page);
  const role = roles[0].id;
  const slot = { id: crypto.randomUUID(), name: "Team", date: "2035-01-03", time: "23:00", timeZone: "Pacific/Honolulu" };
  const app = { id: crypto.randomUUID(), role, title: "Payments", status: "Interviewing", next: "", notes: "", schedule: [slot] };
  const practice = { id: crypto.randomUUID(), role, round: slot.id, name: slot.name, question: question.id,
    prompt: question.text, kind: "New practice", source: "Self", date: "2026-01-02", assistance: "Unaided", notes: answer };
  await page.evaluate(({ key, app, practice }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    Object.assign(plan.companies[0], { applications: [app], practice: [practice] });
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, app, practice });
  await page.goto(url);
  const when = "2035-01-03 · 23:00 · Pacific/Honolulu";
  await expect(page.getByText("Upcoming interview · " + when + " · Payments")).toBeVisible();
  await expect(page.getByText("2026-01-02 · Team · New practice · Self · Unaided · Payments · " + when)).toBeVisible();
  await page.goto(url + "&view=Questions");
  await page.getByText("Practice history (1)").click();
  await expect(page.getByText("New practice · Self · Unaided · Payments · " + when)).toBeVisible();
});
