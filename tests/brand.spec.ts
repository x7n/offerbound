import { expect, test } from "@playwright/test";

test("the static Prism mark and favicon follow the theme without moving the header", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const brand = page.getByRole("link", { name: "Offerbound", exact: true });
  const mark = brand.locator('[aria-hidden="true"]');
  const bounds = await brand.boundingBox();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(mark).toHaveCSS("background-image", new RegExp(`/prism-${colorScheme}\\.png`));
    const sizes = await mark.evaluate(async (element) => {
      const background = getComputedStyle(element).backgroundImage.slice(5, -2);
      const icon = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'))
        .filter((link) => !link.media || matchMedia(link.media).matches)
        .at(-1);
      if (!icon) throw new Error("Missing favicon");
      return Promise.all([background, icon.href].map(async (src) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return [new URL(src).pathname, image.naturalWidth, image.naturalHeight];
      }));
    });
    expect(sizes).toEqual([
      [`/prism-${colorScheme}.png`, 64, 64],
      [`/prism-${colorScheme}-small.png`, 32, 32],
    ]);
    expect(await brand.boundingBox()).toEqual(bounds);
  }
  await page.getByRole("link", { name: "Experience" }).click();
  await expect(page).toHaveURL("/experience");
  await brand.click();
  await expect(page).toHaveURL("/");
});

test("all seven sections follow Settings at narrow and desktop widths", async ({
  page,
}) => {
  const sections = [
    ["/", "Today"],
    ["/targets", "Targets"],
    ["/openings", "Openings"],
    ["/applications", "Applications"],
    ["/experience", "Experience"],
    ["/practice", "Practice"],
    ["/agents", "Settings"],
  ];
  const nav = page.getByRole("navigation", { name: "Sections" });
  for (const theme of ["light", "dark"]) {
    await page.goto("/agents");
    await page.getByLabel("Appearance").selectOption(theme);
    for (const [path, label] of sections) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(nav.getByRole("link")).toHaveText(sections.map(([, name]) => name));
      await expect(nav.locator("[aria-current=page]")).toHaveText(label);
      await expect(page.locator("main")).toHaveCSS("color-scheme", theme);
      if (path === "/experience") {
        await expect(page.locator(".studio").first()).toHaveCSS("color-scheme", theme);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        page.viewportSize()!.width,
      );
    }
  }
});
