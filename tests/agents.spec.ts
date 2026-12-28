import { test, expect } from "@playwright/test";

const liveOrigin = `http://127.0.0.1:${Number(process.env.OFFERBOUND_TEST_PORT ?? 3921)}`;
const live = process.env.OFFERBOUND_LIVE === "1";
test("review, cancel, retry, reassess and disconnect", async ({
  page,
}, info) => {
  test.setTimeout(live ? 480000 : 30000);
  const origin = live ? liveOrigin : "";
  const text = (name: string) => page.getByText(name, { exact: true });
  const requests: unknown[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/local-assessment"))
      requests.push(req.postDataJSON());
  });
  let release!: () => void;
  if (!live) {
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/local-assessment", async (route) => {
      if (requests.length === 3) await pending;
      await route.fulfill({
        json: {
          feedback: {
            finding: "Synthetic evidence.",
            exercise: "Name a signal.",
          },
          usage: { input: 0 },
        },
      });
    });
  }
  await page.goto(origin + "/");
  await text("Connect a personal agent").press("Enter");
  for (const name of ["Codex", "Claude Code"]) {
    await text("Connect " + name).click();
    await expect(text(name + " test passed.")).toBeVisible({ timeout: 100000 });
  }
  expect(requests).toEqual([
    { provider: "codex", engine: "gpt-6.2-sol" },
    { provider: "claude", engine: "claude-sonnet-5-6" },
  ]);
  await page.goto(origin + "/");
  await expect(text("Start practice")).toBeVisible();
  await expect(text("Connect a personal agent")).toHaveCount(0);
  await expect(text("Settings")).toBeVisible();
  await page.goto(origin + "/practice?question=incident");
  const answer = "Pause the rollout.";
  await page.getByLabel("Your response").fill(answer);
  await text("Save attempt").click();
  await page.locator("summary").filter({ hasText: "A stalled rollout" }).click();
  await text("Assess this attempt").click();
  const connection = page.getByRole("combobox", { name: "Connection" });
  const engine = page.getByRole("combobox", { name: "Engine" });
  await connection.selectOption("claude");
  await engine.selectOption("claude-sonnet-5-6");
  const review = text("Select answer and review sharing");
  const send = text("Approve and send");
  await review.press("Enter");
  await engine.selectOption("claude-haiku-5-5");
  await expect(send).toHaveCount(0);
  await review.click();
  await text("Cancel sharing").click();
  expect(requests).toHaveLength(2);
  await review.click();
  await send.click();
  await expect(connection).toBeDisabled();
  await page.getByText(/Cancel assessment/).click();
  if (!live) release();
  await expect(text("Assessment · Canceled")).toBeVisible();
  await text("Return to Today").click();
  await page.locator("summary").filter({ hasText: "A stalled rollout" }).click();
  await text("Review assessment requests (1)").click();
  await expect(text("Assessment · Canceled")).toBeVisible();
  const draft = page.getByLabel("Answer for assessment");
  await expect(draft).toHaveValue(answer);
  for (const [id, model, sharedAnswer] of [
    ["codex", "gpt-6.2-sol", answer],
    ["claude", "claude-haiku-5-5", "Check pending orders before rollback."],
  ]) {
    await connection.selectOption(id);
    await engine.selectOption(model);
    if (id === "claude") await draft.fill(sharedAnswer);
    const evidence = {
      question:
        "A routing change doubles checkout latency in one region. Rollback could strand orders in flight. How would you lead the first ten minutes, and what would make you roll back?",
      answer: sharedAnswer,
      rubric: "Explain how you would check in-flight order safety before rollback.",
    };
    await review.click();
    await expect(page.locator(".share h2")).toHaveText(
      "Share with " + (id === "claude" ? "Claude Code" : "Codex") + " · " + model,
    );
    for (const [key, value] of Object.entries(evidence)) {
      const field = page
        .locator(".share > div")
        .filter({ has: text(key) })
        .locator(".response");
      await expect(field).toBeVisible();
      expect(await field.textContent()).toBe(value);
    }
    await page.screenshot({
      path: info.outputPath("review.png"),
      fullPage: true,
    });
    await send.click();
    await expect(text("Assessment · Completed")).toHaveCount(
      id === "claude" ? 2 : 1,
      { timeout: 100000 },
    );
    await expect(page.locator("article").first()).toContainText(model);
    await expect(send).toHaveCount(0);
    expect(requests.at(-1)).toEqual({
      provider: id,
      engine: model,
      evidence,
    });
  }
  if (!live)
    await expect(page.locator("article").first()).toContainText(
      "Input 0 · Output Unreported",
    );
  await page.route("**/local-assessment", (route) =>
    route.fulfill({ status: 502, json: { usage: { input: 13, cost: 0.01 } } }),
  );
  await review.click();
  await send.click();
  await expect(text("Assessment · Failed")).toBeVisible();
  await text("Manage connections").click();
  await text("Remove Claude Code").click();
  await expect(draft).toHaveValue("Check pending orders before rollback.");
  await page.reload();
  await expect(text("Assessment · Completed")).toHaveCount(2);
  await expect(page.locator("article").first()).toContainText("Input 13 · Output Unreported");
  await expect(page.locator("article").first()).toContainText("Cost $0.01");
  await expect(connection.locator("option")).toHaveCount(2);
  await expect(draft).toHaveValue(answer);
  await page.locator("article").nth(2).locator("summary").click();
  await expect(
    page.locator("article").nth(2).getByText("Prompt, competency and rubric v1"),
  ).toBeVisible();
  await expect(page.locator("article").nth(2).locator(".response")).toHaveText(
    answer,
  );
  await page.addStyleTag({ content: "html{font-size:200%}" });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("the local boundary rejects other origins and unexpected request fields", async ({
  request, baseURL,
}) => {
  const host = live ? liveOrigin : baseURL!;
  const endpoint = host + "/local-assessment";
  const headers = { origin: host, "sec-fetch-site": "same-origin" };
  const data = { provider: "codex", engine: "gpt-6.2-sol" };
  const foreign = await request.post(endpoint, {
    headers: { ...headers, origin: "https://example.invalid" },
    data,
  });
  expect(foreign.status()).toBe(live ? 403 : 404);
  for (const invalid of [
    { ...data, engine: "--help" },
    { ...data, provider: "claude" },
    { ...data, endpoint: "https://example.invalid" },
    {
      ...data,
      evidence: { question: "Q", answer: "A", rubric: "R", notes: "Private" },
    },
    {
      ...data,
      evidence: { question: "Q", answer: "a".repeat(8001), rubric: "R" },
    },
  ]) {
    expect(
      (await request.post(endpoint, { headers, data: invalid })).status(),
    ).toBe(live ? 400 : 404);
  }
});

