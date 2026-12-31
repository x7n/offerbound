import { expect, test, type Page } from "@playwright/test";
import type { Plan } from "../plan";

// Narrow screens keep the three selects behind one button.
async function openFilters(page: Page) {
  await expect(page.getByLabel("Search questions")).toBeVisible();
  const more = page.getByRole("button", { name: /^Filters/ });
  if (await more.isVisible() && await more.getAttribute("aria-expanded") === "false") await more.click();
}
async function details(page: Page, text: string) {
  const toggle = page.locator("article").filter({ hasText: text }).getByRole("button", { name: /^Details: / });
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
}

test("Question Bank owns one record and keeps independent, company and role practice separate", async ({ page }, info) => {
  const id = () => crypto.randomUUID();
  const cedar = id(), lake = id(), role = id();
  const legacy = { id: id(), roles: [role], text: "A staff decision?", type: "Behavioral", detail: "", criteria: ["Judgment"] };
  const design = { ...legacy, id: id(), text: "Design a reliable inbox", type: "System design", roles: [], criteria: undefined, companies: "all" };
  const coding = { ...design, id: id(), text: "Reverse a list", type: "Coding" };
  const companies = [
    { id: cedar, name: "Cedar", roles: [{ id: role, title: "Engineer", level: "Staff", location: "" }], questions: [legacy, design, coding] },
    { id: lake, name: "Lake", roles: [] },
  ];
  const key = "offerbound.plan.v2";
  const state = () => page.evaluate((key): Plan => JSON.parse(localStorage.getItem(key)!), key);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const click = (name: string) => button(name).click();
  const answer = page.getByLabel("Your response");
  const company = page.getByLabel("Filter by company");
  const type = page.getByLabel("Filter by type");
  const category = page.getByLabel("Filter by behavioral category");
  const dialog = page.getByRole("dialog");
  const prompt = "When did you reverse a decision?";
  const row = page.locator("article").filter({ hasText: prompt });
  const calls: string[] = [];
  await page.route("**/local-assessment", route => {
    calls.push(route.request().url());
    return route.abort();
  });
  await page.goto("/practice");
  await click("Add question");
  await expect(dialog.getByLabel("All companies")).toBeChecked();
  await dialog.getByLabel("Prompt").fill(prompt);
  const tags = dialog.getByLabel("Find a category");
  await tags.fill("collab");
  await tags.press("Enter");
  await tags.fill("Collaboration");
  await dialog.getByRole("option", { name: "Add “Collaboration”" }).click();
  await click("Save question");
  await expect(button("Practice: " + prompt)).toBeVisible();
  await expect(page.getByText("Question saved locally.")).toBeVisible();
  expect((await state()).companies).toHaveLength(0);
  const question = (await state()).questions![0];
  await page.evaluate(({ key, companies, lake }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...plan, companies, selected: lake }));
  }, { key, companies, lake });
  await page.reload();
  await expect(row).toHaveCount(1);
  await expect(page.getByRole("navigation", {name:"Sections"}).locator('[aria-current]')).toHaveText("Question Bank");
  await expect(button("Practice: " + coding.text)).toHaveCount(0);
  await expect(page.locator("article").filter({ hasText: coding.text })).toContainText("View only");
  await page.screenshot({ path: info.outputPath("bank.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await details(page, prompt);
  await row.getByText("Edit question").click();
  await dialog.getByLabel("Remove Collaboration · Shared tag").click();
  await tags.fill("Collaboration");
  await dialog.getByRole("option", { name: "Collaboration · Shared tag" }).click();
  await dialog.getByLabel("All companies").uncheck();
  for (const name of ["Cedar", "Lake"]) {
    const picker = dialog.getByLabel("Find another company");
    await picker.fill(name);
    await picker.press("Enter");
  }
  await click("Save question");
  await expect(row).toContainText("Cedar, Lake");
  expect(question.tags?.[0].label).toBe("Collaboration");
  expect((await state()).questions![0].tags).toEqual(question.tags);
  await openFilters(page);
  await type.selectOption("Behavioral");
  await expect(page.getByText(coding.text)).toHaveCount(0);
  await category.selectOption("collaboration");
  await expect(page.locator("article")).toHaveCount(1);
  const url = page.url();
  await click("Practice: " + prompt);
  await answer.fill("Independent draft");
  const today = await page.context().newPage();
  await today.goto("/");
  await today.getByRole("link", { name: "Resume draft" }).click();
  await expect(today).toHaveURL(/\/practice\?draft=/);
  await expect(today.getByLabel("Your response")).toHaveValue("Independent draft");
  await today.close();
  await page.goBack();
  await expect(page).toHaveURL(url);
  await click("Resume: " + prompt);
  await expect(answer).toHaveValue("Independent draft");
  await page.reload();
  await expect(answer).toHaveValue("Independent draft");
  await click("Submit answer");
  await expect(page).toHaveURL(url);
  await expect(button("Practice: " + prompt)).toBeFocused();
  await openFilters(page);
  await company.focus();
  await company.selectOption(cedar);
  await expect(company).toBeFocused();
  await details(page, prompt);
  await expect(category).toHaveValue("collaboration");
  await expect(page.getByText(/Practice history/)).toHaveCount(0);
  await click("Practice: " + prompt);
  await expect(answer).toHaveValue("");
  await answer.fill("Cedar example");
  await click("Submit answer");
  await details(page, prompt);
  await page.getByText("Practice history (1)").click();
  await expect(row).toContainText("Cedar example");
  await expect(row).not.toContainText("Independent draft");
  await openFilters(page);
  await company.selectOption(lake);
  await details(page, prompt);
  await expect(page.getByText(/Practice history/)).toHaveCount(0);
  await company.selectOption("");
  await details(page, prompt);
  await page.getByText("Practice history (1)").click();
  await expect(row).toContainText("Independent draft");
  await type.selectOption("System design");
  await expect(category).toHaveValue("");
  await click("Practice: " + design.text);
  const field = page.getByRole("textbox", { name: "Functional requirements", exact: true });
  await field.fill("Receive new messages");
  await page.getByRole("link", { name: "Entities & interfaces", exact: true }).click();
  await page.getByLabel("Core entities", { exact: true }).fill("Message");
  await click("Back to questions");
  await expect(type).toHaveValue("System design");
  await click("Resume: " + design.text);
  await expect(field).toHaveValue("Receive new messages");
  await click("Submit answer");
  await openFilters(page);
  await type.selectOption("Behavioral");
  await click("Practice: " + legacy.text);
  await expect(page.locator(".practice-session")).toHaveCount(0);
  const chooseRole = page.locator("article").filter({ hasText: legacy.text }).getByRole("button", { name: /^Role: Engineer/ });
  await expect(chooseRole).toBeFocused();
  await chooseRole.click();
  await answer.fill("Staff example");
  await click("Submit answer");
  await expect(type).toHaveValue("Behavioral");
  const saved = await state();
  expect(saved.selected).toBe(lake);
  expect(saved.questions).toHaveLength(1);
  expect(saved.questions![0]).toMatchObject({ id: question.id, companies: [cedar, lake] });
  expect(saved.sessions?.map(s => s.question.id)).toEqual([question.id, design.id]);
  expect(saved.companies[0].sessions?.map(s => [s.question.id, s.role])).toEqual([[question.id, undefined], [legacy.id, role]]);
  expect(saved.companies[1].sessions).toBeUndefined();
  await page.goto("/targets?company=" + lake + "&view=Questions");
  await row.getByText("Edit question").click();
  await dialog.getByLabel("Prompt").fill("Revised wording");
  await click("Save question");
  await page.goto("/practice");
  await expect(button("Practice: Revised wording")).toBeVisible();
  expect((await state()).sessions![0].question.text).toEqual(prompt);
  expect(calls).toEqual([]);
});

test("starter links preserve legacy scope and independent history", async ({ page }) => {
  const company = crypto.randomUUID();
  await page.goto("/practice");
  await page.evaluate(company => localStorage.setItem("offerbound.plan.v2", JSON.stringify({
    companies: [{ id: company, name: "Cedar", roles: [] }], selected: company, attempts: [],
  })), company);
  await page.reload();
  await expect(page.getByText(/Infrastructure starter|A stalled rollout/)).toHaveCount(0);
  await page.goto("/practice?question=incident&independent=1&from=bank");
  await page.getByLabel("Your response").fill("Unscoped answer");
  await page.getByText("Save attempt").click();
  await expect(page).toHaveURL("/");
  await page.goto("/practice?question=incident");
  await expect(page.locator(".caption")).toHaveText("Cedar");
  await page.getByLabel("Your response").fill("Legacy answer");
  await page.getByText("Save attempt").click();
  await expect(page).toHaveURL("/");
  for (const [url, response] of [["/practice", "Unscoped answer"], ["/practice?company=" + company, "Legacy answer"]]) {
    await page.goto(url);
    await page.getByText("Starter history (1)").click();
    await expect(page.getByText(response)).toBeVisible();
    await page.getByRole("link", { name: "Review attempt" }).click();
    await expect(page).toHaveURL(/\/assess\?id=/);
  }

  const engineer = crypto.randomUUID(), manager = crypto.randomUUID();
  await page.evaluate(({ company, engineer, manager }) => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].roles = [
      { id: engineer, title: "Engineer", level: "Staff", location: "" },
      { id: manager, title: "Manager", level: "", location: "" },
    ];
    const legacy = plan.attempts.find((a: { company: string | null }) => a.company === company);
    plan.attempts.push(
      { ...legacy, id: crypto.randomUUID(), role: engineer, response: "Engineer answer" },
      { ...legacy, id: crypto.randomUUID(), role: manager, response: "Manager answer" },
    );
    localStorage.setItem(key, JSON.stringify(plan));
  }, { company, engineer, manager });
  const attempt = (response: string) => page.locator(".record").filter({ hasText: response });
  await page.goto("/practice");
  await expect(page.getByText("Starter history (1)")).toBeVisible();
  await openFilters(page);
  await page.getByLabel("Filter by company").selectOption(company);
  await page.getByText("Starter history (3)").click();
  await expect(attempt("Legacy answer")).not.toContainText("Role:");
  await expect(attempt("Engineer answer")).toContainText("Role: Engineer");
  await expect(attempt("Manager answer")).toContainText("Role: Manager");
  await page.goto("/practice?company=" + company + "&role=" + engineer);
  await page.getByText("Starter history (1)").click();
  await expect(attempt("Engineer answer")).toBeVisible();
});

