import { expect, test } from "@playwright/test";
import type { Plan } from "../plan";

test("company prompts launch directly and keep practice in the chosen company", async ({ page }, info) => {
  const id = () => crypto.randomUUID();
  const cedar = id(), harbor = id();
  const shared = {
    id: id(), type: "Behavioral", text: "When did you change direction?",
    roles: [], detail: "Explain the outcome.", companies: [cedar, harbor],
  };
  const design = {
    ...shared, id: id(), type: "System design", text: "Design a delivery queue",
    detail: "Handle burst traffic.", companies: "all",
  };
  const coding = { ...shared, id: id(), type: "Coding", text: "Merge two lists" };
  const calls: string[] = [];
  await page.route("**/local-assessment", route => {
    calls.push(route.request().url());
    return route.abort();
  });
  await page.goto("/targets");
  await page.evaluate(companies => localStorage.setItem("offerbound.plan.v2",
    JSON.stringify({ companies, selected: companies[0].id, attempts: [] })), [
    { id: cedar, name: "Cedar", roles: [], questions: [shared, design, coding] },
    { id: harbor, name: "Harbor", roles: [] },
  ]);
  await page.reload();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const link = (name: string) => page.getByRole("link", { name, exact: true });
  const state = () => page.evaluate((): Plan => JSON.parse(localStorage.getItem("offerbound.plan.v2")!));
  const workspace = page.locator(".practice-session");
  for (const company of ["Cedar", "Harbor"]) {
    await page.getByRole("link", { name: new RegExp(company + ".*View company") }).click();
    await link("Questions").click();
    await page.getByText(coding.text, { exact: true }).click();
    await expect(workspace).toHaveCount(0);
    await expect(button(coding.text)).toHaveCount(0);
    await page.getByLabel("Filter by type").selectOption("Behavioral");
    await button(shared.text).click();
    await expect(workspace.getByRole("heading", { name: shared.text })).toBeInViewport();
    await expect(workspace).toContainText(company);
    const response = page.getByLabel("Your response");
    await expect(response).toBeInViewport();
    await expect(response).toHaveValue("");
    if (company === "Cedar")
      await page.screenshot({ path: info.outputPath("behavioral-start.png") });
    await page.getByLabel("Target level").selectOption("Senior");
    await response.fill(company + " example");
    await button("Back to questions").click();
    await expect(page.getByLabel("Filter by type")).toHaveValue("Behavioral");
    await button(shared.text).click();
    await expect(response).toHaveValue(company + " example");
    await button("Submit answer").click();
    await page.getByText("Practice history (1)").click();
    await expect(page.getByText(company + " example")).toBeVisible();
    if (company === "Cedar") await link("All targets").click();
  }
  const plan = await state();
  expect(plan.selected).toBe(harbor);
  for (const company of plan.companies) {
    expect(company.sessions).toHaveLength(1);
    expect(company.sessions![0]).toMatchObject({
      question: { id: shared.id }, answer: company.name + " example",
    });
  }
  await page.getByLabel("Filter by type").selectOption("System design");
  const questions = page.url();
  await button(design.text).click();
  await expect(workspace.getByRole("heading", { name: design.text })).toBeInViewport();
  const steps = page.getByRole("navigation", { name: "Design steps" });
  const names = ["Requirements & scale", "Entities & interfaces", "High-level architecture", "Deep dives"];
  await expect(steps.getByRole("link")).toHaveCount(names.length);
  await expect(page.getByLabel("Functional requirements", { exact: true })).toBeInViewport();
  await page.screenshot({ path: info.outputPath("design-start.png") });
  const fields = ["Functional requirements", "Core entities", "Design notes", "Deep dives"];
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  for (const [index, name] of names.entries()) {
    const jump = steps.getByRole("link").nth(index);
    await expect(jump).toHaveAccessibleName(name);
    await jump.click();
    await expect(workspace.getByRole("heading", { name: new RegExp(name) })).toBeInViewport();
    await field(fields[index]).fill("Answer for " + name);
  }
  for (const i of [2, 1, 0]) {
    await page.getByRole("link", { name: "Previous · " + names[i], exact: true }).click();
    await expect(page.locator(":target > h3")).toContainText(names[i]);
  }
  for (const name of names.slice(1)) {
    await page.getByRole("link", { name: "Next · " + name, exact: true }).click();
    await expect(page.locator(":target > h3")).toContainText(name);
  }
  await steps.getByRole("link", { name: "Requirements" }).click();
  await field("Non-functional requirements").fill("Deliver within five minutes");
  await field("Out of scope").fill("Billing");
  await expect(workspace.locator("aside")).toContainText("Deliver within five minutes");
  await expect(field(fields[0])).toHaveValue("Answer for " + names[0]);
  await button("Back to questions").click();
  await expect(page).toHaveURL(questions);
  await expect(page.getByLabel("Filter by type")).toHaveValue("System design");
  await page.reload();
  await button(design.text).click();
  for (const [index, name] of names.entries())
    await expect(field(fields[index])).toHaveValue("Answer for " + name);
  await expect(field("Out of scope")).toHaveValue("Billing");
  await link("Question Bank").click();
  await expect(page.getByRole("heading", { name: "Question Bank" })).toBeVisible();
  await button("Practice: " + shared.text).click();
  await expect(page.getByLabel("Your response")).toBeEditable();
  expect(calls).toEqual([]);
});
