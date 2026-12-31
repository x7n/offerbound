import { expect, test } from "@playwright/test";

const id = () => crypto.randomUUID();
const key = "offerbound.plan.v2";

test("applications keep exact parallel interviews, other companies and practice through status changes", async ({
  page,
}, info) => {
  const rounds = ["Systems", "Behavioral"].map((name) => ({
    id: id(),
    name,
    type: "Other",
  }));
  const role = {
    id: id(),
    title: "Platform",
    level: "",
    location: "",
    stages: [
      { id: id(), name: "Onsite", order: "Parallel", interviews: rounds },
    ],
  };
  const later = {
    id: id(),
    expected: rounds[0].id,
    date: "2035-01-02",
    time: "15:00",
  };
  const earlier = {
    id: id(),
    expected: rounds[1].id,
    date: "2035-01-02",
    time: "10:00",
  };
  const prior = {
    id: id(),
    name: "Screen",
    date: "2020-04-02",
    completed: true,
  };
  const untimed = { id: id(), name: "Lunch", date: earlier.date };
  const app = {
    id: id(),
    role: role.id,
    title: "Payments",
    status: "Interviewing",
    next: "Prepare",
    notes: "Panel notes",
    schedule: [later, prior, earlier, untimed],
  };
  const practice = [true, false].map((paused) => ({
    id: id(),
    round: rounds[1].id,
    role: role.id,
    name: "Behavioral",
    paused,
    prompt: "Lead a project",
    kind: "New practice",
    source: "Self",
    date: "2026-02-01",
    assistance: "",
    notes: "Team example",
  }));
  const harbor = {
    id: id(),
    name: "Harbor Labs",
    roles: [role],
    practice,
    applications: [
      app,
      {
        ...app,
        id: id(),
        status: "Closed",
        schedule: [
          { id: id(), date: "2035-05-05", name: "Final", cancelled: true },
        ],
      },
    ],
  };
  const other = { id: id(), title: "Design", level: "", location: "" };
  const cedar = {
    id: id(),
    name: "Cedar",
    roles: [other],
    applications: [
      { ...app, id: id(), role: other.id, status: "Applied", schedule: [] },
    ],
  };
  const plan = {
    companies: [harbor, cedar],
    pendingLinks: ["https://example.com/jobs/12"],
    standaloneRoles: [{ ...other, id: id() }],
    attempts: [],
    selected: cedar.id,
    selectedRole: other.id,
  };
  await page.goto("/applications");
  await expect(page.getByText("No applications recorded yet")).toBeVisible();
  await page.evaluate(
    ([k, v]) => localStorage.setItem(k, v),
    [key, JSON.stringify(plan)],
  );
  await page.reload();
  const filter = page.getByLabel("Interview status");
  const rows = page.locator("tbody").getByRole("row");
  await expect(rows).toHaveCount(3);
  const first = rows.first();
  const headers = page.getByRole("columnheader");
  await expect(headers).toHaveCount(4);
  if (info.project.name === "mobile") {
    await expect(first.getByText("Application status")).toBeVisible();
    await expect(first.getByText("Interview status")).toBeVisible();
  } else {
    const cells = first.getByRole("cell");
    for (let i = 0; i < 4; i++) {
      const header = await headers.nth(i).boundingBox();
      const cell = await cells.nth(i).boundingBox();
      expect(cell?.x).toBe(header?.x);
      expect(cell?.width).toBe(header?.width);
    }
    const starts = await first.locator("h2, td > .status, td > a .status, td:last-child a")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
    expect(starts).toHaveLength(4);
    expect(new Set(starts).size).toBe(1);
  }
  for (const [label, color, background] of [
    ["Interviewing", "rgb(24, 89, 150)", "rgb(230, 241, 253)"],
    ["Next · Scheduled", "rgb(24, 89, 150)", "rgb(230, 241, 253)"],
    ["Applied", "rgb(146, 86, 0)", "rgb(255, 240, 201)"],
    ["Closed", "rgb(131, 75, 91)", "rgb(246, 232, 235)"],
  ]) {
    const state = rows.getByText(label, { exact: true });
    await expect(state).toHaveCSS("color", color);
    await expect(state).toHaveCSS("background-color", background);
  }
  await expect(rows.first()).toContainText("Next · Scheduled");
  await expect(rows.first()).toContainText("10:00 · Behavioral");
  await expect(rows.first()).toContainText("Onsite · Parallel");
  await expect(rows.nth(1)).not.toContainText("Next");
  await expect(rows.last()).toContainText("Not scheduled");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: info.outputPath("list.png"), fullPage: true });
  await rows.first().locator("summary").click();
  await expect(rows.first().getByText(/15:00/)).toBeVisible();
  for (const status of ["Closed", "Cancelled", "Completed", "Scheduled"]) {
    await filter.focus();
    await filter.selectOption(status);
    await expect(filter).toHaveValue(status);
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(status);
    await expect(filter).toBeFocused();
  }
  async function skipAndReload() {
    const url = page.url();
    await page.getByRole("link", { name: "Skip to content" }).press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page).toHaveURL(url);
    await page.reload();
  }
  await skipAndReload();
  await expect(filter).toHaveValue("Scheduled");
  await page.getByRole("link", { name: /10:00/ }).click();
  await expect(page.getByText("Back to applications")).toBeVisible();
  await skipAndReload();
  const selected = page.locator("article [aria-current]");
  await expect(selected).toContainText("10:00 · Behavioral");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.locator("header").getByText("Applications").click();
  await filter.selectOption("Closed");
  await expect(filter).toHaveValue("Closed");
  await page.goBack();
  await page.getByText("Back to applications").click();
  await expect(filter).toHaveValue("Scheduled");
  await rows.getByText("Details").click();
  await expect(page.getByText("Back to applications")).toBeVisible();
  await skipAndReload();
  await page.getByText("Back to applications").click();
  await expect(filter).toHaveValue("Scheduled");
  await page.getByRole("link", { name: /10:00/ }).click();
  await selected.getByText(/Practice and history/).click();
  const history = page.locator("#round-" + rounds[1].id);
  await expect(history).toBeInViewport();
  await expect(history).toContainText("10:00 · Payments");
  await expect(history).toContainText("Behavioral · Scheduled · Interviewing");
  await expect(history.getByText("Interviewing", { exact: true })).toHaveCSS("color", "rgb(24, 89, 150)");
  await history.locator("summary").click();
  await expect(history).toContainText("Team example");
  await page.goBack();
  await expect(selected).toContainText("10:00 · Behavioral");
  const dialog = page.getByRole("dialog");
  const save = async () => {
    await dialog.getByText("Save interview").click();
    await expect(dialog).toBeHidden();
  };
  const back = () => page.getByText("Back to applications").click();
  await selected.getByText("Reschedule").click();
  await dialog.getByLabel("Local time").fill("16:00");
  await save();
  await expect(selected).toContainText("Previously · 2035-01-02 · 10:00");
  await back();
  await expect(filter).toHaveValue("Scheduled");
  await expect(rows.getByRole("link", { name: /Next/ })).toContainText("15:00");
  await filter.selectOption("Rescheduled");
  await rows.getByRole("link", { name: /16:00/ }).click();
  await selected.getByText("Reschedule", { exact: true }).click();
  await dialog.getByLabel("Interview completed").check();
  await save();
  await back();
  await expect(
    page.getByText("No applications match this status."),
  ).toBeVisible();
  await filter.selectOption("Completed");
  await rows.getByRole("link", { name: /16:00/ }).click();
  await selected.getByText("Reschedule", { exact: true }).click();
  await dialog.getByLabel("Interview completed").uncheck();
  await dialog.getByLabel("Interview cancelled").check();
  await save();
  await back();
  await filter.selectOption("Cancelled");
  await expect(rows).toHaveCount(2);
  await filter.selectOption("Not scheduled");
  await rows.getByText("Schedule interview").click();
  await expect(page.getByRole("heading", { name: "Cedar" })).toBeVisible();
  await expect(selected).toHaveCount(0);
  await page.getByRole("button", { name: "Schedule interview" }).click();
  await dialog.getByLabel("Recruiter’s label").fill("Intro");
  await dialog.getByLabel("Scheduled date").fill("2035-06-01");
  await save();
  await back();
  await expect(rows).toHaveCount(0);
  const stored = await page.evaluate(
    (k) => JSON.parse(localStorage.getItem(k)!),
    key,
  );
  expect(stored.pendingLinks).toEqual(plan.pendingLinks);
  expect(stored.standaloneRoles).toEqual(plan.standaloneRoles);
  expect(stored.companies[0].practice).toEqual(practice);
  expect(stored.companies[0].applications[0].schedule).toEqual([
    later,
    prior,
    {
      ...earlier,
      time: "16:00",
      previous: [{ date: earlier.date, time: earlier.time }],
      cancelled: true,
      completed: false,
    },
    untimed,
  ]);
  expect(stored.companies[1].applications[0].schedule[0].name).toBe("Intro");
});

