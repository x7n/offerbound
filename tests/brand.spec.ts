import { expect, test } from "@playwright/test";

test("the static Prism mark and favicon follow the theme without moving the header", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/agents");
  await page.getByLabel("Appearance").selectOption("system");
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
  await page.getByRole("link", { name: "Resume", exact: true }).click();
  await expect(page).toHaveURL("/experience");
  await brand.click();
  await expect(page).toHaveURL("/");
});

test("all six sections follow Settings at narrow and desktop widths", async ({
  page,
}) => {
  const sections = [
    ["/", "Today"],
    ["/targets", "Targets"],
    ["/applications", "Applications"],
    ["/experience", "Resume"],
    ["/practice", "Question Bank"],
    ["/agents", "Settings"],
  ];
  const nav = page.getByRole("navigation", { name: "Sections" });
  for (const theme of ["light", "dark"]) {
    await page.goto("/agents");
    await page.getByLabel("Appearance").selectOption(theme);
    for (const [path, label] of [...sections, ["/openings", "Targets"]]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(nav.getByRole("link")).toHaveText(sections.map(([, name]) => name));
      await expect(nav.locator("[aria-current=page]")).toHaveText(label);
      await expect(page.locator("main")).toHaveCSS("color-scheme", theme);
      const settings = path === "/agents";
      const dark = theme === "dark";
      await expect(page.locator("body")).toHaveCSS(
        "background-color",
        dark ? "rgb(23, 21, 26)" : settings ? "rgb(247, 245, 242)" : "rgb(248, 245, 239)",
      );
      await expect(nav.locator("[aria-current=page]")).toHaveCSS(
        "color",
        dark ? "rgb(210, 183, 250)" : settings ? "rgb(94, 57, 165)" : "rgb(160, 68, 47)",
      );
      if (path === "/experience") {
        await expect(page.locator(".studio").first()).toHaveCSS("color-scheme", theme);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        page.viewportSize()!.width,
      );
    }
  }
});

test("a fresh browser starts light and honors each saved appearance across reloads", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/agents");
  const appearance = page.getByRole("combobox", { name: "Appearance" });
  const body = page.locator("body");
  await expect(appearance).toHaveValue("light");
  await expect(body).toHaveCSS("background-color", "rgb(247, 245, 242)");
  expect(await page.evaluate(() => localStorage.getItem("offerbound.preferences.v1"))).toBeNull();
  for (const theme of ["dark", "light", "system"]) {
    await appearance.selectOption(theme);
    await page.reload();
    await expect(appearance).toHaveValue(theme);
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme });
      const effective = theme === "system" ? colorScheme : theme;
      await expect(body).toHaveCSS("background-color",
        effective === "light" ? "rgb(247, 245, 242)" : "rgb(23, 21, 26)");
    }
  }
});

test("Targets opens the Openings page by keyboard and restores focus on Escape", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Sections" });
  const menu = nav.getByRole("button", { name: "Targets menu" });
  const openings = nav.getByRole("link", { name: "Openings" });
  await nav.getByRole("link", { name: "Targets" }).focus();
  await page.keyboard.press("Tab");
  await expect(menu).toBeFocused();
  await menu.press("Enter");
  await page.keyboard.press("Tab");
  await expect(openings).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await menu.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "Applications" })).toBeFocused();
  await expect(openings).toBeHidden();
  await page.keyboard.press("Shift+Tab");
  await expect(menu).toBeFocused();
  await menu.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/openings");
  await expect(page.locator("h1")).toBeFocused();
  await expect(nav.locator("[aria-current]")).toHaveText("Targets");
  await expect(openings).toBeHidden();
  const bank = nav.getByRole("link", { name: "Question Bank" });
  await bank.hover();
  await expect(nav.locator("[aria-current]")).not.toHaveCSS("border-bottom-color", "rgba(0, 0, 0, 0)");
  await expect(bank).toHaveCSS("border-bottom-color", "rgba(0, 0, 0, 0)");
});
