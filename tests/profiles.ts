import { expect, type Page } from "@playwright/test";

export async function manageConnections(page: Page) {
  const setup = page.getByText("Setup and connection settings", { exact: true });
  await setup.waitFor();
  if (!(await setup.locator("..").evaluate((node) => (node as HTMLDetailsElement).open)))
    await setup.click();
}

export async function setDefault(page: Page, name: string, engine?: string, agent?: string) {
  const picker = page.getByLabel("Default agent and model");
  const provider = agent ?? (name === "Claude Code" ? "Claude Code" : "Codex");
  const model = engine ?? (provider === "Codex" ? "gpt-6.2-sol" : "claude-sonnet-5-6");
  const label = [name, ...(name === provider ? [] : [provider]), model].join(" · ");
  await picker.selectOption({ label });
  await expect(picker.locator("option:checked")).toHaveText(label);
  await expect(page.getByText("Test and set default")).toHaveCount(0);
}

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
  await setDefault(page, "Alternate");
  await page.goBack();
  await expect(page.getByText(/Default model · Alternate · Codex · gpt-6.2-sol/)).toBeVisible();
}

export async function switchToClaude(page: Page) {
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await setDefault(page, "Claude Code");
  await page.goBack();
  await expect(page.getByText(/Default model · Claude Code/).first()).toBeVisible();
}

export async function connectSyntheticAgents(page: Page) {
  await page.evaluate(() => {
    const profiles = [
      { id: "codex", name: "Codex", provider: "codex", engine: "gpt-6.2-sol" },
      { id: "claude", name: "Claude Code", provider: "claude", engine: "claude-sonnet-5-6" },
    ];
    localStorage.setItem("offerbound.plan.v1", JSON.stringify({
      companies: [], selected: null, attempts: [],
      connections: ["codex", "claude"], profiles, defaultProfile: "codex",
      tests: profiles.map(({ provider, engine }) => ({
        provider, engine, id: crypto.randomUUID(), date: "2026-01-01T00:00:00.000Z",
        outcome: "Completed", usage: {},
      })),
    }));
  });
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