test("changing question type keeps evaluation fields specific to the saved format", async ({ page }) => {
  await page.goto("/practice");
  const dialog = page.getByRole("dialog");
  const type = dialog.getByLabel("Question type");
  const edit = async () => {
    await details(page, "");
    await page.getByRole("button", { name: "Edit question", exact: true }).click();
  };
  const save = async () => {
    await dialog.getByText("Save question", { exact: true }).click();
    await expect(dialog).toBeHidden();
    return page.evaluate((): Plan => JSON.parse(localStorage.getItem("offerbound.plan.v2")!))
      .then(plan => plan.questions![0]);
  };
  await page.getByText("Add question", { exact: true }).click();
  await type.selectOption("System design");
  await dialog.getByLabel("Design prompt").fill("Design a cache");
  await dialog.getByLabel("Constraints or areas to probe").fill("Bound latency");
  expect((await save()).focus).toBeUndefined();
  await edit();
  await dialog.getByText("Distributed cache", { exact: true }).click();
  const design = await save();
  expect(design.focus?.length).toBeGreaterThan(0);
  await edit();
  await type.selectOption("Behavioral");
  const category = dialog.getByLabel("Find a category");
  await category.fill("collab");
  await category.press("Enter");
  const behavioral = await save();
  expect(behavioral).toMatchObject({ id: design.id, version: 3, detail: "", categoryIds: ["collaboration"] });
  expect(behavioral.focus).toBeUndefined();
  await edit();
  await dialog.getByText("Evaluation details").click();
  await dialog.getByLabel("Competency or signal").fill("Explain decisions");
  await dialog.getByLabel("Judgment").check();
  expect(await save()).toMatchObject({ detail: "Explain decisions", criteria: ["Judgment"] });
  await edit();
  await type.selectOption("System design");
  await expect(dialog.getByLabel("Constraints or areas to probe")).toHaveValue("");
  const changed = await save();
  expect(changed.criteria).toBeUndefined();
  expect(changed.categoryIds).toBeUndefined();
  expect(changed.detail).toBe("");
});

