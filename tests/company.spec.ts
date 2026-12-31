import { test, expect, type Page } from "@playwright/test";
import type { Plan } from "../plan";

const key = "offerbound.plan.v2";
const id = () => crypto.randomUUID();
const state = (page: Page): Promise<Plan> =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key);
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const tab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Company views" })
    .getByRole("link", { name, exact: true });
async function check(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("Overview retires Get started after the first role without a process", async ({ page }, info) => {
  const title = "Engineering Manager";
  const setup = page.getByRole("heading", { name: "Get started" });
  const role = page.getByRole("link", { name: "Role: " + title, exact: true });
  const overview = async () => {
    await expect(page.getByRole("heading", { name: "Roles", exact: true })).toBeVisible();
    await expect(setup).toHaveCount(0);
    await expect(button(page, "Add role")).toHaveText("Add role");
    await expect(role).toBeVisible();
    await expect(page.getByText("Set up interview process", { exact: true })).toBeVisible();
    await check(page);
  };

  await page.goto("/targets");
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Beacon Systems");
  await page.getByText("Save target").click();
  await expect(setup).toBeVisible();
  await expect(button(page, "Add role")).toHaveText("Add a role");
  await check(page);
  await page.screenshot({ path: info.outputPath("empty.png") });
  await button(page, "Add role").press("Enter");
  await page.getByLabel("Role title").fill(title);
  await button(page, "Save role").press("Enter");
  await expect(button(page, "Build manually")).toBeVisible();
  await tab(page, "Overview").press("Enter");
  await expect(tab(page, "Overview")).toHaveAttribute("aria-current", "page");
  await page.screenshot({ path: info.outputPath("first-role.png") });
  await overview();
  await page.reload();
  await overview();
  await page.getByText("All targets").click();
  await page.getByText("Beacon Systems", { exact: true }).click();
  await overview();
  await button(page, "Add role").press("Enter");
  await expect(page.getByLabel("Role title")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "Add role")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(role).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button(page, "Edit role")).toBeVisible();
  await button(page, "Build manually").press("Enter");
  await expect(page.getByLabel("Stage name")).toBeVisible();
  await check(page);
});