test("inline model tests exclude assessments and reconnect clears the destination", async ({
  page,
}) => {
  test.skip(live, "Simulated engine availability and response timing");
  const text = (name: string) => page.getByText(name, { exact: true });
  const model = "gpt-6.2-astra";
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let retest = false;
  await page.route("**/local-assessment", async (route) => {
    const input = route.request().postDataJSON();
    if (input.provider === "claude") {
      expect(input).toEqual({ provider: "claude", engine: "claude-sonnet-5-6" });
    } else {
      if (!input.evidence) {
        expect(input).toEqual({ provider: "codex", engine: model });
        if (retest) await pending;
      }
      if (input.engine !== model || retest) return route.fulfill({ status: 502 });
    }
    return route.fulfill({
      json: {
        feedback: { finding: "Sample", exercise: "Explain." },
        usage: {},
      },
    });
  });
  await page.goto("/practice?question=incident");
  await page.getByLabel("Your response").fill("Pause.");
  await text("Save attempt").click();
  await page.locator("summary").filter({ hasText: "A stalled rollout" }).click();
  await text("Assess this attempt").click();
  await page.getByLabel("Codex test model").selectOption(model);
  await text("Connect Codex").click();
  const connection = page.getByRole("combobox", {
    name: "Connection",
    exact: true,
  });
  const engine = page.getByRole("combobox", { name: "Engine", exact: true });
  await connection.selectOption("codex");
  await engine.selectOption(model);
  await text("Manage connections").click();
  const draft = page.getByLabel("Answer for assessment");
  await draft.fill("Check pending orders.");
  const review = text("Select answer and review sharing");
  const approve = text("Approve and send");
  await review.click();
  await expect(approve).toBeVisible();
  retest = true;
  await text("Test Codex").click();
  await expect(connection).toBeDisabled();
  await expect(text("Select answer and review sharing")).toHaveCount(0);
  await expect(text("Remove Codex")).toBeDisabled();
  release();
  await expect(text("Last test · " + model + " · Failed")).toBeVisible();
  retest = false;
  await expect(approve).toHaveCount(0);
  for (const action of ["Connect Claude Code", "Remove Claude Code"]) {
    await review.click();
    await expect(approve).toBeVisible();
    await text(action).click();
    await expect(review).toBeEnabled();
    await expect(approve).toHaveCount(0);
    await expect(connection).toHaveValue("codex");
    await expect(engine).toHaveValue(model);
    await expect(draft).toHaveValue("Check pending orders.");
  }
  await review.click();
  await approve.click();
  await expect(text("Assessment · Completed")).toBeVisible();
  await text("Remove Codex").click();
  await text("Connect Codex").click();
  await expect(connection).toHaveValue("");
  await expect(engine).toHaveValue("");
  await expect(text("Assessment · Completed")).toBeVisible();
});

