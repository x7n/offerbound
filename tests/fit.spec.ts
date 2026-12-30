import { readFile } from "node:fs/promises";
import { namedProfiles, changeDefault, manageConnections, setDefault, recoverModel } from "./profiles";
import { expect, test, type Page } from "@playwright/test";
import { fitProjection, validateFit, type FitTask } from "../resume/fit";

const posting =
  "Build dashboards. Support 12 teams. Operate Kubernetes clusters.";
const contribution = "Built release dashboards for 12 teams.";
const wording = "Built release dashboards.";
const secondWording = "Created release dashboards.";
const draftWording = "Designed dashboards for releases.";
const edited = "Developed release dashboards for 12 teams.";
const checks = [
  "Build dashboards.",
  "Support 12 teams.",
  "Operate Kubernetes clusters.",
].map((requirement, i) => ({
  requirement,
  status: ["Supported", "Partial evidence", "Evidence missing"][i],
  resume: i === 2 ? -1 : 0,
  experience: i === 2 ? -1 : 0,
  recommendation: [
    "Keep the dashboard example.",
    "Mention the team count.",
    "Add cluster evidence if available.",
  ][i],
}));

test("rejects uncited coverage, invented requirements and private stream fields", () => {
  const task: FitTask = {
    kind: "fit",
    posting,
    evidence: [{ wording, contribution, context: "", outcome: "" }],
  };
  expect(validateFit(task, { checks })).toBeTruthy();
  for (const patch of [
    { resume: -1 },
    { experience: 1 },
    { requirement: "Build APIs" },
    { status: "Evidence missing" },
    { reasoning: "private" },
  ]) {
    expect(
      validateFit(task, { checks: [{ ...checks[0], ...patch }] }),
    ).toBeUndefined();
  }
  const show = fitProjection(task);
  for (const [status, resume] of [
    ["Evidence missing", 0],
    ["Supported", -1],
    ["Partial evidence", -1],
  ]) {
    const row = { requirement: checks[0].requirement, status, resume };
    expect(show({ checks: [row] })).toEqual([]);
    expect(show({ checks: [{ ...checks[0], ...row }, checks[1]] })).toEqual([]);
  }
  expect(show({ checks: [{ ...checks[0], recommendation: " " }] })).toEqual([]);
  expect(show({ checks: [{ requirement: posting }, checks[1]] })).toEqual([]);
  expect(show({ checks: [{ ...checks[0], reasoning: "private" }] })).toEqual(
    [],
  );
  expect(
    show({ checks: [checks[0], { requirement: "Support" }] }),
  ).toHaveLength(1);
});

test("streamed and scored requirements preserve complete quantities and skills", () => {
  const task: FitTask = {
    kind: "fit",
    posting: [
      "- $6 million annual budget. Account for - $9 million in losses.\n",
      "Require 12 years of experience. Maintain 99.5% uptime. Manage 20＋ teams. Achieve ≥ 98% coverage. Oversee ≥$2 million. Limit variance to ≥ − 4 million €.",
      "JavaScript development, C++/C#, .NET, Node.js and Objective-C.",
      "TypeScript and Type. Préparation. 2 years of experiences.",
      "R&D experience, AT&T and Q&A.",
      "Requirements\n- $8 million budget management experience\n+ 12K€+ in savings\n- Managed 25K\n€+ in funding",
      "Variance −\n7%. Budget 30K€\n＋.",
      "Closed 20+ $1M deals.",
      "Budget 80K€+ 5K€. Saved $90K＋\n6K€. Closed 30+ 1M€ deals.",
      "Funding $70K+ $5K. Managed $20K + $8K. Net change was + $4K.",
      "Managed $20K+$5K and 40K€\n＋£6K.",
    ].join(" "),
    evidence: [{ wording, contribution, context: "", outcome: "" }],
  };
  const show = fitProjection(task);
  for (const requirement of [
    "2 years of experience",
    "Require 1",
    "$9 million in losses",
    "8 million budget management experience",
    "12K€",
    "25K", "7%", "30K€", "$20K+", "40K€\n＋",
    "4 million €",
    "$2 million",
    "98% coverage",
    "+ $8K", " + $8K",
    "80K€+", "$90K＋", "Closed 30",
    "80K€+ ", "$90K＋\n", "$70K+ ",
    "Closed 20",
    "Manage 20",
    "Maintain 99",
    "Maintain 99.5",
    "12  years of experience",
    "Java",
    "Script",
    "JavaScript develop",
    "C",
    "C+",
    "NET",
    "Node",
    "js",
    "Objective",
    "Prépar",
    "paration",
    "R",
    "D experience",
    "R&",
    "&D",
    "AT",
    "T",
    "Q",
    "A",
  ]) {
    const result = { checks: [{ ...checks[2], requirement }] };
    expect(show({ checks: [{ requirement }] })).toEqual([]);
    expect(show(result)).toEqual([]);
    expect(validateFit(task, result)).toBeUndefined();
  }
  for (const requirement of [
    "12 years of experience",
    "$6 million annual budget",
    "- $9 million in losses",
    "$8 million budget management experience",
    "12K€+ in savings",
    "25K\n€+ in funding", "−\n7%", "30K€\n＋", "$20K", "40K€",
    "≥ − 4 million €",
    "≥$2 million",
    "≥ 98% coverage",
    "Managed $20K + $8K", "$8K", "+ $4K",
    "80K€", "$90K", "Closed 30+",
    "Closed 20+", "Closed 20+ ",
    "Manage 20＋",
    "Maintain 99.5%",
    "JavaScript",
    "C++",
    "C#",
    ".NET",
    "Node.js",
    "Objective-C",
    "Type",
    "Préparation",
    "R&D",
    "AT&T",
    "Q&A",
  ]) {
    const result = { checks: [{ ...checks[2], requirement }] };
    expect(show(result)).toEqual([{ type: "fit", ...result }]);
    expect(validateFit(task, result)).toEqual(result);
  }
});

