import { expectControlEdge } from "./controlEdge";
import { defaultModel, modelConsentKey, type Plan } from "../plan";
import { connectSyntheticAgents, manageConnections, setDefault } from "./profiles";
import { expect, test, type Page } from "@playwright/test";

test("legacy connections, named defaults and assessment history survive reload and removal", async ({
  page,
}, info) => {
  const id = crypto.randomUUID();
  const date = "2026-01-01T02:00:00Z";
  const legacy = JSON.stringify({
    companies: [],
    selected: null,
    connections: ["codex"],
    tests: [
      {
        id: crypto.randomUUID(),
        date,
        provider: "codex",
        engine: "gpt-6.2-astra",
        outcome: "Completed",
        usage: {},
      },
    ],
    attempts: [
      {
        id,
        date,
        company: null,
        question: "incident",
        prompt: "Rollback?",
        response: "Check orders.",
      },
    ],
  });
  const requests: Record<string, unknown>[] = [];
  await page.route("**/local-assessment", (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        feedback: { finding: "Sample finding", exercise: "Try again" },
        usage: {},
      },
    });
  });
  await page.goto("/agents");
  await page.evaluate(
    (raw) => localStorage.setItem("offerbound.plan.v1", raw),
    legacy,
  );
  await page.reload();
  const text = (name: string) => page.getByText(name, { exact: true });
  await manageConnections(page);
  await expect(page.locator(".connection").getByText("Codex · gpt-6.2-astra")).toBeVisible();
  await text("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Failed shortcut");
  await page.route(
    "**/local-assessment",
    (route) => route.fulfill({ status: 502 }),
    { times: 1 },
  );
  await text("Connect Codex").click();
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await page.goto("/experience");
  await expect(page.locator(".scope")).toContainText("Choose a tested default");
  await page.goto("/agents");
  await manageConnections(page);
  await text("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Brief review");
  await page.getByLabel("Codex test model").selectOption("gpt-6.2-sol");
  await text("Connect Codex").click();
  await text("Test Brief review").click();
  await setDefault(page, "Brief review");
  await text("Connect Claude Code").click();
  await expect(text("Test Claude Code")).toBeVisible();
  await page.reload();
  await manageConnections(page);
  await expect(text("Remove Brief review")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("settings.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(requests).toEqual([
    { provider: "codex", engine: "gpt-6.2-sol" },
    { provider: "codex", engine: "gpt-6.2-sol" },
    { provider: "claude", engine: "claude-sonnet-5-6" },
  ]);
  await page.goto("/assess?id=" + id);
  const model = page.getByText(/Default model · Brief review · Codex · gpt-6.2-sol/);
  await expect(model).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Connection" })).toHaveCount(0);
  await text("Select answer and review sharing").click();
  expect(requests).toHaveLength(3);
  await text("Approve and send").click();
  await expect(text("Sample finding")).toBeVisible();
  expect(requests[3]).toEqual({
    provider: "codex",
    engine: "gpt-6.2-sol",
    evidence: expect.any(Object),
  });
  await page.reload();
  await expect(model).toBeVisible();
  await text("Change in Settings").click();
  await manageConnections(page);
  await text("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Same engine");
  await text("Connect Codex").click();
  await expect(text("Test Same engine")).toBeVisible();
  const review = text("Select answer and review sharing");
  for (const name of ["Same engine", "Brief review"]) {
    await page.route("**/local-assessment", (route) => route.fulfill({ status: 502 }), { times: 1 });
    await text("Test " + name).click();
    await expect(page.getByText(/Request failed/)).toBeVisible();
    await page.goBack();
    await expect(review).toBeDisabled();
    await page.getByRole("main").getByRole("link", { name: "Settings" }).click();
    await manageConnections(page);
    if (name === "Same engine") {
      await text("Test Same engine").click();
      await expect(text("Same engine test passed.")).toBeVisible();
      await expect(page.getByLabel("Default agent and model")).toHaveValue("");
      await setDefault(page, "Brief review");
      await page.goBack();
      await expect(model).toBeVisible();
      await expect(review).toBeEnabled();
      await text("Change in Settings").click();
      await manageConnections(page);
      await text("Remove Same engine").click();
    }
  }
  const brief = page.getByRole("region", { name: "Brief review" });
  await expect(brief).toContainText("Last test · gpt-6.2-sol · Failed");
  await page.goto("/assess?id=" + id);
  await expect(model).toHaveCount(0);
  await expect(text("Select answer and review sharing")).toBeDisabled();
  await page.getByRole("main").getByRole("link", { name: "Settings" }).click();
  await manageConnections(page);
  await expect(page.getByLabel("Default agent and model")).toHaveValue("");
  await text("Remove Brief review").click();
  await text("Remove Claude Code").click();
  await page.reload();
  await page.goto("/assess?id=" + id);
  await expect(review).toBeDisabled();
  await expect(text("Sample finding")).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("offerbound.plan.v1")),
  ).toBe(legacy);
  await page.goto("/experience");
  await expect(page.locator(".scope")).toContainText("Choose a tested default");
});