test("storage retries keep receipts, feedback and concurrent disconnections without resending", async ({
  page,
  context,
}) => {
  test.skip(live, "Simulated storage and provider failures");
  const text = (name: string) => page.getByText(name, { exact: true });
  let requests = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/local-assessment", async (route) => {
    requests++;
    if (requests === 3) {
      await pending;
      return route.fulfill({ status: 502, json: { usage: { output: 7 } } });
    }
    return route.fulfill({
      json: {
        feedback: { finding: "Check queued orders.", exercise: "Name a signal." },
        usage: { input: 17 },
      },
    });
  });
  await page.goto("/practice?question=incident");
  await page.getByLabel("Your response").fill("Pause.");
  await text("Save attempt").click();
  await page.locator("summary").filter({ hasText: "A stalled rollout" }).click();
  await text("Assess this attempt").click();
  const blockStorage = () =>
    page.evaluateHandle(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = () => {
        throw Error("Storage full");
      };
      return () => {
        Storage.prototype.setItem = original;
      };
    });
  const retry = text("Retry saving");
  const restoreTest = await blockStorage();
  await text("Connect Codex").click();
  await expect(retry).toBeVisible();
  await expect(page.getByText(/Input 17/)).toBeVisible();
  const other = await context.newPage();
  await other.route("**/local-assessment", (route) =>
    route.fulfill({
      json: {
        feedback: { finding: "Newer finding.", exercise: "Explain." },
        usage: { input: 23 },
      },
    }),
  );
  await other.goto("/agents");
  await other.getByLabel("Codex test model").selectOption("gpt-6.2-astra");
  await other.getByText("Connect Codex", { exact: true }).click();
  const latest = "Last test · gpt-6.2-astra · Completed";
  await expect(other.getByText(latest)).toBeVisible();
  await restoreTest.evaluate((restore) => restore());
  await retry.click();
  await page.getByRole("combobox", { name: "Connection" }).selectOption("codex");
  await page.getByRole("combobox", { name: "Engine" }).selectOption("gpt-6.2-sol");
  await page.getByLabel("Answer for assessment").fill("Check the queue.");
  await text("Select answer and review sharing").click();
  const restoreAssessment = await blockStorage();
  await text("Approve and send").click();
  await expect(text("Check queued orders.")).toBeVisible();
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(retry).toBeVisible();
  await other.goto(page.url());
  await other.getByRole("combobox", { name: "Connection" }).selectOption("codex");
  await other.getByRole("combobox", { name: "Engine" }).selectOption("gpt-6.2-astra");
  await other.getByText("Select answer and review sharing").click();
  await other.getByText("Approve and send").click();
  await expect(text("Newer finding.")).toBeVisible();
  await restoreAssessment.evaluate((restore) => restore());
  await retry.click();
  await expect(page.locator("article")).toContainText(["Input 23", "Input 17"]);
  await text("Manage connections").click();
  await expect(text(latest)).toBeVisible();
  await text("Test Codex").click();
  await expect.poll(() => requests).toBe(3);
  await other.goto("/agents");
  await other.getByText("Remove Codex", { exact: true }).click();
  await expect(text("Connect Codex")).toBeVisible();
  release();
  await expect(retry).toBeVisible();
  await retry.click();
  await page.reload();
  await expect(text("Connect Codex")).toBeVisible();
  await text("Connection test receipts").click();
  await expect(page.getByText(/Output 7 tokens/)).toBeVisible();
  await expect(text("Check queued orders.")).toBeVisible();
  await expect(page.locator("article")).toHaveCount(2);
  await expect(page.locator("article").first()).toContainText("Newer finding.");
  await expect(page.locator("details .receipt")).toContainText([
    "Output 7 tokens",
    "Input 23",
    "Input 17",
  ]);
  expect(requests).toBe(3);
});

