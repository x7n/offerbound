import { test, expect, type Page } from "@playwright/test";
import { questions } from "../plan";

const key = "offerbound.plan.v2";
async function fit(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
async function goal(page: Page, date: string, hours: string) {
  await page.getByRole("button", { name: "Set a goal" }).click();
  await expect(page.getByLabel("Ready by")).toBeFocused();
  await page.getByLabel("Ready by").fill(date);
  await page.getByLabel("Hours per week").fill(hours);
  await page.getByText("Save goal").click();
  await expect(page.locator("time")).toHaveAttribute("datetime", date);
}
async function addRole(page: Page, title: string, level = "") {
  await page.getByRole("button", { name: "Add role" }).click();
  await page.getByLabel("Role title").fill(title);
  if (level) {
    await page.getByLabel("Level (optional)").fill(level);
    await page.getByLabel("Location (optional)").fill("Remote");
  }
  await page.getByText("Save role").click();
  await expect(page.locator(".scopes [aria-current]")).toContainText(title);
}

test("keyboard lookup, private names and searchable shortlist preserve legacy IDs", async ({
  page,
}, info) => {
  await page.goto("/targets");
  const id = crypto.randomUUID();
  const attempt = {
    id: crypto.randomUUID(),
    company: id,
    question: "incident",
    prompt: questions[0].prompt,
    response: "Old response",
    date: new Date().toISOString(),
  };
  await page.evaluate(
    ({ id, attempt, key }) =>
      localStorage.setItem(
        key,
        JSON.stringify({
          companies: [
            { name: "Cedar   Harbor", id },
            { name: "App", id: crypto.randomUUID() },
          ],
          selected: id,
          attempts: [attempt],
        }),
      ),
    { id, attempt, key: "offerbound.plan.v1" },
  );
  await page.reload();
  await page.getByText("Add target").click();
  const field = page.getByLabel("Company name");
  await field.fill(" cedar harbor ");
  await field.press("Enter");
  await expect(page.getByText(/Already on your list/)).toBeVisible();
  for (const method of ["keyboard", "pointer"]) {
    await field.fill("App");
    await field.press("Enter");
    await expect(page.getByText(/Already on your list/)).toBeVisible();
    if (method === "keyboard") {
      await field.press("ArrowDown");
      await field.press("Enter");
    } else {
      await page.getByRole("option", { name: "Apple" }).click();
    }
    await expect(field).toHaveValue("Apple");
    await expect(field).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByText(/Already on your list/)).toHaveCount(0);
  }
  await field.fill("stri");
  await field.press("ArrowDown");
  await expect(field).toHaveAttribute("aria-activedescendant", /-0$/);
  await field.press("Escape");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(field).toHaveValue("Stripe");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: "Stripe" })).toBeVisible();
  await expect(page.getByText(/No goal yet/).first()).toBeVisible();
  await page.getByText("All targets").click();
  await page.getByText("Add target").click();
  await field.fill("Lakefield Labs");
  await page.getByText("Save target").click();
  await expect(
    page.getByRole("heading", { name: "Lakefield Labs" }),
  ).toBeVisible();
  await page.getByText("All targets").click();
  const search = page.getByLabel("Search targets");
  await expect(search).toBeVisible();
  await fit(page);
  await page.screenshot({
    path: info.outputPath("shortlist.png"),
    fullPage: true,
  });
  await search.fill("harb");
  await expect(page.getByText("Lakefield Labs")).toHaveCount(0);
  await page.getByRole("button", { name: /Practice for Cedar Harbor/ }).click();
  await expect(
    page.getByRole("heading", { name: "Question Bank" }),
  ).toBeVisible();
  await expect(page).toHaveURL("/practice?company=" + id);
  await page.goBack();
  await expect(search).toHaveValue("harb");
  await expect(page.getByText("Lakefield Labs")).toHaveCount(0);
  await page.getByRole("link", { name: /Cedar Harbor/ }).click();
  await expect(page.getByText(/Practice coverage/)).toContainText("1 of 3");
  await expect(page).toHaveURL("/targets?company=" + id);
  await page.goBack();
  await expect(search).toHaveValue("harb");
  await expect(page.getByText("Lakefield Labs")).toHaveCount(0);
  await page.goForward();
  await expect(page.getByText(/Practice coverage/)).toContainText("1 of 3");
  await goal(page, "2030-10-11", "3");
  await expect(
    page.getByText("Incident leadership has no saved response for the current goal."),
  ).toBeVisible();
  await expect(page.getByText(/Practice coverage/)).toContainText("0 of 3");
  await page.getByText("All targets").click();
  await expect(page).toHaveURL("/targets");
  await expect(search).toHaveValue("harb");
  await expect(page.getByText("Lakefield Labs")).toHaveCount(0);
  await page.reload();
  await expect(search).toHaveValue("");
  await expect(page.getByText("Lakefield Labs")).toBeVisible();
  const saved = await page.evaluate(
    (k) => JSON.parse(localStorage.getItem(k)!),
    key,
  );
  expect(saved.companies).toHaveLength(4);
  expect(saved.companies[0].id).toBe(id);
  expect(saved.attempts[0]).toMatchObject(attempt);
});

