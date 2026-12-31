import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

function controls(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const click = (name: string) => button(name).click();
  const fill = (name: string, value: string) =>
    page.getByLabel(name, { exact: true }).fill(value);
  async function field(name: string, value: string) {
    await page
      .locator(".resume-field")
      .filter({ hasText: name })
      .first()
      .press("Enter");
    await fill(name, value);
    await click("Done");
  }
  async function delaySelection(name: string) {
    await expect(button(name)).toBeEnabled();
    const read = await page.evaluateHandle(() => {
      const get = IDBObjectStore.prototype.get;
      const state = { release: undefined as (() => void) | undefined };
      IDBObjectStore.prototype.get = function (key) {
        const request = get.call(this, key);
        if (this.name === "records") {
          IDBObjectStore.prototype.get = get;
          request.addEventListener("success", (event) => {
            event.stopImmediatePropagation();
            state.release = () => request.dispatchEvent(new Event("success"));
          }, { once: true });
        }
        return request;
      };
      return state;
    });
    // Clearing a previous status can move another button under the pointer.
    await button(name).evaluate((target: HTMLButtonElement) => {
      target.click();
      target.click();
    });
    await expect.poll(() => read.evaluate((r) => !!r.release)).toBe(true);
    await expect(button(name)).toBeDisabled();
    return () => read.evaluate((r) => r.release!());
  }

  return { button, click, fill, field, delaySelection };
}