test("disconnecting in another tab invalidates sharing without losing the draft", async ({
  page,
  context,
}) => {
  test.skip(live, "Simulated connections in two tabs");
  await context.route("**/local-assessment", (route) =>
    route.fulfill({
      json: {
        feedback: { finding: "Sample", exercise: "Explain." },
        usage: {},
      },
    }),
  );
  const other = await context.newPage();
  const button = (name: string) =>
    other.getByRole("button", { name, exact: true });
  await other.goto("/agents");
  await button("Connect Claude Code").click();
  await button("Connect Codex").click();
  await expect(button("Remove Codex")).toBeVisible();
  await page.addInitScript(() => {
    const queued: StorageEvent[] = [];
    function delayUntilReconnected(event: StorageEvent) {
      if (event.key !== "offerbound.plan.v2") return;
      event.stopImmediatePropagation();
      queued.push(new StorageEvent("storage", event));
      if (queued.length === 2) {
        window.removeEventListener("storage", delayUntilReconnected, true);
        for (const change of queued) window.dispatchEvent(change);
      }
    }
    window.addEventListener("storage", delayUntilReconnected, true);
  });
  await page.goto("/practice?question=incident");
  await page.getByLabel("Your response").fill("Pause.");
  await page.getByText("Save attempt").click();
  await page.locator("summary").filter({ hasText: "A stalled rollout" }).click();
  await page.getByText("Assess this attempt").click();
  const draft = page.getByLabel("Answer for assessment");
  const connection = page.getByRole("combobox", { name: "Connection" });
  const engine = page.getByRole("combobox", { name: "Engine" });
  const approve = page.getByText("Approve and send");
  await draft.fill("Check queued orders.");
  await connection.selectOption("codex");
  await engine.selectOption("gpt-6.2-sol");
  await page.getByText("Select answer and review sharing").click();
  await expect(approve).toBeVisible();
  await button("Remove Codex").click();
  await button("Connect Codex").click();
  await expect(page.locator("details .receipt")).toHaveCount(3);
  await expect(connection).toHaveValue("");
  await expect(engine).toHaveValue("");
  await expect(approve).toHaveCount(0);
  await expect(draft).toHaveValue("Check queued orders.");
  for (const [name, id, model] of [
    ["Codex", "codex", "gpt-6.2-sol"],
    ["Claude Code", "claude", "claude-sonnet-5-6"],
  ]) {
    await connection.selectOption(id);
    await engine.selectOption(model);
    await page.getByText("Select answer and review sharing").click();
    await expect(approve).toBeVisible();
    await button("Remove " + name).click();
    await expect(approve).toHaveCount(0);
    await button("Connect " + name).click();
    await expect(connection.locator(`option[value="${id}"]`)).toHaveCount(1);
    await expect(connection).toHaveValue("");
    await expect(engine).toHaveValue("");
    await expect(approve).toHaveCount(0);
    await expect(draft).toHaveValue("Check queued orders.");
    if (id === "codex") {
      await button("Remove Codex").click();
      await expect(connection.locator('option[value="codex"]')).toHaveCount(0);
    }
  }
});

test("Settings opens separately from editors and preserves unsaved work", async ({
  page,
  context,
}) => {
  test.skip(live, "Local editor navigation");
  async function visitAgents(label: string, draft: string, name = "Settings") {
    const field = page.getByLabel(label);
    await field.fill(draft);
    const link = page.getByRole("link", { name: name + " (opens in a new tab)" });
    if (name === "Settings") await expect(link.locator("svg")).toBeVisible();
    const opened = context.waitForEvent("page");
    await link.click();
    const agents = await opened;
    await expect(agents.getByRole("heading", { name: "Personal agents" })).toBeVisible();
    expect(await agents.evaluate(() => window.opener === null)).toBe(true);
    await agents.close();
    await expect(field).toHaveValue(draft);
  }
  const posting = "Paste a job URL";
  const url = "https://example.org/job";
  for (const path of ["/openings", "/"]) {
    await page.goto(path);
    await visitAgents(posting, url);
    if (path === "/") await visitAgents(posting, url, "Connect a personal agent");
    await page.getByLabel(posting).clear();
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page).toHaveURL(/\/agents$/);
  }
  await page.goto("/targets");
  await page.getByText("Add target").click();
  await visitAgents("Company name", "Cedar Harbor");
  await page.goto("/practice");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(/\/agents$/);
  await page.goto("/practice?question=incident");
  await visitAgents("Your response", "Pause the rollout.");
  await page.getByText("Save attempt").click();
  await page.locator("summary").filter({ hasText: "A stalled rollout" }).click();
  await page.getByText("Assess this attempt").click();
  await visitAgents("Answer for assessment", "Check queued orders.");
});