test("offers use success colors only in Light and keep the original Dark chip", async ({ page }) => {
  const role = { id: id(), title: "Platform", level: "", location: "" };
  const company = {
    id: id(),
    name: "Harbor",
    roles: [role],
    applications: [
      {
        id: id(), role: role.id, title: "Core", status: "Offer", next: "", notes: "",
        schedule: [{ id: id(), name: "Screen", date: "2035-01-01" }],
      },
    ],
  };
  await page.goto("/agents");
  await page.evaluate(
    ([k, v]) => localStorage.setItem(k, v),
    [key, JSON.stringify({ companies: [company], selected: company.id, attempts: [] })],
  );
  for (const [theme, color, background] of [
    ["light", "rgb(22, 97, 65)", "rgb(227, 242, 233)"],
    ["dark", "rgb(210, 183, 250)", "rgb(53, 39, 69)"],
  ]) {
    await page.getByLabel("Appearance").selectOption(theme);
    await page.goto("/applications");
    const offer = page.getByText("Offer", { exact: true });
    await expect(offer).toHaveCSS("color", color);
    await expect(offer).toHaveCSS("background-color", background);
    await page.getByRole("link", { name: "Details", exact: true }).click();
    const record = page.getByRole("article");
    await expect(record.getByText("Offer", { exact: true })).toHaveCSS(
      "color", theme === "light" ? color : "rgb(242, 237, 244)",
    );
    await expect(record.getByText("Scheduled", { exact: true })).toHaveCSS(
      "color", theme === "light" ? "rgb(24, 89, 150)" : "rgb(183, 174, 187)",
    );
    await page.getByRole("link", { name: "Settings" }).click();
  }
});

