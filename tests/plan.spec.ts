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
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.getByText(/0 of 3/)).toBeVisible();
});