test("Today keeps a posting draft private and editable across target selection in another tab", async ({
  page,
  context,
}) => {
  test.skip(live, "Local editor navigation");
  await page.goto("/");
  const field = page.getByLabel("Paste a job URL");
  const url = "https://example.org/job";
  await field.fill(url);
  const other = await context.newPage();
  await other.goto("/targets");
  await other.getByText("Add target").click();
  await other.getByLabel("Company name").fill("Harbor Labs");
  await other.getByText("Save target").click();
  await expect(page.getByText("Harbor Labs · Switch")).toBeVisible();
  await expect(field).toHaveValue(url);
  expect(await page.evaluate(() => Object.values(localStorage).join(""))).not.toContain(url);
  await field.press("Enter");
  await expect(page.getByText(/Link saved for retry/)).toBeVisible();
  await expect(page.getByText(url, { exact: true })).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await other.goto("/openings");
  await expect(other.getByText(url, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Harbor Labs · Switch")).toBeVisible();
  await expect(field).toHaveCount(0);
});

test("recovering a successful connection ignores a busy probe but respects removal", async ({
  page,
  context,
}) => {
  test.skip(live, "Simulated concurrent connection attempts");
  const other = await context.newPage();
  const success = {
    feedback: { finding: "Sample", exercise: "Explain." },
    usage: { input: 12 },
  };
  let requests = 0;
  let release!: () => void;
  await page.route("**/local-assessment", async (route) => {
    requests++;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({ json: success });
  });
  await other.route("**/local-assessment", (route) =>
    route.request().postDataJSON().provider === "codex"
      ? route.fulfill({ status: 429 })
      : route.fulfill({ json: success }),
  );
  await page.goto("/agents");
  await other.goto("/agents");
  for (const name of ["Codex", "Claude Code"]) {
    const connect = "Connect " + name;
    await page.getByText(connect, { exact: true }).click();
    await expect.poll(() => requests).toBe(name === "Codex" ? 1 : 2);
    await other.getByText(connect, { exact: true }).click();
    if (name === "Codex") {
      await expect(page.getByText("Last test · gpt-6.2-sol · Failed")).toBeVisible();
    } else {
      await expect(page.getByText("Remove Claude Code")).toBeVisible();
      await other.getByText("Remove Claude Code").click();
      await expect(page.getByText(connect, { exact: true })).toBeVisible();
    }
    release();
    await page.getByText("Retry saving").click();
    if (name === "Codex") {
      await expect(page.getByText("Remove Codex")).toBeVisible();
    } else {
      await expect(page.getByText(/remains disconnected/)).toBeVisible();
    }
  }
  await page.reload();
  await expect(page.getByText("Remove Codex")).toBeVisible();
  await expect(page.getByText("Connect Claude Code", { exact: true })).toBeVisible();
  await page.getByText("Connection test receipts").click();
  await expect(page.getByText("Connection test · Completed")).toHaveCount(3);
  await expect(page.getByText("Connection test · Failed")).toHaveCount(1);
  expect(requests).toBe(2);
});

test("approval checks storage before delayed notifications and keeps the draft", async ({
  page,
  context,
}) => {
  test.skip(live, "Simulated storage and connection changes");
  let requests = 0;
  await context.route("**/local-assessment", (route) => {
    requests++;
    return route.fulfill({
      json: { feedback: { finding: "Sample", exercise: "Explain." }, usage: {} },
    });
  });
  const other = await context.newPage();
  await other.goto("/agents");
  await other.getByText("Connect Codex", { exact: true }).click();
  await expect(other.getByText("Remove Codex")).toBeVisible();
  await other.getByText("Connect Claude Code", { exact: true }).click();
  await expect(other.getByText("Remove Claude Code")).toBeVisible();
  await page.addInitScript(() => {
    window.addEventListener("storage", (event) => event.stopImmediatePropagation(), true);
  });
  await page.goto("/practice?question=incident");
  await page.getByLabel("Your response").fill("Pause.");
  await page.getByText("Save attempt").click();
  await page.locator("summary").filter({ hasText: "A stalled rollout" }).click();
  await page.getByText("Assess this attempt").click();
  const draft = page.getByLabel("Answer for assessment");
  await draft.fill("Check pending orders.");
  const connection = page.getByRole("combobox", { name: "Connection" });
  const engine = page.getByRole("combobox", { name: "Engine" });
  const approve = page.getByText("Approve and send");
  const review = page.getByText("Select answer and review sharing");
  await connection.selectOption("claude");
  await engine.selectOption("claude-haiku-5-5");
  await review.click();
  await other.getByText("Test Codex", { exact: true }).click();
  await expect(other.getByText("Codex test passed.")).toBeVisible();
  await approve.click();
  await expect(page.getByText(/Nothing sent/)).toBeVisible();
  await expect(approve).toHaveCount(0);
  await expect(connection).toHaveValue("claude");
  await expect(engine).toHaveValue("claude-haiku-5-5");
  await expect(draft).toHaveValue("Check pending orders.");
  expect(requests).toBe(3);
  await review.click();
  await expect(page.getByText(/Nothing sent/)).toHaveCount(0);
  await approve.click();
  await expect(page.getByText("Assessment · Completed")).toBeVisible();
  expect(requests).toBe(4);
  for (const change of ["unreadable", "removed"]) {
    await connection.selectOption("codex");
    await engine.selectOption("gpt-6.2-sol");
    await review.click();
    await expect(approve).toBeVisible();
    if (change === "removed") {
      await other.getByText("Remove Codex").click();
      await expect(other.getByText("Connect Codex", { exact: true })).toBeVisible();
    } else {
      await page.evaluate(() => {
        Storage.prototype.getItem = () => { throw Error("Unavailable"); };
      });
    }
    await approve.click();
    await expect(page.getByText(/Nothing sent/)).toBeVisible();
    await expect(approve).toHaveCount(0);
    await expect(draft).toHaveValue("Check pending orders.");
    await expect(connection).toHaveValue("");
    await expect(engine).toHaveValue("");
    expect(requests).toBe(4);
    if (change === "unreadable") {
      await page.reload();
      await draft.fill("Check pending orders.");
    }
  }
});

test("navigation keeps cancellation and private receipt recovery reachable", async ({
  page,
  context,
}) => {
  test.skip(live, "Simulated delayed provider replies");
  const text = (name: string) => page.getByText(name, { exact: true });
  const reply = {
    feedback: { finding: "Private finding.", exercise: "Private exercise." },
    usage: { input: 31 },
  };
  let release!: () => void;
  let requests = 0;
  await page.route("**/local-assessment", async (route) => {
    requests++;
    await new Promise<void>((resolve) => { release = resolve; });
    await route.fulfill({ json: reply });
  });
  await page.goto("/agents");
  await text("Connect Claude Code").click();
  await expect.poll(() => requests).toBe(1);
  await text("Explore practice without sharing").click();
  await expect(text("Choose a question")).toBeVisible();
  await page.getByText(/Cancel test/).click();
  release();
  await expect(page.getByText(/Cancel test/)).toHaveCount(0);
  await text("Settings").click();
  await text("Connection test receipts").click();
  await expect(text("Connection test · Canceled")).toBeVisible();
  const other = await context.newPage();
  await other.route("**/local-assessment", (route) => route.fulfill({ json: reply }));
  await other.goto("/agents");
  await other.getByText("Connect Codex", { exact: true }).click();
  await expect(other.getByText("Remove Codex")).toBeVisible();
  await page.goto("/practice?question=incident");
  await page.getByLabel("Your response").fill("Pause.");
  await text("Save attempt").click();
  const attempt = page.locator("summary").filter({ hasText: "A stalled rollout" });
  await attempt.click();
  await text("Assess this attempt").click();
  await page.getByLabel("Answer for assessment").fill("Private revision.");
  await page.getByRole("combobox", { name: "Connection" }).selectOption("codex");
  await page.getByRole("combobox", { name: "Engine" }).selectOption("gpt-6.2-sol");
  await text("Select answer and review sharing").click();
  await text("Approve and send").click();
  await expect.poll(() => requests).toBe(2);
  await other.getByText("Remove Codex").click();
  await expect(text("Connect Codex")).toBeVisible();
  await text("Return to Today").click();
  await expect(attempt).toBeVisible();
  await expect(page.getByText(/Cancel assessment/)).toBeVisible();
  release();
  await expect(text("Retry saving")).toBeVisible();
  await expect(page.getByText(/Private/)).toHaveCount(0);
  await text("Practice").click();
  await expect(text("Choose a question")).toBeVisible();
  await expect(page.getByText(/Private/)).toHaveCount(0);
  await text("Retry saving").click();
  await expect(text("Retry saving")).toHaveCount(0);
  await text("Today").click();
  await attempt.click();
  await text("Review assessment requests (1)").click();
  await expect(text("Private finding.")).toBeVisible();
  await expect(page.locator("article")).toContainText("Input 31");
  await expect(text("Connect Codex")).toBeVisible();
  expect(requests).toBe(2);
});

test("read failures keep drafts and allow saving completed results without reloading", async ({
  page,
  context,
}) => {
  test.skip(live, "Simulated storage failures and delayed results");
  const text = (name: string) => page.getByText(name, { exact: true });
  let requests = 0;
  let release!: () => void;
  await page.route("**/local-assessment", async (route) => {
    requests++;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({
      json: {
        feedback: { finding: "Verify queued orders.", exercise: "List checks." },
        usage: { input: 26, output: 9 },
      },
    });
  });
  const blockReads = () =>
    page.evaluateHandle(() => {
      const original = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (key === "offerbound.plan.v2") throw Error("Read unavailable");
        return original.call(this, key);
      };
      return () => {
        Storage.prototype.getItem = original;
      };
    });
  await page.goto("/practice?question=incident");
  await page.getByLabel("Your response").fill("Pause.");
  await text("Save attempt").click();
  await page.locator("summary").filter({ hasText: "A stalled rollout" }).click();
  await text("Assess this attempt").click();
  const draft = page.getByLabel("Answer for assessment");
  const retry = text("Retry saving");
  await draft.fill("Inspect the queue.");
  const restoreProbe = await blockReads();
  await text("Connect Codex").click();
  await expect(page.getByText(/Nothing sent/)).toBeVisible();
  await expect(draft).toHaveValue("Inspect the queue.");
  expect(requests).toBe(0);
  await restoreProbe.evaluate((restore) => restore());
  await text("Connect Codex").click();
  await expect.poll(() => requests).toBe(1);
  const restoreConnection = await blockReads();
  release();
  await expect(retry).toBeVisible();
  await expect(draft).toHaveValue("Inspect the queue.");
  await restoreConnection.evaluate((restore) => restore());
  await retry.click();
  await page.getByRole("combobox", { name: "Connection" }).selectOption("codex");
  await page.getByRole("combobox", { name: "Engine" }).selectOption("gpt-6.2-sol");
  await text("Select answer and review sharing").click();
  await text("Approve and send").click();
  await expect.poll(() => requests).toBe(2);
  const restoreAssessment = await blockReads();
  release();
  await expect(text("Verify queued orders.")).toBeVisible();
  await expect(draft).toHaveValue("Inspect the queue.");
  await retry.click();
  await expect(page.getByText(/Could not read the plan/)).toBeVisible();
  const other = await context.newPage();
  await other.goto("/agents");
  await other.getByText("Remove Codex").click();
  await expect(other.getByText("Connect Codex", { exact: true })).toBeVisible();
  await restoreAssessment.evaluate((restore) => restore());
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(draft).toHaveValue("Inspect the queue.");
  await expect(text("Connect Codex")).toBeVisible();
  await expect(page.locator("article")).toContainText("Input 26 · Output 9");
  await page.reload();
  await expect(text("Connect Codex")).toBeVisible();
  await expect(text("Verify queued orders.")).toBeVisible();
  await expect(draft).toHaveValue("Pause.");
  await text("Connection test receipts").click();
  await expect(text("Connection test · Completed")).toHaveCount(1);
  await expect(page.locator("article")).toHaveCount(1);
  expect(requests).toBe(2);
});