test("completion advances Applications, Today and Overview together", async ({
  page,
}) => {
  const role = { id: id(), title: "Platform", level: "", location: "" };
  const company = {
    id: id(),
    name: "Harbor",
    roles: [role],
    applications: [
      {
        id: id(),
        role: role.id,
        title: "Core",
        status: "Interviewing",
        next: "",
        notes: "",
        schedule: [
          { id: id(), name: "Screen", date: "2035-01-01", completed: true },
          { id: id(), name: "Panel", date: "2035-01-02" },
        ],
      },
    ],
  };
  await page.goto("/applications");
  await page.evaluate(
    ([k, v]) => localStorage.setItem(k, v),
    [key, JSON.stringify({
      companies: [company],
      selected: company.id,
      selectedRole: role.id,
      attempts: [],
    })],
  );
  await page.reload();
  await expect(page.getByRole("link", { name: /Next · Scheduled/ })).toContainText("Panel");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(page.locator(".hero h2")).toHaveText("Panel");
  await page.getByText("Open preparation").click();
  await expect(page.locator(".process .next-up h2")).toHaveText("Panel");
});

test("Today lists manual drafts by last save even when the practice date stays older", async ({ page }) => {
  const rounds = ["Screen", "Design", "Systems"].map(name => ({ id: id(), name, type: "Other" }));
  const role = {
    id: id(), title: "Engineer", level: "", location: "",
    stages: [{ id: id(), name: "Loop", order: "Parallel", interviews: rounds }],
  };
  const practice = rounds.map((round, i) => ({
    id: id(), round: round.id, role: role.id, name: round.name, paused: true,
    prompt: "Discuss a project", kind: "New practice", source: "Self",
    date: "2025-01-0" + (i + 1), assistance: "", notes: "Draft answer",
  })).reverse();
  const company = { id: id(), name: "Cedar", roles: [role], practice };
  await page.goto("/");
  await page.evaluate(({ company, key }) => localStorage.setItem(key, JSON.stringify({
    companies: [company], selected: company.id, selectedRole: company.roles[0].id, attempts: [],
  })), { company, key });
  await page.goto("/targets?company=" + company.id + "&role=" + role.id);
  const screen = page.locator("#round-" + rounds[0].id);
  await screen.getByText("Resume practice").click();
  await page.getByLabel("Response").fill("Updated answer");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const drafts = page.getByRole("region", { name: "Pick up where you left off" });
  await expect(drafts.locator("strong")).toHaveText(["Screen", "Systems"]);
  await drafts.getByRole("link", { name: "Resume draft" }).first().click();
  await expect(screen).toBeFocused();
  await screen.getByText("Resume practice").click();
  await expect(page.getByLabel("Response")).toHaveValue("Updated answer");
  await expect(page.getByLabel("Practice date")).toHaveValue("2025-01-01");
});