test.describe("UTC device", () => {
  test.use({ timezoneId: "UTC" });

  test("saved company and role goals keep their dates as the browser day advances", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2035-10-10T23:55:00Z"));
    await page.goto("/agents");
    await expect(page.getByLabel("Workspace time zone")).toHaveCount(0);
    const role = { id: crypto.randomUUID(), title: "Platform", level: "", location: "" };
    const company = { id: crypto.randomUUID(), name: "Harbor Labs", roles: [role] };
    await page.evaluate((company) => localStorage.setItem("offerbound.plan.v2",
      JSON.stringify({ companies: [company], selected: company.id, attempts: [] }),
    ), company);
    const url = "/targets?company=" + company.id;
    const scopes = [url, url + "&role=" + role.id];
    const date = page.getByLabel("Ready by");
    for (const scope of scopes) {
      await page.goto(scope);
      await page.getByText("Set a goal", { exact: true }).click();
      await expect(date).toHaveAttribute("min", "2035-10-10");
      await date.fill("2035-10-10");
      await page.getByText("Save goal").click();
      await expect(page.getByRole("dialog")).toBeHidden();
    }
    await page.clock.setFixedTime(new Date("2035-10-11T06:55:00Z"));
    await page.goto("/agents");
    await expect(page.getByText(/Today is 2035-10-11/)).toBeVisible();
    for (const scope of scopes) {
      await page.goto(scope);
      await page.getByText("Edit goal", { exact: true }).click();
      await expect(date).toHaveValue("2035-10-10");
      await date.fill("2035-10-09");
      await expect(date).toHaveAttribute("min", "2035-10-11");
      await page.getByText("Save goal").click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await date.fill("2035-10-10");
      await page.getByLabel("Hours per week").fill("4");
      await page.getByText("Save goal").click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await page.reload();
      await expect(page.getByText(/4 hours per week/)).toBeVisible();
      await expect(page.locator('time[datetime="2035-10-10"]')).toBeVisible();
    }
  });

  test("Next interview follows browser time and ignores legacy zones", async ({ page, context }) => {
    await page.clock.setFixedTime(new Date("2035-10-10T23:55:00Z"));
    await page.goto("/agents");
    await expect(page.getByLabel("Workspace time zone")).toHaveCount(0);
    const role = { id: crypto.randomUUID(), title: "Platform", level: "", location: "" };
    const app = {
      id: crypto.randomUUID(), role: role.id, title: "Payments",
      status: "Interviewing", next: "", notes: "",
      schedule: [
        { id: crypto.randomUUID(), name: "Screen", date: "2035-10-10", time: "15:00" },
        { id: crypto.randomUUID(), name: "Panel", date: "2035-10-11", time: "03:00" },
        { id: crypto.randomUUID(), name: "Final", date: "2035-10-11", time: "09:00" },
      ],
    };
    const company = { id: crypto.randomUUID(), name: "Harbor Labs", roles: [role], applications: [app] };
    await page.evaluate((company) => localStorage.setItem("offerbound.plan.v2",
      JSON.stringify({ companies: [company], selected: company.id, attempts: [] }),
    ), company);
    const list = await context.newPage();
    await list.goto("/applications");
    const next = list.getByRole("link", { name: /Next · Scheduled/ });
    await expect(next).toContainText("03:00 · Panel");
    const saved = await page.evaluate(() => localStorage.getItem("offerbound.plan.v2"));
    await page.evaluate(() => localStorage.setItem(
      "offerbound.preferences.v1", JSON.stringify({ timeZone: "America/Los_Angeles" }),
    ));
    await page.clock.setFixedTime(new Date("2035-10-11T06:55:00Z"));
    await list.reload();
    await expect(next).toContainText("09:00 · Final");
    expect(await list.evaluate(() => localStorage.getItem("offerbound.plan.v2"))).toBe(saved);
  });

  test("appearance and the scheduling day follow browser preferences across tabs", async ({
    page,
    context,
  }) => {
    await page.clock.install({ time: new Date("2035-10-10T23:55:00Z") });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/agents");
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      "rgb(248, 245, 239)",
    );
    const other = await context.newPage();
    await other.goto("/");
    await page.getByLabel("Appearance").selectOption("dark");
    await expect(other.locator("body")).toHaveCSS(
      "background-color",
      "rgb(23, 21, 26)",
    );
    await expect(page.getByLabel("Workspace time zone")).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(/Today is 2035-10-10/)).toBeVisible();
    await expect(page.getByLabel("Appearance")).toHaveValue("dark");
    const company = {
      id: crypto.randomUUID(),
      name: "Harbor Labs",
      roles: [
        { id: crypto.randomUUID(), title: "Platform", level: "", location: "" },
      ],
    };
    await other.evaluate(
      (company) =>
        localStorage.setItem(
          "offerbound.plan.v2",
          JSON.stringify({
            companies: [company],
            selected: company.id,
            attempts: [],
          }),
        ),
      company,
    );
    await other.goto("/targets?company=" + company.id);
    await other
      .getByRole("navigation", { name: "Company views" })
      .getByRole("link", { name: "Openings", exact: true })
      .click();
    await other.getByRole("button", { name: "Add opening" }).click();
    const seen = other.getByLabel("Date seen");
    await expect(seen).toHaveValue("2035-10-10");
    await page.clock.fastForward("10:00");
    await expect(seen).toHaveAttribute("max", "2035-10-11");
    await expect(seen).toHaveValue("2035-10-10");
    await expect(page.getByText(/Today is 2035-10-11/)).toBeVisible();
    // Simulate another writer whose storage event has not been delivered.
    await page.evaluate(() =>
      localStorage.setItem(
        "offerbound.preferences.v1",
        JSON.stringify({ appearance: "dark", timeZone: "UTC" }),
      ),
    );
    await page.emulateMedia({ colorScheme: "dark" });
    await page.getByLabel("Appearance").selectOption("light");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("offerbound.preferences.v1")!).timeZone)).toBe("UTC");
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      "rgb(248, 245, 239)",
    );
  });
});

