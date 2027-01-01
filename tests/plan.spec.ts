import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

async function delayPageLoad(page: Page, destination: string) {
  const { pages } = JSON.parse(
    readFileSync(".next/build-manifest.json", "utf8"),
  );
  const chunk = pages[destination].find(
    (file: string) => file.endsWith(".js") && !pages["/_app"].includes(file),
  );
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route("**/" + chunk, async (route) => {
    await promise;
    await route.continue();
  });
  return resolve;
}

async function addCompany(page: Page, name: string) {
  await page.getByRole("button", { name: "Add target" }).click();
  await page.getByLabel("Company name").fill(name);
  await page.getByText("Save target").click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

test("resubmitting a company shows only the duplicate error and permits correction", async ({
  page,
}) => {
  await page.goto("/targets");
  await addCompany(page, "Cedar Harbor");
  await page.getByText("All targets").click();
  await page.getByRole("button", { name: "Add target" }).click();
  const name = page.getByLabel("Company name");
  await name.fill("Cedar Harbor");
  await name.press("Enter");
  await expect(page.getByText(/Already on your list/)).toBeVisible();
  await expect(page.getByRole("status")).toBeEmpty();
  await name.fill("Lakefield");
  await expect(page.getByText(/Already on your list/)).toHaveCount(0);
  await name.press("Enter");
  await expect(page.getByRole("status")).toHaveText("Saved target Lakefield.");
});

test("a failed plan switch preserves selection and allows retry", async ({
  page,
}) => {
  await page.goto("/targets");
  await addCompany(page, "Cedar Harbor");
  await page.getByText("All targets").click();
  const independent = page.getByRole("button", {
    name: "Independent practice",
  });
  const restore = await page.evaluateHandle(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("Storage full");
    };
    return () => {
      Storage.prototype.setItem = original;
    };
  });
  await independent.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Could not save" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toBeEmpty();
  await expect(
    page.getByRole("button", { name: /Cedar Harbor/ }),
  ).toContainText("Selected");
  await restore.evaluate((restoreStorage) => restoreStorage());
  await independent.click();
  await expect(page).toHaveURL("/practice");
  await expect(page.locator("#bank-summary")).toContainText("Independent practice");
  await expect(page.getByRole("status")).toBeEmpty();
});

test("a failed switch stays visible when pending Practice navigation completes", async ({
  page,
}) => {
  const release = await delayPageLoad(page, "/practice");
  const error = page.getByRole("alert").filter({ hasText: "Could not save" });
  const status = page.getByRole("status");
  try {
    await page.goto("/targets", { waitUntil: "domcontentloaded" });
    await addCompany(page, "Cedar Harbor");
    await page.getByText("All targets").click();
    await page
      .getByRole("button", { name: /Practice for Cedar Harbor/ })
      .click();
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new Error("Storage full");
      };
    });
    await page.getByRole("button", { name: "Independent practice" }).click();
    await expect(error).toBeVisible();
    await expect(status).toBeEmpty();
  } finally {
    release();
  }
  await expect(page.getByRole("heading", {name: "Question Bank"})).toBeVisible();
  await expect(page.locator("#bank-summary")).toContainText("Cedar Harbor");
  await expect(error).toBeVisible();
  await expect(status).toBeEmpty();
  await page.getByRole("link", { name: "Targets", exact: true }).click();
  await expect(page).toHaveURL("/targets");
  await expect(error).toHaveCount(0);
});

test("a single company submission opens the overview and announces the save once", async ({
  page,
}) => {
  await page.goto("/targets");
  await addCompany(page, "Airbnb");
  await expect(page.getByRole("status")).toHaveText("Saved target Airbnb.");
  await page.getByText("All targets").click();
  await expect(page.getByRole("status")).toBeEmpty();
  await expect(page.locator("article")).toHaveCount(1);
});