test.describe("UTC browser", () => {
  test.use({ timezoneId: "UTC" });

  test("Today distinguishes recruiter panels and prioritizes a draft only within the earliest distant slot", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2035-01-01T12:00:00Z"));
    const rounds = ["Systems", "Design"].map(name => ({ id: id(), name, type: "Other" }));
    const role = {
      id: id(), title: "Engineer", level: "", location: "",
      stages: [{ id: id(), name: "Loop", order: "Parallel", interviews: rounds }],
    };
    const panels = ["Panel A", "Panel B"].map(name => ({
      id: id(), expected: rounds[0].id, name, date: "2035-01-02",
    }));
    const tied = rounds.map(round => ({
      id: id(), expected: round.id, date: "2035-02-01", time: "09:00",
    }));
    const company = {
      id: id(), name: "Beacon", roles: [role],
      applications: [{
        id: id(), role: role.id, title: "Core", status: "Interviewing", next: "", notes: "",
        schedule: [...panels, { ...tied[0], id: id(), time: "11:00" }, ...tied],
      }],
      practice: [{
        id: id(), role: role.id, round: rounds[1].id, name: "Design", paused: true,
        prompt: "Design a cache", kind: "New practice", source: "Self",
        date: "2034-12-30", assistance: "", notes: "Draft",
      }],
    };
    await page.goto("/");
    await page.evaluate(({ company, key }) => localStorage.setItem(key, JSON.stringify({
      companies: [company], selected: null, attempts: [],
    })), { company, key });
    await page.reload();
    const cards = page.getByRole("region", { name: "Coming up" }).getByRole("article");
    await expect(cards).toHaveCount(2);
    await expect(cards.first().locator("h2")).toHaveText("Systems");
    await expect(cards.first().locator("p")).toContainText("Panel A");
    await expect(cards.last().locator("strong")).toHaveText("Systems");
    await expect(cards.last().locator("small")).toContainText("Panel B");
    for (const [i, panel] of panels.entries()) {
      await expect(cards.nth(i).getByRole("link").first()).toHaveAttribute(
        "href", new RegExp("interview=" + panel.id + "#round-" + rounds[0].id + "$"),
      );
    }
    await page.clock.setFixedTime(new Date("2035-01-03T12:00:00Z"));
    await page.reload();
    await expect(cards).toHaveCount(1);
    await expect(cards.locator("h2")).toHaveText("Design");
    await expect(cards.locator("time")).toContainText("09:00");
    await page.goto("/targets?company=" + company.id);
    await expect(page.getByRole("heading", { name: "Design", exact: true })).toBeVisible();
    await page.getByRole("link", { name: /Open round/ }).click();
    await expect(page).toHaveURL(new RegExp("interview=" + tied[1].id + "$"));
    await expect(page.locator('div[aria-current="true"]')).toContainText("Design");
  });

  test("Harbor Labs priorities follow the browser clock and retain linked practice", async ({ page }, info) => {
    await page.clock.setFixedTime(new Date("2035-01-01T17:00:00Z"));
    const round = { id: id(), name: "Reliability", type: "Behavioral" };
    const role = {
      id: id(), title: "Platform", level: "", location: "",
      stages: [{ id: id(), name: "Loop", order: "Single", interviews: [round] }],
    };
    const app = {
      id: id(), role: role.id, title: "Payments", status: "Interviewing",
      next: "Confirm the new time", notes: "Keep this",
      schedule: [{ id: id(), expected: round.id, date: "2035-01-01", time: "18:00" }],
    };
    const practice = [true, false].map((paused) => ({
      id: id(), round: round.id, role: role.id, name: round.name, paused,
      prompt: "Describe an outage", kind: "New practice", source: "Self",
      date: "2034-12-01", assistance: "", notes: paused ? "Draft answer" : "Earlier evidence",
    }));
    const harbor = { id: id(), name: "Harbor Labs", roles: [role], applications: [app], practice };
    const other = { id: id(), name: "Cedar", roles: [] };
    await page.goto("/");
    await page.evaluate(({ harbor, other, key }) => {
      localStorage.setItem(key, JSON.stringify({ companies: [other, harbor], selected: other.id, attempts: [] }));
    }, { harbor, other, key });
    await page.reload();
    const hero = page.locator(".hero");
    const today = page.getByRole("link", { name: "Today", exact: true });
    await expect(hero).toContainText("Harbor Labs");
    await hero.getByText("Open interview").click();
    await page.getByText("Edit application").click();
    await page.getByLabel("Follow-up due").fill("2035-01-01");
    await page.getByText("Save application").click();
    await today.click();
    const due = page.getByRole("region", { name: "Needs your attention" });
    await expect(due).toContainText("Due today");
    await expect(page.locator(".agenda section h2").first()).toHaveText("Needs your attention");
    await expect(hero).toContainText("18:00 · UTC");
    await hero.getByText("Open preparation").click();
    await expect(page).toHaveURL(new RegExp("#round-" + round.id));
    await page.reload();
    const card = page.locator("#round-" + round.id);
    await expect(card).toBeFocused();
    await card.getByText(/Practice history/).click();
    await expect(card).toContainText("Earlier evidence");
    await today.click();
    await hero.getByText("Open interview").click();
    await page.getByRole("button", { name: "Reschedule" }).click();
    await page.getByLabel("Scheduled date").fill("2035-01-04");
    await page.getByText("Save interview").click();
    await today.click();
    await expect(due).toContainText("Due today");
    await expect(hero.locator("time")).toHaveAttribute("datetime", "2035-01-04");
    await expect(due).toContainText(app.next);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("follow.png") });
    await page.clock.setFixedTime(new Date("2035-01-02T10:00:00Z"));
    await page.reload();
    await expect(due).toContainText("Overdue");
    await due.getByText("Open application").click();
    await page.getByText("Mark follow-up done").click();
    await today.click();
    await hero.getByText("Open interview").click();
    await expect(page.getByText(/Previously/)).toContainText("2035-01-01");
    await page.getByRole("button", { name: "Reschedule" }).click();
    await page.getByLabel("Interview cancelled").check();
    await page.getByText("Save interview").click();
    await today.click();
    await page.getByRole("link", { name: "Resume draft" }).click();
    await card.getByText("Resume practice").click();
    await expect(page.getByLabel("Response")).toHaveValue("Draft answer");
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).companies[1].practice, key)).toEqual(practice);
  });

  test("Today opens the due offer, the last day of the week and a distant next round", async ({ page }, info) => {
    await page.clock.setFixedTime(new Date("2035-01-01T08:00:00Z"));
    const role = { id: id(), title: "Staff Engineer", level: "", location: "" };
    const offer = {
      id: id(), role: role.id, title: "Infrastructure", status: "Offer",
      followUp: { date: "2035-01-01", done: false },
      next: "Respond to the written offer", notes: "", schedule: [],
    };
    const schedule = ["System design", "Architecture review", "Outside the week"].map((name, i) => ({
      name, id: id(), date: ["2035-01-01", "2035-01-07", "2035-02-08"][i], time: "10:30",
    }));
    schedule.push({ ...schedule[0], id: id(), date: "2035-03-01" });
    const loop = { ...offer, id: id(), status: "Interviewing", next: "", followUp: undefined, schedule };
    const company = {
      id: id(), name: "Beacon Systems", roles: [role],
      applications: [loop, offer, { ...offer, id: id(), status: "Accepted" }],
    };
    await page.goto("/");
    await page.evaluate(({ company, key }) => localStorage.setItem(key, JSON.stringify({
      companies: [company], selected: null, attempts: [],
    })), { company, key });
    await page.reload();
    const agenda = page.locator(".agenda");
    await expect(agenda).toContainText(offer.next);
    await expect(agenda.locator(".hero h2")).toHaveText("System design");
    await expect(agenda.locator(".hero p")).toContainText("Interview 1");
    await expect(page.getByRole("link", { name: "Start practice" })).toHaveAttribute(
      "href", "/practice?question=incident&independent=1",
    );
    await expect(agenda).toContainText("Architecture review");
    await expect(agenda).not.toContainText("Outside the week");
    await expect(agenda).not.toContainText("Accepted");
    await expect(agenda).not.toContainText("Pick up where you left off");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("agenda.png"), fullPage: true });
    await page.getByRole("link", { name: "Review offer" }).click();
    await expect(page).toHaveURL(new RegExp("application=" + offer.id));
    await page.getByText("Mark follow-up done").click();
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await expect(agenda).toContainText("You’re caught up");
    await agenda.getByRole("link", { name: "Prepare", exact: true }).click();
    await expect(page.locator("#round-" + schedule[1].id)).toBeFocused();
    await page.clock.setFixedTime(new Date("2035-01-07T12:00:00Z"));
    await page.goto("/");
    await expect(page.locator(".hero")).toContainText("Outside the week");
  });
});