test("long posting whitespace keeps arithmetic separate from a signed requirement", () => {
  const requirement = "≤ − 4% variance";
  const task: FitTask = {
    kind: "fit",
    posting: "20%" + " ".repeat(39000) + "+ 5% margin.\n- " + requirement,
    evidence: [{ wording, contribution, context: "", outcome: "" }],
  };
  const result = { checks: [requirement, "5% margin"].map(requirement => ({ ...checks[2], requirement })) };
  expect(validateFit(task, result)).toEqual(result);
  expect(validateFit(task, { checks: [{ ...checks[2], requirement: "4% variance" }] })).toBeUndefined();
});

test("sentence and list separators cannot inflate fit coverage or change displayed skills", () => {
  const variants = [
    "Build dashboards",
    "• Build dashboards!",
    "* Build dashboards",
    "+ Build dashboards",
    "- Build dashboards",
    "1. Build dashboards",
    "12) Build dashboards",
    "(3) Build dashboards",
    "Build  dashboards",
    "Build\n\tdashboards",
  ];
  const task: FitTask = {
    kind: "fit",
    posting: [posting, "R&D, R, C, C#, C++, .NET, NET.", ...variants].join("\n"),
    evidence: [{ wording, contribution, context: "", outcome: "" }],
  };
  for (const requirement of variants) {
    const duplicate = { ...checks[0], requirement };
    const distinct = { checks: [duplicate, checks[2]] };
    expect(validateFit(task, distinct)).toEqual(distinct);
    expect(fitProjection(task)(distinct)).toEqual([{ type: "fit", ...distinct }]);
    for (const pair of [[checks[0], duplicate], [duplicate, checks[0]]]) {
      expect(fitProjection(task)({
        checks: [pair[0], { requirement: pair[1].requirement }],
      })).toEqual([]);
      const result = { checks: [...pair, checks[2]] };
      expect(fitProjection(task)(result)).toEqual([]);
      expect(validateFit(task, result)).toBeUndefined();
    }
  }
  const result = {
    checks: ["R&D", "R", "C", "C#", "C++", ".NET", "NET.", "• Build dashboards!"]
      .map((requirement) => ({ ...checks[0], requirement })),
  };
  expect(fitProjection(task)(result)).toEqual([{ type: "fit", ...result }]);
  expect(validateFit(task, result)).toEqual(result);
});

async function expectFitDefault(page: Page, named = false) {
  await expect(page.getByLabel("Fit agent and model")).toHaveCount(0);
  await expect(page.locator(".fit")).toContainText(
    named ? "Default model · Preferred · Codex · gpt-6.2-sol" : "Default model · Codex · gpt-6.2-sol",
  );
}

async function setup(page: Page, upload = false, named = false) {
  await page.goto("/experience");
  const outcome = "Improved. ".repeat(799).trim();
  const text = [
    "Casey Chen",
    "private@example.test",
    "Experience",
    "Cedar Labs",
    "Software Engineer",
    "2020 - Present",
    "- " + contribution + (upload ? " " + outcome : ""),
    upload ? "- Supported product teams." : "- Updated release notes.",
  ].join("\n");
  if (upload) {
    await page.locator("input[type=file]").setInputFiles({
      name: "casey.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(text),
    });
  } else {
    await page.getByRole("button", { name: "Paste text", exact: true }).click();
    await page.getByLabel("Paste resume").fill(text);
    await page.getByText("Scan text").click();
  }
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  async function approveStory(title: string, text: string, longOutcome = false) {
    const head = page.locator(".company-head");
    await expect(head).toBeVisible();
    if ((await head.getAttribute("aria-expanded")) === "false")
      await head.click();
    await page.getByText("Edit story", { exact: true }).first().click();
    await page.getByLabel("Story title").fill(title);
    await page.getByLabel("Resume wording").fill(text);
    if (longOutcome) {
      await page.getByRole("textbox", { name: "Contribution", exact: true }).fill(contribution);
      await page.getByLabel("Outcome", { exact: true }).fill(outcome);
    }
    await page.getByText("Done editing", { exact: true }).click();
    await page.getByLabel(/verified the facts/).first().check();
  }
  await approveStory("Release dashboards", wording, upload);
  if (upload) await page.getByLabel(/verified the facts/).nth(1).check();
  await page.getByText("Save as a resume", { exact: true }).click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.getByLabel("Resume name").fill("Second snapshot");
  await approveStory("Team dashboards", secondWording);
  await page.getByText("Save version", { exact: true }).click();
  await page.getByText("Open resume").click();
  await page.getByRole("button", { name: "Resume tools", exact: true }).click();
  await page.getByLabel("Resume name").fill("Private draft");
  await approveStory("Draft dashboards", draftWording);
  await expect(
    page.getByText("Saved in this browser", { exact: true }),
  ).toBeVisible();
  const openingId = await page.evaluate((posting) => {
    const role = crypto.randomUUID(),
      id = crypto.randomUUID();
    localStorage.setItem(
      "offerbound.plan.v2",
      JSON.stringify({
        companies: [
          {
            id: crypto.randomUUID(),
            name: "Harbor Labs",
            roles: [{ id: role, title: "Engineer", level: "", location: "" }],
            openings: [
              {
                id,
                role,
                title: "Engineer",
                date: "2026-01-01",
                source: "Job board",
                description: posting,
              },
            ],
          },
        ],
        selected: null,
        attempts: [],
        connections: ["codex"],
        profiles: [{ id: "codex", name: "Codex", provider: "codex", engine: "gpt-6.2-sol" }],
        defaultProfile: "codex",
        tests: [
          {
            id: crypto.randomUUID(),
            date: new Date().toISOString(),
            provider: "codex",
            engine: "gpt-6.2-sol",
            outcome: "Completed",
            usage: {},
          },
        ],
      }),
    );
    return id;
  }, upload ? posting + "界".repeat(18000) : posting);
  if (named) await namedProfiles(page);
  await page.goto("/openings");
  await page.getByText("Check resume fit").click();
  await page.getByLabel("Saved resume version").selectOption({ index: 1 });
  await expectFitDefault(page, named);
  await expect(page.locator(".fit h3").first()).toContainText(
    upload ? "casey.txt · Version 1" : "Pasted resume · Version 1",
  );
  await expect(page.locator(".fit option:checked").first()).toContainText(
    upload ? "casey.txt" : "Pasted resume",
  );
  return openingId;
}

