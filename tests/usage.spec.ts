import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { expect, test, type Page } from "@playwright/test";
import type { Receipt } from "../agents";
import { estimate, rates, tokens } from "../prices";
import { report } from "../usage";
import { expectControlEdge } from "./controlEdge";

const sol = "gpt-6.2-sol";
const sonnet = "claude-sonnet-5-6";

async function startUsageServer(home: string, port: string) {
  const server = spawn(process.execPath, ["--experimental-strip-types", "local/server.ts"], {
    env: { HOME: home, PORT: port, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const closed = once(server, "close");
  for await (const line of createInterface({ input: server.stdout }))
    if (line === "Offerbound local agents at http://127.0.0.1:" + port)
      return async () => { server.kill("SIGTERM"); await closed; };
  throw Error("Local usage server exited before startup.");
}

function at(day: string, time = "12:00") {
  return new Date(day + "T" + time).getTime();
}

function row(day: string, feature: string, provider: string, model: string,
  usage: Receipt["usage"], cost?: number, rate?: string) {
  return { time: at(day), feature, provider, model, usage, cost, rate };
}

const partial = [
  row("2026-12-20", "resume", "claude", sonnet,
    { input: 1000, output: 500, cacheRead: 2000, cacheWrite: 500 }, 0.21, "reported"),
  row("2026-12-29", "design", "codex", "gpt-6.2-astra",
    { input: 3000, output: 1000, cacheRead: 0, cacheWrite: 0 }),
  row("2026-12-30", "behavioral", "claude", sonnet, {}),
  row("2026-12-31", "behavioral", "codex", sol,
    { input: 1500, output: 500, cacheRead: 0, cacheWrite: 0 }, 0.008, "openai-2026-12-31"),
];

async function open(page: Page, requests: object[] | undefined, seed?: object) {
  await page.clock.setFixedTime(new Date("2026-12-31T13:00:00"));
  await page.route("**/local-usage", route => {
    if (route.request().method() === "DELETE") requests = [];
    return requests ? route.fulfill({ json: { since: at("2026-12-18"), requests } }) :
      route.fulfill({ status: 503 });
  });
  if (seed) {
    await page.goto("/agents");
    await page.evaluate(raw => localStorage.setItem("offerbound.plan.v2", raw), JSON.stringify(seed));
  }
  await page.goto("/agents");
  return page.getByRole("region", { name: "AI usage" });
}

test("token totals follow each agent's cache accounting and never guess", () => {
  const counts = { input: 1000, output: 200, cacheRead: 300, cacheWrite: 100 };
  expect(tokens("codex", counts)).toBe(1200);
  expect(tokens("claude", counts)).toBe(1600);
  expect(tokens("codex", { input: 1000 })).toBeUndefined();
  expect(tokens("claude", { input: 1000, output: 200 })).toBeUndefined();
  expect(tokens("other", counts)).toBeUndefined();
});

test("estimates use the reported cost or an exact dated price row", () => {
  const counts = { input: 1_000, output: 200, cacheRead: 300, cacheWrite: 100 };
  const day = Date.parse("2026-12-31T00:00:00Z");
  expect(estimate("claude", sonnet, { ...counts, cost: 0.04 }, 0)).toEqual({ cost: 0.04, rate: "reported" });
  expect(estimate("claude", sonnet, counts, day)).toBeUndefined();
  expect(estimate("claude", sonnet, { ...counts, cost: 0 }, day)).toBeUndefined();
  const priced = estimate("codex", sol, counts, day);
  expect(priced?.rate).toBe("openai-2026-12-31");
  // 600 uncached at $2, 300 read at $0.10, 100 written at $2.50, 200 out at $10.
  expect(priced?.cost).toBeCloseTo(0.00348, 10);
  expect(estimate("codex", sol, counts, day - 1)).toBeUndefined();
  expect(estimate("codex", "gpt-6.2", counts, day)).toBeUndefined();
  expect(estimate("codex", sol, { ...counts, cacheWrite: undefined }, day)).toBeUndefined();
  expect(estimate("codex", sol, { ...counts, input: 300 }, day)).toBeUndefined();
  expect(estimate("codex", sol, { ...counts, input: 272_001 }, day)).toBeUndefined();
  const keys = rates.map(r => [r.version, r.provider, r.model].join());
  expect(new Set(keys).size).toBe(keys.length);
  for (const rate of rates) expect(rate.source).toMatch(/^https:/);
});

test("the local server records every evaluation without its content", async ({ page, request }, info) => {
  const home = info.outputPath("home");
  const bin = join(home, ".local", "bin");
  await mkdir(bin, { recursive: true });
  const port = String(14920 + info.workerIndex);
  const origin = "http://127.0.0.1:" + port;
  const claude = JSON.stringify({
    type: "result", subtype: "success", is_error: false,
    structured_output: { finding: "Private finding" },
    usage: { input_tokens: 16, output_tokens: 3, cache_read_input_tokens: 40, cache_creation_input_tokens: 5 },
    total_cost_usd: 0.04, modelUsage: { [sonnet]: {} },
  });
  await writeFile(join(bin, "claude"), `#!/bin/sh
input=$(cat)
case "$input" in
  *"hold this"*) exec sleep 60 ;;
  *"hold across clear"*)
    touch "$HOME/held"
    until test -f "$HOME/release"; do sleep 0.05; done
    ;;
esac
cat <<'RESULT'
${claude}
RESULT
`, { mode: 0o700 });
  await writeFile(join(bin, "codex"), "#!/bin/sh\ncat >/dev/null\nexit 1\n", { mode: 0o700 });
  const start = () => startUsageServer(home, port);
  const headers = { origin, "sec-fetch-site": "same-origin" };
  const post = (path: string, data: unknown, options = {}) =>
    request.post(origin + path, { headers: { ...headers, "Content-Type": "application/json" }, data: JSON.stringify(data), ...options });
  const criterion = (answer: string) => ({
    kind: "criterion", question: "Tell me about a disagreement.", answer, expectation: "Name your action.",
  });
  const began = Date.now();
  let stop = await start();
  let first;
  let afterClear;
  try {
    expect((await request.post(origin + "/local-usage", {
      headers: { "Content-Type": "application/json", origin: "http://example.com" }, data: "null",
    })).status()).toBe(403);
    expect(await (await post("/local-usage", null)).json()).toEqual({ since: expect.any(Number), requests: [] });
    // Connection tests are not an evaluation feature.
    await post("/local-assessment", { provider: "claude", engine: sonnet });
    const send = (provider: string, engine: string, answer: string, options = {}) =>
      post("/local-assessment", { provider, engine, coach: criterion(answer) }, options);
    expect((await send("claude", sonnet, "Private answer")).status()).toBe(502);
    expect((await send("codex", sol, "Private answer")).status()).toBe(502);
    await expect(send("claude", sonnet, "Please hold this", { timeout: 3000 })).rejects.toThrow();
    await expect.poll(async () => (await (await post("/local-usage", null)).json()).requests.length).toBe(3);
    first = await (await post("/local-usage", null)).json();
  } finally {
    await stop();
  }
  const base = { time: expect.any(Number), feature: "behavioral" };
  expect(first.requests).toEqual([
    { ...base, provider: "claude", model: sonnet, cost: 0.04, rate: "reported",
      usage: { input: 16, output: 3, cacheRead: 40, cacheWrite: 5 } },
    { ...base, provider: "codex", model: sol, usage: {} },
    { ...base, provider: "claude", model: sonnet, usage: {} },
  ]);
  for (const { time } of first.requests) expect(time).toBeGreaterThanOrEqual(began);
  const file = await readFile(join(home, ".offerbound", port, "usage.sqlite"), "latin1");
  expect(file).not.toMatch(/Private|disagreement|Name your action|hold this/);
  stop = await start();
  try {
    expect(await (await post("/local-usage", null)).json()).toEqual(first);
    expect((await request.delete(origin + "/local-usage", {
      headers: { "Content-Type": "application/json", origin: "http://example.com" },
    })).status()).toBe(403);
    await page.goto(origin + "/agents");
    const usage = page.getByRole("region", { name: "AI usage" });
    await expect(usage.getByText("2 of 3 AI calls have unknown costs.")).toBeVisible();
    await expect(usage.getByRole("button", { name: /^Behavioral answer evaluation, Spend \$0.04/ })).toBeVisible();
    const late = post("/local-assessment", {
      provider: "claude", engine: sonnet, coach: criterion("Please hold across clear"),
    });
    await expect.poll(() => readFile(join(home, "held"), "utf8").catch(() => undefined)).toBe("");
    await page.getByRole("button", { name: "Clear usage history" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Clear usage history" }).click();
    await expect(usage.getByText("No usage history")).toBeVisible();
    await writeFile(join(home, "release"), "");
    expect((await late).status()).toBe(502);
    expect(await (await post("/local-usage", null)).json()).toEqual({ since: first.since, requests: [] });
    expect((await post("/local-assessment", {
      provider: "claude", engine: sonnet, coach: criterion("Started after clear"),
    })).status()).toBe(502);
    afterClear = await (await post("/local-usage", null)).json();
    expect(afterClear.requests).toHaveLength(1);
  } finally {
    await stop();
  }
  stop = await start();
  try {
    expect(await (await post("/local-usage", null)).json()).toEqual(afterClear);
  } finally {
    await stop();
  }
});

test("Settings attributes Floating Bot requests by send context across a restored conversation", async ({ page, request }, info) => {
  const home = info.outputPath("home");
  const port = String(15920 + info.workerIndex);
  const origin = "http://127.0.0.1:" + port;
  const directory = join(home, ".offerbound", port);
  const bin = join(home, ".local", "bin");
  await mkdir(directory, { recursive: true });
  await mkdir(bin, { recursive: true });
  const file = join(directory, "usage.sqlite");
  const legacy = new DatabaseSync(file);
  legacy.exec(`
    CREATE TABLE requests (
      id INTEGER PRIMARY KEY, time INTEGER NOT NULL, feature TEXT NOT NULL,
      provider TEXT NOT NULL, model TEXT NOT NULL,
      input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER,
      cost REAL, rate TEXT
    );
    INSERT INTO requests (time, feature, provider, model, input, output)
    VALUES (${Date.now()}, 'resume', 'codex', '${sol}', 2, 3);
  `);
  legacy.close();

  const reply = (text: string, input: number) => JSON.stringify({
    type: "result", subtype: "success", is_error: false,
    structured_output: { text, rewrite: false, citations: [] },
    usage: { input_tokens: input, output_tokens: 3, cache_read_input_tokens: 40, cache_creation_input_tokens: 5 },
    total_cost_usd: 0.04, modelUsage: { [sonnet]: {} },
  });
  await writeFile(join(bin, "claude"), `#!/bin/sh
input=$(cat)
case "$input" in
  *"Private second message"*"Private first message"*) printf '%s\\n' '${reply("Private second reply", 36)}' ;;
  *"Private second message"*) exit 1 ;;
  *) printf '%s\\n' '${reply("Private first reply", 16)}' ;;
esac
`, { mode: 0o700 });
  const companies = [
    { name: "Private Cedar Labs", type: "Behavioral" },
    { name: "Private Juniper Labs", type: "System design" },
  ].map(({ name, type }) => ({
    id: crypto.randomUUID(), name,
    questions: [{ id: crypto.randomUUID(), type, roles: [], detail: "", text: "Private " + type + " prompt" }],
  }));
  await page.addInitScript(({ companies, engine }) => {
    if (localStorage.getItem("offerbound.plan.v2")) return;
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({
      companies, selected: companies[0].id, attempts: [], connections: ["claude"], defaultProfile: "claude",
      profiles: [{ id: "claude", provider: "claude", engine, name: "Claude" }],
      tests: [{ id: crypto.randomUUID(), date: new Date().toISOString(), provider: "claude", engine,
        outcome: "Completed", usage: {} }],
    }));
  }, { companies, engine: sonnet });
  const stop = await startUsageServer(home, port);
  try {
    const panel = page.getByRole("dialog", { name: "Floating Bot" });
    for (const [index, company] of companies.entries()) {
      const turn = index ? "second" : "first";
      await page.goto(origin + "/targets?company=" + company.id + "&view=Questions&answer=" + company.questions[0].id);
      await page.getByRole("button", { name: "Floating Bot", exact: true }).click();
      if (index) await expect(panel.getByText("Private first reply")).toBeVisible();
      await panel.getByRole("textbox", { name: "Message" }).fill("Private " + turn + " message");
      await panel.getByRole("button", { name: "Send", exact: true }).click();
      await expect(panel.getByText("Private " + turn + " reply", { exact: true })).toBeVisible();
    }
    await page.reload();
    await page.getByRole("button", { name: "Floating Bot", exact: true }).click();
    await expect(panel.getByText("Private second reply")).toBeVisible();
    await page.goto(origin + "/agents");
    const usage = page.getByRole("region", { name: "AI usage" });
    const floating = usage.getByRole("region", { name: "Floating Bot usage" });
    await expect(usage.locator(".usage-summary").first().getByRole("definition")).toHaveText(["$0.08", "153", "3"]);
    await expect(floating.getByRole("definition")).toHaveText(["2", "142", "80", "6"]);
    const company = floating.getByRole("table", { name: "By company" });
    const question = floating.getByRole("table", { name: "By interview question type" });
    await expect(company.getByRole("row", { name: /Private Cedar Labs/ }).getByRole("cell")).toHaveText(["1", "61", "40", "3"]);
    await expect(question.getByRole("row", { name: /System design/ }).getByRole("cell")).toHaveText(["1", "81", "40", "3"]);
    const range = usage.getByRole("combobox", { name: "Date range" });
    await range.selectOption("Last month");
    await expect(company).toHaveCount(0);
    await expect(question).toHaveCount(0);
    await range.selectOption("This month");
    await floating.screenshot({ path: info.outputPath("floating-usage.png") });
    await company.getByRole("link", { name: companies[1].name }).click();
    await expect(page).toHaveURL(origin + "/targets?company=" + companies[1].id);
    const resume = await request.post(origin + "/local-chat", {
      headers: { origin, "sec-fetch-site": "same-origin" },
      data: {
        provider: "claude", engine: sonnet,
        chat: { context: { page: "Resume Studio", resume: true }, message: "Check this",
          excerpt: "Private résumé text", previous: [] },
      },
    });
    expect(resume.ok()).toBe(true);
    expect(await readFile(file, "latin1")).not.toContain("Private");
  } finally {
    await stop();
  }
});

test("Floating Bot usage shows Codex cached input as a subset", async ({ page }) => {
  const usage = await open(page, [
    row("2026-12-31", "floating", "codex", sol, { input: 100, output: 10, cacheRead: 60 }),
    row("2026-12-31", "floating", "codex", sol, { input: 20, output: 5 }),
  ]);
  await expect(usage.locator(".usage-summary").first().getByRole("definition")).toHaveText(["Unknown", "135", "2"]);
  const floating = usage.getByRole("region", { name: "Floating Bot usage" });
  await expect(floating.getByRole("definition")).toHaveText(["2", "120", "60", "15"]);
  await expect(floating.getByRole("row", { name: /No company/ }).getByRole("cell")).toHaveText(["2", "120", "60", "15"]);
});

test("mixed summaries include Claude cache counts and require complete evaluation input", () => {
  const day = "2026-12-31";
  const counts = { input: 16, cacheRead: 40, cacheWrite: 5 };
  const chat = row(day, "floating", "claude", sonnet, counts);
  const evaluation = row(day, "resume", "claude", sonnet, counts);
  const missing = row(day, "resume", "claude", sonnet, {});
  for (const grouping of ["agent", "model"] as const) {
    const complete = report([evaluation, chat], day, day, grouping);
    expect(complete.input).toBe(122);
    expect(complete.days[0].input).toBe(122);
    expect(complete.groups[0].input).toBe(122);
    const partial = report([chat, missing], day, day, grouping);
    expect(partial.input).toBeUndefined();
    expect(partial.days[0].input).toBeUndefined();
    expect(partial.groups[0].input).toBeUndefined();
    expect(partial.floating.input).toBe(61);
  }
  const workflows = report([evaluation, missing, chat], day, day, "feature");
  expect(workflows.groups.find(group => group.name === "Resume evaluation")?.input).toBe(16);
});

test("missing chat output leaves known input intact and missing cache coverage affects only its day", () => {
  const entries = [
    row("2026-12-30", "floating", "claude", sonnet, { input: 16, cacheRead: 40, cacheWrite: 5 }),
    row("2026-12-31", "resume", "claude", sonnet, { input: 20, cacheRead: 0, cacheWrite: 0 }),
    row("2026-12-31", "floating", "claude", sonnet, { input: 16, output: 3, cacheWrite: 5 }),
  ];
  const data = report(entries, "2026-12-30", "2026-12-31", "agent");
  expect(data.input).toBeUndefined();
  expect(data.days.map(day => day.input)).toEqual([61, undefined]);
  expect(data.groups[0].input).toBeUndefined();
  expect(report(entries, "2026-12-30", "2026-12-30", "feature").floating.input).toBe(61);
});

test("Floating Bot usage keeps partial Claude cache counts visible with unknown input", async ({ page }) => {
  const companyId = crypto.randomUUID();
  const usage = await open(page, [
    { ...row("2026-12-31", "floating", "claude", sonnet, { input: 16, output: 3, cacheRead: 40 }),
      companyId, questionType: "Behavioral" },
    { ...row("2026-12-31", "floating", "claude", sonnet, { input: 20, output: 5, cacheRead: 0, cacheWrite: 0 }),
      companyId, questionType: "Behavioral" },
  ], { companies: [{ id: companyId, name: "Cedar Labs" }], selected: companyId, attempts: [] });
  const floating = usage.getByRole("region", { name: "Floating Bot usage" });
  await expect(floating.getByRole("definition")).toHaveText(["2", "Unknown", "40", "8"]);
  for (const name of ["Cedar Labs", "Behavioral"])
    await expect(floating.getByRole("row", { name: new RegExp(name) }).getByRole("cell"))
      .toHaveText(["2", "Unknown", "40", "8"]);
  for (const grouping of ["Workflow", "Agent", "Model"]) {
    await usage.getByLabel("Group usage by").selectOption(grouping);
    await usage.locator(".usage-rank-button").click();
    await expect(usage.locator(".usage-rank-detail:visible").getByRole("definition"))
      .toHaveText(["Unknown", "8", "2", "2"]);
  }
});

test("Settings ranks known workflow spend and opens the selected day", async ({ page }, info) => {
  const usage = await open(page, partial);
  const range = usage.getByLabel("Date range");
  await expect(range).toHaveValue("month");
  await expectControlEdge(range);
  await expectControlEdge(usage.getByLabel("Group usage by"));
  await expect(usage.locator(".usage-summary")).toContainText("$0.22");
  await expect(usage.locator(".usage-summary")).toContainText("10K");
  await expect(usage.getByText("2 of 4 AI calls have unknown costs.")).toBeVisible();
  const groups = usage.locator(".usage-rank-button");
  await expect(groups).toHaveText(["Resume evaluation$0.2196.3%——", "Behavioral answer evaluation$0.013.7%——",
    "System design evaluationUnknown———"]);
  await groups.first().click();
  await expect(usage.locator(".usage-rank-detail:visible")).toContainText("Input tokens1K");
  await expect(usage.getByText("Peak: Dec 20, 2026 · $0.21")).toBeVisible();

  const peak = usage.getByRole("button", { name: "Dec 20, 2026 · $0.21" });
  await peak.focus();
  await expect(usage.getByRole("tooltip")).toHaveText("Dec 20, 2026 · $0.21");
  await page.keyboard.press("ArrowRight");
  await expect(usage.getByRole("tooltip")).toHaveText("Dec 21, 2026 · $0.00");
  await page.keyboard.press("Enter");
  await expect(usage.getByRole("row", { name: /Dec 21, 2026/ })).toBeFocused();
  await expect(range).toHaveValue("month");
  await expect(usage.getByRole("row")).toHaveCount(32);
  await page.keyboard.press("Escape");
  await expect(usage.getByRole("button", { name: "Dec 21, 2026 · $0.00" })).toBeFocused();
  await usage.screenshot({ path: info.outputPath("daily.png") });

  await usage.getByLabel("Group usage by").selectOption("Model");
  await expect(groups.first()).toContainText(sonnet);
  await usage.getByLabel("Group usage by").selectOption("Agent");
  await expect(groups.first()).toContainText("Claude Code");
  await range.selectOption("Last 7 days");
  await expect(usage.locator(".usage-summary")).toContainText("$0.01");
  await range.selectOption("Custom dates");
  await usage.getByLabel("From").fill("2026-12-30");
  await usage.getByLabel("Through").fill("2026-12-29");
  await usage.getByRole("button", { name: "Apply" }).click();
  expect(await usage.getByLabel("Through").evaluate((e: HTMLInputElement) => e.validationMessage))
    .toBe("Choose an end date on or after the start date.");
  await usage.getByLabel("Through").fill("2026-12-30");
  await usage.getByRole("button", { name: "Apply" }).click();
  await expect(usage.locator(".usage-summary")).toContainText("Unknown");
  await range.selectOption("Last month");
  await expect(usage.getByText("No usage in this date range")).toBeVisible();
});

test("mobile chart keeps the focused tooltip when the pointer crosses another day", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "Requires a touch viewport");
  const usage = await open(page, partial);
  const peak = usage.getByRole("button", { name: "Dec 20, 2026 · $0.21" });
  const other = usage.getByRole("button", { name: "Dec 16, 2026 · $0.00" });
  const tooltip = usage.getByRole("tooltip");

  await other.dispatchEvent("pointerover", { pointerType: "touch", bubbles: true });
  await expect(tooltip).toBeHidden();
  await peak.focus();
  await expect(tooltip).toHaveText("Dec 20, 2026 · $0.21");
  // Scrolling the focused day into view can move a different bar under a stationary mouse.
  await other.dispatchEvent("pointerover", { pointerType: "mouse", bubbles: true });
  await expect(peak).toBeFocused();
  await expect(tooltip).toHaveText("Dec 20, 2026 · $0.21");

  await other.tap();
  await expect(other).toHaveAttribute("aria-pressed", "true");
  await expect(usage.getByRole("row", { name: /Dec 16, 2026/ })).toBeFocused();
  await expect(tooltip).toBeHidden();
  await expect(usage.getByLabel("Date range")).toHaveValue("month");
});

test("dense workflow ranks fit Settings in Light and Dark", async ({ page }, info) => {
  const dense = Array.from({ length: 36 }, (_, index) => row(
    `2026-12-${String(1 + index % 31).padStart(2, "0")}`,
    ["resume", "behavioral", "design", "Résumé structure recognition", "Job-tailored résumés",
      "Generative UI", "Bot questions", ""][index % 8],
    "codex", sol, { input: 850_000, output: 68_100 }, index % 4 === 0 ? undefined : index * 638.25,
  ));
  const usage = await open(page, dense);
  const viewport = page.viewportSize()!;
  for (const width of info.project.name === "desktop" ? [viewport.width, 768] : [viewport.width]) {
    await page.setViewportSize({ ...viewport, width });
    for (const theme of ["light", "dark"]) {
      await page.getByLabel("Appearance").selectOption(theme);
      await expect(usage.locator(".usage-rank-button")).toHaveCount(8);
      await expect(usage.getByRole("button", { name: /^Uncategorized,/ })).toBeVisible();
      await expect(usage.getByText("9 of 36 AI calls have unknown costs.")).toBeVisible();
      await usage.locator(".usage-rank-button").first().click();
      await usage.locator(".usage-bars button").last().click();
      const table = usage.getByRole("region", { name: "Daily values" });
      expect(await table.evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: info.outputPath(`dense-${theme}-${width}.png`), fullPage: true });
      await usage.locator(".usage-rank-button").first().click();
    }
  }
});

test("clear usage requires confirmation and survives reload", async ({ page }) => {
  await page.goto("/applications");
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "AI usage" })).toBeVisible();
  const usage = await open(page, partial);
  const clear = page.getByRole("region", { name: "Usage history" }).getByRole("button", { name: "Clear usage history" });
  await clear.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(clear).toBeFocused();
  await expect(usage.getByText("2 of 4 AI calls have unknown costs.")).toBeVisible();
  await page.reload();
  await expect(usage.getByText("2 of 4 AI calls have unknown costs.")).toBeVisible();
  await clear.click();
  await dialog.getByRole("button", { name: "Clear usage history" }).click();
  await expect(usage.getByText("No usage history")).toBeVisible();
  await expect(page.getByText("Usage history cleared.")).toBeVisible();
  await page.reload();
  await expect(usage.getByText("No usage history")).toBeVisible();
  await expect(clear).toBeDisabled();
});

