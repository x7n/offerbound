import { expect, test, type Page } from "@playwright/test";

async function counts(page: Page) {
  return page.evaluate(async () => {
    const open = indexedDB.open("offerbound-resumes");
    return new Promise<number[]>((resolve, reject) => {
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const names = ["originals", "drafts", "versions"];
        const tx = db.transaction(names);
        const requests = names.map((name) => tx.objectStore(name).count());
        tx.oncomplete = () => {
          db.close();
          resolve(requests.map((request) => request.result));
        };
      };
    });
  });
}

const start = (page: Page) => page.getByText("Start a blank resume").click();
const back = (page: Page) =>
  page.getByRole("button", { name: "Back", exact: true }).click();
const targets = (page: Page) =>
  page.getByRole("link", { name: "Targets" }).click();

test("untouched blank resumes leave no records or prompts", async ({
  page,
}) => {
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.goto("/experience");
  await start(page);
  await expect(page.getByText("Delete resume")).toHaveCount(0);
  await expect(page.getByText("Not saved yet")).toBeVisible();
  expect(await counts(page)).toEqual([0, 0, 0]);
  await back(page);
  await expect(page.getByText("Start a blank resume")).toBeVisible();
  await expect(page.getByText("File limits and privacy")).toHaveCount(0);
  await start(page);
  await targets(page);
  await expect(
    page.getByRole("heading", { name: "Where would you like to work?" }),
  ).toBeVisible();
  await page.goBack();
  await start(page);
  await page.reload();
  await expect(page.getByText("Start a blank resume")).toBeVisible();
  expect(dialogs).toEqual([]);
  expect(await counts(page)).toEqual([0, 0, 0]);
});

test("discarding a blank leaves the next import and its review independent", async ({ page }) => {
  await page.goto("/experience");
  await start(page);
  await page.getByLabel("Resume name").fill("Discard this blank");
  await back(page);
  await page.getByRole("dialog").getByText("Leave without saving").click();
  expect(await counts(page)).toEqual([0, 0, 0]);
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  await page.getByLabel("Paste resume").fill("Experience\nCedar Labs | Engineer\n- Built release dashboards.");
  await page.getByText("Scan text", { exact: true }).click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await expect(page.getByText(/Resume evaluation runbook/)).toBeVisible();
  await page.locator(".company-head").click();
  await expect(page.locator(".story-summary")).toContainText("Built release dashboards.");
  await expect(page.getByLabel("Resume name")).not.toHaveValue("Discard this blank");
  await page.getByText("Save as a resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toHaveCount(1);
  expect(await counts(page)).toEqual([1, 1, 1]);
});

test("keep editing, discard and save a draft through same-tab navigation", async ({
  page,
}) => {
  await page.goto("/experience");
  await start(page);
  const name = page.getByLabel("Resume name");
  await name.fill("Synthetic draft");
  await back(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Keep editing")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(name).toHaveValue("Synthetic draft");
  await targets(page);
  await dialog.getByText("Keep editing").click();
  await expect(name).toHaveValue("Synthetic draft");
  await back(page);
  await dialog.getByText("Leave without saving").click();
  await start(page);
  expect(await counts(page)).toEqual([0, 0, 0]);
  await name.fill("Retained draft");
  await targets(page);
  await dialog.getByText("Save draft").click();
  await expect(page).toHaveURL(/\/targets$/);
  expect(await counts(page)).toEqual([1, 1, 0]);
  await page.goBack();
  await expect(name).toHaveValue("Retained draft");
  await expect(page.getByText("Delete resume")).toBeVisible();
});

test("a cancelled navigation releases the blank start only after settling", async ({ page }) => {
  await page.goto("/experience");
  await start(page);
  await page.getByLabel("Resume name").fill("Synthetic draft");
  await page.evaluate(() => {
    const { router } = (window as unknown as {
      next: { router: { push: () => Promise<boolean> } };
    }).next;
    const push = router.push;
    router.push = () => new Promise((resolve) => {
      window.addEventListener("cancel-navigation", () => {
        router.push = push;
        resolve(false);
      }, { once: true });
    });
  });
  await targets(page);
  await page.getByText("Leave without saving").click();
  const button = page.getByRole("button", { name: "Start a blank resume" });
  await expect(button).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event("cancel-navigation")));
  await button.click();
  await expect(page.getByText("Not saved yet")).toBeVisible();
});