async function snapshots(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("offerbound-resumes");
      req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction(["versions", "drafts", "originals"]);
    const originals = tx.objectStore("originals").getAll();
    const versions = tx.objectStore("versions").getAll();
    const drafts = tx.objectStore("drafts").getAll();
    await new Promise<void>((resolve) => {
      tx.oncomplete = () => resolve();
    });
    db.close();
    return {
      versions: versions.result,
      drafts: drafts.result,
      sources: originals.result.map(({ text, file }) => ({
        text,
        file: file?.name,
      })),
    };
  });
}

const live = process.env.OFFERBOUND_LIVE === "1";
test("review a saved version, confirm an edit and recheck only the separate copy", async ({
  page,
}, info) => {
  test.setTimeout(live ? 240000 : 45000);
  const calls: FitTask[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/local-resume")) calls.push(r.postDataJSON().task);
  });
  if (!live)
    await page.route("**/local-resume", (route) =>
      route.fulfill({
        contentType: "application/x-ndjson",
        body:
          JSON.stringify({
            type: "complete",
            data: { feedback: { checks }, usage: {} },
          }) + "\n",
      }),
    );
  const openingId = await setup(page);
  const before = await snapshots(page);
  const original = before.versions.find((v) => v.name === "Pasted resume");
  const versionId = original.versionId;
  const second = before.versions.find((v) => v.name === "Second snapshot");
  expect(second.companies[0].roles[0].stories[0]).toMatchObject({
    approved: true,
    wording: secondWording,
    title: "Team dashboards",
  });
  expect(before.drafts[0].companies[0].roles[0].stories[0]).toMatchObject({
    approved: true,
    wording: draftWording,
    title: "Draft dashboards",
  });
  const expectedTask = {
    kind: "fit",
    posting,
    evidence: [{ wording, contribution, context: "", outcome: "" }],
  };
  const preview = page.locator(".fit pre.response");
  expect(JSON.parse((await preview.textContent())!)).toEqual(expectedTask);
  expect(calls).toHaveLength(0);
  await page.getByText("Approve and send").click();
  const score = page.getByText(/% evidence coverage/);
  await expect(score).toBeVisible({ timeout: 100000 });
  expect(calls[0]).toEqual(expectedTask);
  if (!live) {
    await expect(score).toHaveText("50% evidence coverage");
    await expect(page.locator(".fit .section[role=status]")).toContainText(
      "First requirement with missing evidence · Operate Kubernetes clusters.",
    );
    await expect(
      page.getByText("Partial evidence", { exact: true }),
    ).toBeVisible();
  }
  await expect(
    page.getByText("Evidence missing", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByLabel("Proposed wording")).toHaveValue(contribution);
  await page.locator(".fit").screenshot({ path: info.outputPath("fit.png") });
  const include = page.getByLabel(/I verified this change/);
  await include.check();
  await page.getByLabel("Proposed wording").fill("Built 100 dashboards.");
  await expect(include).toBeDisabled();
  await page.getByLabel("Proposed wording").fill(edited);
  await expect(include).not.toBeChecked();
  await include.check();
  await page.getByText("Save tailored version").click();
  await expect(page.getByText(/Tailored version saved/)).toBeVisible();
  await expectFitDefault(page);
  await expect(page.locator(".fit h3").first()).toContainText(
    "(tailored) · Version 1",
  );
  await expect(score).toHaveCount(0);
  const after = await snapshots(page);
  expect(after.versions).toHaveLength(3);
  expect(after.versions).toEqual(expect.arrayContaining(before.versions));
  expect(after.drafts).toEqual(expect.arrayContaining(before.drafts));
  const copy = after.versions.find((v) => v.resumeId !== original.resumeId);
  const copyId = copy.versionId;
  expect(copy.tailoredFrom).toMatchObject({
    openingId,
    resumeId: original.resumeId,
    versionId,
  });
  expect(copy.resumeId).not.toBe(original.resumeId);
  expect(copy.companies[0].roles[0].stories[0]).toMatchObject({
    title: "Release dashboards",
    wording: edited,
    approved: true,
  });
  const recheck = {
    ...expectedTask,
    evidence: [{ ...expectedTask.evidence[0], wording: edited }],
  };
  expect(JSON.parse((await preview.textContent())!)).toEqual(recheck);
  expect(calls).toHaveLength(1);
  await page.getByText("Approve and send").click();
  await expect(score).toBeVisible({ timeout: 100000 });
  expect(calls[1]).toEqual(recheck);
  const receipts = page.locator(".fit .receipt");
  await expect(receipts).toHaveCount(2);
  await expect(receipts.first()).toContainText(copyId.slice(0, 8) + " · Completed");
  await expect(receipts.last()).toContainText(versionId.slice(0, 8) + " · Completed");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.getByText("View application options").click();
  await page.getByText("Record application").click();
  const picker = page.getByLabel("Resume submitted");
  const option = picker.locator("option").filter({ hasText: "Tailored for this opening" });
  await expect(option).toContainText(copyId.slice(0, 8));
  await picker.selectOption({ label: await option.innerText() });
  await page.getByLabel("I applied externally").check();
  await page.getByText("Save application").click();
  await page.getByText("Application recorded").click();
  const sent = page.getByRole("link", { name: new RegExp(copyId.slice(0, 8)) });
  await expect(sent).toBeVisible();
  const detail = page.url();
  await page.goto("/experience");
  const tailored = page.getByRole("article").filter({ hasText: /Tailored from Pasted resume/ });
  await tailored.getByText("Open resume").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByLabel("Resume name").fill("Newer draft");
  await page.getByText("Save version", { exact: true }).click();
  await expect(page.getByText(/Version 2 saved/)).toBeVisible();
  await page.goto(detail);
  await sent.click();
  await expect(page.getByRole("heading", { name: "Submitted resume" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("article", { name: "Version 1" })).toContainText(edited);
  await expect(page.getByText("Newer draft")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("resume")).toBe(copy.resumeId);
  expect(new URL(page.url()).searchParams.get("version")).toBe(copyId);
  if (!live) {
    const snapshot = page.getByRole("article", { name: "Version 1" });
    async function download(name: string) {
      const file = page.waitForEvent("download");
      await snapshot.getByRole("button", { name }).click();
      return (await file).path();
    }
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await getDocument({
      data: new Uint8Array(await readFile(await download("Download PDF"))),
    }).promise;
    expect(pdf.numPages).toBe(1);
    const { items } = await (await pdf.getPage(1)).getTextContent();
    const pdfText = items.map(item => "str" in item ? item.str : "").join(" ");
    const mammoth = await import("mammoth");
    const word = await mammoth.extractRawText({ path: await download("Download Word") });
    for (const text of [pdfText, word.value]) {
      expect(text).toContain(edited);
      for (const excluded of [wording, secondWording, draftWording, contribution,
        original.resumeId, versionId, openingId, copy.tailoredFrom.label, "Pasted resume"])
        expect(text).not.toContain(excluded);
    }
  }
  await page.getByText("Back to application", { exact: true }).click();
  await expect(page).toHaveURL(detail);
  await expect(sent).toBeVisible();
});

if (!live)
  test("cancel, retry and discard a stale response on version change", async ({
    page,
  }) => {
    await setup(page);
    await page.evaluate((checks) => {
      const original = window.fetch;
      let first = true;
      window.fetch = async (url, options) => {
        if (!first || url !== "/local-resume") return original(url, options);
        first = false;
        const stream = new ReadableStream({
          start(controller) {
            const event = {
              type: "fit",
              checks: [
                checks[0],
                {
                  requirement: "Support 12 teams.",
                  resume: 0,
                  recommendation: "Mention the team",
                },
              ],
            };
            controller.enqueue(
              new TextEncoder().encode(JSON.stringify(event) + "\n"),
            );
            options?.signal?.addEventListener("abort", () =>
              controller.error(new Error("Canceled")),
            );
          },
        });
        return new Response(stream, {
          headers: { "Content-Type": "application/x-ndjson" },
        });
      };
    }, checks);
    const delayed = Promise.withResolvers<void>();
    await page.route("**/local-resume", async (route) => {
      await delayed.promise;
      await route.fulfill({
        contentType: "application/x-ndjson",
        body:
          JSON.stringify({
            type: "complete",
            data: { feedback: { checks }, usage: {} },
          }) + "\n",
      });
    });
    await page.getByText("Approve and send").click();
    await expect(page.locator(".fit .running")).toContainText(
      "Mention the team",
    );
    await expect(page.locator(".fit article").first()).toContainText(
      "Keep the dashboard example.",
    );
    await expect(page.getByText(/% evidence coverage/)).toHaveCount(0);
    await page.getByText("Cancel check").click();
    const canceled = page.locator(".fit .receipt");
    await expect(canceled).toContainText("Canceled");
    await expect(canceled).toContainText("Cost Unreported");
    const retry = page.waitForRequest("**/local-resume");
    await page.getByText("Retry", { exact: true }).click();
    await retry;
    await expect(page.locator(".fit .running")).toBeVisible();
    await page.getByLabel("Saved resume version").selectOption({ index: 2 });
    delayed.resolve();
    await expectFitDefault(page);
    await expect(page.locator(".fit h3").first()).toContainText(
      "Second snapshot · Version 2",
    );
    await expect(page.getByText(/% evidence coverage/)).toHaveCount(0);
  });

test("shorten crossed proposals before saving a text-only, edited copy", async ({
  page,
}) => {
  test.setTimeout(45000);
  const crossed = [
    { ...checks[0], experience: 1 },
    { ...checks[1], resume: 1 },
  ];
  await page.route("**/local-resume", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({
        type: "complete",
        data: { feedback: { checks: crossed }, usage: {} },
      }) + "\n",
    }),
  );
  await setup(page, true);
  await page.getByText("Approve and send").click();
  await expect(page.getByText(/First requirement with partial evidence/)).toBeVisible();
  const proposals = page.locator(".fit section").filter({ hasText: "Suggested wording" });
  await expect(proposals.locator("strong")).toHaveText([
    "Build dashboards.",
    "Support 12 teams.",
  ]);
  await expect(proposals).toContainText("keeps the original text in this browser");
  await expect(proposals).toContainText("Shorten this wording to 8000");
  const include = page.getByLabel(/I verified this change/).nth(1);
  await expect(include).toBeDisabled();
  const field = page.getByLabel("Proposed wording").nth(1);
  await field.fill("界".repeat(2000));
  await include.check();
  const save = page.getByText("Save tailored version");
  await expect(save).toBeDisabled();
  await expect(proposals.getByRole("alert")).toContainText("exceed the recheck limit");
  await field.fill(edited);
  await include.check();
  await save.click();
  await expect(page.getByText(/Tailored version saved/)).toBeVisible();
  await expectFitDefault(page);
  await expect(page.locator(".fit h3").first()).toContainText("(tailored)");
  const { sources } = await snapshots(page);
  expect(sources).toHaveLength(2);
  expect(sources.find((s) => s.file === "casey.txt")?.text).toContain(contribution);
  expect(sources.find((s) => !s.file)?.text).toContain(contribution);
  crossed[1].status = "Supported";
  await page.getByText("Approve and send").click();
  await expect(page.getByText("100% evidence coverage")).toBeVisible();
  await expect(page.getByText("What to improve first")).toHaveCount(0);
  await page.goto("/experience");
  await page.locator(".resume-row").filter({ hasText: "Tailored from" })
    .getByText("Open resume").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.getByLabel("Resume name")).toHaveValue("Engineer (tailored)");
  await expect(page.getByText("Scan saved original")).toHaveCount(0);
});