test("role goals isolate real practice, preserve scope on reload and show only matching feedback", async ({
  page,
}, info) => {
  await page.goto("/targets");
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Northstar");
  await page.getByText("Save target").click();
  await goal(page, "2030-02-01", "2");
  await addRole(page, "Platform Engineer", "Staff");
  await goal(page, "2030-03-01", "3.5");
  await addRole(page, "Reliability Engineer");
  await goal(page, "2030-04-01", "6");
  await page.reload();
  await expect(page.getByText(/6 hours per week/)).toBeVisible();
  const first = page.getByRole("link", {
    name: /Platform Engineer · Level: Staff · Location: Remote/,
  });
  await first.click();
  await expect(page.getByText(/3.5 hours per week/)).toBeVisible();
  await expect(
    page.locator(".area").getByText("Proficiency unassessed"),
  ).toHaveCount(3);
  await page.getByText("Start practice").click();
  await expect(page.getByText(/Goal 2030-03-01/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Goal 2030-03-01/)).toBeVisible();
  await page.getByLabel("Your response").fill("Check pending orders.");
  await page.getByText("Save attempt").click();
  await expect(page.getByText(/1 of 3 areas attempted/)).toBeVisible();
  await first.click();
  await expect(page.getByText("A sudden surge")).toBeVisible();
  await expect(
    page.locator(".area").getByText("Proficiency unassessed"),
  ).toHaveCount(3);
  await page.evaluate(
    ({ key, rubric }) => {
      const plan = JSON.parse(localStorage.getItem(key)!);
      const a = plan.attempts[0];
      const record = {
        id: crypto.randomUUID(),
        version: "1",
        provider: "codex",
        engine: "synthetic",
        assistance: "With assistance",
        date: new Date().toISOString(),
        outcome: "Completed",
        usage: {},
        feedback: { finding: "Checked orders.", exercise: "Try again." },
        evidence: { question: a.prompt, answer: a.response, rubric },
      };
      a.assessments = [
        {
          ...record,
          evidence: { ...record.evidence, answer: "Different answer" },
          feedback: { ...record.feedback, finding: "Unrelated feedback." },
        },
      ];
      localStorage.setItem(key, JSON.stringify(plan));
    },
    { key, rubric: questions[0].rubric },
  );
  await page.reload();
  await expect(
    page.locator(".area").getByText("Proficiency unassessed"),
  ).toHaveCount(3);
  await page.evaluate((k) => {
    const plan = JSON.parse(localStorage.getItem(k)!);
    const a = plan.attempts[0];
    a.assessments[0].evidence.answer = a.response;
    a.assessments[0].feedback.finding = "Checked orders.";
    localStorage.setItem(k, JSON.stringify(plan));
  }, key);
  await page.reload();
  await expect(page.getByText("Checked orders.")).toBeVisible();
  await expect(page.getByText(/With assistance/)).toBeVisible();
  await fit(page);
  await page.screenshot({ path: info.outputPath("role.png"), fullPage: true });
  await page.getByRole("link", { name: "Reliability Engineer" }).click();
  await expect(page.getByText(/Practice coverage/)).toContainText("0 of 3");
  await expect(page.getByText("Checked orders.")).toHaveCount(0);
  await page.getByRole("link", { name: "Whole company" }).click();
  await expect(page.getByText(/2 hours per week/)).toBeVisible();
  await expect(page.getByText(/Practice coverage/)).toContainText("0 of 3");
  await page.getByText("All targets").click();
  await page.getByRole("link", { name: "Platform Engineer · Staff" }).click();
  await expect(page.getByText(/Practice coverage/)).toContainText("1 of 3");
  await expect(page.getByText(/1 assessed attempt/).first()).toBeVisible();
  await page.getByText("All targets").click();
  await page.getByRole("link", { name: "Reliability Engineer" }).click();
  await expect(page.getByText(/Practice coverage/)).toContainText("0 of 3");
  await page.getByText("All targets").click();
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  await fit(page);
});

