import { test, expect } from "@playwright/test";
import { connectSyntheticAgents } from "./profiles";
import { checkSelection, planChecks } from "../resume/checkSelection";
import { checkRequest, type CheckTask } from "../resume/checks";
import { normalizeImport } from "../resume/recognition";
const resume = [
  "# Alex Rivera",
  "alex@example.test",
  "## Summary",
  "I build accessible sites.",
  "## Skills",
  "TypeScript, Go",
  "## Experience",
  ...Array.from({ length: 6 }, (_, i) =>
    [
      "### Cedar Labs",
      "#### Senior Software Engineer | Platform Team | " +
        (2024 - i) +
        " - " +
        (2025 - i),
      ...Array.from(
        { length: 6 },
        (_, j) =>
          "- Built release tools for product group " +
          i +
          "." +
          j +
          ". " +
          "Improved keyboard navigation across the publishing workflow for editors and reviewers. ".repeat(
            4,
          ),
      ),
    ].join("\n"),
  ),
  "## Education",
  "Example University",
].join("\n");
const destination = { provider: "codex", engine: "gpt-6.2-sol" } as const;
function selected() {
  const { fields } = normalizeImport(resume);
  return checkSelection(
    { ...fields, revision: 0, findings: [], receipts: [] },
    true,
  );
}
test("request boundaries preserve whole roles, item IDs, wire bytes and indivisible skips", () => {
  const source = selected();
  const { requests } = planChecks(source, destination);
  expect(requests).toHaveLength(2);
  expect(requests.flatMap((r) => r.task.items)).toMatchObject(source.task.items);
  expect(requests[1].task.items.at(-1)?.careerEvidence?.join(" ")).toContain("product group 0.0");
  for (const r of requests)
    expect(checkRequest.safeParse(r).success).toBe(true);
  expect(requests[0].task.items.at(-1)?.roleId).not.toBe(
    requests[1].task.items[0].roleId,
  );
  const first = source.task.items[0];
  source.task.items = Array.from({ length: 205 }, (_, i) => ({
    ...first,
    itemId: String(i), roleId:String(i), stories:[],
    fields: [{ fieldId: "heading", text: "Built tools." }],
  }));
  expect(
    planChecks(source, destination).requests.map((r) => r.task.items.length),
  ).toEqual([100, 100, 5]);
  source.task.document = {
    ...source.task.document,
    version: 2,
    markdown: "界".repeat(12000),
  };
  source.task.items = [
    first,
    {
      ...first,
      itemId: "huge", roleId:"huge", stories:[],
      fields: [
        { fieldId: "heading", text: "界".repeat(7000) },
        { fieldId: "roleSummary", text: "界".repeat(6000) },
      ],
    },
  ];
  source.labels.set("huge", "Role 1, story 2");
  const result = planChecks(source, destination);
  expect(result.oversized).toEqual(["Role 1, story 2"]);
  expect(result.requests[0].task.items).toEqual([first]);
  expect(
    Buffer.byteLength(JSON.stringify(result.requests[0])),
  ).toBeLessThanOrEqual(65536);
});
for (const cancel of [false, true])
  test(
    "long upload, " +
      (cancel ? "cancel second request" : "complete both requests") +
      ", save and reopen",
    async ({ page }) => {
      await page.goto("/experience");
      await connectSyntheticAgents(page);
      await page.reload();
      const calls: CheckTask[] = [];
      const release = Promise.withResolvers<void>();
      await page.route("**/local-resume", async (route) => {
        const body = route.request().postDataJSON();
        const { task } = body;
        expect(JSON.stringify(body)).not.toMatch(/Alex Rivera|alex@example/);
        if (task.kind === "evaluate") {
          calls.push(checkRequest.parse(body).task);
          if (calls.length === 2) await release.promise;
        }
        const feedback =
          task.kind === "scan"
            ? {
                profile: {
                  name: "",
                  email: "",
                  phone: "",
                  location: "",
                  authorization: "",
                },
                links: [],
                custom: [],
                skills: task.skills,
                education: task.education,
                summary: task.summary,
                sections: task.sections,
                experience: [],
              }
            : {
                report: (task as CheckTask).report ? {
                  assessment: "Release tooling spans every role.", strengths: [], questions: [],
                  priorities: calls[0].items.slice(0, 1).map(({ itemId, stories }) => ({
                    evidence: { itemId, storyId: stories![0].storyId, fieldId: "contribution", quote: "Built release tools" },
                    problem: "Adoption is unclear in every role.", nextStep: "Name the users once.",
                  })),
                } : null,
                records: (task as CheckTask).items.map(
                  ({ itemId, roleId, stories }, index) => ({
                    itemId, roleId, state: index || !roleId ? "pass" : "gap", gap:null,
                    review: roleId ? {summaryState:null,verdict:"Release tooling is the focus.",recommendations:index ? [] : [
                      {action:"refine",evidence:[{storyId:stories![0].storyId,fieldId:"contribution",quote:"Built release tools"}],
                       reason:"Adoption is unclear.",question:"Who used the tools?"},
                    ]} : null,
                  }),
                ),
              };
        await route.fulfill({
          contentType: "application/x-ndjson",
          body:
            JSON.stringify({
              type: "complete",
              data: { feedback, usage: {} },
            }) + "\n",
        });
      });
      await page
        .locator("input[type=file]")
        .setInputFiles({
          name: "synthetic.md",
          mimeType: "text/markdown",
          buffer: Buffer.from(resume),
        });
      await expect(page.locator(".review-role li")).toHaveCount(36);
      await expect(page.locator(".review-status")).toContainText(
        "Resume ready to review",
      );
      await expect(page.locator(".check-options")).toContainText("2 requests");
      await expect(
        page.locator(".check-options details[open], .check-options input"),
      ).toHaveCount(0);
      expect(calls).toHaveLength(0);
      await page.getByText("Evaluate resume", { exact: true }).click();
      await expect.poll(() => calls.length).toBe(2);
      const all = calls.flatMap((c) => c.items);
      expect(all).toHaveLength(9);
      expect(all.at(-1)?.section).toBe("summary");
      expect(calls[0].document).toEqual(calls[1].document);
      expect(new Set(all.map((i) => i.itemId)).size).toBe(9);
      const partial = calls[0].items.length;
      expect(calls.map(c => !!c.report)).toEqual([false, true]);
      expect(calls[1].priorFindings?.map(p => p.itemId)).toEqual(calls[0].items.map(i => i.itemId));
      await expect(page.locator(".check-bar")).toContainText(
        "batch 2 of 2 · " + partial + "/9",
      );
      if (cancel) await page.getByText("Stop evaluation").click();
      release.resolve();
      const status = cancel
        ? "stopped · " + partial + "/9"
        : "complete · 9/9";
      await expect(page.locator(".check-bar")).toContainText(status);
      await page.getByText("Save resume", { exact: true }).click();
      await page.getByText("Open resume", { exact: true }).click();
      await expect(page.locator(".check-bar")).toContainText(status);
      const report = page.getByRole("region", { name: "Full report" });
      if (cancel) await expect(page.getByText(/No full report[.] The evaluation did not finish/)).toBeVisible();
      else await expect(report).toContainText("Senior Software Engineer, Cedar Labs · Story 1 · “Built release tools”Adoption is unclear in every role.");
      await expect(page.getByText(/Adoption is unclear[.] Who used the tools[?]/)).toHaveCount(cancel ? 1 : 2);
      expect(calls).toHaveLength(2);
    },
  );