test("a late tailored save keeps the newer version selected", async ({ page }) => {
  await page.route("**/local-resume", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({
        type: "complete",
        data: { feedback: { checks }, usage: {} },
      }) + "\n",
    }),
  );
  await setup(page);
  await page.getByText("Approve and send").click();
  await page.getByLabel(/I verified this change/).check();
  const picker = page.getByLabel("Saved resume version");
  const next = await page.getByText("Save tailored version").evaluate((save) => {
    const versions = document.querySelector<HTMLSelectElement>(".fit select")!;
    if (!(save instanceof HTMLButtonElement)) throw Error();
    save.click();
    versions.selectedIndex = 2;
    versions.dispatchEvent(new Event("change", { bubbles: true }));
    return versions.options[2].value;
  });
  await expect(picker.locator("option")).toHaveCount(4);
  await expect(picker).toHaveValue(next);
  await expectFitDefault(page);
  await expect(page.locator(".fit h3").first()).toContainText("Second snapshot");
  await expect(page.getByText(/Tailored version saved/)).toHaveCount(0);
});

test("fit uses the Claude default but requires fresh approval after a successful retest", async ({ page, context }) => {
  await setup(page, false, true);
  const settings = await context.newPage();
  await settings.route("**/local-assessment", (route) =>
    route.fulfill({ json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} } }),
  );
  await settings.goto("/agents");
  await settings.getByText("Connect Claude Code", { exact: true }).click();
  await manageConnections(settings);
  await expect(settings.getByText("Test Claude Code")).toBeVisible();
  await setDefault(settings, "Claude Code");
  await expect(page.locator(".fit")).toContainText("Default model · Claude Code");
  const calls: string[] = [];
  await page.route("**/local-resume", (route) => {
    calls.push(route.request().postDataJSON().provider);
    return route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({ type: "complete", data: { feedback: { checks }, usage: {} } }) + "\n",
    });
  });
  const approve = page.getByText("Approve and send");
  const result = page.getByText("50% evidence coverage");
  await approve.click();
  await expect(result).toBeVisible();
  await settings.getByText("Test Claude Code", { exact: true }).click();
  await expect(approve).toBeVisible();
  await expect(result).toHaveCount(0);
  await expect(page.locator(".fit")).toContainText("Default model · Claude Code");
  await expect(page.getByText(/One call to Claude Code/)).toBeVisible();
  expect(calls).toEqual(["claude"]);
  await approve.click();
  await expect(result).toBeVisible();
  expect(calls).toEqual(["claude", "claude"]);
  await expect(page.locator(".fit .receipt")).toHaveCount(2);
});