for (const direction of ["back", "forward"] as const) {
  test(`an untouched blank cannot accept edits during browser ${direction}`, async ({ page }) => {
    await page.goto("/targets");
    await page.getByRole("link", { name: "Resume", exact: true }).click();
    await expect(page.getByText("Start a blank resume")).toBeVisible();
    if (direction === "forward") {
      await targets(page);
      await expect(page.getByRole("heading", { name: "Where would you like to work?" })).toBeVisible();
      await page.goBack();
      await start(page);
      await page.getByText("Edit profile").click();
      await page.getByLabel("Full name").fill("Synthetic example");
      await page.getByText("Save version").click();
      await page.getByText("Start blank").click();
    } else {
      await start(page);
    }
    const name = page.getByLabel("Resume name");
    const initial = await name.inputValue();
    await name.focus();
    await page.evaluate((direction) => new Promise<void>((started) => {
      const { router } = (window as unknown as {
        next: { router: { getRouteInfo: (...args: unknown[]) => Promise<unknown> } };
      }).next;
      const load = router.getRouteInfo;
      router.getRouteInfo = async (...args) => {
        router.getRouteInfo = load;
        started();
        await new Promise<void>((resolve) => {
          window.addEventListener("continue-navigation", () => resolve(), { once: true });
        });
        return load.apply(router, args);
      };
      history[direction]();
    }), direction);
    await expect(name).not.toBeFocused();
    await name.evaluate((input) => input.focus());
    await page.keyboard.type("Late edit");
    await expect(name).toHaveValue(initial);
    await page.evaluate(() => window.dispatchEvent(new Event("continue-navigation")));
    await expect(page.getByRole("heading", { name: "Where would you like to work?" })).toBeVisible();
    expect(await counts(page)).toEqual(direction === "back" ? [0, 0, 0] : [1, 1, 1]);
  });
}

test("saving a blank restores ordinary skill editing", async ({ page }) => {
  await page.goto("/experience");
  await start(page);
  const add = page.getByRole("button", { name: "Add skill" });
  const skill = page.getByRole("textbox", { name: "Skill", exact: true });
  await add.click();
  await skill.fill("Synthetic skill");
  await page.getByText("Save skill").click();
  await add.click();
  await skill.fill("Unfinished");
  const remove = page.getByRole("button", { name: "Remove Synthetic skill" });
  await expect(remove).toBeDisabled();
  await page.locator("form").filter({ has: skill }).getByText("Cancel").click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Delete resume")).toBeVisible();
  await add.click();
  await skill.fill("Unfinished");
  await expect(remove).toBeEnabled();
  await page.getByRole("button", { name: "Synthetic skill", exact: true }).click();
  await expect(skill).toHaveValue("Synthetic skill");
  await skill.fill("Changed");
  await page.getByText("Edit skills").click();
  await expect(skill).toHaveValue("Synthetic skill");
});

test("browser history protects unfinished skill text", async ({ page }) => {
  await page.goto("/targets");
  await page.getByRole("link", { name: "Resume", exact: true }).click();
  await start(page);
  await page.getByRole("button", { name: "Add skill" }).click();
  const skill = page.getByRole("textbox", { name: "Skill", exact: true });
  await skill.fill("Synthetic skill");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByText("Edit skills").click();
  await expect(skill).toHaveValue("Synthetic skill");
  await page.evaluate(() => history.back());
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Save draft")).toBeDisabled();
  await dialog.getByText("Keep editing").click();
  await expect(page).toHaveURL(/\/experience$/);
  await expect(skill).toHaveValue("Synthetic skill");
  await page.getByText("Save skill").click();
  await page.evaluate(() => history.back());
  await dialog.getByText("Leave without saving").click();
  await expect(page).toHaveURL(/\/targets$/);
  expect(await counts(page)).toEqual([0, 0, 0]);
});

test("failed first version is atomic and library Start blank is transient", async ({
  page,
}) => {
  await page.goto("/experience");
  await start(page);
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("Riley Reed");
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      const result = add.apply(this, args);
      if (this.name === "drafts") {
        IDBObjectStore.prototype.add = add;
        this.transaction.abort();
      }
      return result;
    };
  });
  await page.getByText("Save version").click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Could not save",
  );
  await expect(page.getByLabel("Full name")).toHaveValue("Riley Reed");
  expect(await counts(page)).toEqual([0, 0, 0]);
  await page.getByText("Save version").click();
  await page.getByText("Start blank").click();
  await back(page);
  await expect(page.getByText("Open and edit")).toHaveCount(1);
  expect(await counts(page)).toEqual([1, 1, 1]);
});