test("editing retains only weights for remaining scoring rows", async ({ page }) => {
  const key = "offerbound.plan.v2";
  const question = { id: crypto.randomUUID(), type: "Behavioral", companies: "all", roles: [],
    text: "Describe a disagreement.", detail: "", criteria: ["Judgment", "Collaboration"],
    weights: { Senior: { Judgment: 2, Collaboration: 3 }, Staff: { Judgment: 4 } } };
  await page.goto("/practice");
  await page.evaluate(({ key, question }) => {
    const plan = JSON.parse(localStorage.getItem(key) ?? "{}");
    localStorage.setItem(key, JSON.stringify({ companies: [], selected: null, attempts: [], ...plan, questions: [question] }));
  }, { key, question });
  await page.reload();
  const dialog = page.getByRole("dialog");
  const edit = async () => {
    await details(page, "");
    await page.getByRole("button", { name: "Edit question", exact: true }).click();
  };
  const save = async () => {
    await dialog.getByRole("button", { name: "Save question" }).click();
    await expect(dialog).toHaveCount(0);
    return page.evaluate(key => JSON.parse(localStorage.getItem(key)!).questions[0].weights, key);
  };
  await edit();
  await dialog.getByText("Evaluation details").click();
  await dialog.getByLabel("Judgment", { exact: true }).uncheck();
  expect(await save()).toEqual({ Senior: { Collaboration: 3 } });
  await edit();
  const tags = dialog.getByLabel("Find a category");
  await tags.fill("collab");
  await tags.press("Enter");
  expect(await save()).toEqual({ Senior: { Collaboration: 3 } });
  await edit();
  await dialog.getByLabel("Question type").selectOption("Coding");
  expect(await save()).toBeUndefined();
});

