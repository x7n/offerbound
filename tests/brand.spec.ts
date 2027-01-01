import { expect, test } from "@playwright/test";
import { connectSyntheticAgents } from "./profiles";

test("production serves redistribution notices and omits removed assets", async ({ request }) => {
  for (const [file, expected] of [
    ["/licenses/Offerbound.txt", "Copyright 2026 Xin Zhang"],
    ["/licenses/Lucide.txt", "Cole Bemis"],
    ["/licenses/Excalidraw.txt", "Copyright (c) 2020 Excalidraw"],
    ["/licenses/Excalidraw-fonts-OFL.txt", "SIL OPEN FONT LICENSE"],
    ["/licenses/Cascadia-Code.txt", "Microsoft Corporation"],
    ["/licenses/Comic-Shanns.txt", "Shannon Miwa"],
    ["/licenses/Adobe-Core14.txt", "Adobe Systems Incorporated"],
    ["/licenses/PDFKit.txt", "Copyright (c) 2014 Devon Govett"],
    ["/licenses/PDF.js.txt", "Copyright 2024 Mozilla Foundation"],
    ["/resume-fonts/NotoSans.txt", "The Noto Project Authors"],
    ["/resume-fonts/NotoSansSC.txt", "Adobe"],
  ]) {
    const response = await request.get(file);
    expect(response.status(), file).toBe(200);
    expect(await response.text(), file).toContain(expected);
  }
  for (const file of [
    "/logos/airbnb.svg",
    "/agents/codex.png",
    "/excalidraw/fonts/Liberation/LiberationSans-Regular.woff2",
  ]) {
    expect((await request.get(file)).status(), file).toBe(404);
  }
});

test("the favicon follows the device and the toolbar stays free of branding", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner").locator("img, a")).toHaveCount(0);
  await expect(page.getByRole("banner")).toHaveText("");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    expect(await page.evaluate(async () => {
      const icon = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'))
        .filter((link) => !link.media || matchMedia(link.media).matches)
        .at(-1)!;
      const image = new Image();
      image.src = icon.href;
      await image.decode();
      return [new URL(icon.href).pathname, image.naturalWidth, image.naturalHeight];
    })).toEqual([`/prism-${colorScheme}-small.png`, 32, 32]);
  }
});

test("the sidebar hides and returns without losing the page or a draft", async ({ page }, info) => {
  await page.goto("/practice?question=incident");
  const draft = page.getByLabel("Your response");
  await draft.fill("Unsaved response");
  const nav = page.locator("#sidebar");
  const toggle = page.getByRole("button", { name: "Hide sidebar" });
  if (info.project.name === "desktop") {
    expect((await page.getByRole("banner").boundingBox())!.height).toBe(49);
    expect((await nav.getByRole("link", { name: "Today" }).boundingBox())!.height).toBe(35);
  }
  await toggle.press("Enter");
  await expect(nav).toBeHidden();
  const show = page.getByRole("button", { name: "Show sidebar" });
  await expect(show).toBeFocused();
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await show.press("Enter");
  await nav.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Appearance").focus();
  await page.getByLabel("Appearance").selectOption("dark");
  await expect(page.getByLabel("Appearance")).toBeFocused();
  await expect(page.getByRole("banner")).toHaveCSS("background-color", "rgb(41, 43, 47)");
  await expect(nav).toHaveCSS("background-color", "rgb(27, 29, 32)");
  await page.goBack();
  await expect(draft).toHaveValue("Unsaved response");
});