test("a malformed default leaves a tested connection available only through Settings", async ({ page }) => {
  const id = crypto.randomUUID();
  await page.goto("/agents");
  await page.evaluate((id) => {
    const date = "2026-01-01T00:00:00Z";
    const model = { provider: "codex", engine: "gpt-6.2-sol" };
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({
      companies: [], selected: null,
      attempts: [{ id, company: null, date, prompt: "Rollback?", response: "Pause.", question: "incident" }],
      connections: ["codex"], defaultProfile: "broken-id",
      profiles: [{ ...model, id: "codex", name: "Codex" }],
      tests: [{ ...model, id: crypto.randomUUID(), date, outcome: "Completed", usage: {} }],
    }));
  }, id);
  await page.goto("/assess?id=" + id);
  const review = page.getByText("Select answer and review sharing");
  await expect(review).toBeDisabled();
  const draft = page.getByLabel("Answer for assessment");
  await draft.fill("Verify the queue.");
  await page.getByRole("main").getByRole("link", { name: "Settings" }).press("Enter");
  await setDefault(page, "Codex");
  await page.goBack();
  await expect(draft).toHaveValue("Verify the queue.");
  await expect(review).toBeEnabled();
  await expect(page.getByText("Approve and send")).toHaveCount(0);
});

test("a retired default requires a supported engine before review", async ({
  page,
}) => {
  await page.goto("/agents");
  const id = crypto.randomUUID();
  await page.evaluate(
    (id) =>
      localStorage.setItem(
        "offerbound.plan.v2",
        JSON.stringify({
          companies: [],
          selected: null,
          attempts: [
            {
              id,
              company: null,
              date: "2026-01-01T00:00:00Z",
              prompt: "Rollback?",
              response: "Pause.",
              question: "incident",
            },
          ],
          connections: ["codex"],
          defaultProfile: "codex",
          profiles: [
            {
              id: "codex",
              name: "Original",
              provider: "codex",
              engine: "retired",
            },
          ],
        }),
      ),
    id,
  );
  await page.goto("/assess?id=" + id);
  const review = page.getByText("Select answer and review sharing");
  await expect(review).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Engine" })).toHaveCount(0);
  await page.getByLabel("Answer for assessment").fill("Keep this draft.");
  await page.getByRole("main").getByRole("link", { name: "Settings" }).click();
  await manageConnections(page);
  await expect(page.getByText(/Engine unavailable/)).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Answer for assessment")).toHaveValue("Keep this draft.");
  await expect(review).toBeDisabled();
});

test("shortcut names collapse whitespace before testing and when retrying a concurrent save", async ({
  page,
  context,
}) => {
  const json = { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} };
  const pending = Promise.withResolvers<void>();
  let calls = 0;
  await context.route("**/local-assessment", async (route) => {
    calls++;
    if (calls === 2) await pending.promise;
    await route.fulfill({ json });
  });
  await page.goto("/agents");
  await manageConnections(page);
  const text = (name: string) => page.getByText(name, { exact: true });
  await text("Connect Codex").click();
  await text("Add another Codex").click();
  const name = page.getByLabel("Codex name");
  await name.fill("Brief review");
  await text("Connect Codex").click();
  await expect(page.getByText(/Cancel test/)).toBeVisible();
  const other = await context.newPage();
  await other.goto("/agents");
  await manageConnections(other);
  await other.getByText("Add another Codex").click();
  await other.getByLabel("Codex name").fill("  Brief   review  ");
  await other.getByText("Connect Codex", { exact: true }).click();
  await expect(other.getByText("Brief review test passed.")).toBeVisible();
  pending.resolve();
  await text("Retry saving").click();
  await expect(page.getByText(/Brief review remains disconnected/)).toBeVisible();
  await expect(text("Test Brief review")).toHaveCount(1);
  await name.fill("brief    REVIEW");
  await text("Connect Codex").click();
  await expect(text("Choose a different name for this connection.")).toBeVisible();
  expect(calls).toBe(3);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("offerbound.plan.v2")!));
  expect(saved.profiles).toHaveLength(2);
  expect(saved.profiles[1].name).toBe("Brief review");
  expect(saved.tests[0].profileName).toBe("Brief review");
});