test("fit usage stays with each attempt until the picker closes", async ({ page }) => {
  await setup(page, false, true);
  await changeDefault(page);
  await expect(page.getByText(/One call to Alternate · Codex/)).toBeVisible();
  const requests: object[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/local-resume")) requests.push(r.postDataJSON());
  });
  const before = await snapshots(page);
  const version = before.versions.find(v => v.name === "Pasted resume").versionId;
  const events = [
    { type: "failed", usage: { input: 42, cacheRead: 0, cost: 0.01 } },
    {
      type: "complete",
      data: {
        feedback: { checks },
        usage: { input: 70, output: 15, cacheWrite: 3, cost: 0 },
      },
    },
  ];
  await page.route("**/local-resume", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify(events.shift()) + "\n",
    }),
  );
  await page.getByText("Approve and send").click();
  const receipts = page.locator(".fit .receipt");
  const failed = receipts.filter({ hasText: "Failed" });
  await expect(failed).toContainText("Input 42 · Output Unreported tokens (partial)");
  await expect(failed).toContainText("Cache read 0 · Cache write Unreported");
  await expect(failed).toContainText("Cost $0.01");
  await page.getByText("Retry", { exact: true }).click();
  await expect(receipts).toHaveCount(2);
  const completed = receipts.filter({ hasText: "Completed" });
  await expect(completed).toContainText("Input 70 · Output 15 tokens");
  await expect(completed).toContainText("Cache read Unreported · Cache write 3");
  await expect(completed).toContainText("Cost $0 ·");
  const other = await page.context().newPage();
  await other.goto("/agents");
  await recoverModel(other);
  await expect(page.getByText("Approve and send")).toBeVisible();
  await expect(page.getByText(/% evidence coverage/)).toHaveCount(0);
  await expect(page.getByText(/One call to Alternate · Codex/)).toBeVisible();
  const versions = page.getByLabel("Saved resume version");
  await versions.selectOption("");
  await expect(page.getByText("Approve and send")).toHaveCount(0);
  await versions.selectOption({ index: 2 });
  await expect(page.getByText(/One call to Alternate · Codex/)).toBeVisible();
  expect(requests).toHaveLength(2);
  for (const request of requests)
    expect(Object.keys(request).sort()).toEqual(["engine", "provider", "task"]);
  for (const receipt of [failed, completed]) {
    await expect(receipt).toContainText("Pasted resume · Version 1 · " + version.slice(0, 8));
    await expect(receipt).toContainText("Alternate · Codex · Requested gpt-6.2-sol");
  }
  expect(await snapshots(page)).toEqual(before);
  await page.getByText("Close fit review").click();
  await page.getByText("Check resume fit").click();
  await expect(page.getByLabel("Saved resume version")).toBeVisible();
  await expect(page.getByText("Approve and send")).toHaveCount(0);
  await expect(receipts).toHaveCount(0);
});