test("blank template, role groups, guided stories and approved copies stay independent", async ({
  page,
}, info) => {
  const { button, click, fill, field } = controls(page);
  await page.goto("/experience");
  await page.getByText("Shared records", { exact: true }).click();
  await click("Profile");
  await field("Full name", "Riley Chen");
  await click("Edit profile");
  await click("Add field");
  await fill("Field label", "Availability");
  await fill("Value", "Spring\nSummer");
  await click("Done editing");
  await page.locator(".resume-field").filter({ hasText: "Availability" }).click();
  await expect(page.getByRole("textbox", { name: "Availability", exact: true })).toHaveValue("Spring\nSummer");
  await click("Done");
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toBeVisible();
  await page.getByText("Shared records", { exact: true }).click();
  await click("Start a blank resume");
  await expect(page.locator("details.component[open]")).toHaveCount(4);
  await expect(button("Save version")).toBeDisabled();
  await expect(page.getByText("Riley Chen")).toHaveCount(0);
  await click("Use current shared profile");
  await click("Replace draft profile");
  await expect(page.getByText("Spring Summer", { exact: true })).toBeVisible();
  await field("Full name", "Riley Taylor");
  await click("Add skill");
  await fill("Skill", "Rust");
  await click("Save skill");
  await click("Rust");
  await fill("Skill", "Go");
  await click("Save skill");
  await click("Remove Go");
  await expect(button("Go")).toHaveCount(0);
  await click("Add education");
  await field("School", "Coast College");
  await field("Degree", "BS");
  await click("Add company");
  await field("Company", "Cedar Labs");
  await field("Role title", "Engineer");
  await click("Add story");
  await click("Guide me");
  await fill("Situation", "Our queue stalled.");
  await expect(button("Review wording")).toBeDisabled();
  await fill("Your action or behavior", "I fixed retries.");
  await click("Review wording");
  await expect(page.getByLabel("Proposed wording")).toHaveValue(
    "Our queue stalled. I fixed retries.",
  );
  await expect(button("Edit story")).toHaveCount(0);
  await page
    .getByRole("textbox", { name: "Proposed wording" })
    .fill("Fixed stalled retries.");
  await click("Save story");
  await expect(button("Edit story")).toHaveCount(1);
  page.once("dialog", (d) => d.accept());
  await click("Save role to Work Experience");
  await expect(page.getByText("Role added to Work Experience.")).toBeVisible();
  await click("Save version");
  await page.getByText("Shared records", { exact: true }).click();
  await click("Work Experience");
  await page.locator(".company-head").click();
  await click("Add role or team");
  await page
    .locator(".resume-field")
    .filter({ hasText: "Role title" })
    .last()
    .click();
  await fill("Role title", "Manager");
  await click("Done");
  await button("Add story").last().click();
  await click("Write it yourself");
  await fill("Story", "Led hiring.");
  await click("Save story");
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByText("Shared records", { exact: true }).click();
  await click("Work Experience");
  await expect(page.locator(".company-head")).toHaveCount(1);
  await page.locator(".company-head").click();
  await expect(button("Edit role")).toHaveCount(2);
  await expect(
    page.getByText("Led hiring.", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.locator("[data-folding]")).toHaveCount(0);
  await page.screenshot({
    path: info.outputPath("shared.png"),
    fullPage: true,
  });
  await click("Profile");
  await expect(page.getByText("Riley Chen")).toBeVisible();
  await page.getByText("Shared records", { exact: true }).click();
  await click("Open and edit");
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  await expect(page.locator(".snapshot")).toContainText("Riley Taylor");
  await expect(page.locator(".snapshot")).toContainText("Coast College");
  await expect(page.locator(".snapshot")).not.toContainText("Led hiring");
  await click("Copy from Work Experience");
  await click("Copy Cedar Labs · Manager (1 stories)");
  await page.locator(".company-head").click();
  await expect(button("Edit role")).toHaveCount(2);
});

test("long imported snapshot, duplicate, compare, restore, archive and scoped deletion", async ({
  page,
}, info) => {
  const { click, fill, field } = controls(page);
  await page.goto("/experience");
  const stories = Array.from(
    { length: 30 },
    (_, i) =>
      "- Built tooling for team " +
      (i + 1) +
      ". " +
      "Detailed evidence. ".repeat(8),
  );
  const source = [
    "Riley Chen",
    "Skills",
    "Python, TypeScript",
    "Experience",
    "Cedar Labs",
    "Software Engineer",
    "2020 - Present",
    ...stories,
    "Education",
    "Coast College",
  ].join("\n");
  await page.getByText("Paste text", { exact: true }).click();
  await fill("Paste resume", source);
  await click("Scan text");
  await page.getByText("Resume tools", { exact: true }).click();
  await click("Save as a resume");
  await click("Open resume");
  await page.getByText("Resume tools", { exact: true }).click();
  await click("Go to Skills");
  await expect(page.getByText("Python", { exact: true })).toBeVisible();
  await page.locator(".company-head").click();
  await expect(page.locator(".story-summary")).toHaveCount(30);
  await page.locator(".story-summary summary").first().click();
  await expect(page.locator(".story-summary[open]")).toHaveCount(1);
  await page.locator(".story-summary summary").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("long.png") });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  const version = (n: number) =>
    page
      .getByRole("button", { name: new RegExp("^Version " + n + " ·") })
      .click();
  await version(1);
  await click("Duplicate for a role");
  await fill("New resume name", "Staff copy");
  await page.locator("form").getByLabel("Target company").fill("Harbor Labs");
  await page
    .locator("form")
    .getByLabel("Target role")
    .fill("Staff Platform Engineer");
  await click("Create draft");
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.getByLabel("Resume name", { exact: true })).toHaveValue(
    "Staff copy",
  );
  await click("Save as a resume");
  const row = page.locator(".resume-row").filter({ hasText: "Staff copy" });
  await row.getByText("Open resume").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await field("Full name", "Riley Taylor");
  await click("Save version");
  await row.getByText("Open resume").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await version(1);
  await click("Compare versions");
  await expect(page.locator(".fields .response").first()).toContainText(
    "Riley Chen",
  );
  await expect(page.locator(".fields .response").last()).toContainText(
    "Riley Taylor",
  );
  await expect(
    page.getByRole("button", { name: "Download full resume (.txt)" }),
  ).toHaveAccessibleDescription(/private information and unverified wording/);
  const download = page.waitForEvent("download");
  await click("Download full resume (.txt)");
  const text = await readFile(await (await download).path(), "utf8");
  expect(text).toContain("Riley Chen");
  expect(text).toContain("team 30.");
  expect(text).not.toContain("Riley Taylor");
  await click("Go to Skills");
  await click("Add skill");
  await click("Restore as draft");
  await click("Replace working draft");
  await expect(page.getByRole("button", { name: "Save skill" })).toHaveCount(0);
  await expect(page.getByText("Riley Chen", { exact: true })).toBeVisible();
  await version(2);
  await expect(page.locator(".snapshot")).toContainText("Riley Taylor");
  await click("Saved resumes");
  await row.getByText("Archive").click();
  await page.getByText(/Archived resumes/).click();
  await click("Restore resume");
  await expect(row).toContainText("Draft edited");
  await row.getByText("Delete resume").click();
  await click("Cancel");
  await row.getByText("Delete resume").click();
  await click("Delete permanently");
  await expect(row).toHaveCount(0);
  await click("Open resume");
  await page.getByText("Resume tools", { exact: true }).click();
  await version(1);
  await expect(page.locator(".snapshot")).toContainText("Riley Chen");
});

test("tab switches preserve local imports and failed shared writes can retry", async ({
  page,
}) => {
  const { click, field, fill, button } = controls(page);
  await page.goto("/experience");
  await page.getByText("Paste text", { exact: true }).click();
  await fill("Paste resume", "Private local input");
  await page.getByText("Shared records", { exact: true }).click();
  await click("Profile");
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "records") {
        IDBObjectStore.prototype.put = put;
        request.addEventListener("success", () => this.transaction.abort());
      }
      return request;
    };
  });
  await field("Full name", "Riley Chen");
  await expect(page.getByText(/Save failed/)).toBeVisible();
  await page.getByText("Shared records", { exact: true }).click();
  await expect(page.getByLabel("Paste resume")).toHaveValue(
    "Private local input",
  );
  await click("Scan text");
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(button("Use current shared profile")).toHaveCount(0);
  await expect(button("Copy from Work Experience")).toHaveCount(0);
  await field("Full name", "Draft name");
  await click("Save as a resume");
  await page.getByText("Shared records", { exact: true }).click();
  await click("Profile");
  await expect(page.getByText("Riley Chen")).toBeVisible();
  await click("Retry save");
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByText("Shared records", { exact: true }).click();
  await click("Profile");
  await expect(page.getByText("Riley Chen")).toBeVisible();
  await page.getByText("Shared records", { exact: true }).click();
  await click("Open resume");
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.getByText("Draft name", { exact: true })).toBeVisible();
  await expect(page.getByText("Riley Chen", { exact: true })).toHaveCount(0);
});