for (const type of ["Behavioral", "System design"]) {
  test("Company Questions add and edit " + type + " with one category picker", async ({ page }, info) => {
    const id = () => crypto.randomUUID();
    const key = "offerbound.plan.v2";
    const role = { id: id(), title: "Platform Engineer", level: "Senior", location: "" };
    const design = type === "System design";
    const legacy = {
      id: id(), type, roles: [role.id], text: design ? "Design stable retries" : "Resolve a conflict",
      detail: "Explain the trade-offs", tags: [{ id: id(), label: "Collaboration" }],
      ...(design ? { focus: [{ topic: "Availability", check: "Bound retries", priority: "Required",
        Junior: "", Senior: "Use backoff", Staff: "" }] } : { categoryIds: ["collaboration"] }),
    };
    const answer = "We set a retry budget.";
    const session = { id: id(), question: legacy, label: "Standalone", role: role.id, answer,
      revision: 1, finished: "2026-05-06", changes: [], evaluations: [
        { id: id(), answer, revision: 1, rubric: 1, runbook: 2, target: "Senior", complete: true, findings: [] },
      ] };
    const company = { id: id(), name: "Maple", roles: [role], questions: [legacy], sessions: [session] };
    await page.goto("/");
    await page.evaluate(({ key, company }) => localStorage.setItem(key, JSON.stringify({
      companies: [company], selected: company.id, attempts: [],
    })), { key, company });
    await page.goto("/targets?company=" + company.id + "&view=Questions");
    const dialog = page.getByRole("dialog");
    const picker = dialog.getByLabel("Find a category");
    const checkPicker = async () => {
      await expect(dialog.getByPlaceholder("Type to find a category")).toHaveCount(1);
      await expect(dialog.getByText(/Shared category tags|Choose a shared tag/)).toHaveCount(0);
      await expect(dialog.getByRole("group", { name: "Categories Optional" })).toBeVisible();
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    };
    const edit = (text: string) => page.locator("article").filter({ hasText: text }).getByText("Edit question").click();
    const save = async () => {
      await dialog.getByText("Save question").click();
      await expect(dialog).toBeHidden();
      return page.evaluate(key => JSON.parse(localStorage.getItem(key)!).companies[0], key);
    };
    await page.getByRole("button", { name: "Add question" }).click();
    await dialog.getByLabel("Question type").selectOption(type);
    await checkPicker();
    const text = design ? "Design a delivery queue" : "How did you lead a migration?";
    await dialog.getByLabel("Prompt").fill(text);
    await dialog.getByLabel("Source (optional)").fill("Interview guide");
    await dialog.getByLabel("Find a role").fill("Platform");
    await dialog.getByLabel("Find a role").press("Enter");
    if (design) {
      await expect(dialog.getByText(/Question focus|Distributed cache|Analytics dashboard|Reliability and guarantees|Preview evaluation brief/)).toHaveCount(0);
      await expect(dialog.locator('[name="focus"], [name="criteria"]')).toHaveCount(0);
      await dialog.getByLabel("Constraints or areas to probe").fill("Bound queue depth");
    } else {
      await picker.fill("collab");
      await picker.press("Enter");
      await expect(picker).toBeFocused();
      await picker.click();
      await dialog.getByRole("option", { name: "Delivering results" }).click();
      await dialog.getByLabel("Remove Delivering results").click();
      await picker.fill("owner");
      await picker.press("Enter");
    }
    await dialog.screenshot({ path: info.outputPath("add.png") });
    const added = (await save()).questions.find((q: { text: string }) => q.text === text);
    expect(added).toMatchObject({ type, companies: [company.id], roles: [role.id], source: "Interview guide" });
    expect(added.tags).toBeUndefined();
    expect(added.focus).toBeUndefined();
    await page.reload();
    await edit(text);
    await checkPicker();
    await expect(dialog.getByLabel("Prompt")).toHaveValue(text);
    await expect(dialog.getByLabel("Source (optional)")).toHaveValue("Interview guide");
    if (design) {
      await expect(dialog.getByLabel("Constraints or areas to probe")).toHaveValue("Bound queue depth");
    } else {
      await expect(dialog.getByLabel("Remove Collaboration", { exact: true })).toBeVisible();
      await expect(dialog.getByLabel("Remove Ownership & initiative")).toBeVisible();
      await expect(dialog.getByLabel("Remove Delivering results")).toHaveCount(0);
    }
    await dialog.getByText("Cancel").click();
    await edit(legacy.text);
    await checkPicker();
    if (design) await expect(dialog.getByLabel("Availability check")).toHaveValue("Bound retries");
    else await expect(dialog.getByLabel("Remove Collaboration · Shared tag")).toBeVisible();
    await dialog.getByLabel("Source (optional)").fill("Updated guide");
    const saved = await save();
    expect(saved.questions.find((q: { id: string }) => q.id === legacy.id)).toMatchObject(legacy);
    expect(saved.sessions).toEqual([session]);
  });
}