for (const follow of [true, false])
  test(
    "successful scan reflects Follow " + follow + " without focusing controls",
    async ({ page }) => {
      await page.goto("/experience");
      await connectSyntheticAgents(page);
      await page.reload();
      const release = Promise.withResolvers<void>();
      const calls: string[] = [];
      await page.route("**/local-resume", async (route) => {
        const { task } = route.request().postDataJSON();
        expect(JSON.stringify(task)).not.toMatch(/Morgan Lee|morgan@example/);
        calls.push(task.kind);
        if (task.kind === "scan") await release.promise;
        else
          expect(
            (task as CheckTask).items.some((i) => i.section === "summary"),
          ).toBe(false);
        const feedback =
          task.kind === "scan"
            ? {
                profile: {
                  name: "",
                  email: "",
                  phone: "",
                  location: "",
                  authorization: "",
                },
                links: [],
                custom: [],
                skills: [],
                summary: "",
                sections: [],
                education: "",
                experience: [
                  "Shipped alerts.",
                  "Improved testing.",
                  "Built search.",
                  "Tuned queries.",
                ].map((contribution, i) => ({
                  employer: "Cedar Labs",
                  title:
                    i < 2 ? "Senior Software Engineer" : "Software Engineer",
                  team: i < 2 ? "Platform Team" : "Search Team",
                  dates: i < 2 ? "2022 - Present" : "2019 - 2022",
                  contribution,
                })),
              }
            : {
                records: (task as CheckTask).items.map(
                  ({ itemId, roleId }) => ({
                    itemId,
                    roleId,
                    review: {summaryState:null,verdict:"Clear role.",recommendations:[]},
                    state: "pass",
                    gap: null,
                  }),
                ),
              };
        await route.fulfill({
          contentType: "application/x-ndjson",
          body:
            JSON.stringify({
              type: "complete",
              data: { feedback, usage: {} },
            }) + "\n",
        });
      });
      await page
        .locator("input[type=file]")
        .setInputFiles("tests/fixtures/plain.txt");
      await page.getByText("Pause scan", { exact: true }).waitFor();
      if (!follow) await page.getByText("Follow on", { exact: true }).click();
      await page.setViewportSize({
        width: page.viewportSize()!.width,
        height: 370,
      });
      await page
        .getByRole("link", { name: "Skip to content" })
        .evaluate((el) => el.focus({ preventScroll: true }));
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect
        .poll(() => page.evaluate(() => scrollY))
        .toBeGreaterThan(120);
      release.resolve();
      await expect(page.locator(".review-status")).toContainText(
        "Resume ready to review",
      );
      await expect(
        page.getByRole("link", { name: "Skip to content" }),
      ).toBeFocused();
      if (follow) {
        await expect(page.getByText("Resume ready to review")).toBeInViewport();
        const toolbar = (await page.locator("header").first().boundingBox())!;
        const title = (await page.locator(".resume-review h1").boundingBox())!;
        expect(title.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height);
      } else expect(await page.evaluate(() => scrollY)).toBeGreaterThan(120);
      await page.getByText("Evaluate resume", { exact: true }).click();
      await expect(page.locator(".check-bar")).toContainText("2/2 checked");
      expect(calls).toEqual(["scan", "evaluate"]);
    },
  );

