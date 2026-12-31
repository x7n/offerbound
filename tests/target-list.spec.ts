import { test, expect } from "@playwright/test";
import type { Application } from "../interviews";
import type { Company } from "../plan";

function company(name: string, statuses: Application["status"][], fields: Partial<Company> = {}): Company {
  const roles = ["Platform Engineer", "Designer", "Developer Advocate"].map((title, i) => ({
    title, id: crypto.randomUUID(), level: i ? "" : "Staff", location: "",
  }));
  return {
    name, id: crypto.randomUUID(), roles,
    applications: statuses.map((status, i) => ({
      id: crypto.randomUUID(), title: roles[i].title, role: roles[i].id,
      status, next: "", notes: "", schedule: [],
    })),
    ...fields,
  };
}

test("standalone roles distinguish literal middle dots from level separators", async ({ page }) => {
  await page.goto("/targets");
  for (const [title, level] of [["Engineer · Staff", ""], ["Engineer", "Staff"], ["Designer", "Senior · II"]]) {
    await page.getByText("Add target").click();
    await page.getByText("Save a role only").click();
    await page.getByLabel("Role title").fill(title);
    await page.getByLabel("Level (optional)").fill(level);
    await page.getByText("Save target").click();
  }
  const rows = page.getByRole("article");
  await expect(rows.getByText('Role: "Engineer · Staff"', { exact: true })).toBeVisible();
  await expect(rows.getByText("Engineer · Staff", { exact: true })).toBeVisible();
  await expect(rows.getByText('Role: Designer · Level: "Senior · II"', { exact: true })).toBeVisible();
});

test("company rows combine priority, application progress, cooldowns and independent views", async ({ page }, info) => {
  const companies = [
    company("Atlas", [], { roles: [] }),
    company("North Labs", ["Closed"], { priority: "High", pursuit: "Rejected", cooldown: { scope: "Product" } }),
    company("Harbor Labs", ["Applied", "Offer", "Interviewing"], { priority: "High" }),
    company("Beacon Labs", ["Applied", "Recruiter screen", "Accepted"], { priority: "Medium" }),
    company("Meridian", ["Closed"], { priority: "Low", cooldown: { scope: "Company-wide", reapply: "2027-04-08" } }),
    company("Pine", ["Applied"], { priority: "Low" }),
    company("Lumen", ["Closed"], { archived: true, pursuit: "Rejected" }),
  ];
  await page.goto("/targets");
  await page.evaluate(companies => localStorage.setItem("offerbound.plan.v2",
    JSON.stringify({ companies, selected: null, attempts: [] })), companies);
  await page.reload();
  const rows = page.getByRole("article");
  await expect(rows).toContainText(["Harbor Labs", "North Labs", "Beacon Labs", "Meridian", "Pine", "Atlas"]);
  await expect(rows).toContainText(["Offer", "Rejected", "Interviewing", "Researching", "Applied", "Researching"]);
  await expect(rows.first()).toContainText("Platform Engineer · Staff");
  await expect(rows.first()).toContainText("Designer");
  await expect(rows.first()).toContainText("+1 more");
  await expect(rows.first()).not.toContainText("Developer Advocate");
  await expect(rows.nth(1)).toContainText("Cooldown unconfirmed · Product");
  await expect(rows.nth(3)).toContainText("Reapply Apr 8, 2027 · Company-wide");
  await expect(rows.last()).toContainText("No roles yet");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("targets.png"), fullPage: true });
  await page.getByRole("link", { name: "+1 more" }).first().click();
  await expect(page.getByRole("heading", { name: "Harbor Labs" })).toBeVisible();
  await page.getByText("All targets").click();
  const search = page.getByLabel("Search targets");
  const status = page.getByLabel("Filter by status");
  await search.fill("LABS");
  await status.selectOption("Interviewing");
  await expect(rows).toHaveCount(1);
  await page.getByText("Beacon Labs", { exact: true }).click();
  await page.getByText("All targets").click();
  await expect(search).toHaveValue("LABS");
  await expect(status).toHaveValue("Interviewing");
  await page.getByRole("button", { name: /Archived/ }).click();
  await expect(search).toHaveValue("");
  await status.selectOption("Rejected");
  await search.fill("lum");
  await page.getByText("Lumen", { exact: true }).click();
  await page.getByText("All targets").click();
  await expect(search).toHaveValue("lum");
  await expect(status).toHaveValue("Rejected");
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: /Active/ }).click();
  await expect(search).toHaveValue("LABS");
  await status.selectOption("Applied");
  await expect(rows).toHaveCount(0);
  await page.getByText("Clear filters").click();
  await expect(rows).toHaveCount(6);
  await expect(search).toHaveValue("");
  await expect(status).toHaveValue("");
});

test("add a name alone or a role with level and priority", async ({ page }, info) => {
  await page.goto("/targets");
  for (const name of ["App", "Apple"]) {
    await page.getByText("Add target").click();
    if (name === "Apple") {
      await page.getByLabel("Priority (optional)").selectOption("High");
      await page.getByLabel("Company name").pressSequentially(name);
      await page.getByLabel("Role (optional)").fill("Platform Engineer");
      await page.getByLabel("Level (optional)").fill("Staff");
      await page.screenshot({ path: info.outputPath("add.png"), fullPage: true });
    } else await page.getByLabel("Company name").fill(name);
    await page.getByText("Save target").click();
    await page.getByText("All targets").click();
  }
  await page.reload();
  const rows = page.getByRole("article");
  await expect(rows).toContainText(["Apple", "App"]);
  await expect(rows).toContainText(["High", "Unset"]);
  await expect(rows).toContainText(["Platform Engineer · Staff", "No roles yet"]);
  await expect(rows).toContainText(["Researching", "Researching"]);
});

test("matching role names and levels never select an arbitrary location", async ({ page }) => {
  const target = company("Summit", []);
  target.roles = ["Boston", "London"].map(location => ({
    id: crypto.randomUUID(), title: "Designer", level: "Senior", location,
  }));
  await page.goto("/targets");
  await page.evaluate(target => localStorage.setItem("offerbound.plan.v2",
    JSON.stringify({ companies: [target], selected: null, attempts: [] })), target);
  await page.reload();
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Summit");
  await page.getByLabel("Role (optional)").fill("Designer");
  await page.getByLabel("Level (optional)").fill("Senior");
  await page.getByText("Save target").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Several locations match");
  await expect(page.getByRole("link", { name: "Role: Designer · Level: Senior · Location: Boston" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Role: Designer · Level: Senior · Location: London" })).toBeVisible();
  await expect(page).toHaveURL("/targets");
});