test("Overview follows the earliest appointment before a later draft", async ({ page }) => {
  const rounds = ["Panel", "Screen"].map((name) => ({ id: id(), name, type: "Other" }));
  const role = {
    id: id(), title: "Engineer", level: "", location: "",
    stages: [{ id: id(), name: "Loop", order: "Parallel", interviews: rounds }],
  };
  const date = "2035-01-02";
  const company = {
    id: id(), name: "Cedar", roles: [role],
    applications: [{
      id: id(), title: "Core", role: role.id, status: "Interviewing", next: "", notes: "",
      schedule: [
        { id: id(), date, expected: rounds[1].id },
        { id: id(), date, time: "15:00", expected: rounds[0].id },
        { id: id(), date, time: "09:00", expected: rounds[1].id },
      ],
    }],
    practice: [{
      id: id(), role: role.id, round: rounds[0].id, name: "Panel", paused: true,
      prompt: "Discuss a project", kind: "New practice", source: "Self",
      date, assistance: "", notes: "Draft",
    }],
  };
  await page.goto("/");
  await page.evaluate(({ key, company }) => {
    localStorage.setItem(key, JSON.stringify({ companies: [company], selected: company.id, attempts: [] }));
  }, { key, company });
  await page.reload();
  await expect(page.locator(".hero")).toContainText("09:00");
  await page.getByText("Open preparation").click();
  const next = page.locator(".process .next-up");
  await expect(next.locator("h2")).toHaveText("Screen");
  await expect(next).toContainText("Interview 3");
});