test("empty setup, board search, repeat applications and contextual return", async ({
  page,
}, info) => {
  const job = {
    id: 123, title: "Core Services ".padEnd(500, "A"), location: { name: "Remote" },
    absolute_url: "https://job-boards.greenhouse.io/beacon/jobs/123",
  };
  const otherJob = {
    id: 456, title: "Data Infrastructure", location: { name: "Boston" },
    absolute_url: "https://job-boards.greenhouse.io/beacon/jobs/456",
  };
  let postingTitle = job.title + "A";
  await page.route("https://boards-api.greenhouse.io/**", (route) =>
    route.request().url().endsWith("/jobs/123")
      ? route.fulfill({
          json: {
            id: 123,
            title: postingTitle,
            company_name: "Beacon Systems",
            content: "Build queues",
            absolute_url: "https://job-boards.greenhouse.io/beacon/jobs/123",
          },
        })
      : route.fulfill({
          json: {
            jobs: [job, otherJob], meta: { total: 2 },
          },
        }),
  );
  await page.goto("/targets");
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Beacon Systems");
  await page.getByText("Save target").click();
  await expect(page.getByText("Get started")).toBeVisible();
  await expect(button(page, "Add question")).toBeVisible();
  await check(page);
  await page.screenshot({ path: info.outputPath("setup.png") });
  await tab(page, "Interview Process").press("Enter");
  await expect(
    page.getByText("Add a role to set up its expected interview stages."),
  ).toBeVisible();
  await button(page, "Log application").press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Application title").fill("Platform");
  await dialog.getByLabel("Role title").fill("Platform Engineer");
  await dialog.getByLabel("Level (optional)").fill("Staff");
  await dialog.getByLabel("I applied").check();
  await button(page, "Save application").click();
  await tab(page, "Interview Process").click();
  await expect(button(page, "Build manually")).toBeVisible();
  await tab(page, "Overview").click();
  await expect(page.getByText("Active applications")).toBeVisible();
  await page.getByRole("link", { name: "Find openings" }).click();
  await page
    .getByLabel("Careers site or Greenhouse")
    .fill("https://job-boards.greenhouse.io/beacon");
  for (const json of [
    { jobs: [{ ...job, title: job.title + "A" }] },
    { jobs: [{ ...job, absolute_url: "https://example.test/jobs" }] },
    { jobs: [{ ...job, absolute_url: "https://job-boards.greenhouse.io/other/jobs/123" }] },
    { jobs: [{ ...job, id: 124 }] },
    { jobs: [{ ...job, id: 1000000000000000, absolute_url: "https://job-boards.greenhouse.io/beacon/jobs/1000000000000000" }] },
    { jobs: [job], meta: { total: 2 } },
  ]) {
    await page.route("**/boards/beacon/jobs", route => route.fulfill({ json }), { times: 1 });
    await button(page, "Search openings").click();
    await expect(page.getByText(/Search unavailable/)).toBeVisible();
    await expect(button(page, "Save opening")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Apply externally/ })).toHaveCount(0);
  }
  await button(page, "Search openings").click();
  const results = page.locator(".record").filter({ has: page.getByRole("link", { name: /Apply externally/ }) });
  const core = results.filter({ hasText: job.title });
  const data = results.filter({ hasText: otherJob.title });
  await expect(core).toBeVisible();
  await expect(data).toBeVisible();
  await expect(core.getByRole("link", { name: /Apply externally/ })).toHaveAttribute("href", job.absolute_url);
  await core.getByRole("button", { name: "Save opening" }).click();
  await dialog.getByLabel("Target role").selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Save opening" }).click();
  await expect(dialog).toHaveCount(0);
  const search = page.getByLabel("Job title or location");
  await search.fill("Remote");
  let requests = 0;
  page.on("request", request => { if (request.url().endsWith("/boards/beacon/jobs")) requests++; });
  await search.press("Enter");
  await expect(core).toContainText("Saved");
  expect(requests).toBe(0);
  await expect(data).toHaveCount(0);
  await search.fill("Infrastructure");
  await expect(data).toBeVisible();
  await expect(core).toHaveCount(0);
  await tab(page, "Applications").click();
  const external = page.locator('article a[href$="/beacon/jobs/123"]');
  await expect(external).toHaveCount(1);
  await expect(external).toHaveText(/Original posting/);
  await button(page, "Read job description").click();
  await button(page, "Read from Greenhouse").click();
  await expect(dialog.getByRole("alert")).toContainText("Description unavailable");
  expect((await state(page)).companies[0].openings?.[0].description).toBeUndefined();
  postingTitle = job.title;
  await button(page, "Read from Greenhouse").click();
  await expect(dialog).toHaveCount(0);
  expect((await state(page)).companies[0].openings?.[0].description).toBe(
    "Build queues",
  );
  await expect(external).toHaveCount(1);
  for (const status of ["Closed", "Interviewing"]) {
    await page
      .locator("article")
      .filter({ hasText: "Remote" })
      .getByText("Record application")
      .click();
    await expect(dialog.getByLabel("Application title")).toHaveValue(
      job.title,
    );
    await expect(dialog).toContainText("Staff");
    await expect(dialog).toContainText("/beacon/jobs/123");
    await dialog.getByLabel("Status").selectOption(status);
    await dialog.getByLabel("I applied").check();
    await button(page, "Save application").click();
    await expect(dialog).toHaveCount(0);
  }
  await check(page);
  const records = (await state(page)).companies[0].applications!;
  expect(records.map((a) => a.status)).toEqual([
    "Applied",
    "Closed",
    "Interviewing",
  ]);
  expect(records[1].opening).toBe(records[2].opening);
  await page.getByRole("link", { name: /Core Services.*Interviewing/ }).click();
  await expect(page).toHaveURL(new RegExp("application=" + records[2].id));
  await page.getByText("All targets").click();
  await page.getByLabel("Search targets").fill("Bea");
  await page.getByLabel("Filter by status").selectOption("Interviewing");
  await page.getByText("Beacon Systems", { exact: true }).click();
  await tab(page, "Runbook").click();
  await page.getByText("All targets").click();
  await expect(page.getByLabel("Search targets")).toHaveValue("Bea");
  await expect(page.getByLabel("Filter by status")).toHaveValue("Interviewing");
});