test("Today and Practice follow explicit scope switches, including after a failed save", async ({
  page,
}) => {
  const link = (name: string) => page.getByRole("link", { name, exact: true });
  async function checkScope(company: string, focus: string) {
    await link("Today").click();
    await expect(link(company + " · Switch")).toBeVisible();
    await expect(link(focus + " · View readiness")).toBeVisible();
    await link("Question Bank").click();
    // The bank stays independent until a company is chosen there or carried in.
    await expect(page.locator("#bank-summary")).toContainText("Independent practice");
    await link("Today").click();
    await link("All questions").click();
    await expect(page.locator("#bank-summary")).toContainText(
      company + (focus === "Whole company" ? "" : " · " + focus));
    await link("Today").click();
    await link(focus + " · View readiness").click();
    await expect(link(focus)).toHaveAttribute("aria-current", "page");
  }

  await page.goto("/targets");
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Cedar");
  await page.getByText("Save target").click();
  await link("All targets").click();
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Lakefield");
  await page.getByText("Save target").click();
  await page.getByRole("button", { name: "Add role" }).click();
  await page.getByLabel("Role title").fill("Engineer");
  await page.getByLabel("Location (optional)").fill("Remote");
  await page.getByRole("button", { name: "Save role" }).click();
  const remote = "Role: Engineer · Location: Remote";
  await expect(link(remote)).toBeVisible();
  await addRole(page, "Engineer · Remote");
  const literal = link('Role: "Engineer · Remote"');
  await expect(literal).toHaveAttribute("aria-current", "page");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function () {
      Storage.prototype.setItem = original;
      throw new Error("Storage full");
    };
  });
  await link(remote).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Could not save",
  );
  await expect(literal).toHaveAttribute("aria-current", "page");
  await link(remote).click();
  await expect(link(remote)).toHaveAttribute("aria-current", "page");
  await checkScope("Lakefield", remote);
  await link("Whole company").click();
  await expect(link("Whole company")).toHaveAttribute("aria-current", "page");
  await checkScope("Lakefield", "Whole company");
  await link("All targets").click();
  await page.getByRole("link", { name: /Cedar/ }).click();
  await expect(page.getByRole("heading", { name: "Cedar" })).toBeVisible();
  await checkScope("Cedar", "Whole company");
});

