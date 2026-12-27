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
    "&lt;p&gt;Build tools &amp;amp; services.&lt;/p&gt;&lt;img src='https://pixel.invalid/'&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
};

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
  const external: string[] = [];
  await context.addCookies([{ url: api, name: "private", value: "secret" }]);
  await page.route(/^https:/, async (route) => {
    external.push(route.request().url());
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
    "https://boards.greenhouse.io/harbor/jobs/123/?source=private#apply",
  );
  await expect(page.getByText("Reading posting…")).toBeVisible();
  expect((await plan(page)).companies).toEqual([]);
  gate.resolve();
  await expect(page.getByText("Opening saved.")).toBeVisible();
  await page.getByText("Job description").click();
  await expect(page.locator(".response")).toHaveText("Build tools & services.");
  await expect(page.getByText("Remote")).toBeVisible();
  await page.getByText("Continue company setup").click();
  const [company] = (await plan(page)).companies;
  await expect(page).toHaveURL(
    "/targets?company=" + company.id + "&role=" + company.roles[0].id,
  );
  await expect(
    page.getByRole("link", { name: "Role: Platform Engineer" }),
  ).toHaveAttribute("aria-current", "page");
  await page
    .getByRole("navigation", { name: "Company views" })
    .getByText("Openings")
    .click();
  await expect(page.getByText("Job description")).toBeVisible();
  await page.getByRole("link", { name: "All openings" }).click();
  await expect(page.getByRole("heading", { name: "Openings" })).toBeVisible();
  await paste(page, url);
  await expect(page.getByText("Already saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Continue company setup")).toHaveCount(1);
  expect((await plan(page)).companies).toEqual([company]);
  expect(company.openings).toMatchObject([
    { source: url, role: company.roles[0].id },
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
  const requests: string[] = [];
  await page.route(/^https:/, async (route) => {
    requests.push(route.request().url());
    if (route.request().url() !== api) return route.abort();
    switch (requests.length) {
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
  await paste(page, other);
  await paste(page, other);
  await expect(page.getByText("Needs retry")).toHaveCount(1);
  await page.reload();
  await expect(page.getByText(other)).toBeVisible();
  await page.getByText("Remove link").click();
  expect(requests).toEqual([]);
  await paste(page, url);
  for (let i = 0; i < 6; i++) {
    await expect(page.getByText("Needs retry")).toBeVisible();
    expect((await plan(page)).companies).toEqual([]);
    expect((await plan(page)).pendingLinks).toEqual([url]);
    await page.getByRole("button", { name: "Retry" }).click();
  }
  await expect(page.getByText("Opening saved.")).toBeVisible();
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
  await expect(page.getByText("Company only")).toBeVisible();
  await page.getByRole("link", { name: "Add role" }).click();
  await page.getByLabel("Role title").fill("Designer");
  await page.getByText("Save role").click();
  await page.getByText("All targets").click();
  await page.getByText("Add target").click();
  await page.getByLabel("Role (optional)").fill("Product Man");
  await page.getByRole("option", { name: /Product Manager/ }).click();
  await page.getByText("Save target").click();
  await expect(page.getByText("Role only")).toBeVisible();
  await page.getByText("Add target").click();
  await page.getByLabel("Company name").fill("harbor  LABS");
  await page.getByLabel("Role (optional)").fill(job.title);
  await page.getByText("Save target").click();
  await expect(page.getByText("All targets")).toBeVisible();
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