test("Greenhouse capture rejects 101 characters and creates a role at 100", async ({ page }) => {
  const source = "https://job-boards.greenhouse.io/beacon/jobs/123";
  let title = "A".repeat(101);
  await page.route("https://boards-api.greenhouse.io/**", route =>
    route.fulfill({
      json: { id: 123, title, absolute_url: source, company_name: "Beacon", content: "Build queues" },
    }),
  );
  await page.goto("/openings");
  await page.getByLabel("Paste a job URL").fill(source);
  await button(page, "Save link").click();
  await expect(page.getByText("Posting unavailable or incomplete. Link saved for retry.")).toBeVisible();
  expect((await state(page)).companies).toHaveLength(0);
  title = "A" + " ".repeat(501) + "B".repeat(98);
  await button(page, "Retry").click();
  await expect(page.getByText("Opening saved.")).toBeVisible();
  expect((await state(page)).companies[0].roles[0].title).toBe("A " + "B".repeat(98));
});

test("a shared careers URL does not identify a saved requisition", async ({ page }) => {
  const role = { id: id(), title: "Developer", level: "", location: "" };
  const source = "https://example.test/jobs";
  const openings = ["Remote", "London"].map(location => ({
    id: id(), role: role.id, title: "Developer", source, location, date: "2026-01-01",
  }));
  const company = { id: id(), name: "Atlas", roles: [role, { ...role, id: id(), title: "Analyst" }], openings };
  await page.goto("/");
  await page.evaluate(({ key, company }) => {
    localStorage.setItem(key, JSON.stringify({
      companies: [company], selected: company.id, attempts: [],
    }));
  }, { key, company });
  await page.goto("/targets?company=" + company.id);
  await button(page, "Log application").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Application title").fill("Developer");
  await dialog.getByLabel("Target role").selectOption(role.id);
  await dialog.getByLabel("Posting link").fill(source);
  await dialog.getByLabel("Status").selectOption("Accepted");
  await dialog.getByLabel("I applied").check();
  await button(page, "Save application").click();
  await expect(dialog).toHaveCount(0);
  const saved = (await state(page)).companies[0];
  expect(saved.openings).toHaveLength(3);
  expect(saved.applications![0].opening).toBe(saved.openings![2].id);
  expect(saved.openings![2].source).toBe(source);
  await tab(page, "Overview").click();
  await expect(page.getByText("Accepted", { exact: true })).toHaveCount(2);
  await expect(page.getByRole("heading", { name: /^(Roles|Applications|Accepted applications)$/ }).first()).toHaveText("Roles");
  await expect(page.getByText("Get started")).toHaveCount(0);
});

for (const [view, entry] of [
  ["Applications", "Manage schedule and history"],
  ["Openings", "Application recorded"],
]) {
  test("returning from " + view + " keeps the focused application role", async ({ page }) => {
    const roles = ["Platform", "Backend"].map(title => ({ id: id(), title, level: "", location: "" }));
    const opening = {
      id: id(), role: roles[0].id, title: "Core Services",
      source: "https://example.test/jobs/core", date: "2026-05-01",
    };
    const applications = roles.map((role, i) => ({
      id: id(), role: role.id, title: i ? "Data Tools" : opening.title,
      opening: i ? undefined : opening.id, status: "Applied", next: "", notes: "", schedule: [],
    }));
    const company = { id: id(), name: "Atlas", roles, openings: [opening], applications };
    await page.goto("/");
    await page.evaluate(({ key, company }) => localStorage.setItem(key, JSON.stringify({
      companies: [company], selected: company.id, selectedRole: company.roles[1].id, attempts: [],
    })), { key, company });
    await page.goto("/targets?company=" + company.id + "&view=" + view);
    await page.locator("article").filter({ hasText: opening.title }).getByRole("link", { name: entry }).click();
    await page.getByRole("link", { name: "All company applications" }).click();
    await expect(page.getByRole("link", { name: "Manage schedule and history" })).toHaveCount(2);
    await tab(page, "Interview Process").click();
    await expect(page).toHaveURL(new RegExp("role=" + roles[0].id));
    await expect(page.locator(".scopes [aria-current]")).toContainText("Platform");
  });
}