test("company composer, fresh readiness and grounded role suggestions", async ({
  page,
}, info) => {
  await page.goto("/targets");
  const open = page.getByRole("button", { name: "Add target" });
  const company = page.getByLabel("Company name");
  await expect(company).toHaveCount(0);
  await open.press("Enter");
  await expect(company).toBeFocused();
  await company.fill("Cedar");
  await company.dispatchEvent("keydown", { key: "Escape", isComposing: true });
  await expect(company).toHaveValue("Cedar");
  await page.getByText("Cancel").click();
  await expect(open).toBeFocused();
  await open.press("Enter");
  await expect(company).toHaveValue("");
  await company.press("Escape");
  await expect(open).toBeFocused();
  await open.click();
  await company.fill("Airbnb");
  await page.getByText("Save target").click();
  await expect(page.getByRole("heading", { name: "Airbnb" })).toBeFocused();
  // The first screen now starts with the company setup guide.
  await expect(page.getByRole("heading", { name: "Get started" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Add role" })).toBeInViewport();
  await expect(page.getByText("No goal yet", { exact: true })).toBeVisible();
  await expect(page.getByText("Proficiency unassessed")).toBeVisible();
  await expect(page.getByText("Set a goal")).toHaveCount(1);
  await fit(page);
  await page.screenshot({ path: info.outputPath("fresh.png"), fullPage: true });
  await page.getByText("All targets").click();
  await expect(page.locator("article")).toContainText("No roles yet");
  await page.getByRole("link", { name: /Airbnb/ }).click();
  const title = page.getByRole("combobox", { name: "Role title" });
  await page.getByRole("button", { name: "Add role" }).click();
  await expect(title).toBeFocused();
  await title.fill("soft");
  await expect(page.getByRole("option").first()).toContainText(
    "General suggestion",
  );
  await title.press("ArrowDown");
  await title.press("Escape");
  await expect(title).toBeFocused();
  await title.press("ArrowDown");
  await title.press("Enter");
  await expect(title).toHaveValue("Software Engineer");
  await expect(page.getByLabel("Level (optional)")).toHaveValue("");
  await page.getByLabel("Location (optional)").fill("Toronto");
  await page.getByText("Save role").click();
  await page.getByText("Edit role").click();
  await title.fill("plat");
  await page.getByRole("option", { name: /Platform Engineer/ }).click();
  await expect(page.getByLabel("Location (optional)")).toHaveValue("Toronto");
  await page.getByText("Save role").click();
  await expect(page.locator(".scopes [aria-current]")).toContainText(
    "Platform Engineer",
  );
  await page.getByRole("button", { name: "Add role" }).click();
  await title.fill("eng");
  await title.press("ArrowUp");
  await expect(page.getByRole("option", { selected: true })).toBeInViewport();
  await expect(page.getByRole("option").first()).toContainText(
    "Platform Engineer",
  );
  await expect(page.getByRole("option").first()).toContainText(
    "Saved at this company",
  );
  await page.screenshot({ path: info.outputPath("roles.png"), fullPage: true });
  await title.fill("Cloud Systems Builder");
  await page.getByText("Save role").click();
  await expect(page.locator(".scopes [aria-current]")).toContainText(
    "Cloud Systems Builder",
  );
  await page.reload();
  await expect(page.locator(".scopes [aria-current]")).toContainText(
    "Cloud Systems Builder",
  );
  await page.getByText("All targets").click();
  await expect(page.locator("article")).toContainText("Platform Engineer");
  await expect(page.locator("article")).toContainText("Cloud Systems Builder");
  await fit(page);
  await page.screenshot({
    path: info.outputPath("companies.png"),
    fullPage: true,
  });
});

test("switching targets in another tab does not move an open starter draft", async ({
  page,
  context,
}) => {
  const targets = await context.newPage();
  await targets.goto("/targets");
  await targets.getByText("Add target").click();
  await targets.getByLabel("Company name").fill("Cedar");
  await targets.getByText("Save target").click();
  await targets.getByRole("heading", { name: "Cedar" }).waitFor();
  const draft = await context.newPage();
  await draft.goto("/practice?question=incident");
  await draft.getByLabel("Your response").fill("Pause rollout.");

  await targets.getByText("All targets").click();
  await targets.getByText("Add target").click();
  await targets.getByLabel("Company name").fill("Lakefield");
  await targets.getByText("Save target").click();
  await addRole(targets, "Engineer");
  await goal(targets, "2030-03-01", "3");
  await page.goto(targets.url());
  await page.getByText("Start practice").click();
  await expect(page.getByText("Role: Engineer · Goal 2030-03-01")).toBeVisible();
  await expect(page.getByLabel("Your response")).toBeVisible();
  await targets.getByRole("link", { name: "Whole company" }).click();
  await expect(targets.locator(".scopes [aria-current]")).toHaveText("Whole company");
  await expect(page.getByText("Role: Engineer · Goal 2030-03-01")).toBeVisible();
  await expect(draft.getByText("Cedar", { exact: true })).toBeVisible();
  await expect(draft.getByLabel("Your response")).toHaveValue("Pause rollout.");
});

test("correcting either optional field clears duplicate roles on add and edit", async ({
  page,
}) => {
  await page.goto("/targets");
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Cedar");
  await page.getByText("Save target").click();
  await addRole(page, "Cloud Engineer");
  const duplicate = page.getByText("This role is already saved.");
  await page.getByRole("button", { name: "Add role" }).click();
  await page.getByLabel("Role title").fill(" Cloud   Engineer ");
  await page.getByText("Save role").click();
  await expect(duplicate).toBeVisible();
  await page.getByLabel("Level (optional)").fill(" Senior   Staff ");
  await expect(duplicate).toHaveCount(0);
  await page.getByText("Save role").click();
  const current = page.locator(".scopes [aria-current]");
  await expect(current).toHaveText("Role: Cloud Engineer · Level: Senior Staff");
  await page.getByText("Edit role").click();
  await page.getByLabel("Level (optional)").clear();
  await page.getByText("Save role").click();
  await expect(duplicate).toBeVisible();
  await page.getByLabel("Location (optional)").fill(" New   York ");
  await expect(duplicate).toHaveCount(0);
  await page.getByText("Save role").click();
  await expect(current).toHaveText("Role: Cloud Engineer · Location: New York");
});

for (const [field, value] of [
  ["Role title", "Manager"],
  ["Level (optional)", "Senior"],
  ["Location (optional)", "Toronto"],
]) {
  test(`changing ${field} in another tab requires draft reassignment`, async ({
    page,
    context,
  }) => {
    await page.goto("/targets");
    await page.getByText("Add target").click();
    await page.getByLabel("Company name").fill("Cedar");
    await page.getByText("Save target").click();
    await addRole(page, "Engineer", "Staff");
    await goal(page, "2030-03-01", "3");
    const editor = await context.newPage();
    await editor.goto(page.url());
    if (field === "Level (optional)") {
      await page.goto("/practice?question=incident");
    } else {
      await page.getByText("Start practice").click();
    }
    const draft = page.getByLabel("Your response");
    await draft.fill("Pause rollout.");
    const save = page.getByText("Save attempt");
    await expect(save).toBeEnabled();
    await editor.getByText("Edit role").click();
    await editor.getByLabel(field).fill(value);
    await editor.getByText("Save role").click();
    await expect(save).toBeDisabled();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "Role: Engineer · Level: Staff · Location: Remote",
    );
    await expect(draft).toHaveValue("Pause rollout.");
    await page.getByText("Move draft to independent practice").click();
    await expect(draft).toHaveValue("Pause rollout.");
    await save.click();
    await expect(page.getByText("Attempt saved.")).toBeVisible();
    const attempts = await page.evaluate(
      (k) => JSON.parse(localStorage.getItem(k)!).attempts,
      key,
    );
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ company: null, response: "Pause rollout." });
    expect(attempts[0]).not.toHaveProperty("role");
    expect(attempts[0]).not.toHaveProperty("goal");
  });
}