test("a concurrent retest does not discard a distinct new shortcut", async ({
  page,
  context,
}) => {
  const result = {
    feedback: { finding: "Sample", exercise: "Retry" },
    usage: {},
  };
  await context.route("**/local-assessment", (route) =>
    route.fulfill({ json: result }),
  );
  await page.goto("/agents");
  await manageConnections(page);
  await page.getByText("Connect Codex", { exact: true }).click();
  await expect(page.getByText("Test Codex", { exact: true })).toBeVisible();
  const other = await context.newPage();
  await other.goto("/agents");
  await manageConnections(other);
  const pending = Promise.withResolvers<void>();
  await page.route("**/local-assessment", async (route) => {
    await pending.promise;
    await route.fulfill({ json: result });
  });
  await page.getByText("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Quick");
  await page.getByText("Connect Codex", { exact: true }).click();
  await expect(page.getByText(/Cancel test/)).toBeVisible();
  await other.getByText("Test Codex", { exact: true }).click();
  await expect(other.getByText("Codex test passed.")).toBeVisible();
  pending.resolve();
  await page.getByText("Retry saving").click();
  await expect(page.getByText("Test Quick")).toBeVisible();
});

test("reconnecting leaves legacy engines behind and removing a duplicate preserves the active scan", async ({
  page,
}) => {
  await page.goto("/agents");
  await manageConnections(page);
  await page.evaluate(() =>
    localStorage.setItem(
      "offerbound.plan.v1",
      JSON.stringify({
        companies: [],
        selected: null,
        attempts: [],
        connections: ["codex"],
        tests: ["retired", "gpt-6.2-astra"].map((engine, i) => ({
          id: crypto.randomUUID(),
          date: `2026-01-0${2 - i}T00:00:00Z`,
          provider: "codex",
          engine,
          outcome: "Completed",
          usage: {},
        })),
      }),
    ),
  );
  await page.reload();
  await manageConnections(page);
  await expect(page.getByText(/Engine unavailable/)).toBeVisible();
  const text = (name: string) => page.getByText(name, { exact: true });
  await text("Remove Codex").click();
  let fail = false;
  await page.route("**/local-assessment", (r) =>
    fail
      ? r.fulfill({ status: 502 })
      : r.fulfill({
          json: {
            feedback: { finding: "Sample", exercise: "Retry" },
            usage: {},
          },
        }),
  );
  await text("Connect Codex").click();
  await text("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Duplicate");
  await text("Connect Codex").click();
  await text("Remove Duplicate").click();
  await setDefault(page, "Codex");
  await page.goto("/experience");
  const scan = page.locator(".scope");
  await expect(scan).toContainText("Default model · Codex · gpt-6.2-sol");
  await page.goto("/agents");
  await manageConnections(page);
  await text("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Duplicate");
  await text("Connect Codex").click();
  await expect(text("Test Duplicate")).toBeVisible();
  fail = true;
  await text("Test Duplicate").click();
  await expect(text("Last test · gpt-6.2-sol · Failed")).toBeVisible();
  await text("Remove Duplicate").click();
  await expect(text("Remove Duplicate")).toHaveCount(0);
  await page.goto("/experience");
  await expect(scan).toContainText("Choose a tested default");
  await page.goto("/agents");
  await manageConnections(page);
  fail = false;
  await text("Test Codex").click();
  await expect(text("Codex test passed.")).toBeVisible();
  await page.goto("/experience");
  await expect(scan).toContainText("Choose a tested default");
  await page.goto("/agents");
  await manageConnections(page);
  fail = true;
  await text("Test Codex").click();
  await expect(text("Last test · gpt-6.2-sol · Failed")).toBeVisible();
  await page.goto("/experience");
  await expect(scan).toContainText("Choose a tested default");
});

test("a legacy retest without prior receipts blocks the model until a surviving shortcut passes", async ({
  page,
}) => {
  await page.goto("/agents");
  await manageConnections(page);
  await page.evaluate(() =>
    localStorage.setItem(
      "offerbound.plan.v1",
      JSON.stringify({ companies: [], selected: null, attempts: [], connections: ["codex"] }),
    ),
  );
  await page.reload();
  await manageConnections(page);
  await page.route("**/local-assessment", (route) =>
    route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
    }),
  );
  const text = (name: string) => page.getByText(name, { exact: true });
  const picker = page.getByLabel("Default agent and model");
  await text("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Named");
  await text("Connect Codex").click();
  await setDefault(page, "Named");
  await page.route("**/local-assessment", (route) => route.fulfill({ status: 502 }), { times: 1 });
  await text("Test Codex").click();
  await expect(text("Last test · gpt-6.2-sol · Failed")).toBeVisible();
  await expect(picker).toHaveValue("");
  await text("Remove Codex").click();
  await expect(text("Test Codex")).toHaveCount(0);
  await expect(picker).toHaveValue("");
  await page.goto("/experience");
  const scan = page.locator(".scope");
  await expect(scan).toContainText("Choose a tested default");
  await page.goto("/agents");
  await manageConnections(page);
  await text("Test Named").click();
  await expect(text("Named test passed.")).toBeVisible();
  await setDefault(page, "Named");
  await page.goto("/experience");
  await expect(scan).toContainText("Codex · gpt-6.2-sol");
});