test("parallel appointments, independent copy, role chips, shared references and rubric", async ({
  page,
}, info) => {
  const interviews = [
    "Architecture",
    "Pairing",
    "Leadership",
    "Algorithms",
    "Values",
  ].map((name, i) => ({
    id: id(),
    name,
    type: i ? "Behavioral" : "System design",
  }));
  const roles = ["Platform Engineer", "Backend Engineer"].map((title, i) => ({
    id: id(),
    title,
    level: "Staff",
    location: "",
    stages: i
      ? []
      : [{ id: id(), name: "Virtual onsite", order: "Parallel", interviews }],
  }));
  const app = {
    id: id(),
    title: "Core Services",
    role: roles[0].id,
    status: "Interviewing",
    next: "",
    notes: "",
    schedule: [],
  };
  const company = {
    id: id(),
    name: "Beacon Systems",
    roles,
    applications: [app],
  };
  const other = { id: id(), name: "Atlas", roles: [] };
  await page.goto("/");
  await page.evaluate(
    ({ key, company, other }) =>
      localStorage.setItem(
        key,
        JSON.stringify({
          companies: [company, other],
          questions: [{
            id: crypto.randomUUID(), text: "Unrelated prompt", detail: "",
            type: "Recruiter Screen", roles: [], companies: "all",
          }],
          selected: company.id,
          attempts: [],
        }),
      ),
    { key, company, other },
  );
  await page.goto("/targets?company=" + company.id);
  await tab(page, "Applications").click();
  const dialog = page.getByRole("dialog");
  for (const [i, r] of interviews.entries()) {
    await button(page, "Schedule interview").click();
    await dialog.getByLabel("Expected interview").selectOption(r.id);
    await dialog.getByLabel("Scheduled date").fill("2035-07-12");
    await dialog.getByLabel("Local time").fill(14 - i + ":00");
    await button(page, "Save interview").click();
    await expect(dialog).toHaveCount(0);
  }
  const booked = (await state(page)).companies[0].applications![0].schedule;
  await tab(page, "Overview").click();
  await expect(page.getByRole("heading", { name: "Values" })).toBeVisible();
  await check(page);
  await page.screenshot({ path: info.outputPath("overview.png") });
  await page.getByRole("link", { name: "View process for Backend Engineer" }).click();
  await tab(page, "Overview").click();
  await tab(page, "Applications").click();
  await page.getByRole("link", { name: "Manage schedule and history" }).click();
  await tab(page, "Overview").click();
  await tab(page, "Interview Process").click();
  await expect(page).toHaveURL(new RegExp("role=" + roles[0].id));
  await page.getByRole("link", { name: /Role: Backend Engineer/ }).click();
  await tab(page, "Overview").click();
  await page.getByText("Open round").press("Enter");
  await expect(page.locator('div[aria-current="true"]')).toContainText(
    "Values",
  );
  await tab(page, "Overview").click();
  await tab(page, "Interview Process").click();
  await expect(page).toHaveURL(new RegExp("role=" + roles[0].id));
  await button(page, "Set a goal").click();
  await page.getByLabel("Hours per week").fill("1");
  await button(page, "Save goal").click();
  const confirmation = page.getByText("Preparation goal saved.");
  await expect(confirmation).toBeVisible();
  await tab(page, "Overview").click();
  await expect(page.getByRole("heading", { name: "Values" })).toBeVisible();
  await expect(confirmation).toHaveCount(0);
  await tab(page, "Interview Process").click();
  await button(page, "Edit process").click();
  await page.getByText("Prep notes (optional)").first().click();
  await page.getByLabel("Prep notes").first().fill("Review queues");
  await expect(tab(page, "Interview Process")).toHaveAttribute("href", new URL(page.url()).pathname + new URL(page.url()).search);
  await tab(page, "Interview Process").click();
  await button(page, "Edit goal").click();
  await page.getByLabel("Hours per week").fill("2");
  await button(page, "Save goal").click();
  await expect(page.getByText(/Flexible date/)).toBeVisible();
  await expect(page.getByLabel("Prep notes").first()).toHaveValue("Review queues");
  await button(page, "Save process").click();
  await page.getByRole("link", { name: /Role: Backend Engineer/ }).click();
  await expect(page).toHaveURL(new RegExp("role=" + roles[1].id));
  await tab(page, "Overview").click();
  await expect(page).not.toHaveURL(/role=/);
  await button(page, "Set a goal").click();
  await page.getByLabel("Hours per week").fill("3");
  await button(page, "Save goal").click();
  await expect(confirmation).toBeVisible();
  await tab(page, "Interview Process").click();
  await expect(page).toHaveURL(new RegExp("role=" + roles[1].id));
  await button(page,"Build manually").click();
  await page.getByLabel("Round name").fill("Manual draft");
  await button(page,"Back to description").click();
  await page.getByLabel("Copy from role").selectOption(roles[0].id);
  await button(page,"Back to description").click();
  await button(page,"Build manually").click();
  await expect(page.getByLabel("Round name")).toHaveValue("Manual draft");
  await button(page,"Back to description").click();
  await button(page,"Resume copied draft").click();
  await page.getByLabel("Round name").first().fill("Data paths");
  await button(page, "Save process").click();
  const saved = (await state(page)).companies[0];
  expect(saved.applications![0].schedule).toEqual(booked);
  expect(saved.roles[0].stages![0].interviews[0].name).toBe("Architecture");
  const copy = saved.roles[1].stages![0].interviews[0];
  expect(copy.id).not.toBe(interviews[0].id);
  expect(copy.prep).toBe("Review queues");
  await tab(page, "Overview").click();
  await tab(page, "Interview Process").click();
  await expect(page.locator(".scopes [aria-current]")).toContainText(
    "Backend Engineer",
  );
  await tab(page, "Questions").click();
  await button(page, "Add question").click();
  await dialog.getByLabel("Question type").selectOption("Recruiter Screen");
  await dialog.getByLabel("Recruiter prompt").fill("Why this team?");
  await dialog.getByLabel("Source (optional)").fill("Careers guide");
  const picker = dialog.getByLabel("Find a role");
  for (const value of ["back", "plat"]) {
    await picker.fill(value);
    await picker.press("ArrowDown");
    await picker.press("Enter");
  }
  await picker.press("Backspace");
  await expect(
    dialog.getByRole("button", { name: /Remove Role: Platform/ }),
  ).toHaveCount(0);
  await picker.fill("plat");
  await picker.press("Enter");
  await dialog.getByLabel("Search shared categories").fill("collab");
  await dialog.getByLabel("Search shared categories").press("Enter");
  await button(page, "Save question").click();
  await expect(
    page.locator("article").filter({ hasText: "Why this team?" }),
  ).toContainText("Role: Backend Engineer");
  await page.getByText("More filters").click();
  await expect(page.getByText("Unrelated prompt")).toBeVisible();
  const filter = page.getByLabel("Find a category");
  await filter.fill("collab");
  await filter.press("ArrowDown");
  await filter.press("Enter");
  await expect(page.getByText("Why this team?")).toBeVisible();
  await expect(page).toHaveURL(/category=/);
  await expect(page.getByText("Unrelated prompt")).toHaveCount(0);
  expect(page.url()).not.toContain("collab");
  await expect
    .poll(async () => (await state(page)).companies[0].questions?.[0].roles)
    .toEqual([roles[1].id, roles[0].id]);
  await check(page);
  await tab(page, "Runbook").click();
  await button(page, "Edit Technology").click();
  await dialog.getByLabel("Reference notes").fill("x".repeat(3001));
  await button(page, "Save reference").click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Shorten the reference",
  );
  await dialog.getByLabel("Reference notes").fill("Queue service");
  await dialog.getByLabel("Source notes").fill("Engineering blog\nTeam handbook");
  await button(page, "Save reference").click();
  await expect(dialog.getByRole("alert")).toContainText("one line");
  await dialog.getByLabel("Source notes").fill("Engineering blog");
  await button(page, "Save reference").click();
  await button(page, "Customize Behavioral rubric").click();
  await dialog
    .getByLabel("Answer quality criteria")
    .fill("Identify the customer impact");
  // Open the next type before the browser delivers the previous close event.
  const nextRubric = await button(page, "Customize Coding rubric").elementHandle();
  await button(page, "Save rubric").evaluate(async (save, next) => {
    (save as HTMLButtonElement).click();
    (next as HTMLButtonElement).click();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, nextRubric);
  await expect(dialog).toHaveAccessibleName("Customize Coding rubric");
  await expect(dialog.getByLabel("Answer quality criteria")).not.toHaveValue("Identify the customer impact");
  await dialog.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Queue service")).toBeVisible();
  await page.goto("/targets?company=" + other.id + "&view=Runbook");
  await expect(page.getByText("Identify the customer impact")).toBeVisible();
  await expect(page.getByText("Queue service")).toHaveCount(0);
  await check(page);
});