test("skill edits preserve imported rows and sibling wording", async ({ page }) => {
  const { click, fill } = controls(page);
  await page.goto("/experience");
  await page.getByText("Paste text", { exact: true }).click();
  await fill("Paste resume", "Riley Chen\nSkills\nLanguages: Python, TypeScript\nTools: Git; Docker; Vim");
  await click("Scan text");
  await page.getByText("Resume tools", { exact: true }).click();
  await click("Go to Skills");
  await click("Add skill");
  await fill("Skill", "Rust");
  await click("Save skill");
  await page.getByText("Docker", { exact: true }).click();
  await fill("Skill", "Podman");
  await click("Save skill");
  await click("Remove Git");
  await click("Save as a resume");
  await click("Open resume");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  const download = page.waitForEvent("download");
  await click("Download full resume (.txt)");
  expect(await readFile(await (await download).path(), "utf8")).toContain(
    "Skills\nLanguages: Python, TypeScript\nTools: Podman; Vim\nRust",
  );
});

test("label-only rows survive snapshots and company and role compare separately", async ({ page }) => {
  const { button, click, fill } = controls(page);
  await page.goto("/experience");
  await click("Start a blank resume");
  await click("Edit skills");
  await click("Add skill");
  await expect(button("Save version")).toBeDisabled();
  await fill("Category", "Languages");
  await expect(button("Save version")).toBeEnabled();
  await click("Done editing");
  await expect(button("Languages")).toBeVisible();
  await click("Edit profile");
  await click("Add link");
  await fill("Link label", "Portfolio");
  await click("Add field");
  await fill("Field label", "Availability");
  await click("Add field");
  await click("Done editing");
  await page.getByText("Other sections", { exact: true }).click();
  await click("Edit sections");
  await click("Add section");
  await fill("Section title", "Certifications");
  await click("Add section");
  await click("Done editing");
  await page.getByText("Target company and role (optional)").click();
  await fill("Target company", "Acme");
  await click("Save version");
  await expect(page.locator(".resume-row")).toContainText("Target company: Acme");
  await click("Open and edit");
  await page.locator("summary").filter({ hasText: "Target company: Acme" }).click();
  await fill("Target company", "");
  await fill("Role for this resume", "Acme");
  await click("Save version");
  await click("Open and edit");
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  const preview = page.locator(".snapshot");
  await expect(preview).toContainText("Target company: Acme");
  await expect(preview.getByRole("heading", { name: "Certifications" })).toBeVisible();
  await click("Compare versions");
  const columns = page.locator(".fields .response");
  await expect(columns.first()).toContainText("Target company: Acme");
  await expect(columns.last()).toContainText("Target role: Acme");
  const download = page.waitForEvent("download");
  await click("Download full resume (.txt)");
  expect(await readFile(await (await download).path(), "utf8")).toBe(
    "Profile\nPortfolio\nAvailability\n\nSkills\nLanguages\n\nCertifications",
  );
  await click("Saved resumes");
  await click("Start blank");
  await expect(button("Save version")).toBeDisabled();
  await expect(page.getByText("Blank draft", { exact: true })).toBeVisible();
});

test("clearing imported education keeps focus for replacement", async ({ page }) => {
  const { click, fill, field } = controls(page);
  await page.goto("/experience");
  await page.getByText("Paste text", { exact: true }).click();
  await fill("Paste resume", "Sam Reed\nEducation\nCoast College");
  await click("Scan text");
  await page.getByText("Resume tools", { exact: true }).click();
  await click("Go to Education");
  await click("Add education");
  await field("School", "Lake University");
  await page.locator(".resume-field").filter({ hasText: "Coast College" }).click();
  const education = page.getByRole("textbox", { name: "Education", exact: true });
  await education.clear();
  await expect(education).toBeFocused();
  await page.keyboard.insertText("Hill College");
  await click("Done");
  await click("Save as a resume");
  await click("Open resume");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  await expect(page.locator(".snapshot")).toContainText("Hill College Lake University");
});

