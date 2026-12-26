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
  await expect(field).toHaveAttribute("aria-activedescendant", "match-0");
  await field.press("Escape");
  await expect(field).toHaveAttribute("aria-expanded", "false");
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(field).toHaveValue("Stripe");
  await field.press("Enter");
  await expect(page.getByRole("heading", { name: "Stripe" })).toBeVisible();
  await expect(page.getByText(/No goal yet/).first()).toBeVisible();
  await page.getByText("All targets").click();
  await field.fill("Lakefield Labs");
  await page.getByText("Add target").click();
  await expect(
    page.getByRole("heading", { name: "Lakefield Labs" }),
  ).toBeVisible();
  await page.getByText("All targets").click();
  await fit(page);
  await page.screenshot({
    path: info.outputPath("shortlist.png"),
    fullPage: true,
  });
  const search = page.getByLabel("Search followed companies");
  await search.fill("harb");
  await expect(page.getByText("Lakefield Labs")).toHaveCount(0);
  await page.getByRole("button", { name: /Practice for Cedar Harbor/ }).click();
  await expect(page.getByRole("heading", { name: "Choose a question" })).toBeVisible();
  await expect(page).toHaveURL("/practice");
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
  await page.getByLabel("Company name").fill("Northstar");
  await page.getByText("Add target").click();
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
  await expect(page.getByText("Proficiency unassessed")).toHaveCount(3);
  await page.getByText("Start practice").click();
  await expect(page.getByText(/Goal 2030-03-01/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Goal 2030-03-01/)).toBeVisible();
  await page.getByLabel("Your response").fill("Check pending orders.");
  await page.getByText("Save attempt").click();
  await expect(page.getByText(/1 of 3 areas attempted/)).toBeVisible();
  await first.click();
  await expect(page.getByText("A sudden surge")).toBeVisible();
  await expect(page.getByText("Proficiency unassessed")).toHaveCount(3);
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
  await expect(page.getByText("Proficiency unassessed")).toHaveCount(3);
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
    await link("Practice").click();
    await expect(page.getByText(company, { exact: true })).toBeVisible();
    await link(focus + " · General practice").click();
    await expect(link(focus)).toHaveAttribute("aria-current", "page");
  }

  await page.goto("/targets");
  await page.getByLabel("Company name").fill("Cedar");
  await page.getByText("Add target").click();
  await link("All targets").click();
  await page.getByLabel("Company name").fill("Lakefield");
  await page.getByText("Add target").click();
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