test("Question Bank keeps exact shared matches visible beside scoring categories", async ({ page }) => {
  const id = () => crypto.randomUUID();
  const labels = ["Team", "Project", "Partner", "Remote", "Client", "Peer"].map(name => name + " collaboration");
  const tags = [...labels, "Collaboration"].map(label => ({ id: id(), label }));
  const company = { id: id(), name: "Maple", roles: [], questions: [
    { id: id(), type: "Behavioral", text: "Describe a launch", roles: [], detail: "", tags },
  ] };
  await page.goto("/");
  await page.evaluate(company => localStorage.setItem("offerbound.plan.v2",
    JSON.stringify({ companies: [company], selected: company.id, attempts: [] })), company);
  await page.goto("/practice");
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Add question" }).click();
  const picker = dialog.getByPlaceholder("Type to find a category");
  await expect(picker).toHaveCount(1);
  await picker.click();
  await expect(dialog.getByRole("option", { name: "Team collaboration" })).toBeVisible();
  await picker.fill("Collaboration");
  await dialog.getByRole("option", { name: "Collaboration · Shared tag" }).click();
  await picker.fill("Collaboration");
  await picker.press("Enter");
  await picker.press("Backspace");
  await expect(dialog.getByLabel("Remove Collaboration · Shared tag")).toBeVisible();
  await dialog.getByLabel("Question type").selectOption("System design");
  await expect(dialog.getByText(/Question focus|Distributed cache|Analytics dashboard|Reliability and guarantees|Preview evaluation brief/)).toHaveCount(0);
  await dialog.getByLabel("Design prompt").fill("Design a shared notebook");
  await dialog.getByText("Save question").click();
  await page.reload();
  await details(page, "Design a shared notebook");
  await page.getByText("Edit question").click();
  await expect(picker).toHaveCount(1);
  await expect(dialog.getByLabel("Remove Collaboration", { exact: true })).toBeVisible();
  await dialog.getByText("Cancel").click();
  await page.goto("/targets?company=" + company.id + "&view=Questions");
  await page.getByText("More filters").click();
  const filter = page.getByLabel("Find a category");
  await filter.fill("Collaboration");
  await filter.press("Enter");
  await expect(page).toHaveURL(new RegExp("category=" + tags.at(-1)!.id));
});

