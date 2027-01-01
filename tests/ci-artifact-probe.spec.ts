import { expect, test } from "@playwright/test";

test("intentional CI artifact probe failure", async ({ page }) => {
  await page.goto("/");
  expect(await page.title()).toBe("intentional wrong title");
});

test("intentional CI artifact probe wait", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await new Promise((resolve) => setTimeout(resolve, 210_000));
});