for (const [action, field, value] of [
  ["Set a goal", "Role title", "Manager"],
  ["Edit goal", "Level (optional)", "Senior"],
  ["Edit role", "Location (optional)", "Toronto"],
]) {
  test(`${action} preserves the draft and blocks saving after a remote role change`, async ({
    page,
    context,
  }) => {
    await page.goto("/targets");
    await page.getByText("Add target").click();
    await page.getByLabel("Company name").fill("Cedar");
    await page.getByText("Save target").click();
    await addRole(page, "Engineer", "Staff");
    if (action === "Edit goal") await goal(page, "2030-03-01", "3");

    const editor = await context.newPage();
    await editor.goto(page.url());
    const open = page.getByRole("button", { name: action });
    await open.click();
    const dialog = page.getByRole("dialog");
    const editing = action === "Edit role";
    const entries = editing
      ? [
          ["Role title", "Architect"],
          ["Level (optional)", "Principal"],
        ]
      : [
          ["Ready by", "2031-04-02"],
          ["Hours per week", "7"],
        ];
    for (const [label, entry] of entries)
      await dialog.getByLabel(label).fill(entry);

    await editor.getByText("Edit role").click();
    await editor.getByLabel(field).fill(value);
    await editor.getByText("Save role").click();
    await expect(dialog.getByRole("alert")).toContainText(/cancel.*reopen/i);
    const save = dialog.getByText(editing ? "Save role" : "Save goal");
    await expect(save).toBeDisabled();
    await dialog.getByLabel(entries[1][0]).press("Enter");
    for (const [label, entry] of entries)
      await expect(dialog.getByLabel(label)).toHaveValue(entry);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator(".scopes [aria-current]")).toContainText(value);
    await open.click();
    if (editing) {
      await expect(dialog.getByLabel(field)).toHaveValue(value);
      await expect(dialog.getByLabel("Role title")).toHaveValue("Engineer");
    } else {
      await expect(dialog).toContainText(value);
      await expect(dialog.getByLabel("Ready by")).toHaveValue(
        action === "Edit goal" ? "2030-03-01" : "",
      );
    }
    await expect(save).toBeEnabled();
  });
}

