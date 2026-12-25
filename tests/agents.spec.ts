import { test, expect } from "@playwright/test";

const live = process.env.OFFERBOUND_LIVE === "1";
test("review, cancel, retry, reassess and disconnect", async ({
  page,
}, info) => {
  test.setTimeout(live ? 480000 : 30000);
  const origin = live ? "http://127.0.0.1:3921" : "";
  const text = (name: string) => page.getByText(name, { exact: true });
  const requests: unknown[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/local-assessment"))
      requests.push(req.postDataJSON());
  });
  if (!live)
    await page.route("**/local-assessment", async (route) => {
      if (requests.length === 3)
        await new Promise((resolve) => setTimeout(resolve, 500));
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
  await page.goto(origin + "/");
  await text("Connect a personal agent").press("Enter");
  for (const name of ["Codex", "Claude Code"]) {
    await text("Connect " + name).click();
    await expect(text(name + " test passed.")).toBeVisible({ timeout: 100000 });
  }
  await page.goto(origin + "/practice?question=incident");
  const answer = "Pause the rollout.";
  await page.getByLabel("Your response").fill(answer);
  await text("Save attempt").click();
  await page.locator("summary").click();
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
  await expect(text("Assessment · Canceled")).toBeVisible();
  const draft = page.getByLabel("Answer for assessment");
  await expect(draft).toHaveValue(answer);
  for (const [id, model] of [
    ["codex", "gpt-6.2-sol"],
    ["claude", "claude-haiku-5-5"],
  ]) {
    await connection.selectOption(id);
    await engine.selectOption(model);
    if (id === "claude")
      await draft.fill("Check pending orders before rollback.");
    await review.click();
    await expect(page.locator(".share")).toContainText(model);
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
      evidence: {
        question: expect.any(String),
        answer: await draft.inputValue(),
        rubric: expect.any(String),
      },
    });
  }
  if (!live)
    await expect(page.locator("article").first()).toContainText(
      "Input 0 · Output Unreported",
    );
  await page.route("**/local-assessment", (route) =>
    route.fulfill({ status: 502 }),
  );
  await review.click();
  await send.click();
  await expect(text("Assessment · Failed")).toBeVisible();
  await text("Manage connections").click();
  await text("Remove Claude Code").click();
  await expect(draft).toHaveValue("Check pending orders before rollback.");
  await page.reload();
  await expect(text("Assessment · Completed")).toHaveCount(2);
  await expect(connection.locator("option")).toHaveCount(2);
  await expect(draft).toHaveValue(answer);
  await page.locator("article").nth(2).locator("summary").click();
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
  request,
}) => {
  const host = live ? "http://127.0.0.1:3921" : "http://127.0.0.1:3920";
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