test("an unknown address keeps the shell and offers a way back", async ({ page }) => {
  await page.goto("/nope");
  await expect(page.getByRole("heading", { name: "Page unavailable" })).toBeVisible();
  await expect(page.locator("#sidebar [aria-current]")).toHaveCount(0);
  await page.getByRole("link", { name: "Go to Today" }).click();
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
      await expect(nav.getByRole("link")).toHaveText(
        sections.flatMap(([, name]) => name === "Targets" ? [name, "Openings"] : [name]));
      await expect(nav.locator("[aria-current=page]")).toHaveText(label);
      await expect(page.locator("main")).toHaveCSS("color-scheme", theme);
      const dark = theme === "dark";
      await expect(page.locator("body")).toHaveCSS(
        "background-color",
        dark ? "rgb(35, 37, 40)" : "rgb(252, 253, 252)",
      );
      await expect(nav.locator("[aria-current=page]")).toHaveCSS(
        "color",
        dark ? "rgb(214, 248, 239)" : "rgb(11, 75, 68)",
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
  await expect(body).toHaveCSS("background-color", "rgb(252, 253, 252)");
  expect(await page.evaluate(() => localStorage.getItem("offerbound.preferences.v1"))).toBeNull();
  for (const theme of ["dark", "light", "system"]) {
    await appearance.selectOption(theme);
    await page.reload();
    await expect(appearance).toHaveValue(theme);
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme });
      const effective = theme === "system" ? colorScheme : theme;
      await expect(body).toHaveCSS("background-color",
        effective === "light" ? "rgb(252, 253, 252)" : "rgb(35, 37, 40)");
    }
  }
});