test("a saved attempt stays announced through overlapping navigation", async ({
  page,
}) => {
  const release = await delayPageLoad(page, "/");
  await page.goto("/practice?question=incident", {
    waitUntil: "domcontentloaded",
  });
  const status = page.getByRole("status");
  try {
    const field = page.getByLabel("Your response");
    const save = page.getByRole("button", { name: /Save/ });
    await field.fill("Pause rollout.");
    await save.click();
    await expect(status).toHaveText("Attempt saved.");
    await expect(field).toBeEnabled();
    await expect(field).not.toBeEditable();
    await expect(save).toBeDisabled();
    await page.getByRole("link", { name: "Today" }).click();
    await field.press("End");
    await field.pressSequentially(" correction");
    await expect(field).toHaveValue("Pause rollout.");
    await expect(save).toBeDisabled();
  } finally {
    release();
  }
  await expect(page).toHaveURL("/");
  await expect(status).toHaveText("Attempt saved.");
  await page.getByRole("link", { name: "Targets" }).click();
  await expect(page).toHaveURL("/targets");
  await expect(status).toBeEmpty();
});

test("independent starter practice opens from Today and stays out of the bank list", async ({
  page,
}) => {
  await page.goto("/practice");
  await expect(page.getByRole("region", { name: "Public catalog" })).toBeVisible();
  await expect(page.getByText(/A stalled rollout|starter/i)).toHaveCount(0);
  await page.goto("/");
  await page.getByRole("link", { name: "Start practice" }).click();
  await expect(page.getByRole("heading", { name: "A stalled rollout" })).toBeVisible();
  await page.getByLabel("Your response").fill("Pause rollout.");
  await expect(
    page.getByText(/Independent attempts stay separate/),
  ).toBeVisible();
});

test("company names save with single spaces and reject equivalent names", async ({
  page,
}) => {
  await page.goto("/targets");
  await page.getByText("Add target").click();
  const name = page.getByLabel("Company name");
  const save = page.getByRole("button", { name: "Save target" });
  await name.fill("  Cedar   Harbor  ");
  await save.click();
  await expect(
    page.getByRole("heading", { name: "Cedar Harbor" }),
  ).toBeVisible();
  const status = page.getByRole("status");
  await expect(status).toHaveAttribute("aria-live", "polite");
  await expect(status).toHaveText("Saved target Cedar Harbor.");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Cedar Harbor" }),
  ).toBeVisible();
  await expect(status).toBeEmpty();
  const companies = await page.evaluate(
    () => JSON.parse(localStorage.getItem("offerbound.plan.v2")!).companies,
  );
  expect(companies).toMatchObject([{ name: "Cedar Harbor" }]);
  await page.getByRole("link", { name: "Targets", exact: true }).click();
  await page.getByText("Add target").click();
  await name.fill("cedar  HARBOR");
  await save.click();
  await expect(page.getByText(/Already on your list/)).toBeVisible();
  await expect(status).toBeEmpty();

  await page.evaluate(() => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].name = "Cedar   Harbor";
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await page.reload();
  await page.getByText("Add target").click();
  await name.fill("Cedar Harbor");
  await save.click();
  await expect(page.getByText(/Already on your list/)).toBeVisible();
});

test("switching plans does not announce a new target", async ({ page }) => {
  await page.goto("/targets");
  await addCompany(page, "Cedar Harbor");
  const status = page.getByRole("status");
  await expect(status).toHaveText("Saved target Cedar Harbor.");
  for (const name of ["Independent practice", "Cedar Harbor"]) {
    await page.getByRole("link", { name: "Targets", exact: true }).click();
    await page.getByRole("button", { name }).click();
    await expect(page.getByRole("heading", {name: "Question Bank"})).toBeVisible();
    await expect(page.locator("#bank-summary")).toContainText(name);
    await expect(status).toBeEmpty();
  }
});