test("backup restores shared rubric settings and protects conflicting edits", async ({
  page,
  browser,
}, info) => {
  await page.goto("/agents");
  const answerRubrics = { Coding: "Check edge cases" };
  await page.evaluate(
    ({ key, answerRubrics }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          companies: [],
          selected: null,
          attempts: [],
          answerRubrics,
        }),
      );
    },
    { key, answerRubrics },
  );
  await page.reload();
  const pending = page.waitForEvent("download");
  await button(page, "Download backup").click();
  const file = await (await pending).path();
  const fresh = await browser.newPage({ baseURL: info.project.use.baseURL });
  await fresh.goto("/agents");
  await fresh.getByLabel("Backup file").setInputFiles(file);
  await fresh.getByLabel("I confirm the changes").check();
  await button(fresh, "Restore backup").click();
  await expect(fresh.getByText(/Restore complete/)).toBeVisible();
  const activeKey = await fresh.evaluate(
    (key) => key + "." + localStorage.getItem(key + ".generation"),
    key,
  );
  expect(
    await fresh.evaluate(
      (k) => JSON.parse(localStorage.getItem(k)!).answerRubrics,
      activeKey,
    ),
  ).toEqual(answerRubrics);
  await fresh.evaluate((key) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.answerRubrics.Coding = "Local changes";
    localStorage.setItem(key, JSON.stringify(plan));
  }, activeKey);
  await fresh.reload();
  await fresh.getByLabel("Backup file").setInputFiles(file);
  await expect(
    fresh.getByText("Resolve conflicts before restoring."),
  ).toBeVisible();
  await fresh.close();
});

