import { test, expect, type Page } from "@playwright/test";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { validateOutput, type Task } from "../resume/protocol";

const first = "NORTHWIND | Engineer | 2020 - 2024\nBuilt tests.";
const second = "Moss Systems\nDesigned billing.";
const source = [
  "Sam Rivera",
  "sam@example.test",
  "SUMMARY",
  "Private summary",
  "EXPERIENCE",
  first,
  "",
  second,
  "",
  "CUSTOM",
  "Volunteer mentor",
].join("\n");
const story = {
  employer: "NORTHWIND",
  title: "Engineer",
  team: "",
  dates: "2020 - 2024",
  context: "",
  contribution: "Built tests.",
  outcome: "",
  excerpt: "Built tests.",
  wording: "Built tests.",
};
const selected = { kind: "import", text: first } as const;
test("a section rejects unrelated facts, unsupported metrics and extra fields", () => {
  const input: Task = {
    ...selected,
    text: first + "\n\nContoso\nCut costs by 40%.",
  };
  for (const patch of [
    { outcome: "Cut costs by 40%." },
    { employer: "Contoso" },
    { outcome: "Cut costs by 40%.", excerpt: input.text },
    { wording: "Saved 90%." },
    { excerpt: "Other" },
    { reasoning: "private" },
  ]) {
    expect(
      validateOutput(input, { stories: [{ ...story, ...patch }] }),
    ).toBeUndefined();
  }
  expect(validateOutput(input, { stories: [story] })).toBeTruthy();
  const claim = "Built 5 tests.";
  for (const wording of ["Built 5K tests.", "Built 5 million tests."]) {
    expect(
      validateOutput(
        { ...selected, text: first + "\n" + claim },
        {
          stories: [{ ...story, wording, excerpt: claim, contribution: claim }],
        },
      ),
    ).toBeUndefined();
  }
});

async function start(page: Page, connected = false) {
  if (connected)
    await page.addInitScript(() =>
      localStorage.setItem(
        "offerbound.plan.v1",
        JSON.stringify({
          companies: [],
          selected: null,
          attempts: [],
          connections: ["codex", "claude"],
        }),
      ),
    );
  await page.goto("/experience");
  await page.getByLabel("Paste resume").fill(source);
  await page.getByText("Save original and continue").press("Enter");
  await expect(page.getByText("Saved in this browser")).toBeVisible();
}
test("unsupported and scanned imports fall back to paste, TXT survives reload byte for byte", async ({
  page,
}) => {
  await page.goto("/experience");
  const upload = page.locator("input[type=file]");
  await upload.setInputFiles({
    name: "old.doc",
    mimeType: "application/msword",
    buffer: Buffer.from("x"),
  });
  await expect(page.locator("main [role=alert]")).toContainText("paste text");
  await upload.setInputFiles({
    name: "empty.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7\n%%EOF"),
  });
  await expect(page.locator("main [role=alert]")).toContainText("Scans");
  const original = Buffer.from(source.replaceAll("\n", "\r\n"));
  await upload.setInputFiles({
    name: "source.txt",
    mimeType: "text/plain",
    buffer: original,
  });
  await page.getByText("Save original and continue").click();
  await expect(
    page.getByText("Show original resume", { exact: false }),
  ).toBeVisible();
  await page.reload();
  await page.getByText(/Show original resume/).click();
  await expect(page.locator(".source").first()).toHaveText(source);
  const file = page.waitForEvent("download");
  await page.getByText("Download original").click();
  expect(await readFile(await (await file).path())).toEqual(original);
});

