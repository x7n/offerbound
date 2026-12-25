import { expect, test } from "@playwright/test";

test("a company plan counts distinct areas and preserves responses", async ({
  page,
}, info) => {
  await page.goto("/");
  const coverage = page.getByText(/of 3 areas attempted/);
  await expect(coverage).toContainText("0 of 3");
  await page.screenshot({ path: info.outputPath("empty.png"), fullPage: true });
  await page.getByText("Add a target").click();
  await page.getByLabel("Company name").fill("Cedar Harbor");
  await page.getByRole("button", { name: "Save and practice" }).click();
  await page.getByText("A stalled rollout").click();
  await expect(page.getByLabel("Your response")).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(coverage).toContainText("Cedar Harbor · 0 of 3");
  for (const response of ["Pause rollout.", "Check orders before rollback."]) {
    await page.getByRole("link", { name: /Incident leadership/ }).click();
    await page.getByLabel("Your response").fill(response);
    await page.getByText("Save attempt").click();
    await expect(coverage).toContainText("1 of 3");
    await page.reload();
    await expect(coverage).toContainText("Cedar Harbor · 1 of 3");
    await page.locator("summary").first().click();
    await expect(page.getByText(response)).toBeVisible();
  }
  await expect(page.locator("summary")).toHaveCount(2);
  await expect(
    page.getByRole("link", { name: "Capacity planning To do" }),
  ).toBeVisible();
  await expect(
    page.getByText("Proficiency unassessed · Retention unknown"),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("reloaded.png"),
    fullPage: true,
  });
  await page.getByText("Targets", { exact: true }).click();
  await page.getByLabel("Company name").fill("Lakefield");
  await page.getByText("Save and practice").click();
  await expect(page.getByText("Choose a question")).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(coverage).toContainText("Lakefield · 0 of 3");
  await expect(page.locator("summary")).toHaveCount(0);
});

test("a failed write retains the draft and grants no coverage", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Storage full");
    };
  });
  await page.goto("/practice?question=recovery");
  const response = page.getByLabel("Your response");
  await response.fill("Compare write logs.");
  await page.getByText("Save attempt").click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Could not save" }),
  ).toBeVisible();
  await expect(response).toHaveValue("Compare write logs.");
  await expect(page.getByText("Save attempt")).toBeEnabled();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByText(/0 of 3/)).toBeVisible();
});

test("double-clicking save records one attempt and announces success", async ({
  page,
}) => {
  await page.goto("/practice?question=incident");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByLabel("Your response").fill("Pause rollout.");
  await page.getByText("Save attempt").dblclick();
  await expect(page.getByRole("status")).toHaveText("Attempt saved.");
  await expect(page.locator("summary")).toHaveCount(1);
  await page.reload();
  await expect(page.locator("summary")).toHaveCount(1);
  await expect(page.getByText("Attempt saved.")).toHaveCount(0);
});

test("a deleted target requires explicit draft reassignment", async ({
  page,
  context,
}) => {
  await page.goto("/targets");
  await page.getByLabel("Company name").fill("Lakefield");
  await page.getByText("Save and practice").click();
  await page.getByText("A stalled rollout").click();
  const draft = page.getByLabel("Your response");
  await draft.fill("Pause rollout.");
  const other = await context.newPage();
  await other.goto("/");
  await other.evaluate(() => localStorage.clear());
  await expect(page.getByText("Target unavailable")).toBeVisible();
  const save = page.getByText("Save attempt");
  await expect(save).toBeDisabled();
  await expect(draft).toHaveValue("Pause rollout.");
  await page.getByText("Move draft to independent practice").click();
  await expect(draft).toHaveValue("Pause rollout.");
  await save.click();
  await expect(
    page.getByText("Independent practice · 1 of 3 areas attempted"),
  ).toBeVisible();
  await page.reload();
  await page.locator("summary").click();
  await expect(page.getByText("Pause rollout.")).toBeVisible();
});