test("independent coverage starts with a saved response, not browsing", async ({
  page,
}) => {
  await page.goto("/");
  const start = page.getByRole("link", { name: "Start practice" });
  const today = page.getByRole("link", { name: "Today" });
  async function openFirstQuestion() {
    await expect(start).toBeVisible();
    await expect(page.getByText(/coverage|areas attempted|To do/i)).toHaveCount(
      0,
    );
    await expect(page.locator("summary")).toHaveCount(0);
    await start.focus();
    await expect(start).toBeFocused();
    await start.press("Enter");
    await expect(page.getByRole("heading", { name: "A stalled rollout" })).toBeVisible();
    await expect(page.getByLabel("Your response")).toBeVisible();
  }

  await openFirstQuestion();
  await today.press("Enter");
  await expect(start).toBeVisible();
  await page.reload();
  await openFirstQuestion();
  await page.getByLabel("Your response").fill("Check in-flight orders.");
  await page.getByRole("button", { name: "Save attempt" }).press("Enter");
  await expect(page.getByText("Starter set coverage")).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Independent practice · 1 of 3 areas attempted"),
  ).toBeVisible();
  await expect(page.getByText("To do")).toHaveCount(2);
  await expect(page.getByText("To do").first()).toHaveCSS("color", "rgb(135, 84, 0)");
  await expect(page.getByText("Attempted", { exact: true })).toHaveCSS("color", "rgb(49, 93, 160)");
  await page.locator("summary").press("Enter");
  await expect(page.getByText("Check in-flight orders.")).toBeVisible();
});

test("a company plan counts distinct areas and preserves responses", async ({
  page,
}, info) => {
  await page.goto("/");
  const coverage = page.getByText(/of 3 areas attempted/);
  await expect(
    page.getByRole("link", { name: "Start practice" }),
  ).toBeVisible();
  await expect(coverage).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("empty.png"), fullPage: true });
  await page.getByText("Set a target").click();
  await addCompany(page, "Cedar Harbor");
  await page.getByText("Start practice").click();
  await expect(page.getByLabel("Your response")).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(coverage).toContainText("Cedar Harbor · 0 of 3");
  const responses = ["Pause rollout.", "Check orders before rollback."];
  for (const response of responses) {
    await page.getByRole("link", { name: /Incident leadership/ }).click();
    await page.getByLabel("Your response").fill(response);
    await page.getByText("Save attempt").click();
    await expect(coverage).toContainText("1 of 3");
    await page.reload();
    await expect(coverage).toContainText("Cedar Harbor · 1 of 3");
    await page.locator("summary").first().click();
    await expect(page.getByText(response)).toBeVisible();
  }
  await expect(page.locator("summary")).toHaveCount(2);
  await expect(
    page.getByRole("link", { name: "Incident leadership Attempted" }),
  ).toBeVisible();
  const capacity = page.getByRole("link", { name: "Capacity planning To do" });
  const recovery = page.getByRole("link", { name: "Data recovery To do" });
  await expect(capacity).toBeVisible();
  await expect(recovery).toBeVisible();
  await capacity.click();
  const capacityResponse = "Limit admission to the worker throughput.";
  await page.getByLabel("Your response").fill(capacityResponse);
  await page.getByText("Save attempt").click();
  await expect(coverage).toContainText("Cedar Harbor · 2 of 3");
  await page.reload();
  await expect(coverage).toContainText("Cedar Harbor · 2 of 3");
  await expect(
    page.getByRole("link", { name: "Incident leadership Attempted" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Capacity planning Attempted" }),
  ).toBeVisible();
  await expect(recovery).toBeVisible();
  await expect(page.locator("summary")).toHaveCount(3);
  for (const response of [...responses, capacityResponse]) {
    const attempt = page.locator("details").filter({ hasText: response });
    await attempt.locator("summary").click();
    await expect(attempt.getByText(response)).toBeVisible();
  }
  await expect(
    page.getByText("Proficiency unassessed · Retention unknown"),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("reloaded.png"),
    fullPage: true,
  });
  await recovery.click();
  await page.getByLabel("Your response").fill("Compare both write logs.");
  await page.getByText("Save attempt").click();
  await expect(coverage).toContainText("Cedar Harbor · 3 of 3");
  await expect(page.getByRole("heading", { name: "You’ve tried every area." })).toBeVisible();
  await page.getByRole("link", { name: "Practice again" }).click();
  await expect(page.getByRole("heading", { name: "A stalled rollout" })).toBeVisible();
  await expect(page.locator(".caption")).toHaveText("Cedar Harbor");
  await expect(page.getByLabel("Your response")).toBeEditable();
  await page.getByText("Targets", { exact: true }).click();
  await addCompany(page, "Lakefield");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(coverage).toContainText("Lakefield · 0 of 3");
  await expect(page.locator("summary")).toHaveCount(0);
});

