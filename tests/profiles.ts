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

export async function overrideDefault(picker: Locator) {
  await expect(picker.locator("option:checked")).toHaveText("Preferred · Codex · gpt-6.2-sol");
  await picker.selectOption({ label: "Alternate · Codex · gpt-6.2-sol" });
}
