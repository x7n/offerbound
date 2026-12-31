import { test, expect, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import type { Company } from "../plan";

const bundled = readdirSync("public/logos").map(file => file.replace(".svg", ""));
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
  test("rows and headers share logos and fall back to initials in " + appearance, async ({ page }, info) => {
    const long = "Meridian International Infrastructure Cooperative";
    await open(page, ["DoorDash", "Airbnb", "GitHub", "Harbor Labs", long], {}, appearance);
    await expect(page.locator("html")).toHaveAttribute("data-appearance", appearance);
    for (const name of ["DoorDash", "Airbnb", "GitHub"]) {
      const img = tile(page, name).locator("img");
      await expect(img).toHaveAttribute("src", new RegExp("/logos/" + name.toLowerCase() + "\\.svg$"));
      await expect.poll(() => img.evaluate(loaded)).toBe(true);
    }
    await expect(tile(page, "Harbor Labs")).toHaveText("HL");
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
      if (name === "Airbnb") await expect(header(page).locator("img")).toHaveAttribute("src", /\/logos\/airbnb\.svg$/);
      else await expect(header(page)).toHaveText(name === long ? "MI" : "HL");
      await expect(page.locator("[data-outcome]").first()).toBeInViewport();
      for (const action of [/Priority/, /Log application/])
        await expect(page.getByRole("button", { name: action }).first()).toBeVisible();
      expect(await fits(page)).toBe(true);
      await page.screenshot({ path: info.outputPath(name.slice(0, 8).trim() + ".png") });
      await page.getByText("All targets").click();
    }
  });

  test("every bundled mark loads with at least 3:1 contrast in " + appearance, async ({ page }, info) => {
    await open(page, bundled, {}, appearance);
    const images = page.locator("[data-initials] img");
    await expect(images).toHaveCount(37);
    await expect.poll(() => images.evaluateAll((all) => (all as HTMLImageElement[])
      .every(img => img.complete && img.naturalWidth > 0))).toBe(true);
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
      return .2126 * r + .7152 * g + .0722 * b;
    };
    for (const img of await images.all()) {
      const { src, filter, background } = await img.evaluate(el => ({
        src: new URL((el as HTMLImageElement).src).pathname, filter: getComputedStyle(el).filter,
        background: getComputedStyle(el.parentElement!).backgroundColor,
      }));
      const fill = /fill="#(\w{6})"/.exec(readFileSync("public" + src, "utf8"))![1];
      const ink = filter === "none" ? [0, 2, 4].map(i => parseInt(fill.slice(i, i + 2), 16))
        : filter.includes("invert(1)") ? [255, 255, 255] : [0, 0, 0];
      const [high, low] = [luminance(ink), luminance(background.match(/\d+/g)!.slice(0, 3).map(Number))].sort((a, b) => b - a);
      expect((high + .05) / (low + .05), src).toBeGreaterThanOrEqual(2.995);
    }
    await page.screenshot({ path: info.outputPath("marks.png"), fullPage: true });
  });
}

test("only full names match, ignoring case and extra spaces", async ({ page }) => {
  const others = ["Airbnb Labs", "Air bnb", "Linear B", "Metabase", "Applebee", "constructor"];
  await open(page, ["  AIRBNB ", ...others]);
  await expect(page.locator("[data-initials] img")).toHaveCount(1);
  await expect(page.locator("[data-initials] img")).toHaveAttribute("src", /\/logos\/airbnb\.svg$/);
  for (const name of others) await expect(tile(page, name)).toHaveText(/^\S{1,2}$/);
});

test("logos that fail to load become initials without moving the row", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/logos/*.svg", async route => { await held; await route.abort(); });
  await open(page, ["Airbnb"]);
  await expect(tile(page, "Airbnb").locator("img")).toHaveCount(1);
  const before = await row(page, "Airbnb").boundingBox();
  release();
  await expect(tile(page, "Airbnb")).toHaveText("A");
  expect(await row(page, "Airbnb").boundingBox()).toEqual(before);
  await page.getByRole("link", { name: "Airbnb · View company" }).click();
  await expect(header(page)).toHaveText("A");
});

test("a saved logo comes first and keeps its proportions", async ({ page }) => {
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