test("story facts compare independently of downloaded wording", async ({ page }) => {
  const { click, fill, field } = controls(page);
  await page.goto("/experience");
  await click("Start a blank resume");
  await click("Add company");
  await field("Company", "Cedar Labs");
  await click("Add story");
  await click("Guide me");
  await fill("Situation", "Private queue incident");
  await fill("Your action or behavior", "I fixed retries.");
  await fill("Result or evidence (optional)", "Queue recovered");
  await click("Review wording");
  await page.getByRole("textbox", { name: "Proposed wording" }).fill("Fixed retries.");
  await click("Save story");
  await click("Save version");
  await click("Open and edit");
  await page.locator(".company-head").click();
  await click("Edit story");
  await page.getByRole("textbox", { name: "Outcome" }).fill("Queue drained");
  await click("Done editing");
  await click("Save version");
  await click("Open and edit");
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  const preview = page.locator(".snapshot");
  await preview.getByText("Story details").click();
  await expect(preview.getByText("Context: Private queue incident")).toBeVisible();
  await expect(preview.getByText("Contribution: I fixed retries.")).toBeVisible();
  await expect(preview.getByText("Outcome: Queue recovered")).toBeVisible();
  await click("Compare versions");
  const columns = page.locator(".fields details");
  await expect(columns.first().getByText("Outcome: Queue recovered")).toBeVisible();
  await expect(columns.last().getByText("Outcome: Queue drained")).toBeVisible();
  const download = page.waitForEvent("download");
  await click("Download full resume (.txt)");
  const file = await download;
  expect(file.suggestedFilename()).toBe("Untitled resume - v1.txt");
  expect(await readFile(await file.path(), "utf8")).toBe(
    "Experience\nCedar Labs\nFixed retries.",
  );
});