test("history without the Navigation API returns to the original entry", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "navigation", { value: undefined }),
  );
  await page.goto("/");
  await targets(page);
  await expect(
    page.getByRole("heading", { name: "Where would you like to work?" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Resume", exact: true }).click();
  await start(page);
  await page.getByLabel("Resume name").fill("Synthetic draft");
  await page.evaluate(() => history.back());
  await page.getByRole("dialog").getByText("Leave without saving").click();
  await expect(
    page.getByRole("heading", { name: "Where would you like to work?" }),
  ).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
});

test("legacy Forward and multi-entry Back keep their direction after cancellation", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "navigation", { value: undefined }),
  );
  await page.goto("/experience");
  await expect(page.getByText("Start a blank resume")).toBeVisible();
  await targets(page);
  const target = page.getByRole("heading", {
    name: "Where would you like to work?",
  });
  await expect(target).toBeVisible();
  await page.getByRole("link", { name: "Resume", exact: true }).click();
  await expect(page.getByText("Start a blank resume")).toBeVisible();
  await targets(page);
  await expect(target).toBeVisible();
  await page.goBack();
  await start(page);
  await page.getByLabel("Resume name").fill("Synthetic draft");
  for (const distance of [-2, 1]) {
    await page.evaluate((delta) => history.go(delta), distance);
    await page.getByRole("dialog").getByText("Keep editing").click();
    await expect(page).toHaveURL(/\/experience$/);
    await expect(page.getByLabel("Resume name")).toHaveValue("Synthetic draft");
  }
  await page.evaluate(() => history.forward());
  await page.getByRole("dialog").getByText("Leave without saving").click();
  await expect(target).toBeVisible();
  await page.goBack();
  await expect(page.getByText("Start a blank resume")).toBeVisible();
});

test("legacy Back and Forward count native fragment entries", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "navigation", { value: undefined }),
  );
  await page.goto("/experience");
  await expect(page.getByText("Start a blank resume")).toBeVisible();
  await targets(page);
  const target = page.getByRole("heading", { name: "Where would you like to work?" });
  await expect(target).toBeVisible();
  await page.evaluate(() => { location.hash = "main"; });
  await expect(page).toHaveURL(/\/targets#main$/);
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const today = page.getByRole("heading", { name: "Today" });
  await expect(today).toBeVisible();
  await page.getByRole("link", { name: "Resume", exact: true }).click();

  for (const distance of [-3, 3]) {
    await start(page);
    const name = page.getByLabel("Resume name");
    await name.fill("Synthetic draft");
    const dialog = page.getByRole("dialog");
    await page.evaluate((delta) => history.go(delta), distance);
    await dialog.getByText("Keep editing").click();
    await expect(page).toHaveURL(/\/experience$/);
    await expect(name).toHaveValue("Synthetic draft");
    await page.evaluate((delta) => history.go(delta), distance);
    await dialog.getByText("Leave without saving").click();
    if (distance < 0) {
      await expect(target).toBeVisible();
      await expect(page).toHaveURL(/\/targets$/);
      await page.goBack();
    } else {
      await expect(today).toBeVisible();
    }
  }
  expect(await counts(page)).toEqual([0, 0, 0]);
});

test("legacy history branches from a repeated Experience entry after untouched Back", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "navigation", { value: undefined }),
  );
  await page.goto("/targets");
  const experience = page.getByRole("link", { name: "Resume", exact: true });
  const target = page.getByRole("heading", { name: "Where would you like to work?" });
  await experience.click();
  await expect(page.getByText("Start a blank resume")).toBeVisible();
  await targets(page);
  await expect(target).toBeVisible();
  await experience.click();
  await start(page);
  await page.evaluate(() => new Promise<void>((resolve) => {
    window.addEventListener("popstate", () => resolve(), { once: true });
    history.go(-2);
  }));
  await targets(page);
  await expect(target).toBeVisible();
  await experience.click();
  await start(page);
  const name = page.getByLabel("Resume name");
  await name.fill("Synthetic draft");
  const entry = await page.evaluate(() => history.state.key);
  await page.evaluate(() => history.go(-3));
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Keep editing").click();
  await expect(page).toHaveURL(/\/experience$/);
  await expect.poll(() => page.evaluate(() => history.state.key)).toBe(entry);
  await expect(name).toHaveValue("Synthetic draft");
  await page.evaluate(() => history.go(-3));
  await dialog.getByText("Leave without saving").click();
  await expect(target).toBeVisible();
  await page.goForward();
  await start(page);
  expect(await counts(page)).toEqual([0, 0, 0]);
});

test("the first traversal can revisit a previous Experience entry", async ({
  page,
}) => {
  await page.goto("/experience");
  await targets(page);
  await expect(
    page.getByRole("heading", { name: "Where would you like to work?" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Resume", exact: true }).click();
  await start(page);
  await page.getByLabel("Resume name").fill("Synthetic draft");
  await page.evaluate(() => history.go(-2));
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByLabel("Resume name")).toHaveValue("Synthetic draft");
  await page.evaluate(() => history.back());
  await page.getByText("Leave without saving").click();
  await expect(
    page.getByRole("heading", { name: "Where would you like to work?" }),
  ).toBeVisible();
});