test("removing the only passing shortcut restores the retest block for defaults and scans", async ({
  page,
}) => {
  await page.route("**/local-assessment", (route) =>
    route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
    }),
  );
  await page.goto("/agents");
  await manageConnections(page);
  const text = (name: string) => page.getByText(name, { exact: true });
  const original = page.getByRole("region", { name: "Codex", exact: true });
  const picker = page.getByLabel("Default agent and model");
  await text("Connect Codex").click();
  await setDefault(page, "Codex");
  await page.route("**/local-assessment", (route) => route.fulfill({ status: 502 }), { times: 1 });
  await text("Test Codex").click();
  await expect(original).toContainText("Last test · gpt-6.2-sol · Failed");
  await expect(picker).toHaveValue("");
  await text("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Temporary");
  await text("Connect Codex").click();
  await expect(text("Test Temporary")).toBeVisible();
  await setDefault(page, "Codex");
  await text("Remove Temporary").click();
  await expect(picker).toHaveValue("");
  await page.goto("/experience");
  const scan = page.locator(".scope");
  await expect(scan).toContainText("Choose a tested default");
  await page.goto("/agents");
  await manageConnections(page);
  await text("Test Codex").click();
  await expect(text("Codex test passed.")).toBeVisible();
  await setDefault(page, "Codex");
  await page.goto("/experience");
  await expect(scan).toContainText("Codex · gpt-6.2-sol");
});

async function openSavedScan(page: Page) {
  await page.goto("/experience");
  await page.getByText("Scan options and limits").click();
  await expect(page.getByLabel(/Include Profile/)).toHaveCount(0);
  await page.getByLabel("Keep everything local").check();
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/rich.markdown");
  await page.getByText("Resume tools", { exact: true }).click();
}

test("removing a duplicate cannot reactivate a scan or its Profile consent in another tab", async ({
  page,
  context,
}) => {
  await page.route("**/local-assessment", (route) =>
    route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
    }),
  );
  await page.goto("/agents");
  await manageConnections(page);
  const text = (name: string) => page.getByText(name, { exact: true });
  await text("Connect Codex").click();
  await expect(text("Test Codex")).toBeVisible();
  await setDefault(page, "Codex");
  const other = await context.newPage();
  await openSavedScan(other);
  const scan = other.getByLabel("Keep everything local");
  const consent = other.getByLabel(/Include Profile/);
  await consent.check();
  await text("Add another Codex").click();
  await page.getByLabel("Codex name").fill("Duplicate");
  await text("Connect Codex").click();
  await expect(scan).toBeChecked();
  await text("Remove Duplicate").click();
  await expect(text("Remove Duplicate")).toHaveCount(0);
  await expect(scan).toBeChecked();
  await scan.uncheck();
  await expect(consent).not.toBeChecked();
});

function batchNextPair(other: Page) {
  return other.evaluate(() => {
    const queued: StorageEvent[] = [];
    function hold(event: StorageEvent) {
      if (event.key !== "offerbound.plan.v2") return;
      event.stopImmediatePropagation();
      queued.push(new StorageEvent("storage", event));
      if (queued.length === 2) {
        window.removeEventListener("storage", hold, true);
        for (const change of queued) window.dispatchEvent(change);
      }
    }
    window.addEventListener("storage", hold, true);
  });
}

test("switching defaults back before storage events arrive revokes Profile consent", async ({
  page, context,
}) => {
  await page.goto("/agents");
  await connectSyntheticAgents(page);
  await page.reload();
  await setDefault(page, "Codex");
  const other = await context.newPage();
  await openSavedScan(other);
  const consent = other.getByLabel(/Include Profile/);
  await consent.check();
  const saved = () => page.evaluate((): Plan =>
    JSON.parse(localStorage.getItem("offerbound.plan.v2")!),
  );
  const original = await saved();
  await batchNextPair(other);
  await setDefault(page, "Claude Code");
  await setDefault(page, "Codex");
  const current = await saved();
  expect(current.tests).toEqual(original.tests);
  expect(defaultModel(current)).toEqual(defaultModel(original));
  expect(modelConsentKey(current, defaultModel(current))).not.toBe(
    modelConsentKey(original, defaultModel(original)),
  );
  const local = other.getByLabel("Keep everything local");
  await expect(local).toBeChecked();
  await local.uncheck();
  await expect(consent).not.toBeChecked();
});

