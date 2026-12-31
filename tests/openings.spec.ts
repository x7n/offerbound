import { test, expect, type Page } from "@playwright/test";
import type { Plan } from "../plan";

const url = "https://job-boards.greenhouse.io/harbor/jobs/123";
const api = "https://boards-api.greenhouse.io/v1/boards/harbor/jobs/123";
const headers = { "access-control-allow-origin": "*" };
const job = {
  id: 123,
  absolute_url: url + "?gh_jid=123",
  company_name: "Harbor Labs",
  title: "Platform Engineer",
  location: { name: "Remote" },
  content:
    "&lt;p&gt;Build tools &amp;amp; services.&lt;/p&gt;" +
    "&lt;ul&gt;&lt;li&gt;Experience with&lt;ul&gt;&lt;li&gt;Py&lt;strong&gt;thon&lt;/strong&gt;&lt;/li&gt;&lt;/ul&gt;&lt;/li&gt;&lt;/ul&gt;" +
    "&lt;table&gt;&lt;tr&gt;&lt;th&gt;Hours&lt;/th&gt;&lt;td&gt;Full time&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt;" +
    "&lt;img src='https://pixel.invalid/'&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
};

function observeHttpsRequests(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("https:")) requests.push(request.url());
  });
  return requests;
}

async function paste(page: Page, text: string) {
  await page.getByLabel("Paste a job URL").evaluate((input, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    input.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}
function plan(page: Page): Promise<Plan> {
  return page.evaluate(() =>
    JSON.parse(localStorage.getItem("offerbound.plan.v2")!),
  );
}

test("paste on Today, open role setup and reuse canonical posting across views", async ({
  page,
  context,
}) => {
  const gate = Promise.withResolvers<void>();
  const external = observeHttpsRequests(page);
  await context.addCookies([{ url: api, name: "private", value: "secret" }]);
  await page.route(/^https:/, async (route) => {
    if (route.request().url() !== api) return route.abort();
    const requestHeaders = await route.request().allHeaders();
    expect(requestHeaders.cookie).toBeUndefined();
    expect(requestHeaders.referer).toBeUndefined();
    await gate.promise;
    await route.fulfill({ headers, json: job });
  });
  await page.goto("/");
  await paste(
    page,
    "HTTPS://BOARDS.Greenhouse.IO/harbor/jobs/123/?source=private#apply",
  );
  await expect(page.getByText("Reading posting…")).toBeVisible();
  expect((await plan(page)).companies).toEqual([]);
  gate.resolve();
  await expect(page.getByText("Opening saved.")).toBeVisible();
  await page.getByText("Job description").click();
  const description =
    "Build tools & services.\nExperience with\nPython\nHours\nFull time";
  expect(await page.locator(".response").innerText()).toBe(description);
  await expect(page.getByText("Remote")).toBeVisible();
  await page.getByText("Continue company setup").click();
  const [company] = (await plan(page)).companies;
  await expect(page).toHaveURL(
    "/targets?company=" + company.id + "&role=" + company.roles[0].id +
      "&fromOpening=" + company.openings![0].id,
  );
  await expect(
    page.getByRole("link", { name: "Role: Platform Engineer" }),
  ).toHaveAttribute("aria-current", "page");
  await page
    .getByRole("navigation", { name: "Company views" })
    .getByText("Openings")
    .click();
  await page.getByText("Job description").click();
  expect(await page.locator(".response").innerText()).toBe(description);
  await page.getByRole("button", { name: "Targets menu" }).click();
  await page.getByRole("link", { name: "All openings" }).click();
  await expect(page).toHaveURL("/openings");
  await expect(
    page.getByRole("heading", { name: "Openings", level: 1, exact: true }),
  ).toBeVisible();
  await paste(page, url);
  await expect(page.getByText("Already saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Continue company setup")).toHaveCount(1);
  await page.getByText("Job description").click();
  expect(await page.locator(".response").innerText()).toBe(description);
  expect((await plan(page)).companies).toEqual([company]);
  expect(company.openings).toMatchObject([
    { source: url, role: company.roles[0].id, description },
  ]);
  expect(external).toEqual([api]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("unsupported links stay local, failed verification and redirects retain one retry", async ({
  page,
}) => {
  const requests = observeHttpsRequests(page);
  let attempt = 0;
  await page.route(/^https:/, async (route) => {
    if (route.request().url() !== api) return route.abort();
    switch (++attempt) {
      case 1:
        return route.fulfill({
          status: 302,
          headers: { ...headers, location: "https://pixel.invalid" },
        });
      case 2:
        return route.fulfill({ headers, json: { ...job, company_name: " " } });
      case 3:
        return route.fulfill({ headers, json: { ...job, id: 124 } });
      case 4:
        return route.fulfill({
          headers,
          json: { ...job, absolute_url: url + "4" },
        });
      case 5:
        return route.fulfill({
          headers,
          json: { ...job, content: "&lt;p&gt; &lt;/p&gt;" },
        });
      case 6:
        return route.fulfill({
          headers,
          json: { ...job, content: "x".repeat(524289) },
        });
      default:
        return route.fulfill({ headers, json: { ...job, location: null } });
    }
  });
  await page.goto("/openings");
  const other = "https://boards.greenhouse.io.example.org/harbor/jobs/123";
  const input = page.getByLabel("Paste a job URL");
  const draft = "https://example.org/draft";
  await paste(page, other);
  await paste(page, other);
  await expect(page.getByText("Needs retry")).toHaveCount(1);
  await page.reload();
  await expect(page.getByText(other)).toBeVisible();
  await input.fill(draft);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(input).toHaveValue(draft);
  await page.getByText("Remove link").click();
  await expect(input).toHaveValue(draft);
  expect(requests).toEqual([]);
  await paste(page, url);
  await expect(input).toHaveValue("");
  await expect(page.getByText("Needs retry")).toBeVisible();
  await input.fill(draft);
  for (let i = 0; i < 6; i++) {
    await expect(page.getByText("Needs retry")).toBeVisible();
    expect((await plan(page)).companies).toEqual([]);
    expect((await plan(page)).pendingLinks).toEqual([url]);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(input).toHaveValue(draft);
  }
  await expect(page.getByText("Opening saved.")).toBeVisible();
  await expect(input).toHaveValue(draft);
  expect(requests).not.toContain("https://pixel.invalid/");
  expect(requests).toEqual(Array(7).fill(api));
  expect((await plan(page)).pendingLinks).toEqual([]);
});

test("save a company, add a role later, reuse its settings and keep standalone targets separate", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Set a target").click();
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("Harbor Labs");
  await page.getByText("Save target").click();
  await page.getByText("All targets").click();
  await expect(page.getByText("No roles yet")).toBeVisible();
  await page.getByRole("link", { name: "Add role" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  const [company] = (await plan(page)).companies;
  await expect(page).toHaveURL("/targets?company=" + company.id);
  await page.reload();
  await expect(page.getByRole("button", { name: "Add role" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByText("All targets").click();
  await page.getByRole("link", { name: "Add role" }).click();
  await page.getByLabel("Role title").fill("Designer");
  await page.getByText("Save role").click();
  await page.getByText("All targets").click();
  await page.getByText("Add target").click();
  await page.getByText("Save a role only").click();
  await page.getByLabel("Role title").fill("Product Man");
  await page.getByRole("option", { name: /Product Manager/ }).click();
  await page.getByLabel("Level (optional)").fill("Principal");
  await page.getByText("Save target").click();
  await expect(page.getByRole("button", { name: "Active · 2" })).toBeVisible();
  await page.getByLabel("Search targets").fill("Principal");
  await expect(page.getByText("Product Manager · Principal")).toBeVisible();
  await expect(page.getByText("Role only")).toBeVisible();
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("harbor  LABS");
  await page.getByLabel("Role (optional)").fill(job.title);
  await page.getByText("Save target").click();
  await page.getByText("All targets").click();
  const search = page.getByLabel("Search targets");
  await search.fill("  platform   ENGINEER ");
  await expect(page.getByText(job.company_name)).toBeVisible();
  await expect(page.getByText("Role only")).toHaveCount(0);
  await search.fill("product   MANAGER");
  await expect(page.getByText("Role only")).toBeVisible();
  await expect(page.getByText(job.company_name)).toHaveCount(0);
  await search.fill("designer");
  await expect(page.getByText(job.company_name)).toBeVisible();
  await page.evaluate(() => {
    const key = "offerbound.plan.v2";
    const data = JSON.parse(localStorage.getItem(key)!);
    const company = data.companies[0];
    company.signals = [
      {
        id: crypto.randomUUID(),
        name: "Culture",
        notes: "Keep",
        source: "Private",
      },
    ];
    company.roles[1].watch = true;
    company.roles[1].stages = [
      {
        id: crypto.randomUUID(),
        name: "Onsite",
        order: "Single",
        interviews: [
          { id: crypto.randomUUID(), name: "Design", type: "Other" },
        ],
      },
    ];
    localStorage.setItem(key, JSON.stringify(data));
  });
  const before = await plan(page);
  await page.route(api, (route) => route.fulfill({ headers, json: job }));
  await page.goto("/openings");
  await paste(page, url);
  await expect(page.getByText("Opening saved.")).toBeVisible();
  const after = await plan(page);
  expect(after).toMatchObject(before);
  expect(after.companies).toHaveLength(1);
  expect(after.companies[0].roles).toHaveLength(2);
  expect(after.companies[0].openings?.[0].role).toBe(before.selectedRole);
});

test("Today shows saved and duplicate results after another tab selects a target", async ({
  page,
  context,
}) => {
  await page.route(api, (route) => route.fulfill({ headers, json: job }));
  await page.goto("/");
  const field = page.getByLabel("Paste a job URL");
  await field.fill(url);
  const other = await context.newPage();
  await other.goto("/targets");
  await other.getByText("Add target").click();
  await other.getByLabel("Company name").fill("Cedar Labs");
  await other.getByText("Save target").click();
  await expect(page.getByText("Cedar Labs · Switch")).toBeVisible();
  await field.press("Enter");
  await expect(page.getByText("Opening saved.")).toBeVisible();
  await field.fill(url);
  await field.press("Enter");
  await expect(page.getByText("Already saved.")).toBeVisible();
  await expect(page.getByRole("heading", { name: job.title })).toBeVisible();
});

test("a late response does not overwrite work in another tab", async ({
  page,
  context,
}) => {
  const gate = Promise.withResolvers<void>();
  await page.route(api, async (route) => {
    await gate.promise;
    await route.fulfill({ headers, json: job });
  });
  await page.goto("/openings");
  await paste(page, url);
  await expect(page.getByText("Reading posting…")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/targets");
  await other.getByText("Add target").click();
  await other.getByLabel("Company name").fill("Harbor Labs");
  await other.getByLabel("Role (optional)").fill("Designer");
  await other.getByText("Save target").click();
  await expect(other.getByText("All targets")).toBeVisible();
  const before = await plan(other);
  gate.resolve();
  await expect(page.getByText("Opening saved.")).toBeVisible();
  const after = await plan(page);
  expect(after.companies).toHaveLength(1);
  expect(after.companies[0].roles).toHaveLength(2);
  expect(after.companies[0].roles[0]).toEqual(before.companies[0].roles[0]);
  expect(after.selectedRole).toBe(before.selectedRole);
});

test("manual openings share a careers page and resolve only the matching Greenhouse retry", async ({
  page,
}) => {
  await page.route(api, (route) => route.abort());
  await page.goto("/targets");
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill(job.company_name);
  await page.getByLabel("Role (optional)").fill(job.title);
  await page.getByText("Save target").click();
  await page
    .getByRole("navigation", { name: "Company views" })
    .getByText("Openings")
    .click();

  async function add(title: string, source: string) {
    await page.getByRole("button", { name: "Add opening" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Opening title").fill(title);
    await dialog.getByLabel("Target role").selectOption({ index: 1 });
    await dialog.getByLabel("Source or posting URL").fill(source);
    await dialog.getByRole("button", { name: "Save opening" }).click();
  }

  const careers = "https://example.org/careers";
  await add("Designer", careers);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await paste(page, careers);
  await expect(page.getByText("Needs retry")).toBeVisible();
  await add("Developer", careers);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await paste(page, url);
  await expect(page.getByText("Needs retry")).toHaveCount(2);
  await expect(page.getByText(/Posting unavailable/)).toBeVisible();
  await add(job.title, "HTTPS://BOARDS.GREENHOUSE.IO/harbor/jobs/123/?ref=a");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Already saved.")).toBeVisible();
  await expect(page.getByText(/Link saved for retry/)).toHaveCount(0);
  const saved = await plan(page);
  expect(saved.pendingLinks).toEqual([careers]);
  expect(saved.companies[0].openings).toMatchObject([
    { title: "Designer", source: careers },
    { title: "Developer", source: careers },
    { title: job.title, source: url },
  ]);
  await paste(page, url);
  await expect(page.getByText("Already saved.")).toBeVisible();
  await add(
    "Duplicate",
    "https://JOB-BOARDS.GREENHOUSE.IO/harbor/jobs/123#apply",
  );
  await expect(page.getByText("This posting is already saved.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  async function checkSources() {
    for (const title of ["Designer", "Developer"]) {
      const card = page.getByRole("article").filter({ hasText: title });
      await expect(card.getByText(careers, { exact: true })).toBeVisible();
      await expect(card.locator(`a[href="${careers}"]`)).toHaveCount(0);
    }
    await expect(
      page.getByRole("link", { name: "Original posting" }),
    ).toHaveAttribute("href", url);
  }
  await checkSources();
  await page.goto("/openings");
  await checkSources();
});

for (const action of ["Remove link", "Retry"]) {
  test(`a failed read respects another tab's ${action} action`, async ({
    page,
    context,
  }) => {
    const gate = Promise.withResolvers<void>();
    await page.route(api, async (route) => {
      await gate.promise;
      await route.abort();
    });
    await page.goto("/openings");
    await paste(page, url);
    await expect(page.getByText("Reading posting…")).toBeVisible();
    const other = await context.newPage();
    await other.route(api, (route) => route.fulfill({ headers, json: job }));
    await other.goto("/openings");
    await other.getByRole("button", { name: action }).click();
    const removed = action === "Remove link";
    await expect(
      other.getByText(removed ? "Link removed." : "Opening saved."),
    ).toBeVisible();
    gate.resolve();
    await expect(
      page.getByText(removed ? "Link removed." : "Already saved."),
    ).toBeVisible();
    expect((await plan(page)).pendingLinks).toEqual([]);
  });
}

test("rejected provider responses cancel their streams", async ({ page }) => {
  await page.goto("/openings");
  await page.getByLabel("Paste a job URL").waitFor();
  await page.evaluate((api) => {
    const fetch = window.fetch;
    let attempt = 0;
    window.fetch = async (input, init) => {
      if (input !== api) return fetch(input, init);
      const status = ++attempt === 1 ? 503 : 200;
      const body = new ReadableStream({
        cancel() {
          sessionStorage.setItem(String(status), "cancelled");
        },
      });
      return new Response(body, {
        status,
        headers: {
          "Content-Type": status === 503 ? "application/json" : "text/html",
        },
      });
    };
  }, api);
  await paste(page, url);
  await expect(page.getByText("Needs retry")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("503"))).toBe(
    "cancelled",
  );
  await page.getByRole("button", { name: "Retry" }).click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("200")))
    .toBe("cancelled");
});

test("host case is canonical while board and path case remain significant", async ({
  page,
}) => {
  const requests = observeHttpsRequests(page);
  await page.route(/^https:/, (route) => {
    return route.fulfill({
      headers,
      json: {
        ...job,
        absolute_url: "https://JOB-BOARDS.GREENHOUSE.IO/Harbor/jobs/123",
      },
    });
  });
  await page.goto("/openings");
  const unsupported = "https://boards.greenhouse.io/Harbor/JOBS/123";
  await paste(page, unsupported);
  await expect(page.getByText("Needs retry")).toBeVisible();
  await paste(page, url);
  await expect(page.getByText(/Posting unavailable/)).toBeVisible();
  await paste(page, "HTTPS://Boards.Greenhouse.io/Harbor/jobs/123");
  await expect(page.getByText("Opening saved.")).toBeVisible();
  expect(requests).toEqual([
    api,
    "https://boards-api.greenhouse.io/v1/boards/Harbor/jobs/123",
  ]);
  const saved = await plan(page);
  expect(saved.pendingLinks).toEqual([url, unsupported]);
  expect(saved.companies[0].openings).toMatchObject([
    { source: "https://job-boards.greenhouse.io/Harbor/jobs/123" },
  ]);
});

test("retry feedback follows completed saves and removals in another tab", async ({
  page,
  context,
}) => {
  await page.route(api, (route) => route.abort());
  await page.goto("/openings");
  await paste(page, url);
  await expect(page.getByText(/Posting unavailable/)).toBeVisible();
  const other = await context.newPage();
  await other.route(api, (route) => route.fulfill({ headers, json: job }));
  await other.goto("/openings");
  await other.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Already saved.")).toBeVisible();
  await expect(page.getByText("Continue company setup")).toHaveCount(1);
  await paste(page, "https://example.org/jobs");
  await expect(page.getByText(/Link saved for retry/)).toBeVisible();
  await other.getByRole("button", { name: "Remove link" }).click();
  await expect(page.getByText("Link removed.")).toBeVisible();
  await expect(page.getByText(/Link saved for retry/)).toHaveCount(0);
});

test("Add target suggests saved roles only for the matching company", async ({
  page,
}) => {
  const title = "Cloud Systems Builder";
  const company = page.getByLabel("Company name");
  const role = page.getByLabel("Role (optional)");
  const saved = page.getByRole("option", { name: /Cloud Systems Builder/ });
  await page.goto("/targets");
  await page.getByText("Add target").click();
  await company.fill("Stripe");
  await role.fill(title);
  await page.getByText("Save target").click();
  await page.getByText("All targets").click();
  await page.getByText("Add target").click();
  await company.fill("  sTRIPE ");
  await role.fill("Cloud");
  await expect(saved).toContainText("Saved at this company");
  await company.fill("Airbnb");
  await role.fill("Clo");
  await expect(saved).toHaveCount(0);
  await company.fill("Stri");
  await page.getByRole("option", { name: "Stripe" }).click();
  await role.fill("Cloud");
  await expect(saved).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByText("Add target").click();
  await role.fill("Cloud");
  await expect(saved).toHaveCount(0);
  await company.fill("Stripe");
  await role.fill("Clo");
  await saved.click();
  await expect(role).toHaveValue(title);
  await page.getByText("Save target").click();
  await expect(page.getByText("All targets")).toBeVisible();
  const after = await plan(page);
  expect(after.companies).toHaveLength(1);
  expect(after.companies[0].roles).toHaveLength(1);
  expect(after.selectedRole).toBe(after.companies[0].roles[0].id);
});

test.describe("Los Angeles device", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  for (const [arrival, expectedDate] of [
    ["before", "2035-10-10"],
    ["after", "2035-10-11"],
  ]) {
    test(`URL intake uses the browser day when the posting arrives ${arrival} midnight`, async ({ page }) => {
      await page.clock.setFixedTime(new Date("2035-10-11T06:59:59Z"));
      await page.route(api, async (route) => {
        if (arrival === "after")
          await page.clock.setFixedTime(new Date("2035-10-11T07:00:01Z"));
        await route.fulfill({ headers, json: job });
      });
      await page.goto("/");
      await paste(page, url);
      await expect(page.getByText("Opening saved.")).toBeVisible();
      expect((await plan(page)).companies[0].openings?.[0].date).toBe(expectedDate);
    });
  }
});

test("setup and round practice return to the originating posting for the same role", async ({ page }) => {
  await page.route(api.slice(0, -3) + "*", route => {
    const id = Number(route.request().url().split("/").pop());
    return route.fulfill({ headers, json: { ...job, id, absolute_url: url.slice(0, -3) + id } });
  });
  await page.goto("/openings");
  for (const id of [123, 124]) {
    await paste(page, url.slice(0, -3) + id);
    await expect(page.getByText("Continue company setup")).toHaveCount(id - 122);
  }
  const [company] = (await plan(page)).companies;
  expect(company.roles).toHaveLength(1);
  for (const [index, opening] of company.openings!.entries()) {
    await page.goto("/openings");
    const card = page.locator("article").filter({ has: page.locator('a[href="' + opening.source + '"]') });
    await card.getByText(index ? "View application options" : "Continue company setup").press("Enter");
    await page.getByText("Runbook", { exact: true }).click();
    await page.getByText("Interview Process", { exact: true }).click();
    if (!index) {
      await page.getByText("Build manually").click();
      await page.getByLabel("Stage name").fill("Onsite");
      await page.getByLabel("Round name").fill("Reliability");
      await page.getByText("Save process").click();
    }
    await page.getByText("Browse questions").click();
    await expect(page).toHaveURL(/round=/);
    await page.reload();
    const back = index ? page.getByText("Return to opening") :
      page.getByRole("navigation", { name: "Company views" }).getByText("Openings");
    await back.press("Enter");
    const target = page.locator("#opening-" + opening.id);
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
    await page.reload();
    await expect(target).toBeFocused();
  }
  await page.goto("/targets?company=" + company.id + "&role=" + company.roles[0].id +
    "&fromOpening=" + crypto.randomUUID());
  await expect(page.getByText("Find openings")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Company views" }).getByText("Openings"))
    .not.toHaveAttribute("href", /fromOpening|#opening/);
});

test("another practice role drops the opening on selection and reload", async ({ page }) => {
  const roles = ["Platform", "Backend"].map(title => ({
    id: crypto.randomUUID(), title, level: "", location: "",
  }));
  const opening = { id: crypto.randomUUID(), role: roles[0].id, title: "Platform", source: url, date: "2026-01-01" };
  const company = { id: crypto.randomUUID(), name: "Harbor Labs", roles, openings: [opening] };
  await page.goto("/openings");
  await page.evaluate(company => localStorage.setItem("offerbound.plan.v2",
    JSON.stringify({ companies: [company], selected: company.id, attempts: [] })), company);
  const questions = "/targets?company=" + company.id + "&role=" + opening.role +
    "&view=Questions&fromOpening=" + opening.id;
  await page.goto(questions);
  await expect(page.getByText("Return to opening")).toBeVisible();
  await page.getByLabel("Filter by role").selectOption(roles[1].id);
  await expect(page).not.toHaveURL(/fromOpening/);
  await page.getByText("Clear filters").click();
  await expect(page.getByText("Find openings")).toBeVisible();
  for (const param of ["bankRole", "answerRole"]) {
    await page.goto(questions + "&" + param + "=" + roles[1].id);
    await expect(page.getByText("Find openings")).toBeVisible();
  }
});