test("an empty log explains itself and creates no resume library", async ({ page }) => {
  const usage = await open(page, []);
  await expect(usage).toContainText("No usage history");
  await expect(usage.getByText("Daily spend")).toHaveCount(0);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
});

test("saved receipts cover activity before the log and stand in when it is unavailable", async ({ page }) => {
  const saved = (day: string, extra = {}) => ({
    id: crypto.randomUUID(), date: new Date(at(day)).toISOString(), provider: "claude", engine: sonnet,
    outcome: "Completed", usage: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, cost: 0.02 }, ...extra,
  });
  const receipts = [saved("2026-12-10"), saved("2026-12-20"), saved("2026-12-10", { rewrite: "Impact" })];
  const plan = {
    companies: [], selected: null, attempts: [], connections: [], tests: [saved("2026-12-10")],
    sessions: [{
      id: crypto.randomUUID(), label: "Practice", answer: "I led the fix.", revision: 1, evaluations: [], changes: [],
      question: { id: crypto.randomUUID(), type: "Behavioral", text: "Tell me about a fix.", detail: "", roles: [] },
      receipts,
    }],
  };
  const usage = await open(page, partial.slice(-1), plan);
  await usage.getByLabel("Date range").selectOption("Last 30 days");
  // The log began on December 18, so the later receipt is already covered.
  await expect(usage).toContainText("2.2K");
  await page.evaluate(async raw => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("offerbound-resumes", 2);
      open.onupgradeneeded = () => {
        open.result.createObjectStore("drafts").put({
          receipts: ["Resume evaluation · v8", "Baseline review", "Resume scan", "Resume rewrite · Peer review"]
            .map(task => ({ ...JSON.parse(raw), id: crypto.randomUUID(), task })),
        }, "one");
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = reject;
    });
    db.close();
  }, JSON.stringify(saved("2026-12-11")));
  await page.unroute("**/local-usage");
  await page.route("**/local-usage", route => route.fulfill({ status: 503 }));
  await page.reload();
  await usage.getByLabel("Date range").selectOption("Last 30 days");
  await expect(usage).toContainText("600");
  await expect(usage).toContainText("Showing saved receipts only.");
  expect((await page.evaluate(() => indexedDB.databases()))[0].version).toBe(2);
});