test("Undated openings stay in Targets and only descriptions enable fit", async ({ page }) => {
  const role = { id: id(), title: "Engineer", level: "", location: "" };
  const opening = { id: id(), role: role.id, title: "Core", date: "2026-01-01", source: "Board" };
  const company = { id: id(), name: "Cedar", roles: [role] };
  for (const description of [undefined, "Build dashboards"]) {
    await page.goto("/");
    const saved = { ...company, openings: [{ ...opening, description }] };
    await page.evaluate(({ key, saved }) => {
      localStorage.setItem(key, JSON.stringify({ companies: [saved], selected: saved.id, attempts: [] }));
    }, { key, saved });
    await page.reload();
    await expect(page.getByText("You’re caught up")).toBeVisible();
    await expect(page.getByText("Review opening")).toHaveCount(0);
    await page.goto("/targets?company=" + company.id + "&role=" + role.id + "&view=Openings#opening-" + opening.id);
    const card = page.locator("#opening-" + opening.id);
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "Check resume fit" })).toHaveCount(description ? 1 : 0);
  }
});

test("Today and Overview break equal preparation ties in saved appointment order", async ({ page }) => {
  const [panel, screen] = ["Panel", "Screen"].map((name) => ({ id: id(), name, type: "Other" }));
  const role = {
    id: id(), title: "Engineer", level: "", location: "",
    stages: [{ id: id(), name: "Loop", order: "Parallel", interviews: [panel, screen] }],
  };
  const schedule = [screen, panel].map((round) => ({
    id: id(), date: "2035-01-02", expected: round.id,
  }));
  const company = {
    id: id(), name: "Cedar", roles: [role],
    applications: [{
      id: id(), title: "Core", role: role.id, status: "Interviewing", next: "", notes: "", schedule,
    }],
  };
  await page.goto("/");
  await page.evaluate(({ key, company }) => {
    localStorage.setItem(key, JSON.stringify({ companies: [company], selected: company.id, attempts: [] }));
  }, { key, company });
  await page.reload();
  await expect(page.locator(".hero h2")).toHaveText("Screen");
  await page.getByText("Open preparation").click();
  await expect(page).toHaveURL(new RegExp("interview=" + schedule[0].id + "#round-" + screen.id + "$"));
  await expect(page.locator(".process .next-up h2")).toHaveText("Screen");
  const overview = "/targets?company=" + company.id;
  await page.goto(overview);
  const open = page.getByRole("link", { name: /Open round/ });
  await expect(open).toHaveAttribute("href", new RegExp("interview=" + schedule[0].id + "$"));
  const practice = [{
    id: id(), role: role.id, round: screen.id, name: "Screen", prompt: "Introduce yourself",
    kind: "New practice", source: "Self", date: "2034-12-30", assistance: "", notes: "Completed",
  }];
  await page.evaluate(({ key, practice }) => {
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.companies[0].practice = practice;
    localStorage.setItem(key, JSON.stringify(plan));
  }, { key, practice });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Panel", exact: true })).toBeVisible();
  await expect(open).toHaveAttribute("href", new RegExp("interview=" + schedule[1].id + "$"));
});