test("manual approval, reapproval, keyboard folds, history and reduced motion", async ({
  page,
}, info) => {
  await start(page);
  const text = (s: string) => page.getByText(s, { exact: true });
  await text("Add company").press("Enter");
  await text("Edit role").click();
  await page.getByLabel("Company", { exact: true }).fill("NORTHWIND");
  await page.getByLabel("Role title").fill("Engineer");
  await text("Done editing").click();
  await text("Edit story").click();
  await page.getByLabel("Contribution").fill("Built tests.");
  await page.getByLabel("Resume wording").fill("Built tests.");
  await text("Done editing").click();
  await page.getByLabel(/verified the facts/).check();
  const file = page.waitForEvent("download");
  await text("Export TXT").click();
  expect(await readFile(await (await file).path(), "utf8")).toBe(
    "Built tests.",
  );
  await page.reload();
  const head = page.locator(".company-head");
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await head.press("Enter");
  await expect(page.locator("[data-folding=true]")).toBeVisible();
  await expect(page.locator(".fold-sheet .card").first()).toHaveAttribute(
    "style",
    /rotateX\(-/,
  );
  await expect(page.locator(".fold-sheet .card").nth(1)).toHaveAttribute(
    "style",
    /rotateX\([0-9]/,
  );
  await expect(page.locator("[data-folding=true]")).toHaveCount(0);
  await expect(head).toBeFocused();
  await text("Edit role").click();
  await page.getByLabel("Team", { exact: true }).fill("Platform");
  await expect(text("Export TXT")).toBeDisabled();
  await text("Done editing").click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await head.press("Space");
  await expect(page.locator(".folder-body")).toBeHidden();
  await head.press("Space");
  await expect(page.locator("[data-folding=true]")).toHaveCount(0);
  await page.getByText("Saved versions (1)").click();
  await expect(page.locator("details .source").last()).toHaveText(
    "Built tests.",
  );
  await page.screenshot({
    path: info.outputPath("resume.png"),
    fullPage: true,
  });
  await page.addStyleTag({ content: "html {font-size:200%}" });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});

test("partial sections survive edits, cancellation and rejected output, then review incrementally", async ({
  page,
}) => {
  await start(page, true);
  const text = (s: string) => page.getByText(s, { exact: true });
  const calls: Task[] = [];
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let finish!: () => void;
  const review = new Promise<void>((r) => (finish = r));
  await page.route("**/local-resume", async (route) => {
    const { task } = route.request().postDataJSON();
    calls.push(task);
    if (calls.length === 2) await held;
    if (task.criterion === "Impact") await review;
    await route.fulfill({
      json: {
        usage: { input: 0 },
        feedback:
          task.kind === "review"
            ? { finding: task.criterion + " finding", excerpt: "Built tests." }
            : {
                stories: [
                  calls.length === 3
                    ? { ...story, wording: "Saved 90%." }
                    : story,
                ],
              },
      },
    });
  });
  const dest = page.getByLabel("Destination");
  await dest.selectOption("codex/gpt-6.2-sol");
  await text("Choose experience excerpts").click();
  const checks = page.locator(".section").first().getByRole("checkbox");
  await expect(checks).toHaveCount(2);
  await expect(checks.first()).not.toBeChecked();
  await checks.first().check();
  await text("Preview requests").click();
  await dest.selectOption("claude/claude-sonnet-5-6");
  await expect(text("Approve and send")).toHaveCount(0);
  await text("Choose experience excerpts").click();
  await checks.first().check();
  await checks.last().check();
  await text("Preview requests").click();
  expect(calls).toEqual([]);
  await text("Approve and send").click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls).toEqual([selected, { kind: "import", text: second }]);
  const head = page.locator(".company-head");
  await head.click();
  await text("Edit story").click();
  const wording = page.getByLabel("Resume wording");
  await wording.fill("Built tests for releases.");
  await page.getByLabel(/verified the facts/).check();
  await page.getByLabel("Source excerpt").fill("Designed billing.");
  await expect(page.getByLabel(/verified the facts/)).toBeDisabled();
  await page.getByLabel("Source excerpt").fill("Built tests.");
  await text("Cancel request").click();
  release();
  await expect(page.getByText(/Canceled. Sent text/)).toBeVisible();
  await expect(wording).toHaveValue("Built tests for releases.");
  await expect(head).toHaveAttribute("aria-expanded", "true");
  await text("Choose experience excerpts").click();
  await checks.first().check();
  await text("Preview requests").click();
  await text("Approve and send").click();
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await expect(head).toContainText("1 story");
  await text("Evaluate with runbook").click();
  await checks.first().check();
  await text("Preview requests").click();
  await page.getByLabel("Level").fill("Principal");
  await expect(text("Approve and send")).toHaveCount(0);
  await text("Preview requests").click();
  await text("Approve and send").click();
  await expect(text("Scope finding")).toBeVisible();
  await expect(text("Overall finding")).toHaveCount(0);
  await wording.fill("Built automated tests.");
  finish();
  await expect(text("Overall finding")).toBeVisible();
  await expect(wording).toBeFocused();
  expect(JSON.stringify(calls)).not.toMatch(
    /sam@|SUMMARY|Volunteer|Private summary|automated/,
  );
  await expect(text("Saved in this browser")).toBeVisible();
  await page.reload();
  await expect(text("Overall finding")).toBeVisible();
  await head.click();
  await expect(text("Built automated tests.")).toBeVisible();
});

test("concurrent tabs preserve the unsaved draft through navigation", async ({
  page,
  context,
}) => {
  await start(page);
  const other = await context.newPage();
  await other.goto("/experience");
  await other.getByText("Edit contact").click();
  await page.getByText("Add company").click();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await other.getByLabel("Contact details").fill("Private local note");
  await expect(other.locator("main [role=alert]")).toContainText("Save failed");
  await other.getByRole("link", { name: "Today" }).click();
  await other.getByRole("link", { name: "Experience" }).click();
  await expect(other.getByText("Private local note")).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("sam@example.test", { exact: true }),
  ).toBeVisible();
});

test("read text PDF and Word paragraphs locally without replacing the original", async ({
  page,
}) => {
  const doc = new JSZip();
  doc.file(
    "word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      ["EXPERIENCE", "NORTHWIND", "Built tests."]
        .map((s) => "<w:p><w:r><w:t>" + s + "</w:t></w:r></w:p>")
        .join("") +
      "</w:body></w:document>",
  );
  const content = "BT /F1 12 Tf 20 100 Td (Built tests.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((obj, i) => {
    const position = pdf.length;
    pdf += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
    return String(position).padStart(10, "0") + " 00000 n \n";
  });
  const startXref = pdf.length;
  pdf +=
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets.join("") +
    "trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" +
    startXref +
    "\n%%EOF";
  await page.goto("/experience");
  for (const [name, buffer] of [
    ["sample.pdf", Buffer.from(pdf)],
    ["sample.docx", await doc.generateAsync({ type: "nodebuffer" })],
  ] as const) {
    await page
      .locator("input[type=file]")
      .setInputFiles({ name, buffer, mimeType: "application/octet-stream" });
    await page.getByText("Check extracted text").click();
    await expect(page.locator(".source")).toContainText("Built tests.");
    if (name.endsWith(".docx"))
      expect(await page.locator(".source").textContent()).toContain(
        "NORTHWIND\nBuilt tests.",
      );
    await page.getByText("Save original and continue").click();
    await page.getByText(/Show original resume/).click();
    const file = page.waitForEvent("download");
    await page.getByText("Download original").click();
    expect(await readFile(await (await file).path())).toEqual(buffer);
    await page.getByText("Import another resume").click();
  }
});