test("retrying an older failure keeps the newer tested default", async ({ page, context }) => {
  await page.goto("/agents");
  await connectSyntheticAgents(page);
  await page.reload();
  await manageConnections(page);
  const pending = Promise.withResolvers<void>();
  await page.route("**/local-assessment", async (route) => {
    await pending.promise;
    await route.fulfill({ status: 502 });
  });
  const other = await context.newPage();
  await other.route("**/local-assessment", (route) => route.fulfill({
    json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
  }));
  await other.goto("/agents");
  await manageConnections(other);
  await page.getByText("Test Codex", { exact: true }).click();
  await expect(page.getByText(/Cancel test/)).toBeVisible();
  await other.getByText("Test Codex", { exact: true }).click();
  await expect(other.getByText("Codex test passed.")).toBeVisible();
  await setDefault(other, "Codex");
  pending.resolve();
  await page.getByText("Retry saving").click();
  await expect(page.getByText("Receipt saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Default agent and model")).toHaveValue("codex");
});

test("batched shortcut addition and removal revoke scan consent for the superseded model", async ({
  page,
  context,
}) => {
  const json = { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} };
  await page.route("**/local-assessment", (route) => route.fulfill({ json }));
  const text = (name: string) => page.getByText(name, { exact: true });
  await page.goto("/agents");
  await manageConnections(page);
  await text("Connect Codex").click();
  await expect(text("Test Codex")).toBeVisible();
  await setDefault(page, "Codex");
  const other = await context.newPage();
  await openSavedScan(other);
  const scan = other.getByLabel("Keep everything local");
  const consent = other.getByLabel(/Include Profile/);
  await consent.check();
  await text("Connect Claude Code").click();
  await expect(text("Test Claude Code")).toBeVisible();
  await expect(scan).not.toBeChecked();
  await expect(consent).toBeChecked();
  await text("Add another Codex").click();
  const name = page.getByLabel("Codex name");
  await name.fill("Failed addition");
  await page.route("**/local-assessment", (route) => route.fulfill({ status: 502 }), { times: 1 });
  await text("Connect Codex").click();
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await text("Test Claude Code").click();
  await expect(text("Claude Code test passed.")).toBeVisible();
  await expect(scan).not.toBeChecked();
  await expect(consent).toBeChecked();
  const retry = await context.newPage();
  const pending = Promise.withResolvers<void>();
  await retry.route("**/local-assessment", async (route) => {
    await pending.promise;
    await route.fulfill({ json });
  });
  await retry.goto("/agents");
  await manageConnections(retry);
  await retry.getByText("Add another Codex").click();
  await retry.getByLabel("Codex name").fill("Delayed");
  await retry.getByText("Connect Codex", { exact: true }).click();
  await expect(retry.getByText(/Cancel test/)).toBeVisible();

  await batchNextPair(other);
  await name.fill("Temporary");
  await text("Connect Codex").click();
  await text("Remove Temporary").click();
  await expect(scan).toBeChecked();
  await expect(consent).toHaveCount(0);
  await scan.uncheck();
  await expect(consent).not.toBeChecked();
  await consent.check();
  await expect(scan).not.toBeChecked();

  pending.resolve();
  const save = retry.getByText("Retry saving");
  await expect(save).toBeVisible();
  await batchNextPair(other);
  await save.click();
  await retry.getByText("Remove Delayed").click();
  await expect(scan).toBeChecked();
  await expect(consent).toHaveCount(0);
  await scan.uncheck();
  await expect(consent).not.toBeChecked();
});

test("editing another shortcut preserves the pending name and engine", async ({
  page,
  context,
}) => {
  await context.route("**/local-assessment", (route) =>
    route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
    }),
  );
  await page.goto("/agents");
  await manageConnections(page);
  const text = (name: string) => page.getByText(name, { exact: true });
  await text("Connect Codex").click();
  await text("Add another Codex").click();
  const name = page.getByLabel("Codex name");
  const engine = page.getByLabel("Codex test model");
  await name.fill("Brief review");
  await text("Connect Codex").click();
  await expect(text("Test Brief review")).toBeVisible();
  await expect(name).toHaveValue("");
  await name.fill("Second opinion");
  await engine.selectOption("gpt-6.2-astra");
  const other = await context.newPage();
  await other.goto("/agents");
  await manageConnections(other);
  await other.getByText("Remove Brief review").click();
  await expect(text("Test Brief review")).toHaveCount(0);
  await expect(name).toHaveValue("Second opinion");
  await expect(engine).toHaveValue("gpt-6.2-astra");
  await other.getByText("Remove Codex", { exact: true }).click();
  await expect(text("Add another Codex")).toHaveCount(0);
  await expect(name).toHaveValue("Second opinion");
  await expect(engine).toHaveValue("gpt-6.2-astra");
  await text("Test and connect Codex").click();
  await expect(text("Test Second opinion")).toBeVisible();
  await expect(name).toHaveValue("");
});