test.describe("Los Angeles fall-back", () => {
  test.use({ timezoneId: "America/Los_Angeles" });
  test("Today uses the actual instant in the second 01:30", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-11-07T09:30:00Z"));
    const role = { id: id(), title: "Platform", level: "", location: "" };
    const schedule = [
      ...["09:00", "10:00"].map(time => ({
        id: id(), name: "Panel " + time, date: "2027-11-07", time, timeZone: "UTC",
      })),
      { id: id(), name: "Repeated local hour", date: "2027-11-07", time: "01:45" },
      { id: id(), name: "Honolulu call", date: "2027-11-06", timeZone: "Pacific/Honolulu" },
    ];
    const app = { id: id(), role: role.id, title: "Payments", status: "Interviewing", next: "", notes: "", schedule };
    const company = { id: id(), name: "Harbor Labs", roles: [role], applications: [app] };
    await page.goto("/");
    await page.evaluate(([k, data]) => localStorage.setItem(k, data),
      [key, JSON.stringify({ companies: [company], selected: company.id, attempts: [] })]);
    await page.reload();
    await expect(page.locator(".hero time")).toContainText("Pacific/Honolulu");
    await expect(page.locator("main")).not.toContainText("Repeated local hour");
    await page.clock.setFixedTime(new Date("2027-11-07T10:00:00Z"));
    await page.reload();
    await expect(page.locator(".hero time")).toContainText("10:00 · UTC");
    await expect(page.locator("main")).not.toContainText("09:00 · UTC");
  });
});

test.describe("UTC application summaries", () => {
  test.use({ timezoneId: "UTC" });
  test("past interviews prefer the latest local day's timed call across zones", async ({ page }) => {
    const role = { id: id(), title: "Platform", level: "", location: "" };
    const schedule = [
      { id: id(), name: "Earlier", date: "2025-01-03", time: "09:00", timeZone: "UTC" },
      { id: id(), name: "Later", date: "2025-01-04", time: "08:00", timeZone: "UTC" },
      { id: id(), name: "Untimed", date: "2025-01-03", timeZone: "Pacific/Honolulu" },
    ];
    const app = { id: id(), role: role.id, title: "Payments", status: "Interviewing", next: "", notes: "", schedule };
    const company = { id: id(), name: "Harbor Labs", roles: [role], applications: [app] };
    await page.clock.setFixedTime(new Date("2025-01-05T12:00:00Z"));
    await page.goto("/applications");
    await page.evaluate(([k, data]) => localStorage.setItem(k, data),
      [key, JSON.stringify({ companies: [company], selected: company.id, attempts: [] })]);
    await page.reload();
    await expect(page.getByText(/08:00 · UTC · Later/)).toBeVisible();
    await page.getByRole("combobox", { name: "Interview status" }).selectOption("Scheduled");
    await expect(page).toHaveURL(/#Scheduled$/);
    await expect(page.getByText(/08:00 · UTC · Later/)).toBeVisible();
  });
});