test("category search ignores the shared tag suffix when selecting with Enter", async ({ page }) => {
  const questions = ["Scope", "Shared ownership"].map(label => ({
    id: id(), type: "Recruiter Screen", text: label + " question", roles: [], detail: "",
    tags: [{ id: id(), label }],
  }));
  const company = { id: id(), name: "Atlas", roles: [], questions };
  await page.goto("/");
  await page.evaluate(({ key, company }) => localStorage.setItem(key, JSON.stringify({
    companies: [company], selected: company.id, attempts: [],
  })), { key, company });
  await page.goto("/targets?company=" + company.id + "&view=Questions");
  await page.getByText("More filters").click();
  const filter = page.getByLabel("Find a category");
  await filter.fill("sha");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText(["Shared ownership · Shared tag"]);
  await filter.press("Enter");
  await expect(page).toHaveURL(new RegExp("category=" + questions[1].tags[0].id));
  await expect(page.getByText("Shared ownership question")).toBeVisible();
  await expect(page.getByText("Scope question")).toHaveCount(0);
});

test("equivalent imported category names filter together without changing stored tag IDs", async ({
  page,
}) => {
  const company = { id: id(), name: "Atlas", roles: [] };
  const questions = ["Unrelated question", "First question", "Second question"].map((text, i) => ({
    id: id(),
    type: "Recruiter Screen",
    text,
    roles: [],
    detail: "",
    companies: "all",
    tags: i === 0
      ? ["Team", "Product", "Project", "Role", "Design", "Job"].map(
          (prefix) => ({ id: id(), label: prefix + " scope" }),
        )
      : [{ id: id(), label: i === 1 ? "scope" : "Scope" }],
  }));
  await page.goto("/");
  await page.evaluate(
    ({ key, company, questions }) =>
      localStorage.setItem(
        key,
        JSON.stringify({
          companies: [company],
          selected: null,
          attempts: [],
          questions,
        }),
      ),
    { key, company, questions },
  );
  await page.goto("/targets?company=" + company.id + "&view=Questions");
  await page.getByText("More filters").click();
  await expect(page.getByText("Unrelated question")).toBeVisible();
  await page.getByLabel("Find a category").fill("scope");
  await page.getByLabel("Find a category").press("Enter");
  await expect(page).toHaveURL(/category=/);
  await expect(page.getByText("Unrelated question")).toHaveCount(0);
  await expect(page.getByText("First question")).toBeVisible();
  await expect(page.getByText("Second question")).toBeVisible();
  await expect(page.locator("article")).toHaveCount(2);
  await page.locator("article").filter({ hasText: "Second question" }).getByText("Edit question").click();
  const dialog = page.getByRole("dialog");
  const picker = dialog.getByLabel("Search shared categories");
  await picker.fill("scope");
  await expect(dialog.getByRole("option", { name: "Team scope" })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /^scope$/i })).toHaveCount(0);
  await picker.press("Escape");
  await dialog.getByRole("button", { name: "Remove Scope", exact: true }).click();
  await picker.fill("scope");
  await picker.press("Enter");
  await button(page, "Save question").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await state(page)).questions?.map((q) => q.tags)).toEqual(
    questions.map((q) => q.tags),
  );
  await page.locator("article").filter({ hasText: "First question" }).getByText("Edit question").click();
  await dialog.getByRole("button", { name: "Remove scope", exact: true }).click();
  await button(page, "Save question").click();
  await expect(page).toHaveURL(new RegExp("category=" + questions[2].tags[0].id));
  expect(page.url().toLowerCase()).not.toContain("scope");
  await page.reload();
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.getByText("Second question")).toBeVisible();
});

