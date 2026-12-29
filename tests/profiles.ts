import { expect, type Locator, type Page } from "@playwright/test";

export async function namedProfiles(page: Page) {
  return page.evaluate(() => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    const [test] = plan.tests;
    plan.profiles = ["Alternate", "Preferred"].map((name) => ({
      id: crypto.randomUUID(),
      provider: test.provider,
      engine: test.engine,
      name,
    }));
    plan.defaultProfile = plan.profiles[1].id;
    plan.tests = plan.profiles.map(({ id, name }: { id: string; name: string }) => ({
      ...test,
      id: crypto.randomUUID(),
      profileId: id,
      profileName: name,
    }));
    localStorage.setItem(key, JSON.stringify(plan));
    return plan.profiles[0].id as string;
  });
}

export async function changeDefault(page: Page) {
  await expect(page.getByText(/Default model · Preferred · Codex · gpt-6.2-sol/)).toBeVisible();
  await page.getByRole("link", { name: "Change in Settings" }).click();
  await page.getByRole("region", { name: "Alternate" }).getByText("Set as default").click();
  await page.goBack();
  await expect(page.getByText(/Default model · Alternate · Codex · gpt-6.2-sol/)).toBeVisible();
}

export async function overrideDefault(picker: Locator) {
  await expect(picker.locator("option:checked")).toHaveText("Preferred · Codex · gpt-6.2-sol");
  await picker.selectOption({ label: "Alternate · Codex · gpt-6.2-sol" });
}

export async function recoverModel(page: Page) {
  await page.evaluate(() => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    const [alternate, preferred] = plan.tests;
    const start = Date.parse(alternate.date);
    plan.tests.unshift(
      { ...preferred, id: crypto.randomUUID(), date: new Date(start + 2).toISOString() },
      { ...alternate, id: crypto.randomUUID(), date: new Date(start + 1).toISOString(), outcome: "Failed" },
    );
    localStorage.setItem(key, JSON.stringify(plan));
  });
}
