import { test, expect, type Page } from "@playwright/test";
import type { Company } from "../plan";

const wide = "data:image/png;base64," +
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAABCAIAAAB2XpiaAAAADUlEQVR4nGNY4KIPRwAdvwRNnhv9agAAAABJRU5ErkJggg==";

async function open(page: Page, names: string[], fields: Partial<Company> = {}, appearance = "light") {
  const companies = names.map(name => ({ id: crypto.randomUUID(), name, roles: [], ...fields }));
  await page.addInitScript(([companies, appearance]) => {
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({ companies, selected: null, attempts: [] }));
    localStorage.setItem("offerbound.preferences.v1", JSON.stringify({ timeZone: "", appearance, cadence: "Weekly" }));
  }, [companies, appearance] as const);
  await page.goto("/targets");
}
const row = (page: Page, name: string) =>
  page.getByRole("article").filter({ has: page.getByRole("link", { name: name + " · View company", exact: true }) });
const tile = (page: Page, name: string) => row(page, name).locator("[data-initials]");
const header = (page: Page) => page.getByRole("main").locator("[data-large=true]");
const loaded = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const appearance of ["light", "dark"]) {
  test("rows and headers show initials without bundled marks in " + appearance, async ({ page }, info) => {
    const long = "Meridian International Infrastructure Cooperative";
    await open(page, ["DoorDash", "Airbnb", "GitHub", "Harbor Labs", long], {}, appearance);
    await expect(page.locator("html")).toHaveAttribute("data-appearance", appearance);
    await expect(page.locator("[data-initials] img")).toHaveCount(0);
    for (const [name, initials] of [["DoorDash", "D"], ["Airbnb", "A"], ["GitHub", "G"], ["Harbor Labs", "HL"]])
      await expect(tile(page, name)).toHaveText(initials);
    for (const mark of await page.locator("[data-initials]").all()) {
      await expect(mark).toHaveAttribute("aria-hidden", "true");
      expect(await mark.boundingBox()).toMatchObject({ width: 32, height: 32 });
    }
    expect(await fits(page)).toBe(true);
    await page.screenshot({ path: info.outputPath("targets.png"), fullPage: true });
    for (const name of ["Airbnb", "Harbor Labs", long]) {
      await row(page, name).getByRole("link", { name: name + " · View company" }).click();
      await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
      expect(await header(page).boundingBox()).toMatchObject({ width: 48, height: 48 });
      await expect(header(page)).toHaveText(name === long ? "MI" : name === "Airbnb" ? "A" : "HL");
      await expect(page.locator("[data-outcome]").first()).toBeInViewport();
      for (const action of [/Priority/, /Log application/])
        await expect(page.getByRole("button", { name: action }).first()).toBeVisible();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: info.outputPath(name.slice(0, 8).trim() + ".png") });
      await page.getByText("All targets").click();
    }
  });
}

test("a saved logo replaces initials and keeps its proportions", async ({ page }) => {
  await open(page, ["Airbnb"], { logo: wide });
  const img = tile(page, "Airbnb").locator("img");
  await expect(img).toHaveAttribute("src", wide);
  await expect.poll(() => img.evaluate(loaded)).toBe(true);
  await expect(img).toHaveCSS("object-fit", "contain");
  expect(await tile(page, "Airbnb").boundingBox()).toMatchObject({ width: 32, height: 32 });
  await page.getByRole("link", { name: "Airbnb · View company" }).click();
  await expect(header(page).locator("img")).toHaveAttribute("src", wide);
});

test("a broken saved logo becomes initials", async ({ page }) => {
  await open(page, ["Airbnb"], { logo: "data:image/png;base64,AAAA" });
  await expect(tile(page, "Airbnb")).toHaveText("A");
});