test("shared pickers refresh contributions and recheck other tabs before copying", async ({
  page, context,
}) => {
  const { click, field, button } = controls(page);
  const other = await context.newPage();
  const edit = controls(other);
  await other.goto("/experience");
  await page.goto("/experience");
  await click("Start a blank resume");
  await field("Full name", "Riley Chen");
  await click("Use current shared profile");
  await expect(page.getByText("Shared profile is empty.")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await click("Update shared profile");
  await expect(page.locator(".card .response").filter({ hasText: "Riley Chen" })).toBeVisible();
  await other.getByText("Shared records", { exact: true }).click();
  await edit.click("Profile");
  await edit.field("Full name", "Taylor Reed");
  const saved = other.getByText("Saved in this browser", { exact: true });
  await expect(saved).toBeVisible();
  await click("Replace draft profile");
  await expect(page.getByText(/Shared records changed/)).toBeVisible();
  await expect(page.locator(".resume-field").filter({ hasText: "Riley Chen" })).toBeVisible();
  await expect(page.locator(".card .response").filter({ hasText: "Taylor Reed" })).toBeVisible();
  await click("Replace draft profile");
  await expect(page.locator(".resume-field").filter({ hasText: "Taylor Reed" })).toBeVisible();

  await click("Add company");
  await field("Company", "Cedar Labs");
  await field("Role title", "Engineer");
  await click("Add story");
  await click("Write it yourself");
  await controls(page).fill("Story", "Built tests.");
  await click("Save story");
  await click("Copy from Work Experience");
  await expect(page.getByText("No shared roles yet.")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await click("Save role to Work Experience");
  const copy = button("Copy Cedar Labs · Engineer (1 stories)");
  await expect(copy).toBeVisible();
  await other.getByText("Shared records", { exact: true }).click();
  await expect(other.locator(".shared-records h2")).toHaveCount(0);
  await other.getByText("Shared records", { exact: true }).click();
  await edit.click("Work Experience");
  await other.locator(".company-head").click();
  await edit.click("Edit story");
  await other.getByRole("textbox", { name: "Resume wording" }).fill("Built new tests.");
  await edit.click("Done editing");
  await expect(saved).toBeVisible();
  await copy.click();
  await expect(page.getByText(/Shared records changed/)).toBeVisible();
  await expect(button("Edit role")).toHaveCount(1);
  await page.getByText("Review stories", { exact: true }).click();
  await expect(page.getByText(/Built new tests/)).toBeVisible();
  await copy.click();
  await expect(button("Edit role")).toHaveCount(2);
  await expect(page.locator(".story-summary").last()).toContainText("Built new tests.");
});

test("unavailable storage blocks deletion without claiming a submission", async ({ page }) => {
  const { click, button, field } = controls(page);
  await page.goto("/experience");
  await click("Start a blank resume");
  await field("Full name", "Riley Chen");
  await click("Save version");
  for (const view of ["library", "editor"]) {
    await expect(button("Open and edit")).toBeVisible();
    if (view === "editor") {
      await click("Open and edit");
      await expect(button("Save version")).toBeVisible();
    }
    // Limit the storage failure to the deletion check. Background reads
    // from the workspace clock can otherwise consume a one-shot failure.
    await button("Delete resume").evaluate(target => {
      target.addEventListener("click", () => {
        const get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
          if (key === "offerbound.plan.v2") {
            Storage.prototype.getItem = get;
            throw new DOMException("Unavailable", "SecurityError");
          }
          return get.call(this, key);
        };
      }, { once: true });
    });
    await click("Delete resume");
    const dialog = page.getByRole("group", { name: "Confirm deletion" });
    await expect(dialog).toContainText("Check browser storage access");
    await expect(dialog).not.toContainText("linked to an application");
    await expect(button("Delete permanently")).toHaveCount(0);
    await click("Cancel");
    await click("Delete resume");
    await expect(button("Delete permanently")).toBeEnabled();
    await click("Cancel");
  }
});

test("Present disables both end date editors for shared and draft roles", async ({ page }) => {
  const { click, field, fill } = controls(page);
  await page.goto("/experience");
  await page.getByText("Shared records", { exact: true }).click();
  await click("Work Experience");
  for (const view of ["shared", "draft"]) {
    if (view === "draft") {
      await page.getByText("Shared records", { exact: true }).click();
      await click("Start a blank resume");
      await click("Save draft");
    }
    await click("Add company");
    if (view === "shared") await click("Done");
    await field("Start date", "2021");
    await click("Edit role");
    await fill("End date", "2023");
    const present = page.getByLabel("Present", { exact: true });
    await present.check();
    await expect(page.getByLabel("End date")).toBeDisabled();
    await click("Done editing");
    const end = page.locator(".resume-field").filter({ hasText: "End date" });
    await expect(end).toBeDisabled();
    await expect(end).toContainText("Present");
    await click("Edit role");
    await present.uncheck();
    await click("Done editing");
    await expect(end).toBeEnabled();
    await field("End date", "2024");
    await expect(page.locator(".company-head")).toContainText("2021 - 2024");
    await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  }
});

test("snapshots wait for both incoming copies and their draft writes", async ({ page }) => {
  const { click, field, fill, button, delaySelection } = controls(page);
  await page.goto("/experience");
  await page.getByText("Shared records", { exact: true }).click();
  await click("Profile");
  await field("Full name", "Taylor Reed");
  await click("Work Experience");
  await click("Add company");
  await fill("Company name", "Cedar Labs");
  await click("Done");
  await field("Role title", "Engineer");
  const saved = page.getByText("Saved in this browser", { exact: true });
  await expect(saved).toBeVisible();
  await page.getByText("Shared records", { exact: true }).click();
  await click("Start a blank resume");
  await field("Full name", "Riley Chen");
  await click("Save draft");
  await click("Use current shared profile");
  await click("Copy from Work Experience");
  const save = button("Save version");
  await expect(save).toBeEnabled();
  const role = await delaySelection("Copy Cedar Labs · Engineer (0 stories)");
  await expect(save).toBeDisabled();
  const profile = await delaySelection("Replace draft profile");
  await role();
  await expect(page.locator(".company-head")).toContainText("Cedar Labs");
  await expect(saved).toBeVisible();
  await expect(save).toBeDisabled();
  await profile();
  await expect(save).toBeEnabled();
  await save.click();
  await click("Open and edit");
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  const preview = page.locator(".snapshot");
  await expect(preview).toContainText("Taylor Reed");
  await expect(preview).toContainText("Cedar Labs");
  await expect(preview).not.toContainText("Riley Chen");
});

test("delayed shared selections apply once and respect cancel and restore", async ({ page }) => {
  const { click, field, fill, button, delaySelection } = controls(page);
  await page.goto("/experience");
  await page.getByText("Shared records", { exact: true }).click();
  await click("Work Experience");
  await click("Add company");
  await fill("Company name", "Cedar Labs");
  await click("Done");
  await field("Role title", "Engineer");
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await page.getByText("Shared records", { exact: true }).click();
  await click("Start a blank resume");
  await field("Full name", "Riley Chen");
  await click("Save version");
  await click("Open and edit");

  await click("Use current shared profile");
  const replace = await delaySelection("Replace draft profile");
  await click("Cancel");
  await replace();
  await expect(page.getByText("Riley Chen", { exact: true })).toBeVisible();

  const prompts: string[] = [];
  page.on("dialog", async (dialog) => {
    if (dialog.message().startsWith("Add this role")) return dialog.accept();
    prompts.push(dialog.message());
    await dialog.dismiss();
  });
  await click("Use current shared profile");
  const staleReplace = await delaySelection("Replace draft profile");
  await field("Email", "new@example.test");
  await staleReplace();
  await expect(button("Replace draft profile")).toHaveCount(0);
  await expect(page.getByText("new@example.test", { exact: true })).toBeVisible();

  const staleUpdate = await delaySelection("Update shared profile");
  await field("Email", "current@example.test");
  await staleUpdate();
  await expect(button("Update shared profile")).toBeEnabled();
  expect(prompts).toEqual([]);

  await expect(button("Save version")).toBeEnabled();
  const role = "Copy Cedar Labs · Engineer (0 stories)";
  await click("Copy from Work Experience");
  const copy = await delaySelection(role);
  await copy();
  await expect(page.locator(".company-head")).toHaveCount(1);
  await page.locator(".company-head").click();
  await expect(button("Edit role")).toHaveCount(1);

  await expect(page.locator("[data-folding]")).toHaveCount(0);
  await field("Role title", "Manager");
  await click("Copy from Work Experience");
  const saveRole = "Save role to Work Experience";
  await expect(button(role)).toBeEnabled();
  const share = await delaySelection(saveRole);
  await expect(button("Copy from Work Experience")).toBeDisabled();
  await expect(button(role)).toBeDisabled();
  await share();
  await expect(button("Copy Cedar Labs · Manager (0 stories)")).toBeEnabled();
  const secondCopy = await delaySelection(role);
  await expect(button(saveRole)).toBeDisabled();
  await secondCopy();
  await expect(button("Edit role")).toHaveCount(2);
  await expect(button(saveRole).first()).toBeEnabled();

  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  await click("Restore as draft");
  await click("Copy from Work Experience");
  const lateCopy = await delaySelection(role);
  await expect(button("Save version")).toBeDisabled();
  const lateUpdate = await delaySelection("Update shared profile");
  await click("Replace working draft");
  await expect(page.locator(".company-head")).toHaveCount(0);
  await lateCopy();
  await lateUpdate();
  await click("Use current shared profile");
  await expect(page.getByText("Shared profile is empty.")).toBeVisible();
  expect(prompts).toEqual([]);
  await expect(page.getByText("Draft matches version 1")).toBeVisible();
  await expect(page.locator(".company-head")).toHaveCount(0);
  await field("Email", "restored@example.test");
  await expect(button("Save version")).toBeEnabled();
});

test("source review preserves original education lines after edits", async ({ page }) => {
  const { click, field, fill } = controls(page);
  await page.goto("/experience");
  const lines = "Coast College\nBS\nComputing\n2018 - 2022\nSeattle, WA\nHonors\nDean's list";
  await page.getByText("Paste text", { exact: true }).click();
  await fill("Paste resume", "Sam Reed\nEducation\n" + lines);
  await click("Scan text");
  await page.getByText("Resume tools", { exact: true }).click();
  await click("Go to Education");
  await page.locator(".resume-field").filter({ hasText: "Coast College" }).click();
  await page.getByRole("textbox", { name: "Education", exact: true }).clear();
  await click("Done");
  await click("Add education");
  await field("School", "Coast College");
  await field("Degree", "BS");
  await field("Field of study", "Computing");
  await field("Dates", "2018 - 2022");
  await field("School location", "Seattle, WA");
  await field("Details", "Honors\nDean's list");
  await page.getByText(/Review source matches/).click();
  const row = page.locator("article").filter({ hasText: "Coast College" });
  await expect(row.locator("small")).toHaveText("Education · Line 3");
  await expect(row.locator("p")).toHaveText(lines);
  await click("Remove education");
  await expect(row.locator("small")).toHaveText("Education · Line 3");
});

for (const action of ["close preview", "save edit", "fail edit"]) {
  test(`delayed duplicate respects the original draft after ${action}`, async ({ page }) => {
    const { click, field, fill } = controls(page);
    await page.goto("/experience");
    await click("Start a blank resume");
    await field("Full name", "Riley Chen");
    await fill("Resume name", "Original resume");
    await click("Save version");
    await click("Open and edit");
    await page.getByRole("button", { name: /^Version 1 ·/ }).click();
    await click("Duplicate for a role");
    await fill("New resume name", "Engineer copy");
    const pending = await page.evaluateHandle(() => {
      const add = IDBObjectStore.prototype.add;
      const state = { release: undefined as (() => void) | undefined };
      IDBObjectStore.prototype.add = function (...args) {
        const request = add.apply(this, args);
        if (this.name === "originals") {
          IDBObjectStore.prototype.add = add;
          request.addEventListener("success", (event) => {
            event.stopImmediatePropagation();
            state.release = () => request.dispatchEvent(new Event("success"));
          }, { once: true });
        }
        return request;
      };
      return state;
    });
    await click("Create draft");
    await expect.poll(() => pending.evaluate((state) => !!state.release)).toBe(true);
    if (action === "close preview") {
      await click("Close preview");
    } else {
      if (action === "fail edit") {
        await page.evaluate(() => {
          const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (...args) {
            const request = put.apply(this, args);
            if (this.name === "drafts") {
              IDBObjectStore.prototype.put = put;
              request.addEventListener("success", () => this.transaction.abort());
            }
            return request;
          };
        });
      }
      await fill("Resume name", "Edited resume");
      await expect(page.getByText(action === "fail edit" ? "Retry save" : "Saved in this browser", { exact: true })).toBeVisible();
    }
    await pending.evaluate((state) => state.release!());
    await expect(page.getByText("Copy available in Saved resumes.")).toBeVisible();
    await expect(page.getByLabel("Resume name", { exact: true })).toHaveValue(
      action === "close preview" ? "Original resume" : "Edited resume",
    );
    if (action === "fail edit") await click("Retry save");
    await click("Saved resumes");
    await expect(page.getByRole("heading", { name: "Engineer copy" })).toBeVisible();
  });
}

test("shared role choices distinguish locations and copy the selected city", async ({ page }) => {
  const { button, click, field } = controls(page);
  await page.goto("/experience");
  await click("Start a blank resume");
  await click("Add company");
  await field("Company", "Cedar");
  await field("Role title", "Engineer");
  for (const city of ["Seattle", "Boston"]) {
    await field("Role location", city);
    page.once("dialog", (dialog) => dialog.accept());
    await click("Save role to Work Experience");
    await expect(page.getByText("Role added to Work Experience.")).toBeVisible();
  }
  await click("Copy from Work Experience");
  await expect(button("Copy Cedar · Engineer · Boston (0 stories)")).toBeVisible();
  await click("Copy Cedar · Engineer · Seattle (0 stories)");
  await expect(page.getByRole("heading", { name: "Engineer · Seattle" })).toBeVisible();
});

test("leaving during the shared read never prompts for a role contribution", async ({ page }) => {
  const { click, field, delaySelection } = controls(page);
  await page.goto("/experience");
  await click("Start a blank resume");
  await click("Add company");
  await field("Company", "Cedar Labs");
  await field("Role title", "Engineer");
  const prompts: string[] = [];
  page.on("dialog", async (dialog) => {
    prompts.push(dialog.message());
    await dialog.accept();
  });
  const release = await delaySelection("Save role to Work Experience");
  await click("Save version");
  await expect(page.getByText("Open and edit")).toBeVisible();
  await release();
  await page.getByText("Shared records", { exact: true }).click();
  await click("Work Experience");
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  expect(prompts).toEqual([]);
  await expect(page.locator(".company-head")).toHaveCount(0);
});

test("recreating the last school restores the saved match without reloading", async ({ page }) => {
  const { click, field, button } = controls(page);
  await page.goto("/experience");
  await click("Start a blank resume");
  await field("Full name", "Riley Chen");
  await click("Add education");
  await field("School", "Coast College");
  await click("Save version");
  await click("Open and edit");
  await click("Remove education");
  await expect(button("Save version")).toBeEnabled();
  await click("Add education");
  await field("School", "Coast College");
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await expect(page.getByText("Draft matches version 1")).toBeVisible();
  await expect(button("Save version")).toBeDisabled();
  await field("Degree", "BS");
  await expect(button("Save version")).toBeEnabled();
});

test("delayed role contributions recheck the employer, role and stories before consent", async ({ page }) => {
  const { click, field, fill, delaySelection } = controls(page);
  await page.goto("/experience");
  await click("Start a blank resume");
  await click("Add company");
  await field("Company", "Cedar Labs");
  await field("Role title", "Engineer");
  const prompts: string[] = [];
  page.on("dialog", async (dialog) => {
    if (dialog.message().startsWith("Add this role")) prompts.push(dialog.message());
    await dialog.accept();
  });
  const save = "Save role to Work Experience";
  const canceled = page.getByText(/Role changed or removed/);
  async function changeWhileReading(edit: () => Promise<void>) {
    const release = await delaySelection(save);
    await expect(canceled).toHaveCount(0);
    await edit();
    await release();
    await expect(canceled).toBeVisible();
    expect(prompts).toEqual([]);
  }
  await changeWhileReading(() => field("Company", "Harbor Labs"));
  await changeWhileReading(() => field("Role title", "Manager"));
  await changeWhileReading(async () => {
    await click("Add story");
    await click("Write it yourself");
    await fill("Story", "Led hiring.");
    await click("Save story");
  });
  const approval = page.getByLabel(/verified the facts/);
  await approval.check();
  await changeWhileReading(() => approval.uncheck());
  await changeWhileReading(async () => {
    await click("Edit story");
    await page.getByRole("textbox", { name: "Resume wording" }).fill("Led interviews.");
    await click("Done editing");
  });
  await changeWhileReading(async () => {
    await click("Edit story");
    await click("Remove story");
  });
  await changeWhileReading(async () => {
    await click("Edit role");
    await click("Remove company");
  });
  await click("Copy from Work Experience");
  await expect(page.getByText("No shared roles yet.")).toBeVisible();
  await click("Cancel");
  await click("Add company");
  await field("Company", "Lake Labs");
  await field("Role title", "Designer");
  const release = await delaySelection(save);
  await field("Full name", "Riley Chen");
  await release();
  await expect(page.getByText("Role added to Work Experience.")).toBeVisible();
  expect(prompts).toHaveLength(1);
  await click("Copy from Work Experience");
  await expect(page.getByText("Copy Lake Labs · Designer (0 stories)")).toBeVisible();
});

test("pending file import protects shared editors until cancellation", async ({ page }) => {
  const { button, click, fill } = controls(page);
  await page.goto("/experience");
  await page.getByText("Shared records", { exact: true }).click();
  await expect(button("Work Experience")).toBeEnabled();
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function () {
      Worker.prototype.postMessage = post;
    };
  });
  await page.locator('input[type="file"]').setInputFiles({
    name: "local.txt", mimeType: "text/plain", buffer: Buffer.from("Riley Chen"),
  });
  await expect(button("Stop scan")).toBeVisible();
  await expect(button("Work Experience")).toBeDisabled();
  await expect(button("Profile")).toBeDisabled();
  await click("Stop scan");
  await click("Work Experience");
  await click("Add company");
  await click("Add story");
  await click("Guide me");
  await fill("Situation", "The queue stalled.");
  await expect(page.getByLabel("Situation")).toHaveValue("The queue stalled.");
});

