import { test, expect, type Page } from "@playwright/test";

import { manageConnections, setDefault } from "./profiles";

async function settings(page: Page) {
  await page.getByRole("navigation", { name: "Sections" }).getByText("Settings").click();
  await expect(page).toHaveURL(/\/agents$/);
  await manageConnections(page);
}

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
  await expect(page.getByRole("combobox", { name: "Connection" })).toHaveCount(0);
  await expect(text("Select answer and review sharing")).toBeDisabled();
  await page.getByRole("main").getByRole("link", { name: "Settings" }).press("Enter");
  await setDefault(page, "Claude Code");
  await page.goBack();
  const review = text("Select answer and review sharing");
  const send = text("Approve and send");
  await review.press("Enter");
  await page.getByLabel("Assistance before feedback").selectOption("Independent");
  await expect(send).toHaveCount(0);
  await review.click();
  await text("Cancel sharing").click();
  expect(requests).toHaveLength(2);
  await review.click();
  await send.click();
  await expect(page.getByLabel("Answer for assessment")).toBeDisabled();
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
    ["claude", "claude-sonnet-5-6", "Check pending orders before rollback."],
  ]) {
    await settings(page);
    await setDefault(page, id === "codex" ? "Codex" : "Claude Code");
    await page.goBack();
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
  await settings(page);
  await text("Remove Claude Code").click();
  await page.goBack();
  await expect(draft).toHaveValue("Check pending orders before rollback.");
  await page.reload();
  await expect(text("Assessment · Completed")).toHaveCount(2);
  await expect(page.locator("article").first()).toContainText("Input 13 · Output Unreported");
  await expect(page.locator("article").first()).toContainText("Cost $0.01");
  await expect(review).toBeDisabled();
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

test("Settings tests exclude assessments and reconnect clears the destination", async ({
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
  await expect(page.getByLabel("Answer for assessment")).toBeVisible();
  await settings(page);
  await page.getByLabel("Codex test model").selectOption(model);
  await text("Test and connect Codex").click();
  await setDefault(page, "Codex", "gpt-6.2-astra");
  await page.goBack();
  const draft = page.getByLabel("Answer for assessment");
  await draft.fill("Check pending orders.");
  const review = text("Select answer and review sharing");
  const approve = text("Approve and send");
  await review.click();
  await expect(approve).toBeVisible();
  retest = true;
  await settings(page);
  await text("Test Codex").click();
  await expect(page.getByLabel("Default agent and model")).toBeDisabled();
  await expect(text("Remove Codex")).toBeDisabled();
  release();
  await expect(text("Last test · " + model + " · Failed")).toBeVisible();
  retest = false;
  await page.goBack();
  await expect(approve).toHaveCount(0);
  await expect(review).toBeDisabled();
  await settings(page);
  await text("Test Codex").click();
  await expect(text("Codex test passed.")).toBeVisible();
  await expect(page.getByLabel("Default agent and model")).toHaveValue("");
  await setDefault(page, "Codex", "gpt-6.2-astra");
  await page.goBack();
  for (const action of ["Connect Claude Code", "Remove Claude Code"]) {
    await review.click();
    await expect(approve).toBeVisible();
    await settings(page);
    await text(action).click();
    await expect(text(action.startsWith("Connect") ? "Remove Claude Code" : "Connect Claude Code")).toBeVisible();
    await page.goBack();
    await expect(review).toBeEnabled();
    await expect(approve).toHaveCount(0);
    await expect(draft).toHaveValue("Check pending orders.");
  }
  await review.click();
  await approve.click();
  await expect(text("Assessment · Completed")).toBeVisible();
  await settings(page);
  await text("Remove Codex").click();
  await page.getByLabel("Codex test model").selectOption(model);
  await text("Test and connect Codex").click();
  await expect(text("Test Codex")).toBeVisible();
  await expect(page.getByLabel("Default agent and model")).toHaveValue("");
  await page.goBack();
  await expect(review).toBeDisabled();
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
  await expect(page.getByLabel("Answer for assessment")).toBeVisible();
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
  await settings(page);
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
  await manageConnections(other);
  await other.getByLabel("Codex test model").selectOption("gpt-6.2-astra");
  await other.getByText("Test and connect Codex", { exact: true }).click();
  const latest = "Last test · gpt-6.2-astra · Completed";
  await expect(other.getByText(latest)).toBeVisible();
  await restoreTest.evaluate((restore) => restore());
  await retry.click();
  await setDefault(page, "Codex", "gpt-6.2-astra");
  await page.goBack();
  await page.getByLabel("Answer for assessment").fill("Check the queue.");
  await text("Select answer and review sharing").click();
  const restoreAssessment = await blockStorage();
  await text("Approve and send").click();
  await expect(text("Check queued orders.")).toBeVisible();
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(retry).toBeVisible();
  await other.goto(page.url());
  await other.getByText("Select answer and review sharing").click();
  await other.getByText("Approve and send").click();
  await expect(text("Newer finding.")).toBeVisible();
  await restoreAssessment.evaluate((restore) => restore());
  await retry.click();
  await expect(page.locator("article")).toContainText(["Input 23", "Input 17"]);
  await settings(page);
  await expect(text(latest)).toBeVisible();
  await text("Test Codex").click();
  await expect.poll(() => requests).toBe(3);
  await other.goto("/agents");
  await manageConnections(other);
  await other.getByText("Remove Codex", { exact: true }).click();
  await expect(text("Connect Codex")).toBeVisible();
  release();
  await expect(retry).toBeVisible();
  await retry.click();
  await page.reload();
  await expect(text("Connect Codex")).toBeVisible();
  await text("Connection test receipts").click();
  await expect(page.getByText(/Output 7 tokens/)).toBeVisible();
  await expect(page.locator("details .receipt")).toContainText([
    "Output 7 tokens",
    "Input 23",
    "Input 17",
  ]);
  await page.goBack();
  await expect(text("Check queued orders.")).toBeVisible();
  await expect(page.locator("article")).toHaveCount(2);
  await expect(page.locator("article").first()).toContainText("Newer finding.");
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
  await manageConnections(other);
  await button("Connect Claude Code").click();
  await button("Connect Codex").click();
  await expect(button("Remove Codex")).toBeVisible();
  await setDefault(other, "Codex");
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
  const approve = page.getByText("Approve and send");
  await draft.fill("Check queued orders.");
  await page.getByText("Select answer and review sharing").click();
  await expect(approve).toBeVisible();
  await button("Remove Codex").click();
  await button("Connect Codex").click();
  await expect(other.locator("details .receipt")).toHaveCount(3);
  const review = page.getByText("Select answer and review sharing");
  await expect(review).toBeDisabled();
  await expect(approve).toHaveCount(0);
  await expect(draft).toHaveValue("Check queued orders.");
  for (const name of ["Codex", "Claude Code"]) {
    await setDefault(other, name);
    await review.click();
    await expect(approve).toBeVisible();
    await button("Remove " + name).click();
    await expect(approve).toHaveCount(0);
    await button("Connect " + name).click();
    await expect(button("Remove " + name)).toBeVisible();
    await expect(review).toBeDisabled();
    await expect(draft).toHaveValue("Check queued orders.");
  }
});

test("Settings opens in place and Back preserves unsaved work", async ({
  page,
  context,
}) => {
  test.skip(live, "Local editor navigation");
  async function visitAgents(label: string, draft: string, name = "Settings") {
    const field = page.getByLabel(label);
    await field.fill(draft);
    const url = page.url();
    const scope = name === "Settings" ? page.getByRole("navigation", { name: "Sections" }) : page;
    const link = scope.getByRole("link", { name, exact: true });
    if (name === "Settings") await link.press("Enter");
    else await link.click();
    await expect(page).toHaveURL(/\/agents$/);
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeFocused();
    expect(context.pages()).toHaveLength(1);
    await page.goBack();
    await expect(page).toHaveURL(url);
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
  await manageConnections(page);
  await other.goto("/agents");
  await manageConnections(other);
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
  await manageConnections(page);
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
  await manageConnections(other);
  await other.getByText("Connect Codex", { exact: true }).click();
  await expect(other.getByText("Remove Codex")).toBeVisible();
  await other.getByText("Connect Claude Code", { exact: true }).click();
  await expect(other.getByText("Remove Claude Code")).toBeVisible();
  await setDefault(other, "Claude Code");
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
  const approve = page.getByText("Approve and send");
  const review = page.getByText("Select answer and review sharing");
  await review.click();
  await other.getByText("Test Codex", { exact: true }).click();
  await expect(other.getByText("Codex test passed.")).toBeVisible();
  await approve.click();
  await expect(page.getByText(/Nothing sent/)).toBeVisible();
  await expect(approve).toHaveCount(0);
  await expect(page.getByText(/Default model · Claude Code/)).toBeVisible();
  await expect(draft).toHaveValue("Check pending orders.");
  expect(requests).toBe(3);
  await review.click();
  await expect(page.getByText(/Nothing sent/)).toHaveCount(0);
  await approve.click();
  await expect(page.getByText("Assessment · Completed")).toBeVisible();
  expect(requests).toBe(4);
  for (const change of ["unreadable", "removed"]) {
    await review.click();
    await expect(approve).toBeVisible();
    if (change === "removed") {
      await other.getByText("Remove Claude Code").click();
      await expect(other.getByText("Connect Claude Code", { exact: true })).toBeVisible();
    } else {
      await page.evaluate(() => {
        Storage.prototype.getItem = () => { throw Error("Unavailable"); };
      });
    }
    await approve.click();
    await expect(page.getByText(/Nothing sent/)).toBeVisible();
    await expect(approve).toHaveCount(0);
    await expect(draft).toHaveValue("Check pending orders.");
    if (change === "removed") await expect(review).toBeDisabled();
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
  await expect(page.getByRole("heading", {name: "Question Bank"})).toBeVisible();
  await page.getByText(/Cancel test/).click();
  release();
  await expect(page.getByText(/Cancel test/)).toHaveCount(0);
  await text("Settings").click();
  await text("Connection test receipts").click();
  await expect(text("Connection test · Canceled")).toBeVisible();
  const other = await context.newPage();
  await other.route("**/local-assessment", (route) => route.fulfill({ json: reply }));
  await other.goto("/agents");
  await manageConnections(other);
  await other.getByText("Connect Codex", { exact: true }).click();
  await expect(other.getByText("Remove Codex")).toBeVisible();
  await setDefault(other, "Codex");
  await page.goto("/practice?question=incident");
  await page.getByLabel("Your response").fill("Pause.");
  await text("Save attempt").click();
  const attempt = page.locator("summary").filter({ hasText: "A stalled rollout" });
  await attempt.click();
  await text("Assess this attempt").click();
  await page.getByLabel("Answer for assessment").fill("Private revision.");
  await text("Select answer and review sharing").click();
  await text("Approve and send").click();
  await expect.poll(() => requests).toBe(2);
  await other.getByText("Remove Codex").click();
  await expect(page.getByText(/Choose a tested default/)).toBeVisible();
  await text("Return to Today").click();
  await expect(attempt).toBeVisible();
  await expect(page.getByText(/Cancel assessment/)).toBeVisible();
  release();
  await expect(text("Retry saving")).toBeVisible();
  await expect(page.getByText(/Private (revision|finding|exercise)/)).toHaveCount(0);
  await text("Question Bank").click();
  await expect(page.getByRole("heading", {name: "Question Bank"})).toBeVisible();
  await expect(page.getByText(/Private (revision|finding|exercise)/)).toHaveCount(0);
  await text("Retry saving").click();
  await expect(text("Retry saving")).toHaveCount(0);
  await text("Today").click();
  await attempt.click();
  await text("Review assessment requests (1)").click();
  await expect(text("Private finding.")).toBeVisible();
  await expect(page.locator("article")).toContainText("Input 31");
  await expect(page.getByText(/Choose a tested default/)).toBeVisible();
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
  await settings(page);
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
  await setDefault(page, "Codex");
  await page.goBack();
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
  await manageConnections(other);
  await other.getByText("Remove Codex").click();
  await expect(other.getByText("Connect Codex", { exact: true })).toBeVisible();
  await restoreAssessment.evaluate((restore) => restore());
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(draft).toHaveValue("Inspect the queue.");
  await expect(page.getByText(/Choose a tested default/)).toBeVisible();
  await expect(page.locator("article")).toContainText("Input 26 · Output 9");
  await page.reload();
  await expect(page.getByText(/Choose a tested default/)).toBeVisible();
  await expect(text("Verify queued orders.")).toBeVisible();
  await expect(draft).toHaveValue("Pause.");
  await expect(page.locator("article")).toHaveCount(1);
  await settings(page);
  await text("Connection test receipts").click();
  await expect(text("Connection test · Completed")).toHaveCount(1);
  expect(requests).toBe(2);
});