test("deleting a resume discards its existing and late fit receipts only", async ({ page }) => {
  test.setTimeout(45000);
  await setup(page);
  const picker = page.getByLabel("Saved resume version");
  const base = await picker.inputValue();
  await page.route("**/local-resume", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: JSON.stringify({
        type: "complete",
        data: { feedback: { checks }, usage: { input: 42 } },
      }) + "\n",
    }),
  );
  await page.getByText("Approve and send").click();
  await page.getByLabel(/I verified this change/).check();
  await page.getByText("Save tailored version").click();
  await expect(page.getByText(/Tailored version saved/)).toBeVisible();
  await expectFitDefault(page);
  await expect(page.locator(".fit h3").first()).toContainText("(tailored)");
  const copy = await picker.inputValue();
  const tailored = (await snapshots(page)).versions.find(v => v.tailoredFrom);
  await page.getByText("Approve and send").click();
  const receipts = page.locator(".fit .receipt");
  await expect(receipts).toHaveCount(2);
  await picker.selectOption(base);
  await expectFitDefault(page);
  const other = await page.context().newPage();
  await other.goto("/experience");
  await other.locator(".resume-row").filter({ hasText: "Private draft" })
    .getByText("Open resume").click();
  await other.getByText("Resume tools", { exact: true }).click();
  const pending = Promise.withResolvers<void>();
  await page.route("**/local-resume", async (route) => {
    await pending.promise;
    await route.abort();
  });
  const sent = page.waitForRequest("**/local-resume");
  await page.getByText("Approve and send").click();
  await sent;
  const aborted = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().endsWith("/local-resume"),
  });
  await other.getByText("Delete resume").click();
  await other.getByText("Delete permanently").click();
  await expect(page.locator(".fit h3")).toHaveCount(0);
  pending.resolve();
  await aborted;
  await expect(page.getByText("Approve and send")).toHaveCount(0);
  await picker.selectOption(copy);
  await expectFitDefault(page);
  await expect(page.locator(".fit h3").first()).toContainText("(tailored)");
  await expect(receipts).toHaveCount(1);
  await expect(receipts).toContainText(tailored.versionId.slice(0, 8) + " · Completed");
  await expect(page.locator(".fit")).not.toContainText("Pasted resume");
});