test("oversized item stays local with recovery guidance and Save still available", async ({
  page,
}) => {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  await page.getByText("Scan options and limits").click();
  await page.getByLabel("Keep everything local").check();
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/rich.markdown");
  await page.getByRole("button", { name: "Edit Story 1" }).first().click();
  await page
    .getByLabel("Story 1", { exact: true })
    .fill("Built tools. ".repeat(650));
  await page.getByLabel("Story 1", { exact: true }).press("Enter");
  await expect(page.locator(".check-options")).toContainText(
    "Too long to send · Role 1, story 1",
  );
  await expect(
    page.getByText("Evaluate resume", { exact: true }),
  ).toBeEnabled();
  await expect(page.getByText("Save resume", { exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Edit Story 1" }).first().click();
  await page.getByLabel("Story 1", { exact: true }).fill("Shipped tools.");
  await page.getByLabel("Story 1", { exact: true }).press("Enter");
  await expect(page.locator(".check-options")).not.toContainText(
    "Too long to send",
  );
});

test("failed extraction offers local recovery without a success announcement", async ({
  page,
}) => {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  await page.route("**/local-resume", (route) =>
    route.fulfill({ status: 502, body: "" }),
  );
  await page
    .locator("input[type=file]")
    .setInputFiles("tests/fixtures/plain.txt");
  await expect(page.getByText(/Scan failed/)).toBeVisible();
  await expect(page.locator(".review-ready")).toHaveCount(0);
  await page.getByText("Review local results").click();
  await expect(page.locator(".review-ready")).toHaveCount(0);
  await expect(page.getByText("Save resume", { exact: true })).toBeEnabled();
});