test("the grouped default includes only connected agents and never sends on selection", async ({ page }, info) => {
  const requests: unknown[] = [];
  let fail = false;
  await page.route("**/local-assessment", (route) => {
    requests.push(route.request().postDataJSON());
    return fail ? route.fulfill({ status: 502 }) : route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
    });
  });
  await page.goto("/agents");
  const picker = page.getByRole("combobox", { name: "Default agent and model" });
  await expect(picker).toBeDisabled();
  await expect(picker.locator("optgroup")).toHaveCount(0);
  for (const name of ["Connect Codex", "Connect Claude Code"]) {
    const action = page.getByRole("button", { name, exact: true });
    await expect(action).toHaveText(name);
    await expect(action.locator(".screen-reader")).toHaveCount(0);
    await expect(action).toHaveAccessibleDescription(/sample question, answer and rubric/);
  }
  const setup = page.getByText("Setup and connection settings", { exact: true });
  const catalog = page.getByRole("heading", { name: "Not supported yet" });
  await expect(setup).toBeVisible();
  await expect(catalog).toBeVisible();
  expect((await setup.boundingBox())!.y).toBeLessThan((await catalog.boundingBox())!.y);
  await setup.click();
  await expect(page.getByRole("button", { name: "Test and connect Codex" })).toHaveAccessibleDescription(/sample question/);
  await setup.click();
  for (const name of [
    "Claude Agent Teams", "OpenClaude", "Antigravity", "Grok", "GitHub Copilot",
    "OpenCode", "OpenCode Go", "Pi", "Kimi Code", "OpenRouter", "Amazon Bedrock", "Custom API",
  ]) {
    const item = page.getByRole("button", { name: name + " · Not supported", exact: true });
    await expect(item).toBeVisible();
    await expect(item).toBeDisabled();
  }
  for (const name of ["Download backup", "Upload backup"])
    await expect(page.getByRole("button", { name })).toBeVisible();
  await expectControlEdge(page.getByLabel("Appearance"));
  const logos = page.locator(".agent-mark");
  await expect(logos).toHaveCount(12);
  const monochrome = page.getByRole("button", {
    name: /^(Grok|GitHub Copilot|OpenCode|OpenCode Go|Pi|Kimi Code|OpenRouter) · Not supported$/,
  }).locator(".agent-mark");
  await expect(monochrome).toHaveCount(7);
  const light = await monochrome.first().evaluate((mark) => Number(getComputedStyle(mark).opacity));
  for (const mark of await logos.all()) await expect(mark).toHaveCSS("opacity", "1");
  await logos.evaluateAll((elements) => Promise.all(elements.map((element) => {
    const image = new Image();
    image.src = getComputedStyle(element).backgroundImage.slice(5, -2);
    return image.decode();
  })));
  await page.screenshot({ path: info.outputPath("fresh.png"), fullPage: true });
  await page.getByRole("button", { name: "Connect Codex", exact: true }).press("Enter");
  await expect(picker).toHaveValue("");
  await expect(picker.locator("optgroup")).toHaveCount(1);
  await expect(picker.locator("optgroup")).toHaveAttribute("label", "Codex");
  await expect(picker.locator("optgroup option")).toHaveText(["Codex · gpt-6.2-sol", "Codex · gpt-6.2-astra"]);
  await page.getByRole("button", { name: "Connect Claude Code", exact: true }).click();
  await expect(picker.locator("optgroup")).toHaveCount(2);
  await expect(picker.locator("optgroup").nth(1)).toHaveAttribute("label", "Claude Code");
  await expect(picker.locator("optgroup").nth(1).locator("option")).toHaveText([
    "Claude Code · claude-sonnet-5-6", "Claude Code · claude-haiku-5-5",
  ]);
  await setDefault(page, "Codex");
  const initial = await picker.inputValue();
  const target = "Claude Code · claude-haiku-5-5";
  await picker.selectOption({ label: target });
  await expect(page.getByText(/current default is Codex/)).toBeVisible();
  expect(requests).toHaveLength(2);
  const approve = page.getByRole("button", { name: "Test and set default" });
  fail = true;
  await approve.click();
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await expect(picker).toHaveValue(initial);
  await picker.selectOption({ label: target });
  fail = false;
  await approve.click();
  await expect(approve).toHaveCount(0);
  await page.reload();
  await expect(picker.locator("option:checked")).toHaveText("claude-haiku-5-5 · Claude Code · claude-haiku-5-5");
  expect(requests).toEqual([
    { provider: "codex", engine: "gpt-6.2-sol" },
    { provider: "claude", engine: "claude-sonnet-5-6" },
    { provider: "claude", engine: "claude-haiku-5-5" },
    { provider: "claude", engine: "claude-haiku-5-5" },
  ]);
  const selected = await page.evaluate(() => {
    const plan = JSON.parse(localStorage.getItem("offerbound.plan.v2")!);
    return plan.profiles.find((p: { id: string }) => p.id === plan.defaultProfile);
  });
  expect(selected).toMatchObject({ provider: "claude", engine: "claude-haiku-5-5" });
  await page.getByLabel("Appearance").selectOption("dark");
  await expectControlEdge(picker);
  await expect(monochrome).toHaveCount(7);
  for (const mark of await monochrome.all()) {
    const opacity = await mark.evaluate((element) => Number(getComputedStyle(element).opacity));
    expect(opacity).toBeGreaterThan(0);
    expect(opacity).toBeLessThan(light);
  }
  const preserved = page.locator(".agent-chip .agent-mark, .unsupported .agent-mark:not(.mono)");
  await expect(preserved).toHaveCount(5);
  for (const mark of await preserved.all()) await expect(mark).toHaveCSS("opacity", "1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("connected.png"), fullPage: true });
  await manageConnections(page);
  await expect(page.getByRole("button", { name: "Test Codex", exact: true })).toHaveAccessibleDescription(/sample question/);
  await page.getByRole("button", { name: "Remove claude-haiku-5-5" }).click();
  await expect(picker).toHaveValue("");
  await page.getByRole("button", { name: "Remove Claude Code" }).click();
  await expect(picker.locator("optgroup")).toHaveCount(1);
  await expect(picker).toHaveValue("");
});