test("capture prioritizes the matching result and preserves fit across model tests", async ({ page }) => {
  test.setTimeout(60000);
  await setup(page);
  const pending = Promise.withResolvers<void>();
  await page.route("**/local-resume", async (route) => {
    await pending.promise;
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: [
        { type: "fit", checks },
        { type: "complete", data: { feedback: { checks }, usage: {} } },
      ].map((event) => JSON.stringify(event) + "\n").join(""),
    });
  });
  const url = "https://job-boards.greenhouse.io/harbor/jobs/123";
  await page.route("https://boards-api.greenhouse.io/v1/boards/harbor/jobs/123", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        id: 123, absolute_url: url, company_name: "Cedar Labs",
        title: "Platform Engineer", content: posting,
      },
    }),
  );
  const original = page.locator(".fit");
  const sent = page.waitForRequest("**/local-resume");
  await original.getByText("Approve and send").click();
  await sent;
  const input = page.getByLabel("Paste a job URL");
  const first = page.locator(".intake > article.record").first();
  await input.fill("https://example.org/pending");
  await input.press("Enter");
  await expect(first).toContainText("Needs retry");
  await input.fill(url);
  await input.press("Enter");
  await expect(page.getByText("Opening saved.")).toBeVisible();
  await expect(first).toContainText("Platform Engineer");
  pending.resolve();
  await expect(original.getByText("50% evidence coverage")).toBeVisible();
  await page.getByText("Close fit review").click();

  const captured = page.locator("article.record").filter({ hasText: "Platform Engineer" });
  await captured.getByText("Check resume fit").click();
  const picker = captured.getByLabel("Saved resume version");
  await picker.selectOption({ index: 1 });
  const version = await picker.inputValue();
  await expectFitDefault(page);
  await captured.getByText("Approve and send").click();
  const proposal = captured.getByLabel("Proposed wording");
  await proposal.fill(edited);
  await input.fill("https://example.org/another");
  await input.press("Enter");
  await expect(first).toContainText("https://example.org/another");
  await input.fill("https://example.org/pending");
  await input.press("Enter");
  await expect(first).toContainText("https://example.org/pending");
  await input.fill(url);
  await input.press("Enter");
  await expect(page.getByText("Already saved.")).toBeVisible();
  await expect(first).toContainText("Platform Engineer");
  await expect(picker).toHaveValue(version);
  await expect(proposal).toHaveValue(edited);
  await expect(captured.getByText("50% evidence coverage")).toBeVisible();
  await expect(captured.locator(".receipt")).toHaveCount(1);
  await captured.getByRole("link", { name: "Change in Settings" }).click();
  await page.getByLabel("Default agent and model").selectOption("");
  await page.goBack();
  await expect(proposal).toHaveValue(edited);
  await expect(captured.getByText("Approve and send")).toHaveCount(0);
  await captured.getByRole("link", { name: "Settings" }).click();
  await setDefault(page, "Codex");
  await page.goBack();
  await expect(proposal).toHaveValue(edited);
  await expect(captured.getByText("Approve and send")).toBeVisible();
  await expect(captured.locator(".receipt")).toHaveCount(1);

  const other = await page.context().newPage();
  await other.goto("/agents");
  await other.evaluate(() => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.tests.unshift({
      ...plan.tests[0],
      id: crypto.randomUUID(),
      date: new Date(Date.parse(plan.tests[0].date) + 1000).toISOString(),
      engine: "gpt-6.2-astra",
    });
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await expect(captured).toContainText("Default model · Codex · gpt-6.2-sol");
  await expect(proposal).toHaveValue(edited);
  await other.evaluate(() => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.profiles[0].engine = "gpt-6.2-astra";
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await expect(proposal).toHaveValue(edited);
  await expect(captured.getByText("50% evidence coverage")).toHaveCount(0);
  await expect(captured.getByText("Approve and send")).toBeVisible();
  await other.evaluate(() => {
    const key = "offerbound.plan.v2";
    const plan = JSON.parse(localStorage.getItem(key)!);
    plan.tests.shift();
    localStorage.setItem(key, JSON.stringify(plan));
  });
  await expect(captured).toContainText("Choose a tested default");
  await expect(proposal).toHaveValue(edited);
  await expect(captured.getByText("Approve and send")).toHaveCount(0);
});

for (const change of ["opening", "model test", "connection", "model recovery"]) {
  test(`fit rejects a result after a changed ${change}`, async ({ page }) => {
    const recovery = change === "model recovery";
    await setup(page, false, recovery);
    if (recovery) await changeDefault(page);
    await page.route("**/local-resume", async (route) => {
      if (recovery) await recoverModel(page);
      else await page.evaluate((change) => {
        const key = "offerbound.plan.v2";
        const plan = JSON.parse(localStorage.getItem(key)!);
        if (change === "opening")
          plan.companies[0].openings[0].description += " Additional requirement.";
        else if (change === "model test") plan.tests[0].id = crypto.randomUUID();
        else plan.connections = [];
        localStorage.setItem(key, JSON.stringify(plan));
      }, change);
      await route.fulfill({
        contentType: "application/x-ndjson",
        body: JSON.stringify({
          type: "complete",
          data: { feedback: { checks }, usage: {} },
        }) + "\n",
      });
    });
    await page.getByText("Approve and send").click();
    await expect(page.locator(".fit .receipt")).toContainText("Failed");
    await expect(page.getByText(/% evidence coverage/)).toHaveCount(0);
    await expect(page.getByLabel("Proposed wording")).toHaveCount(0);
  });
}

