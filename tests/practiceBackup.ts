import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import type { Session } from "../interviews";

export async function restorePractice(page: Page): Promise<Session> {
  await page.goto("/agents");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const buffer = await readFile(await (await download).path());
  const fresh = await page.context().browser()!.newPage({ baseURL: new URL(page.url()).origin });
  try {
    await fresh.goto("/agents");
    await fresh.getByLabel("Backup file").setInputFiles({
      name: "practice.json", mimeType: "application/json", buffer,
    });
    await fresh.getByLabel("I confirm the changes").check();
    await fresh.getByRole("button", { name: "Restore backup" }).click();
    await expect(fresh.getByText(/Restore complete/)).toBeVisible();
    return await fresh.evaluate(() => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key + "." + localStorage.getItem(key + ".generation"))!);
      return plan.companies[0].sessions[0];
    });
  } finally {
    await fresh.close();
  }
}