test("an engine-named shortcut stays distinct in Settings and sharing notices", async ({ page }) => {
  await page.route("**/local-assessment", (route) => route.fulfill({
    json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
  }));
  await page.goto("/agents");
  await manageConnections(page);
  const connect = page.getByRole("button", { name: "Connect Codex", exact: true });
  await connect.click();
  await page.getByText("Add another Codex").click();
  await page.getByLabel("Codex name").fill("gpt-6.2-sol");
  await connect.click();
  await expect(page.getByText("gpt-6.2-sol test passed.")).toBeVisible();
  const picker = page.getByLabel("Default agent and model");
  await expect(picker.locator("optgroup option")).toHaveText([
    "Codex · gpt-6.2-sol",
    "gpt-6.2-sol · Codex · gpt-6.2-sol",
    "Codex · gpt-6.2-astra",
  ]);
  await setDefault(page, "gpt-6.2-sol");
  await page.goto("/experience");
  await page.getByText("Scan options and limits").click();
  await expect(page.getByText(/Default model · gpt-6.2-sol · Codex · gpt-6.2-sol/)).toBeVisible();
});

test("removing a legacy connection cannot activate an unresolved default", async ({ page }) => {
  await page.goto("/agents");
  await page.evaluate(() => {
    localStorage.setItem("offerbound.plan.v1", JSON.stringify({
      companies: [], selected: null, attempts: [],
      connections: ["codex", "claude"], defaultProfile: "codex",
      tests: [{
        id: crypto.randomUUID(), date: "2026-01-01T00:00:00Z", provider: "codex",
        engine: "gpt-6.2-sol", outcome: "Completed", usage: {},
      }],
    }));
  });
  await page.reload();
  await manageConnections(page);
  const picker = page.getByLabel("Default agent and model");
  await expect(picker).toHaveValue("");
  await page.getByRole("button", { name: "Remove Claude Code" }).click();
  await expect(picker.locator("optgroup")).toHaveCount(1);
  await expect(picker).toHaveValue("");
  await page.goto("/experience");
  await expect(page.locator(".scope")).toContainText("Choose a tested default");
  await page.getByText("Paste text", { exact: true }).click();
  await page.getByLabel("Paste resume").fill("Skills\nTypeScript");
  await expect(page.getByRole("button", { name: "Scan text" })).toBeEnabled();
  await page.getByText("Scan options and limits").click();
  await page.locator(".scope").getByRole("link", { name: "Settings" }).click();
  await setDefault(page, "Codex");
});

test("Markdown history and defaults are drafts until saved", async ({ page }) => {
  await page.goto("/agents");
  const row = page.getByRole("button", { name: /story-rewrite.md/ });
  await row.click();
  const dialog = page.getByRole("dialog", { name: "Story rewrite" });
  const field = dialog.getByRole("textbox", { name: "Markdown", exact: true });
  const original = await field.inputValue();
  expect(original).toContain("same pinned evaluation rule");
  await field.fill("   ");
  await expect(dialog.getByText("Save changes")).toBeDisabled();
  await field.fill("## Validate\nPreserve attribution.");
  await dialog.getByText("Save changes").click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await row.click();
  await expect(field).toHaveValue("## Validate\nPreserve attribution.");
  await dialog.getByText("Load defaults").click();
  await expect(field).toHaveValue(original);
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await row.click();
  await expect(field).toHaveValue("## Validate\nPreserve attribution.");
  await dialog.getByText("Version history").click();
  await dialog.getByText("Load Markdown").first().click();
  await expect(field).toHaveValue(original);
  expect(await dialog.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
  await dialog.getByText("Save changes").click();
  await expect(page.getByText("story-rewrite.md saved as v5.")).toBeVisible();
});
