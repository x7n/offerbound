import { expect, test } from "@playwright/test";
import type { Plan } from "../plan";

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
  await expect(button(prompt)).toBeVisible();
  expect((await state()).companies).toHaveLength(0);
  const question = (await state()).questions![0];
  await page.evaluate(({ key, companies, lake }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...plan, companies, selected: lake }));
  }, { key, companies, lake });
  await page.reload();
  await expect(row).toHaveCount(1);
  await expect(page.getByRole("navigation", {name:"Sections"}).locator('[aria-current]')).toHaveText("Question Bank");
  await expect(button(coding.text)).toHaveCount(0);
  await expect(page.getByText(coding.text)).toBeVisible();
  await page.screenshot({ path: info.outputPath("bank.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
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
  await type.selectOption("Behavioral");
  await expect(page.getByText(coding.text)).toHaveCount(0);
  await category.selectOption("collaboration");
  await expect(page.locator("article")).toHaveCount(1);
  const url = page.url();
  await click(prompt);
  await answer.fill("Independent draft");
  const today = await page.context().newPage();
  await today.goto("/");
  await today.getByRole("link", { name: "Resume draft" }).click();
  await expect(today).toHaveURL(/\/practice\?draft=/);
  await expect(today.getByLabel("Your response")).toHaveValue("Independent draft");
  await today.close();
  await page.goBack();
  await expect(page).toHaveURL(url);
  await click(prompt);
  await expect(answer).toHaveValue("Independent draft");
  await page.reload();
  await expect(answer).toHaveValue("Independent draft");
  await click("Submit answer");
  await expect(page).toHaveURL(url);
  await company.selectOption(cedar);
  await expect(category).toHaveValue("collaboration");
  await expect(page.getByText(/Practice history/)).toHaveCount(0);
  await click(prompt);
  await expect(answer).toHaveValue("");
  await answer.fill("Cedar example");
  await click("Submit answer");
  await page.getByText("Practice history (1)").click();
  await expect(row).toContainText("Cedar example");
  await expect(row).not.toContainText("Independent draft");
  await company.selectOption(lake);
  await expect(page.getByText(/Practice history/)).toHaveCount(0);
  await company.selectOption("");
  await page.getByText("Practice history (1)").click();
  await expect(row).toContainText("Independent draft");
  await type.selectOption("System design");
  await expect(category).toHaveValue("");
  await click(design.text);
  const field = page.getByRole("textbox", { name: "Functional requirements", exact: true });
  await field.fill("Receive new messages");
  await page.getByRole("link", { name: "Entities & interfaces", exact: true }).click();
  await page.getByLabel("Core entities", { exact: true }).fill("Message");
  await click("Back to questions");
  await expect(type).toHaveValue("System design");
  await click(design.text);
  await expect(field).toHaveValue("Receive new messages");
  await click("Submit answer");
  await type.selectOption("Behavioral");
  await expect(button(legacy.text)).toHaveCount(0);
  await page.locator("article").filter({ hasText: legacy.text }).getByRole("button", { name: /Engineer/ }).click();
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
  await expect(button("Revised wording")).toBeVisible();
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
  await page.getByText("A stalled rollout").click();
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
});

test("changing question type keeps evaluation fields specific to the saved format", async ({ page }) => {
  await page.goto("/practice");
  const dialog = page.getByRole("dialog");
  const type = dialog.getByLabel("Question type");
  const edit = () => page.getByRole("button", { name: "Edit question", exact: true }).click();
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
  const edit = () => page.getByRole("button", { name: "Edit question", exact: true }).click();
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
  await page.locator("article").filter({ hasText: "Design a shared notebook" }).getByText("Edit question").click();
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