function bankPlan() {
  const id = () => crypto.randomUUID();
  const base = { roles: [], detail: "", companies: "all" };
  const behavioral = { ...base, id: id(), type: "Behavioral", text: "When did you change a plan?",
    categoryIds: ["judgment"], source: "Mock notes" };
  const design = { ...base, id: id(), type: "System design", text: "Design a webhook service",
    detail: "Handle duplicate events.", tags: [{ id: id(), label: "Retries" }] };
  const filler = Array.from({ length: 18 }, (_, i) => ({ ...base, id: id(),
    type: i % 2 ? "System design" : "Behavioral", text: "Synthetic prompt " + (i + 1) }));
  const role = { id: id(), title: "Engineer", level: "Staff", location: "" };
  const company = { id: id(), name: "Cedar", roles: [role] };
  return { behavioral, design, role, company,
    plan: { companies: [company], selected: company.id, selectedRole: role.id, attempts: [],
      questions: [...filler.slice(0, 9), behavioral, ...filler.slice(9), design] } };
}
const planKey = "offerbound.plan.v2";
async function open(page: Page, plan: unknown, url = "/practice") {
  await page.goto("/practice");
  await page.evaluate(([key, plan]) => localStorage.setItem(key, plan), [planKey, JSON.stringify(plan)]);
  await page.goto(url);
}

