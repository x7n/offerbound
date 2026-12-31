import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import type { Session } from "../interviews";

export async function restorePractice(page: Page, sessionId?: string): Promise<Session> {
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
    return await fresh.evaluate(id => {
      const key = "offerbound.plan.v2";
      const plan = JSON.parse(localStorage.getItem(key + "." + localStorage.getItem(key + ".generation"))!);
      const sessions: Session[] = plan.companies[0].sessions;
      return id ? sessions.find(s => s.id === id)! : sessions[0];
    }, sessionId);
  } finally {
    await fresh.close();
  }
}