for (const scope of ["company", "role"]) {
  for (const action of ["Set a goal", "Edit goal"]) {
    test(`${scope} ${action} keeps both the local draft and the other tab's saved goal`, async ({
      page,
      context,
    }) => {
      await page.goto("/targets");
      await page.getByText("Add target").click();
      await page.getByLabel("Company name").fill("Cedar");
      await page.getByText("Save target").click();
      if (scope === "role") await addRole(page, "Engineer");
      if (action === "Edit goal") await goal(page, "2030-03-01", "3");

      await page.getByRole("button", { name: action }).click();
      const dialog = page.getByRole("dialog");
      const date = dialog.getByLabel("Ready by");
      const hours = dialog.getByLabel("Hours per week");
      await date.fill("2031-04-02");
      await hours.fill("7");

      const editor = await context.newPage();
      await editor.goto(page.url());
      await editor.getByRole("button", { name: action }).click();
      const savedDate = scope === "company" ? "2032-05-03" : "2030-03-01";
      const savedHours = scope === "company" ? "3" : "6";
      await editor.getByLabel("Ready by").fill(savedDate);
      await editor.getByLabel("Hours per week").fill(savedHours);
      await editor.getByText("Save goal").click();

      await expect(dialog.getByRole("alert")).toContainText(
        /goal changed.*cancel.*reopen/i,
      );
      await expect(dialog.getByText("Save goal")).toBeDisabled();
      await hours.press("Enter");
      await expect(date).toHaveValue("2031-04-02");
      await expect(hours).toHaveValue("7");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Edit goal" }).click();
      await expect(date).toHaveValue(savedDate);
      await expect(hours).toHaveValue(savedHours);
      await expect(dialog.getByText("Save goal")).toBeEnabled();
    });
  }
}