test("the bank searches, filters and pages one compact list and restores it from practice", async ({ page }, info) => {
  const { plan, behavioral } = bankPlan();
  await open(page, plan);
  const rows = page.locator("article");
  const summary = page.locator("#bank-summary");
  const pages = page.getByRole("navigation", { name: "Question pages" });
  const search = page.getByLabel("Search questions");
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  await expect(rows).toHaveCount(8);
  await expect(summary).toContainText("1–8 of 20 questions · Independent practice");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("Next").click();
  await expect(summary).toContainText("9–16 of 20");
  await expect(rows.first().getByRole("button").first()).toBeFocused();
  await expect(pages).toContainText("Page 2 of 3");
  await button(/^Details: When did you change a plan\?/).click();
  await expect(rows.filter({ hasText: behavioral.text })).toContainText("Local question · Mock notes · All companies");
  await expect(page.locator(".practice-session")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("bank-details.png"), fullPage: true });

  // Both the workspace button and browser Back return to the same page.
  const second = page.url();
  for (const leave of ["button", "browser"]) {
    await button("Practice: " + behavioral.text).click();
    await expect(page.locator(".practice-session")).toContainText("Independent practice");
    if (leave === "button") await button("Back to questions").click();
    else await page.goBack();
    await expect(page).toHaveURL(second);
    await expect(summary).toContainText("9–16 of 20");
  }

  await search.pressSequentially("SYNTHETIC prompt");
  await expect(search).toHaveValue("SYNTHETIC prompt");
  await expect(search).toBeFocused();
  await expect(summary).toContainText("1–8 of 18");
  await openFilters(page);
  await page.getByLabel("Filter by type").selectOption("System design");
  await expect(summary).toContainText("1–8 of 9");
  await button("Next").click();
  const url = page.url();
  await button("Practice: Synthetic prompt 18").click();
  await page.getByRole("textbox", { name: "Core entities", exact: true }).fill("Account");
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Core entities", exact: true })).toHaveValue("Account");
  await button("Back to questions").click();
  await expect(page).toHaveURL(url);
  await expect(search).toHaveValue("SYNTHETIC prompt");
  await expect(summary).toContainText("9–9 of 9");
  await expect(button("Resume: Synthetic prompt 18")).toBeFocused();
  await search.fill("nothing like this");
  await expect(page.getByText("No questions match your search or filters.")).toBeVisible();
  await button("Show all questions").click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(page).toHaveURL("/practice");
  await search.fill("retries webhook");
  await expect(rows).toHaveCount(1);
});

test("an evaluated submission link opens an editable bank list", async ({ page }) => {
  const { plan, behavioral } = bankPlan();
  const session = { id: crypto.randomUUID(), question: behavioral, label: "Independent practice",
    answer: "I changed the rollout.", revision: 1, finished: "2026-05-06", evaluated: true,
    changes: [], evaluations: [] };
  await open(page, { ...plan, sessions: [session] }, "/practice?type=Behavioral&submission=" + session.id);
  await expect(page).toHaveURL("/practice?type=Behavioral");
  const search = page.getByLabel("Search questions");
  await search.click();
  await search.pressSequentially("change a plan");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("change a plan");
  await expect(page.locator("article")).toHaveCount(1);
});

test("a question added to the bank can be found and practiced, even outside the current results", async ({ page }) => {
  const { plan } = bankPlan();
  await open(page, plan);
  const dialog = page.getByRole("dialog");
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const add = async (text: string) => {
    await button("Add question").click();
    await dialog.getByLabel("Prompt").fill(text);
    await button("Save question").click();
    await expect(dialog).toBeHidden();
  };
  await add("How did you calm an outage?");
  await expect(page.locator("#bank-summary")).toContainText("17–21 of 21");
  await expect(button(/^Details: How did you calm an outage\?/)).toBeFocused();
  await page.getByLabel("Search questions").fill("webhook");
  await expect(page.locator("article")).toHaveCount(1);
  await add("What did you delegate?");
  await expect(page.getByText(/outside your current results/)).toBeVisible();
  await expect(page.locator("article")).toHaveCount(1);
  await button("View question").click();
  await expect(button(/^Details: What did you delegate\?/)).toBeFocused();
  await expect(page.getByLabel("Search questions")).toHaveValue("");
  await button("Restore previous results").click();
  await expect(page.getByLabel("Search questions")).toHaveValue("webhook");
  await expect(page.locator("article")).toHaveCount(1);
  await page.getByLabel("Search questions").fill("delegate");
  await button("Practice: What did you delegate?").click();
  await expect(page.locator(".practice-session")).toContainText("Independent practice");
  await expect(page.getByLabel("Your response")).toBeEditable();
});