for (const change of ["removed tag", "changed type", "changed role", "company-wide only"])
test("shared tag finds saved history with " + change, async ({ page }) => {
  const roles = ["Platform", "Backend"].map(title => ({ id: id(), title, level: "", location: "" }));
  const tag = { id: id(), label: "Removed tag" };
  const question = {
    id: id(), version: 1, type: "Behavioral", text: "Original question", detail: "", roles: [], tags: [tag],
  };
  const current = {
    ...question, version: 2, text: "Updated question",
    tags: change === "removed tag" ? [] : [tag],
    type: change === "changed type" ? "Recruiter Screen" : question.type,
    roles: change === "changed role" || change === "company-wide only" ? [roles[1].id] : [],
  };
  const company = {
    id: id(), name: "Atlas", roles, questions: [current],
    sessions: [{
      id: id(), label: "Standalone", answer: "Saved answer", revision: 1,
      role: roles[0].id, evaluations: [], changes: [], question, finished: "2026-05-06",
    }],
  };
  await page.goto("/");
  await page.evaluate(({ key, company }) => {
    localStorage.setItem(key, JSON.stringify({ companies: [company], attempts: [], selected: company.id }));
  }, { key, company });
  await page.goto("/targets?company=" + company.id + "&view=Questions&category=" + tag.id);
  await expect(page.getByText(/More filters · Removed tag/)).toBeVisible();
  const past = page.getByText("Past questions (1)");
  if (change !== "removed tag") {
    await expect(page.getByText("Practice history (1)")).toBeVisible();
    await expect(past).toHaveCount(0);
    if (change === "changed type") await page.getByLabel("Filter by type").selectOption("Behavioral");
    else await page.getByLabel("Filter by role").selectOption(change === "changed role" ? roles[0].id : "wide");
  }
  await past.click();
  await expect(page.getByText("Saved answer", { exact: true })).toBeVisible();
});