for (const action of ["Set a goal", "Edit goal"]) {
  test(`Edit role keeps the draft when another tab uses ${action}`, async ({
    page,
    context,
  }) => {
    await page.goto("/targets");
    await page.getByText("Add target").click();
    await page.getByLabel("Company name").fill("Cedar");
    await page.getByText("Save target").click();
    await addRole(page, "Engineer");
    if (action === "Edit goal") await goal(page, "2030-03-01", "3");

    const edit = page.getByRole("button", { name: "Edit role" });
    await edit.click();
    const dialog = page.getByRole("dialog");
    const title = dialog.getByLabel("Role title");
    await title.fill("Manager");
    const level = dialog.getByLabel("Level (optional)");
    await level.fill("Senior");

    const editor = await context.newPage();
    await editor.goto(page.url());
    await editor.getByRole("button", { name: action }).click();
    await editor.getByLabel("Ready by").fill("2030-03-01");
    await editor.getByLabel("Hours per week").fill("6");
    await editor.getByText("Save goal").click();

    await expect(dialog.getByRole("alert")).toContainText(
      /goal changed.*cancel.*reopen/i,
    );
    const save = dialog.getByRole("button", { name: "Save role" });
    await expect(save).toBeDisabled();
    await level.press("Enter");
    await expect(title).toHaveValue("Manager");
    await expect(level).toHaveValue("Senior");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator(".goal-status")).toContainText("6 hours per week");
    await edit.click();
    await expect(title).toHaveValue("Engineer");
    await expect(level).toHaveValue("");
    await expect(save).toBeEnabled();
  });
}

test("shortlist navigation and company entry replace stale alerts", async ({
  page,
}) => {
  await page.goto("/targets");
  await page.getByText("Add target").click();
  const field = page.getByLabel("Company name");
  await field.fill("App");
  await page.getByText("Save target").click();
  await addRole(page, "Builder");
  await addRole(page, "Manager");
  await page.getByText("All targets").click();
  await page.getByText("Add target").click();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage full", "QuotaExceededError");
    };
  });
  const alert = page.getByRole("main").getByRole("alert");
  await field.fill("App");
  for (const action of [
    page.getByRole("link", { name: /View company/ }),
    page.getByRole("link", { name: /Builder/ }),
    page.getByRole("button", { name: /Practice for App/ }),
    page.getByText("Independent practice"),
  ]) {
    await field.press("Enter");
    await expect(alert).toHaveText(/Already on your list/);
    await action.click();
    await expect(alert).toHaveText(/Could not save/);
  }
  await field.fill("Ap");
  await expect(alert).toHaveCount(0);
  for (const method of ["keyboard", "pointer"]) {
    await page.getByText("Independent practice").click();
    await expect(alert).toHaveText(/Could not save/);
    await field.press("ArrowDown");
    if (method === "keyboard") await field.press("Enter");
    else await page.getByRole("option", { name: "Apple" }).click();
    await expect(field).toHaveValue("Apple");
    await expect(alert).toHaveCount(0);
  }
});

for (const action of ["Add role", "Edit role"]) {
  test(`${action} follows the highlighted title across tab edits`, async ({
    page,
    context,
  }) => {
    await page.goto("/targets");
    await page.getByText("Add target").click();
    await page.getByLabel("Company name").fill("Cedar");
    await page.getByText("Save target").click();
    await addRole(page, "Cloud Architect");
    await addRole(page, "Cloud Systems Builder");
    await addRole(page, "Engineer");
    const other = await context.newPage();
    await other.goto(page.url());
    await page.getByRole("button", { name: action }).click();
    const title = page.getByLabel("Role title");
    await title.fill("Clo");
    await title.press("ArrowUp");
    const selected = page.getByRole("option", { selected: true });
    await expect(selected).toContainText("Cloud Systems Builder");
    for (const [from, to] of [
      ["Cloud Architect", "Architect"],
      ["Cloud Systems Builder", "Manager"],
    ]) {
      const scope = other.getByRole("link", { name: "Role: " + from });
      await scope.click();
      await expect(scope).toHaveAttribute("aria-current", "page");
      await other.getByText("Edit role").click();
      await other.getByLabel("Role title").fill(to);
      await other.getByText("Save role").click();
      await expect(
        page.getByRole("option", { name: new RegExp(from) }),
      ).toHaveCount(0);
      await title.press("Enter");
      if (to === "Architect") {
        await expect(title).toHaveValue("Cloud Systems Builder");
        await title.fill("Clo");
        await title.press("ArrowDown");
        await expect(selected).toContainText("Cloud Systems Builder");
      }
    }
    await expect(title).toHaveValue("Clo");
    await title.press("Enter");
    await expect(page.locator(".scopes [aria-current]")).toHaveText("Role: Clo");
  });
}