for (const type of ["Behavioral", "System design"] as const) {
  test("bank and company open one " + type + " workspace with separate scopes", async ({ page }, info) => {
    const { plan, behavioral, design, company, role } = bankPlan();
    const question = type === "Behavioral" ? behavioral : design;
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const workspace = page.locator(".practice-session");
    const field = type === "Behavioral" ? page.getByLabel("Your response")
      : page.getByRole("textbox", { name: "Functional requirements", exact: true });
    // Compare what the candidate sees, ignoring labels that name the scope.
    const shape = () => workspace.evaluate(el => [...el.querySelectorAll("h2, h3, label, button, a, textarea, input, select, summary")]
      .filter(e => e.checkVisibility() && !/Company signals/.test(e.textContent!))
      .map(e => {
        const { font, color, padding } = getComputedStyle(e);
        const { width, height, x } = e.getBoundingClientRect();
        return [e.tagName, e.getAttribute("aria-label") ?? e.textContent, font, color, padding, width, height, x].join(" | ");
      }));
    const list = "/targets?" + new URLSearchParams({ company: company.id, view: "Questions", type, bankRole: role.id });
    await open(page, plan, list);
    const companyList = page.url();
    await button(question.text).click();
    await expect(workspace).toContainText("Cedar");
    await expect(page.getByLabel("Target level")).toHaveValue("Staff");
    if (type === "System design") await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
    const reference = await shape();
    await page.screenshot({ path: info.outputPath("company.png"), fullPage: true });
    await field.fill("Cedar answer");
    await button("Back to questions").click();
    await expect(page).toHaveURL(companyList);
    await expect(page.getByLabel("Filter by type")).toHaveValue(type);
    await expect(page.getByLabel("Filter by role")).toHaveValue(role.id);

    await page.goto("/practice?q=" + encodeURIComponent(question.text));
    await button("Practice: " + question.text).click();
    await expect(field).toHaveValue("");
    if (type === "System design") await expect(page.locator(".excalidraw canvas").first()).toBeVisible();
    await expect.poll(shape).toEqual(reference);
    await page.screenshot({ path: info.outputPath("bank.png"), fullPage: true });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await field.fill("Independent answer");
    await button("Submit answer").click();
    await expect(page.getByLabel("Search questions")).toHaveValue(question.text);
    await details(page, question.text);
    await page.getByText("Practice history (1)").click();
    await expect(page.locator("article")).toContainText("Independent answer");
    await button("View submission").click();
    await expect(page.getByText("Submitted", { exact: false }).or(page.getByText("Independent answer")).first()).toBeVisible();
    await button("Back to questions").click();
    await expect(page.getByLabel("Search questions")).toHaveValue(question.text);

    // An explicit company opens company scope without the role's draft.
    await openFilters(page);
    await page.getByLabel("Filter by company").selectOption("Cedar");
    await expect(page.locator("#bank-summary")).toContainText("Cedar");
    await button("Practice: " + question.text).click();
    await expect(field).toHaveValue("");
    await page.goto(list);
    await button(question.text).click();
    await expect(field).toHaveValue("Cedar answer");
    await button("Submit answer").click();
    await expect(page).toHaveURL(companyList);
    const saved = await page.evaluate((key): Plan => JSON.parse(localStorage.getItem(key)!), planKey);
    expect(saved.sessions).toMatchObject([{ question: { id: question.id }, finished: expect.any(String) }]);
    expect(saved.sessions![0].role).toBeUndefined();
    expect(saved.companies[0].sessions).toMatchObject([{ question: { id: question.id }, role: role.id, finished: expect.any(String) }]);
    expect(saved.companies[0].practice).toBeUndefined();
    expect(saved.questions).toEqual(plan.questions);
  });
}