test("Openings sits under Targets by keyboard and folds away on Escape", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Sections" });
  const menu = nav.getByRole("button", { name: "Targets menu" });
  const openings = nav.getByRole("link", { name: "Openings" });
  await nav.getByRole("link", { name: "Targets" }).focus();
  await page.keyboard.press("Tab");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(openings).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(openings).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("link", { name: "Applications" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await menu.press("Space");
  await expect(openings).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/openings");
  await expect(page.locator("h1")).toBeFocused();
  await expect(nav.locator("[aria-current]")).toHaveText("Targets");
  const bank = nav.getByRole("link", { name: "Question Bank" });
  const selected = await nav.locator("[aria-current]").evaluate(e => getComputedStyle(e).backgroundColor);
  await bank.hover();
  await expect(bank).not.toHaveCSS("background-color", selected);
});

test("content starts one gutter from the sidebar and lists fill the pane", async ({ page }) => {
  for (const width of [1920, 1280, 1024, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const gutter = width > 550 ? 24 : 16;
    for (const [path, full] of [["/", false], ["/experience", false], ["/agents", false],
      ["/targets", true], ["/applications", true], ["/practice", true]] as const) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      const box = await page.locator("main").evaluate(main => {
        const { left, width } = main.getBoundingClientRect();
        const style = getComputedStyle(main);
        return {
          start: main.querySelector("h1")!.getBoundingClientRect().left - left,
          content: width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
          pane: width,
        };
      });
      expect(box.start, `${path} at ${width}`).toBeCloseTo(gutter, 0);
      const room = box.pane - 2 * gutter;
      expect(box.content, `${path} at ${width}`).toBeCloseTo(full ? room : Math.min(room, 960), 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
});

test("Settings keeps its reading width when opened from a list", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 800 });
  const nav = page.getByRole("navigation", { name: "Sections" });
  for (const path of ["/targets", "/applications", "/practice"]) {
    await page.goto(path);
    await expect(page.locator("main h1").first()).toBeVisible();
    await nav.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    const content = await page.locator("main").evaluate(main => {
      const style = getComputedStyle(main);
      return main.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    });
    expect(content, `Settings from ${path}`).toBeCloseTo(960, 0);
  }
});

test("Settings keeps readable text, focus and hover states in Light and Dark", async ({ page }, info) => {
  const today = new Date("2026-12-15T12:00");
  await page.clock.setFixedTime(today);
  await page.route("**/local-usage", route => route.fulfill({ json: { since: 0, requests: [1, 2].map(day => ({
    time: today.getTime() - day * 1000, feature: "resume", provider: "codex", model: "gpt-6.2-sol",
    usage: day === 1 ? {} : { input: 9, output: 1, cacheRead: 0, cacheWrite: 0 },
  })) } }));
  // Composite every translucent layer, so disabled and tinted controls count as seen.
  const audit = (scope: string) => page.locator(scope).first().evaluate((root) => {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const paint = (colors: string[]) => {
      context.clearRect(0, 0, 1, 1);
      for (const color of colors) {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      }
      return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
    };
    const light = (rgb: number[]) => {
      const [r, g, b] = rgb.map(c => c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const failures: string[] = [];
    let checked = 0;
    for (const element of [root, ...root.querySelectorAll<HTMLElement>("*")]) {
      if (!element.checkVisibility({ visibilityProperty: true }) || element.closest("svg")) continue;
      const field = element.matches("input, select, textarea");
      const text = [...element.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim());
      if (!field && !text) continue;
      const layers: string[] = [];
      let opacity = 1;
      for (let e: Element | null = element; e; e = e.parentElement) {
        const style = getComputedStyle(e);
        layers.unshift(style.backgroundColor);
        opacity *= Number(style.opacity);
      }
      const behind = paint(layers);
      const ink = paint([...layers, getComputedStyle(element).color]).map((c, i) => c * opacity + behind[i] * (1 - opacity));
      const [a, b] = [light(ink), light(behind)].sort((x, y) => y - x);
      const contrast = (a + 0.05) / (b + 0.05);
      const least = element.closest(":disabled") ? 2.5 : 4.5;
      checked++;
      if (contrast < least) failures.push(`${contrast.toFixed(2)} ${element.tagName} ${element.textContent!.trim().slice(0, 40)}`);
    }
    return { checked, failures };
  });
  const check = async (scope: string) => {
    const { checked, failures } = await audit(scope);
    expect(checked).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  };
  await page.goto("/agents");
  for (const connected of [false, true]) {
    if (connected) await connectSyntheticAgents(page);
    for (const theme of ["light", "dark"]) {
      await page.reload();
      await page.getByLabel("Appearance").selectOption(theme);
      await expect(page.getByText("2 of 2 AI calls have unknown costs.")).toBeVisible();
      await page.locator(".settings").evaluate(root => {
        for (const details of root.querySelectorAll("details")) details.open = true;
      });
      if (connected) {
        await page.getByLabel("Default agent and model").selectOption({ label: "Codex · gpt-6.2-astra" });
        await expect(page.getByText("Test and set default", { exact: true })).toBeVisible();
      }
      await page.getByLabel("Backup file").setInputFiles({
        name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{}"),
      });
      await expect(page.locator(".backup").getByRole("status")).not.toBeEmpty();
      await page.mouse.move(0, 0);
      await check("body");
      await page.screenshot({ path: info.outputPath(`settings-${theme}-${connected}.png`), fullPage: true });
      if (info.project.name === "desktop") {
        for (const control of await page.locator(".settings :is(button, select, summary, a):enabled:visible, .settings summary:visible, .settings a:visible").all()) {
          await control.hover();
          const { failures } = await control.evaluate(e => { e.setAttribute("data-audit", ""); }).then(() => audit("[data-audit]"));
          expect(failures).toEqual([]);
          await control.evaluate(e => e.removeAttribute("data-audit"));
        }
      }
      await page.getByLabel("Group usage by").focus();
      await page.keyboard.press("Tab");
      const summary = page.getByRole("button", { name: /^Resume evaluation, Spend/ });
      await expect(summary).toBeFocused();
      await expect(summary).toHaveCSS("outline-color", theme === "dark" ? "rgb(161, 227, 219)" : "rgb(22, 106, 98)");
      await expect(summary).not.toHaveCSS("outline-style", "none");
      await page.getByRole("region", { name: "Runbooks" }).getByRole("button", { name: /^Resume evaluation/ }).click();
      await check("dialog[open]");
      await page.screenshot({ path: info.outputPath(`runbook-${theme}.png`) });
    }
  }
});