test("a failed write retains the draft and grants no coverage", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Storage full");
    };
  });
  await page.goto("/targets");
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Cedar Harbor");
  await page.getByText("Save target").click();
  const saveError = page
    .getByRole("alert")
    .filter({ hasText: "Could not save" });
  await expect(saveError).toBeVisible();
  await expect(page.getByRole("status")).toBeEmpty();
  await expect(page.getByLabel("Company name")).toBeEditable();
  await expect(page.getByText("Save target")).toBeEnabled();
  await page.goto("/practice?question=recovery");
  const response = page.getByLabel("Your response");
  await response.fill("Compare write logs.");
  await page.getByText("Save attempt").click();
  await expect(saveError).toBeVisible();
  await expect(response).toHaveValue("Compare write logs.");
  await expect(response).toBeEditable();
  await expect(page.getByText("Save attempt")).toBeEnabled();
  await page.getByRole("link", { name: "Today" }).click();
  await expect(
    page.getByRole("link", { name: "Start practice" }),
  ).toBeVisible();
  await expect(page.getByText(/areas attempted/)).toHaveCount(0);
});

test("double-clicking save records one attempt and announces success", async ({
  page,
}) => {
  await page.goto("/practice?question=incident");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByLabel("Your response").fill("Pause rollout.");
  await page.getByText("Save attempt").dblclick();
  await expect(page.getByRole("status")).toHaveText("Attempt saved.");
  await expect(page.locator("summary")).toHaveCount(1);
  await page.reload();
  await expect(page.locator("summary")).toHaveCount(1);
  await expect(page.getByText("Attempt saved.")).toHaveCount(0);
});

test("a deleted target requires explicit draft reassignment", async ({
  page,
  context,
}) => {
  await page.goto("/targets");
  await addCompany(page, "Lakefield");
  await page.getByText("Start practice").click();
  const draft = page.getByLabel("Your response");
  await draft.fill("Pause rollout.");
  const other = await context.newPage();
  await other.goto("/");
  await other.evaluate(() => localStorage.clear());
  await expect(page.getByText("Target unavailable")).toBeVisible();
  const save = page.getByText("Save attempt");
  await expect(save).toBeDisabled();
  await expect(draft).toHaveValue("Pause rollout.");
  await page.getByText("Move draft to independent practice").click();
  await expect(draft).toHaveValue("Pause rollout.");
  await expect(page.getByRole("link", { name: "Add a target" })).toHaveCount(0);
  await save.click();
  await expect(
    page.getByText("Independent practice · 1 of 3 areas attempted"),
  ).toBeVisible();
  await page.reload();
  await page.locator("summary").click();
  await expect(page.getByText("Pause rollout.")).toBeVisible();
});

test("Today supports pausing the orbit and reduced motion", async ({
  page,
}) => {
  await page.goto("/");
  const canvas = page.locator("canvas");
  const orbitMoves = () =>
    canvas.evaluate(async (element: HTMLCanvasElement) => {
      const nextFrame = () => new Promise<number>(requestAnimationFrame);
      await nextFrame();
      const start = await nextFrame();
      const initial = element.toDataURL();
      let time = start;
      while (time - start < 250) time = await nextFrame();
      return element.toDataURL() !== initial;
    });
  const pause = page.getByRole("button", { name: "Pause orbit" });
  await expect.poll(orbitMoves).toBe(true);
  await pause.press("Enter");
  const play = page.getByRole("button", { name: "Play orbit" });
  await expect(play).toBeFocused();
  expect(await orbitMoves()).toBe(false);
  await play.press("Enter");
  await expect(pause).toBeVisible();
  await expect.poll(orbitMoves).toBe(true);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(pause).toBeHidden();
  expect(await orbitMoves()).toBe(false);
  const start = page.getByRole("link", { name: "Start practice" });
  await start.focus();
  await expect(start.locator("svg")).toHaveCSS("animation-name", "none");
  await start.press("Enter");
  await expect(page.getByRole("heading", { name: "A stalled rollout" })).toBeVisible();
  await expect(canvas).toHaveCount(0);
});