test("tailoring another story keeps confirmed answers locally and metrics after restore", async ({ page, browser }) => {
  const mockFit = (target: Page) => target.route("**/local-resume", route => route.fulfill({
    contentType: "application/x-ndjson",
    body: JSON.stringify({ type: "complete", data: { feedback: { checks }, usage: {} } }) + "\n",
  }));
  await mockFit(page);
  await setup(page);
  const plan = await page.evaluate(() => localStorage.getItem("offerbound.plan.v2")!);
  const id = await page.getByLabel("Saved resume version").inputValue();
  const verified = "Updated release notes. Received 20+ 5-star reviews, handled 5K＋ requests and reduced delays by 20%+. Maintained ≥99.9% uptime. Saved ≥$2 million. Net change was ≤ − 3 million €. Variance was ≤ − 4%. Managed 20K€+.";
  await page.evaluate(async ({ id, verified }) => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const request = indexedDB.open("offerbound-resumes");
      request.onsuccess = () => resolve(request.result);
    });
    const tx = db.transaction("versions", "readwrite");
    const versions = tx.objectStore("versions");
    const key = JSON.parse(id);
    const selected = versions.get(key);
    selected.onsuccess = () => {
      const version = selected.result;
      const story = version.companies[0].roles[0].stories[1];
      Object.assign(story, {
        detected: false, wording: verified, approved: true,
        confirmation: { wording: verified, answer: "Private explanation: received 20+ 5-star reviews, handled 5K＋ requests and reduced delays by 20%+ for 55 clients. Maintained ≥ 99.9% uptime. Saved ≥ $2 million. Net change was ≤−3 million €. Variance was ≤ − 4%. Managed 20K€+." },
      });
      versions.put(version, key);
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, { id, verified });
  await page.reload();
  await page.getByText("Check resume fit").click();
  await page.getByLabel("Saved resume version").selectOption(id);
  await expectFitDefault(page);
  const preview = page.locator(".fit pre.response");
  await expect(preview).toContainText(verified);
  await page.getByText("Approve and send").click();
  await page.getByLabel(/I verified this change/).check();
  await expect(page.getByText("Save tailored version")).toBeDisabled();
  await expect(preview).not.toContainText("confirmation");
  await expect(page.locator(".fit li").filter({ hasText: verified })).toContainText("confirmed answers");
  await page.getByLabel("Keep these confirmed answers").check();
  await page.getByText("Save tailored version").click();
  await expect(page.getByText(/Tailored version saved/)).toBeVisible();
  await expectFitDefault(page);
  await expect(page.locator(".fit h3").first()).toContainText("(tailored) · Version 1");
  await expect(preview).toContainText(verified);
  await expect(preview).not.toContainText("confirmation");
  await page.goto("/experience");
  await page.getByRole("article").filter({ hasText: /Tailored from Pasted resume/ }).getByText("Open resume").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.locator("section").filter({ has: page.getByRole("heading", { name: "Approved wording" }) }).locator(".source").last()).toContainText(verified);

  await page.goto("/agents");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const raw = await readFile(await (await download).path(), "utf8");
  expect(raw).not.toContain("Private explanation");
  expect(raw).not.toContain("55 clients");
  const snapshot = JSON.parse(raw);
  const tailored = snapshot.versions.find((row: { tailoredFrom?: unknown }) => row.tailoredFrom);
  const evidence = tailored.companies[0].roles[0].stories[1].confirmation;
  const expectedMetrics = ["20+", "5", "5K＋", "20%+", "≥99.9%", "≥$2 million", "≤ − 3 million €", "≤ − 4%", "20K€+"];
  expect(evidence).toEqual({ wording: verified, metrics: expectedMetrics });
  const fresh = await browser.newPage();
  try {
    await mockFit(fresh);
    await fresh.goto("/agents");
    await fresh.evaluate(plan => localStorage.setItem("offerbound.plan.v2", plan), plan);
    await fresh.reload();
    const metrics = evidence.metrics;
    for (const [index, value] of [[0, "20"], [0, "21%"], [0, "Private explanation: 20+"], [4, "99.9%"], [5, "$2 million"], [5, "2 million"], [6, "3 million €"], [7, "4%"], [8, "20K€"]] as const) {
      evidence.metrics = metrics.with(index, value);
      await fresh.getByLabel("Backup file").setInputFiles({
        name: "invalid.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(snapshot)),
      });
      await expect(fresh.getByText(/Invalid or unknown records/)).toBeVisible();
    }
    await fresh.getByLabel("Backup file").setInputFiles({
      name: "test.json", mimeType: "application/json", buffer: Buffer.from(raw),
    });
    await fresh.getByLabel("I confirm the changes").check();
    await fresh.getByRole("button", { name: "Restore backup" }).click();
    await expect(fresh.getByText(/Restore complete/)).toBeVisible();
    const again = fresh.waitForEvent("download");
    await fresh.getByRole("button", { name: "Download backup" }).click();
    const restored = JSON.parse(await readFile(await (await again).path(), "utf8"));
    expect(restored.versions).toEqual(JSON.parse(raw).versions);
    await fresh.goto("/experience");
    await fresh.getByRole("article").filter({ hasText: /Tailored from Pasted resume/ }).getByText("Open and edit").click();
    await fresh.locator(".company-head").click();
    const approvals = fresh.getByLabel(/verified the facts/);
    await expect(approvals).toHaveCount(2);
    for (const approval of await approvals.all()) {
      await expect(approval).not.toBeChecked();
      await approval.check();
    }
    const approved = fresh.locator("section").filter({
      has: fresh.getByRole("heading", { name: "Approved wording" }),
    }).locator(".source").last();
    await expect(approved).toContainText(verified);
    await fresh.getByText("Save version", { exact: true }).click();
    await expect(fresh.getByText(/Version 2 saved/)).toBeVisible();
    const reviewed = (await snapshots(fresh)).versions.find(v =>
      v.resumeId === tailored.resumeId && v.versionId !== tailored.versionId);
    await fresh.goto("/openings");
    await fresh.getByText("Check resume fit").click();
    await fresh.getByLabel("Saved resume version").selectOption(JSON.stringify([reviewed.resumeId, reviewed.versionId]));
    await expectFitDefault(fresh);
    const restoredPreview = fresh.locator(".fit pre.response");
    await expect(restoredPreview).toContainText(verified);
    await expect(restoredPreview).not.toContainText("confirmation");
    await fresh.getByText("Approve and send").click();
    await fresh.getByLabel("Proposed wording").fill("Developed dashboards for 12+ teams.");
    await expect(fresh.getByLabel(/I verified this change/)).toBeDisabled();
    await fresh.getByLabel("Proposed wording").fill(edited);
    await fresh.getByLabel(/I verified this change/).check();
    const save = fresh.getByText("Save tailored version");
    await expect(save).toBeDisabled();
    await expect(fresh.locator(".fit li").filter({ hasText: verified })).toContainText("restored metrics");
    await fresh.getByLabel("Keep these restored metrics").check();
    await save.click();
    await expect(fresh.getByText(/Tailored version saved/)).toBeVisible();
    await expectFitDefault(fresh);
    await expect(restoredPreview).toContainText(edited);
    await expect(restoredPreview).toContainText(verified);
    const copy = (await snapshots(fresh)).versions.find(v => v.tailoredFrom?.versionId === reviewed.versionId);
    const [changed, unchanged] = copy.companies[0].roles[0].stories;
    expect(changed.wording).toBe(edited);
    expect(unchanged.approved).toBe(true);
    expect(unchanged.confirmation).toEqual({ wording: verified, metrics: expectedMetrics });
    await fresh.goto("/experience");
    await fresh.getByRole("article").filter({ hasText: /Tailored from Engineer/ }).getByText("Open and edit").click();
    await expect(approved).toContainText(verified);
  } finally {
    await fresh.close();
  }
});