test("shared company names and scoped removal preserve other companies and saved versions", async ({ page }, info) => {
  const { button, click, field, fill } = controls(page);
  const saved = page.getByText("Saved in this browser", { exact: true });
  const shared = page.getByText("Shared records", { exact: true });
  const name = page.getByRole("textbox", { name: "Company name" });
  const add = button("Add company");
  await page.goto("/experience");
  await shared.click();
  await click("Work Experience");
  await add.press("Enter");
  await expect(name).toBeFocused();
  await name.fill("Cedar Labs");
  await name.press("Enter");
  await expect(button("Edit company name")).toBeFocused();
  await field("Role title", "Engineer");
  await click("Add story");
  await click("Write it yourself");
  await fill("Story", "Built a release dashboard.");
  await click("Save story");
  await click("Add role or team");
  await page.locator(".resume-field").filter({ hasText: "Role title" }).last().click();
  await fill("Role title", "Manager");
  await click("Done");
  await click("Add company");
  await expect(name).toBeFocused();
  await name.fill("   ");
  await expect(page.locator(".company-head").last()).toContainText("Company unknown");
  await click("Done");
  await expect(saved).toBeVisible();
  await page.reload();
  await shared.click();
  await click("Work Experience");
  const unknown = page.locator(".folder").filter({ hasText: "Company unknown" });
  await expect(unknown.locator(".company-head")).toContainText("Company unknown");
  await expect(unknown.locator(".company-head")).toHaveAttribute("aria-expanded", "false");
  await unknown.getByText("Edit company name").press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("   ");
  await name.fill("Lake Studio");
  await name.press("Enter");
  await expect(page.locator(".company-head").last()).toHaveAttribute("aria-expanded", "false");
  await expect(saved).toBeVisible();
  await shared.click();
  await click("Start a blank resume");
  await click("Copy from Work Experience");
  await click("Copy Cedar Labs · Engineer (1 stories)");
  await click("Save version");
  await shared.click();
  await click("Work Experience");
  const cedar = page.locator(".folder").filter({ hasText: "Cedar Labs" });
  const remove = cedar.getByRole("button", { name: "Remove company" }).first();
  const dialog = page.getByRole("dialog", { name: "Remove Cedar Labs?" });
  await cedar.locator(".company-head").click();
  await cedar.getByText("Add story", { exact: true }).last().click();
  await click("Write it yourself");
  await fill("Story", "Drafted release notes.");
  await cedar.locator(".company-head").click();
  await remove.press("Enter");
  await expect(dialog).toHaveAccessibleDescription(/unfinished stories here will also be lost/);
  await expect(dialog).toHaveAccessibleDescription(/company 1 .*2 roles \(Engineer, Manager\) and 1 story/);
  await expect(dialog.getByText("Cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await remove.click();
  await dialog.getByText("Cancel").click();
  await expect(remove).toBeFocused();
  await cedar.locator(".company-head").click();
  await expect(cedar.getByRole("textbox", { name: "Story", exact: true })).toHaveValue("Drafted release notes.");
  await expect(cedar.getByText("Built a release dashboard.", { exact: true }).first()).toBeVisible();
  await expect(cedar.getByText("Edit role")).toHaveCount(2);
  await remove.click();
  await page.screenshot({ path: info.outputPath("remove-company.png") });
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Remove company", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(add).toBeFocused();
  await expect(saved).toBeVisible();
  await page.reload();
  await shared.click();
  await click("Work Experience");
  await expect(page.locator(".company-head")).toHaveText([/Lake Studio/]);
  await shared.click();
  await click("Open and edit");
  await expect(page.locator(".company-head")).toContainText("Cedar Labs");
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  await expect(page.locator(".snapshot")).toContainText("Cedar Labs");
});

test("a stale company removal cannot overwrite a newer shared name", async ({ page, context }) => {
  const { click, fill } = controls(page);
  async function open(tab: Page) {
    await tab.goto("/experience");
    await tab.getByText("Shared records", { exact: true }).click();
    await controls(tab).click("Work Experience");
  }
  await open(page);
  await click("Add company");
  await fill("Company name", "Maple");
  await click("Done");
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await click("Remove company");
  const other = await context.newPage();
  await open(other);
  const edit = controls(other);
  await edit.click("Edit company name");
  await edit.fill("Company name", "Maple Studio");
  await edit.click("Done");
  await expect(other.getByText("Saved in this browser")).toBeVisible();
  await page.getByRole("dialog").getByText("Remove company").click();
  await expect(page.getByText(/Save failed. Copy your edits/)).toBeVisible();
  await other.reload();
  await other.getByText("Shared records", { exact: true }).click();
  await edit.click("Work Experience");
  await expect(other.locator(".company-head")).toContainText("Maple Studio");
});

test("unnamed company actions distinguish identical records and keep sibling work", async ({ page }) => {
  const { click, fill } = controls(page);
  await page.goto("/experience");
  await page.getByText("Shared records", { exact: true }).click();
  await click("Work Experience");
  for (let i = 0; i < 2; i++) {
    await click("Add company");
    await click("Done");
  }
  await page.getByText("Add story", { exact: true }).last().click();
  await click("Write it yourself");
  await fill("Story", "Improved release notes.");
  const first = page.getByRole("group", { name: "Company 1: Company unknown" });
  await first.getByRole("button", { name: "Remove company", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Remove Company unknown?" });
  await expect(dialog).toHaveAccessibleDescription(/company 1 .*1 role \(Untitled role\) and 0 stories/);
  await dialog.getByRole("button", { name: "Remove company", exact: true }).click();
  await expect(page.locator(".company-head")).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "Story", exact: true })).toHaveValue("Improved release notes.");
});
