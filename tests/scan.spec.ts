import { normalizeImport, placeStory, reviewDocument } from "../resume/recognition";
import { rewriteFile, versions } from "../resume/documents";
import { connectSyntheticAgents, manageConnections, setDefault, switchToClaude } from "./profiles";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  acceptedRows,
  validateScan,
  resolveScan,
  fieldsFor,
  scanRequest,
  scanStoryCount,
  scanTask,
  type ScanTask,
} from "../resume/scan";
import { prepare } from "../resume/Sharing";
import { restoredOriginal } from "../backup/resumes";
import { roleBlocks, roleLines, runbook, validateOutput } from "../resume/protocol";
import { applyScan } from "../resume/Scanning";
import { completeReviewStory, completeRewriteFacts, isImportedStory, linkFinding, reviewStories } from "../resume/evaluation";
import { approvedText, appendSection, sourceChecks, confirmedStories, localCompanies, type Draft } from "../resume/store";
import { readTemplate } from "../resume/template";
import { observe, project } from "../local/progress";

const work =
  "Cedar Labs\nSenior Software Engineer\nMarch 2021 – Present\n- Built a release dashboard for 12 teams and\n  the operations group across regions";
const source = [
  "Ada Moreno | ada@example.test | (415) 555-0123 | https://ada.test",
  "Skills",
  "Rust",
  "Experience",
  work,
  "Education",
  "Pacific College",
  "Summary",
  "Built reliable services.",
  "Projects",
  "Atlas",
].join("\n");
const task: ScanTask = {
  kind: "scan",
  profile: [{ field: "name", value: "Ada Moreno" }],
  experience: [work],
  skills: [{ label: "", value: "Rust" }],
  education: "Pacific College",
  summary: "Built reliable services.",
  sections: [{ label: "Projects", value: "Atlas" }],
};
const result = {
  profile: {
    name: "Ada Moreno",
    email: "",
    phone: "",
    location: "",
    authorization: "",
  },
  links: [],
  custom: [],
  skills: [{ label: "", value: "Rust" }],
  experience: [
    {
      employer: "Cedar Labs",
      title: "Senior Software Engineer",
      team: "",
      dates: "March 2021 – Present",
      contribution: work.split("- ")[1],
    },
  ],
  education: task.education,
  summary: task.summary,
  sections: [{ label: "Projects", value: "Atlas" }],
};

test("scan completion counts distinct source occurrences for skills and sections", () => {
  for (const part of ["skills", "sections"] as const) {
    const first = task[part][0];
    const second = { ...first, value: part === "skills" ? "SQL" : "Beacon" };
    const feedback = { ...result, [part]: [first, first] };
    const distinct = { ...task, [part]: [first, second] };
    const duplicate = { ...task, [part]: [first, first] };
    const closed = { [part]: feedback[part] };
    expect(acceptedRows(distinct, closed).map(row => row.index)).toEqual([0]);
    expect(acceptedRows(duplicate, closed).map(row => row.index)).toEqual([0, 1]);
    const missing = resolveScan(distinct, feedback);
    expect(missing?.data).toEqual(feedback);
    expect(missing?.pairsComplete).toBe(false);
    const repeated = resolveScan(duplicate, feedback);
    expect(repeated?.data).toEqual(feedback);
    expect(repeated?.pairsComplete).toBe(true);
  }
});

test("scan fields are section scoped and final evidence must match the same complete story", () => {
  expect(validateScan(task, result)).toEqual(result);
  expect(
    fieldsFor(task, { experience: [{ employer: "Built a release" }] }),
  ).toEqual([]);
  expect(
    validateScan(
      { ...task, skills: [{ label: "Languages", value: "Rust" }] },
      { ...result, skills: [{ label: "", value: "Languages: Rust" }] },
    ),
  ).toBeUndefined();
  for (const patch of [
    { experience: [...result.experience, ...result.experience] },
    {
      experience: [
        {
          ...result.experience[0],
          employer: "Senior Software Engineer",
          title: "Cedar Labs",
        },
      ],
    },
    { profile: { ...result.profile, authorization: "Ada Moreno" } },
    { profile: { ...result.profile, email: "ada@example.test" } },
    { experience: [{ ...result.experience[0], employer: "Pacific College" }] },
    {
      experience: [
        {
          ...result.experience[0],
          contribution: "Built a release dashboard for 1",
        },
      ],
    },
    { summary: "Rust" },
    { sections: [{ label: "Projects", value: "Invented" }] },
  ])
    expect(validateScan(task, { ...result, ...patch })).toBeUndefined();
  expect(
    fieldsFor({ ...task, profile: [] }, { profile: result.profile }),
  ).toEqual([]);
  const events: unknown[] = [];
  const feed = observe(
    { provider: "claude", task },
    (e) => events.push(e),
  );
  const send = (event: object) =>
    feed(
      JSON.stringify({ type: "stream_event", event: { index: 0, ...event } }) +
        "\n",
    );
  send({
    type: "content_block_start",
    content_block: { type: "tool_use", name: "StructuredOutput" },
  });
  send({
    type: "content_block_delta",
    delta: { type: "thinking_delta", thinking: "private" },
  });
  send({
    type: "content_block_delta",
    delta: {
      type: "input_json_delta",
      partial_json: '{"profile":{"name":"Ada',
    },
  });
  send({
    type: "content_block_delta",
    delta: {
      type: "input_json_delta",
      partial_json: ' Moreno","email":"hidden","notes":"private"',
    },
  });
  expect(events).toEqual([
    { type: "started" },
    ...["Ada", "Ada Moreno"].map((value) => ({
      type: "field",
      part: "profile",
      field: "name",
      index: 0,
      value,
    })),
  ]);
});

test("one additional contact can fill only one unselected Profile field", () => {
  const extra = { field: "unassigned" as const, value: "Oakland" };
  const input = { ...task, profile: [...task.profile, extra] };
  const profile = { ...result.profile, location: "Oakland" };
  const pair = { label: "", value: "Oakland" };
  expect(validateScan(input, { ...result, profile })?.profile).toEqual(profile);
  for (const field of ["name", "authorization"]) {
    expect(
      validateScan(input, {
        ...result,
        profile: { ...result.profile, [field]: "Oakland" },
      }),
    ).toBeUndefined();
  }
  for (const field of ["email", "phone"]) {
    expect(
      validateScan(input, {
        ...result,
        profile: { ...profile, [field]: "Oakland" },
      }),
    ).toBeUndefined();
  }
  expect(fieldsFor(input, { profile: { name: "Oak" } })).toEqual([]);
  for (const part of ["links", "custom"] as const) {
    const selected = { field: part, value: "Selected value" };
    expect(
      validateScan(
        { ...input, profile: [selected, extra] },
        { ...result, profile: { ...result.profile, name: "" }, [part]: [pair] },
      ),
    ).toBeUndefined();
    const output = { ...result, profile, [part]: [pair] };
    expect(validateScan(input, output)).toBeUndefined();
    expect(
      fieldsFor(input, { profile: { location: "Oak" }, [part]: [pair] }),
    ).toEqual([
      {
        type: "field",
        part: "profile",
        index: 0,
        field: "location",
        value: "Oak",
      },
    ]);
    expect(validateScan(input, { ...result, [part]: [pair] })).toBeDefined();
    expect(
      validateScan(input, { ...result, [part]: [pair, pair] }),
    ).toBeUndefined();
  }
  expect(
    validateScan(input, { ...result, links: [pair], custom: [pair] }),
  ).toBeUndefined();
  expect(
    scanTask.safeParse({ ...input, profile: [extra, extra] }).success,
  ).toBe(false);
});

test("an exact unassigned single name fills an empty draft without replacing edits", () => {
  const input: ScanTask = {
    ...task,
    profile: [{ field: "unassigned", value: "Ada" }],
    experience: [],
  };
  const resolved = resolveScan(input, {
    ...result,
    profile: { ...result.profile, name: "Ada" },
    experience: [],
  });
  if (!resolved) throw Error("Expected the selected name to be recognized");
  const initial: Draft = {
    revision: 0,
    companies: [],
    template: readTemplate("Ada"),
    receipts: [],
    findings: [],
  };
  expect(initial.template.name).toBe("");
  const draft = structuredClone(initial);
  applyScan(draft, initial, input, resolved, "Ada");
  expect(draft.template.name).toBe("Ada");
  draft.template.name = "Local edit";
  applyScan(draft, initial, input, resolved, "Ada");
  expect(draft.template.name).toBe("Local edit");
});

function storyBlock(company: string, count: number) {
  const bullets = Array.from(
    { length: count },
    (_, i) => "- Built dashboard " + i + ".",
  );
  return [company + " | Engineer", ...bullets].join("\n");
}

test("scan requests count wrapped contributions across all selected roles", () => {
  const allowed = (experience: string[]) =>
    scanTask.safeParse({ ...task, experience }).success;
  expect(allowed([storyBlock("Acme", 80)])).toBe(true);
  expect(allowed([storyBlock("Acme", 81)])).toBe(false);
  expect(allowed([work, storyBlock("Acme", 79)])).toBe(true);
  expect(allowed([work, storyBlock("Acme", 80)])).toBe(false);
});

test("file scans reject ambiguous roles before streaming or saving attribution", () => {
  const input = {
    ...task,
    experience: ["Acme | Pilot | 2021 - Present\n- Flew cargo flights."],
  };
  const experience = [
    {
      employer: "Pilot",
      title: "Acme",
      dates: "2021 - Present",
      team: "",
      contribution: "Flew cargo flights.",
    },
  ];
  expect(scanTask.safeParse(input).success).toBe(false);
  expect(fieldsFor(input, { experience })).toEqual([]);
  expect(validateScan(input, { ...result, experience })).toBeUndefined();
});

test("scan projection emits only changed values grounded in the same role", () => {
  const events: unknown[] = [];
  const send = project(
    { ...task, experience: [work, "Acme | Manager\n- Led hiring."] },
    (event) => events.push(event),
  );
  const prefix = '{"experience":[{"employer":"Cedar Labs","contribution":"';
  send(prefix + "Built");
  send(prefix + "Built");
  send(prefix + "Led hiring.");
  send(prefix + "Built a release");
  const row = { type: "field", part: "experience", index: 0 };
  expect(events).toEqual([
    { ...row, field: "employer", value: "Cedar Labs" },
    { ...row, field: "contribution", value: "Built" },
    { ...row, field: "contribution", value: "Built a release" },
  ]);
});

test("title-first headings bind product roles and numeric company names", () => {
  for (const [heading, title, employer, dates] of [
    ...[" at ", " · ", "\t"].map((separator) => [
      "Software Engineer" + separator + "1Password | 2021 - Present",
      "Software Engineer",
      "1Password",
      "2021 - Present",
    ]),
    [
      "Software Engineer | 1Password | 2021 - Present",
      "Software Engineer",
      "1Password",
      "2021 - Present",
    ],
    ["Product Owner | Cedar Labs", "Product Owner", "Cedar Labs", ""],
  ]) {
    const row = { ...result.experience[0], title, employer, dates };
    const input = {
      ...task,
      experience: [heading + "\n- " + row.contribution],
    };
    expect(validateScan(input, { ...result, experience: [row] })).toBeDefined();
    expect(
      validateScan(input, {
        ...result,
        experience: [{ ...row, title: employer, employer: title }],
      }),
    ).toBeUndefined();
  }
});

function scanDraft(
  blocks: string[],
  rows: typeof result.experience,
  text = "Experience\n" + blocks.join("\n\n"),
) {
  const input = { ...task, experience: blocks };
  const resolved = resolveScan(input, { ...result, experience: rows });
  if (!resolved) throw Error("Expected a valid scan");
  const initial: Draft = {
    revision: 0,
    companies: localCompanies(text),
    template: readTemplate(text),
    receipts: [],
    findings: [],
  };
  const draft = structuredClone(initial);
  return {
    draft,
    apply: () => applyScan(draft, initial, input, resolved, text),
  };
}

test("scans separate list markers from signs on monetary contributions", () => {
  for (const marker of ["- ", "  +\t", "• ", "1. "]) {
    for (const contribution of ["$2 million saved.", "2 million € saved.", "− 2 million € net.", "- $2 million net."]) {
      const block = "Acme | Engineer\n" + marker + contribution;
      const row = { employer: "Acme", title: "Engineer", team: "", dates: "", contribution };
      const { draft, apply } = scanDraft([block], [row]);
      apply();
      const story = draft.companies[0].roles[0].stories[0];
      expect(story.origin?.block).toBe(block);
      const source = { name: "Synthetic", text: "Experience\n" + block };
      expect(completeRewriteFacts(story, source.text, block)).toBe(true);
      story.approved = true;
      expect(confirmedStories(draft.companies, source)).toEqual([story]);
    }
  }
});

test("scans find a genuine signed occurrence after a matching bullet", () => {
  const block = "Acme | Engineer\n- $2 million net.\n- - $2 million net.";
  const rows = ["$2 million net.", "- $2 million net."].map(contribution => ({
    employer: "Acme", title: "Engineer", team: "", dates: "", contribution,
  }));
  const { draft, apply } = scanDraft([block], rows);
  apply();
  const stories = draft.companies[0].roles[0].stories;
  expect(stories.map(item => item.contribution)).toEqual(rows.map(item => item.contribution));
  for (const item of stories) item.approved = true;
  expect(confirmedStories(draft.companies, { name: "Synthetic", text: block })).toEqual(stories);
});

test("ambiguous promotions stay local without creating an unnamed company", () => {
  const block = "Senior Engineer\n- Led hiring.";
  const source = "Experience\nAcme | Engineer\n- Built dashboards.\n" + block;
  const row = {
    employer: "",
    title: "Senior Engineer",
    team: "",
    dates: "",
    contribution: "Led hiring.",
  };
  const ambiguous = scanDraft([block], [row], source + "\n\nBeta | " + block);
  const before = structuredClone(ambiguous.draft.companies);
  expect(before.map((company) => company.employer)).toEqual(["Acme", "Beta"]);
  ambiguous.apply();
  expect(ambiguous.draft.companies).toEqual(before);

  const unique = scanDraft([block], [row], source);
  unique.apply();
  expect(unique.draft.companies).toHaveLength(1);
  expect(unique.draft.companies[0].roles[1].stories[0].origin?.block).toBe(
    block,
  );
});

test("scan projection accepts a full selection of eight 8000-character sections", () => {
  const sections = Array.from({ length: 8 }, (_, i) => ({
    label: "Section " + i,
    value: String(i).repeat(8000),
  }));
  const input = { ...task, sections };
  const request = { provider: "codex", engine: "gpt-6.2-sol", task: input };
  expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThanOrEqual(65536);
  expect(scanRequest.safeParse(request).success).toBe(true);
  const output = { ...result, sections };
  const events: unknown[] = [];
  const present = project(input, (event) => events.push(event));
  present(JSON.stringify(output));
  expect(events).toContainEqual({
    type: "field",
    part: "sections",
    index: 7,
    field: "value",
    value: "7".repeat(8000),
  });
  expect(validateScan(input, output)).toBeDefined();
  expect(() => present(" ".repeat(1024 * 1024 + 1))).toThrow();
});

test("exact scan headings distinguish shared contributions through append", () => {
  const blocks = [
    "Acme | Engineer\n- Built dashboards.",
    "Acme | Senior Engineer\n- Built dashboards.",
  ];
  const row = {
    employer: "Acme",
    title: "Engineer",
    team: "",
    dates: "",
    contribution: "Built dashboards.",
  };
  const { draft, apply } = scanDraft(blocks, [row]);
  apply();
  const roles = draft.companies[0].roles;
  expect(roles[0].stories[0].origin?.block).toBe(blocks[0]);
  expect(roles[1].stories[0].detected).toBe(true);
  expect(
    validateScan(
      { ...task, experience: [blocks[0], blocks[0] + "\n- Led hiring."] },
      { ...result, experience: [row] },
    ),
  ).toBeUndefined();
});

test("numeric employer proposals require an untouched company", () => {
  const block = "Engineer | 1Password\n- Built dashboards.\n- Led hiring.";
  const rows = ["Built dashboards.", "Led hiring."].map((contribution) => ({
    employer: "1Password",
    title: "Engineer",
    team: "",
    dates: "",
    contribution,
  }));
  for (const change of ["approve", "edit", "remove", "none"]) {
    const { draft, apply } = scanDraft([block], rows);
    const company = draft.companies[0];
    const role = company.roles[0];
    if (change === "approve") role.stories[0].approved = true;
    if (change === "edit") role.stories[0].wording = "My edit";
    if (change === "remove") role.stories.shift();
    const before = structuredClone(draft.companies);
    apply();
    if (change === "none") {
      expect(company.employer).toBe("1Password");
      expect(role.sourceEmployer).toBe("1Password");
      expect(role.stories.map((s) => s.proposal)).toEqual([
        "Built dashboards.",
        "Led hiring.",
      ]);
    } else expect(draft.companies).toEqual(before);
  }
});

test("education and summary share the stream and request limit", () => {
  for (const key of ["education", "summary"] as const) {
    const value = "A".repeat(8000);
    const input = { ...task, [key]: value };
    const output = { ...result, [key]: value };
    expect(scanTask.safeParse(input).success).toBe(true);
    expect(fieldsFor(input, { [key]: value })[0].value).toBe(value);
    expect(validateScan(input, output)?.[key]).toBe(value);
    const oversized = { ...input, [key]: value + "A" };
    expect(scanTask.safeParse(oversized).success).toBe(false);
    expect(
      validateScan(oversized, { ...output, [key]: value + "A" }),
    ).toBeUndefined();
  }
});

async function mockAgent(page: Page) {
  const stream = await page.evaluateHandle(() => {
    const original = window.fetch;
    const state = {
      calls: [] as string[],
      aborted: false,
      controller: undefined as
        ReadableStreamDefaultController<Uint8Array> | undefined,
    };
    window.fetch = async (input, init) => {
      if (input !== "/local-resume") return original(input, init);
      state.calls.push(String(init?.body));
      init?.signal?.addEventListener("abort", () => {
        state.aborted = true;
        state.controller?.error(Error());
      });
      return new Response(
        new ReadableStream({
          start(c) {
            state.controller = c;
          },
        }),
        { headers: { "Content-Type": "application/x-ndjson" } },
      );
    };
    return state;
  });
  const emit = (events: unknown[], end = false) =>
    stream.evaluate(
      (s, { events, end }) => {
        for (const event of events)
          s.controller!.enqueue(
            new TextEncoder().encode(JSON.stringify(event) + "\n"),
          );
        if (end) s.controller!.close();
      },
      { events, end },
    );
  return { stream, emit };
}

async function upload(
  page: Page,
  text = source,
  profile = false,
  method: "file" | "drop" | "paste" | "rawPaste" | "local" | "oversize" = "file",
) {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  const preview = page.locator(".scope");
  await expect(preview).toContainText("Profile stays local");
  const { stream, emit } = await mockAgent(page);
  const choose = page.getByLabel("Keep everything local");
  await expect(preview).toContainText("Default model · Codex · gpt-6.2-sol");
  await expect(preview.getByRole("combobox")).toHaveCount(0);
  // Import only extracts. Exercise the two-stage scan from Resume tools.
  await page.getByText("Scan options and limits").click();
  await expect(page.getByLabel(/Include Profile/)).toHaveCount(0);
  if (method !== "oversize") await choose.check();
  if (method === "local") {
    await page.getByText("Start a blank resume").click();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(choose).toBeChecked();
    await expect(preview).toContainText("Nothing is sent.");
  }
  expect(await stream.evaluate((s) => s.calls)).toEqual([]);
  if (method === "paste" || method === "rawPaste") await page.getByText("Paste text", { exact: true }).click();
  if (method === "drop") {
    const dataTransfer = await page.evaluateHandle((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], "ada.md", { type: "text/markdown" }));
      return dt;
    }, text);
    await page.getByRole("region", { name: "Resume input" }).dispatchEvent("drop", { dataTransfer });
  } else if (method === "rawPaste") {
    await page.getByLabel("Paste resume").fill(text);
  } else if (method === "paste") {
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate((text) => navigator.clipboard.writeText(text), text);
    await page.getByLabel("Paste resume").press("ControlOrMeta+v");
  } else
    await page.locator("input[type=file]").setInputFiles({
      name: "ada.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(text),
    });
  if (method === "paste" || method === "rawPaste") await page.getByText("Scan text", { exact: true }).click();
  if (method !== "oversize") {
    await page.getByText("Resume tools", { exact: true }).click();
    await expect(page.locator(".intro")).toBeVisible();
    if (method !== "local") {
      if (profile) await page.getByLabel(/Include Profile/).check();
      await page.getByRole("button", { name: "Start scan" }).click();
      await expect.poll(() => stream.evaluate((s) => s.calls.length)).toBe(1);
    }
  }
  return { stream, preview, emit };
}

test("connected local intake sends only after an explicit saved scan", async ({ page }) => {
  const { stream } = await upload(page, source, true, "local");
  await expect(page.getByText(/Saved locally. Choose a tested agent/)).toBeVisible();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await expect(page.locator(".company-head")).toContainText("Cedar Labs");
  await page.locator(".company-head").click();
  await expect(page.getByText(/Story 1 · From original/)).toBeVisible();
  await page.getByText(/Show original resume/).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download original" }).click();
  expect(await readFile(await (await download).path())).toEqual(Buffer.from(source));
  await switchToClaude(page);
  await page.getByLabel("Keep everything local").uncheck();
  await expect(page.getByLabel(/Include Profile/)).not.toBeChecked();
  expect(await stream.evaluate((s) => s.calls)).toEqual([]);
  await page.getByRole("button", { name: "Start scan" }).click();
  await expect.poll(() => stream.evaluate((s) => s.calls.map((c) => JSON.parse(c)))).toEqual([
    { provider: "claude", engine: "claude-sonnet-5-6", task: { ...task, profile: [] } },
  ]);
  await page.getByText("Stop scan").click();
});

test("sharing explains the story limit before dispatch", async ({ page }) => {
  const { stream } = await upload(
    page,
    source.replace(work, storyBlock("Acme", 81)),
    false,
    "oversize",
  );
  await expect(page.getByText(/81 stories. Scan at most 80/)).toBeVisible();
  expect(await stream.evaluate((s) => s.calls)).toEqual([]);
});

test("selected pairs preserve source fields, duplicate skills and edits", async ({
  page,
}) => {
  const { stream, emit } = await upload(
    page,
    "Ada Moreno | ada@example.test\nSkills\nRust\nGo\nLanguages:Rust\n## Projects\n\nAtlas",
  );
  const skills = [
    { label: "", value: "Rust" },
    { label: "", value: "Go" },
    { label: "Languages", value: "Rust" },
  ];
  const sections = [{ label: "Projects", value: "Atlas" }];
  await page.getByText("Edit skills").click();
  expect(await stream.evaluate((s) => JSON.parse(s.calls[0]).task)).toEqual({
    kind: "scan",
    skills,
    sections,
    profile: [],
    experience: [],
    summary: "",
    education: "",
  });
  const values = page.getByRole("textbox", { name: "Skill", exact: true });
  await values.nth(1).fill("Rust");
  await values.nth(2).fill("Python");
  const feedback = {
    ...result,
    skills,
    sections,
    experience: [],
    education: "",
    summary: "",
    profile: { ...result.profile, name: "" },
  };
  await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await expect(page.getByText(/Scan complete/)).toBeVisible();
  const categories = page.getByLabel("Category", { exact: true });
  await expect(categories).toHaveCount(3);
  await expect(categories.first()).toHaveValue("");
  await expect(categories.nth(1)).toHaveValue("");
  await expect(categories.nth(2)).toHaveValue("Languages");
  await expect(values.nth(2)).toHaveValue("Python");
});

test("file scan streams inside the editor before completion and protects focused edits", async ({
  page,
}, info) => {
  const reduced = info.project.name === "mobile";
  await page.emulateMedia({
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  const { stream, emit } = await upload(page, source, true);
  await expect(page.locator(".component [data-preview]")).toHaveCount(6);
  await expect(page.locator(".component.running")).toHaveCount(1);
  await expect(page.locator(".activity")).toHaveCSS("animation-name", "none");
  expect(
    await stream.evaluate((s) => s.calls.map((call) => JSON.parse(call))),
  ).toEqual([
    {
      provider: "codex",
      engine: "gpt-6.2-sol",
      task: {
        ...task,
        profile: [
          ...task.profile,
          { field: "email", value: "ada@example.test" },
          { field: "phone", value: "(415) 555-0123" },
          { field: "links", value: "https://ada.test" },
        ],
      },
    },
  ]);
  const profile = page.locator(".component [data-preview=profile]");
  await expect(profile).toContainText("Not saved");
  await expect(profile.locator(".orb3")).toHaveCSS(
    "animation-name",
    reduced ? "none" : "breathe",
  );
  await expect(page.locator(".component.running").first()).toHaveCSS(
    "animation-name",
    reduced ? "none" : "beam",
  );
  await emit([
    { type: "started" },
    { type: "field", part: "profile", index: 0, field: "name", value: "Ada" },
  ]);
  await expect(profile.locator("dd")).toHaveText("Ada");
  await page.getByText("Edit profile").click();
  const name = page.getByLabel("Full name");
  await name.fill("Local edit");
  await emit(
    fieldsFor(task, result).map((e) =>
      e.field === "contribution" ? { ...e, value: "Built a release" } : e,
    ),
  );
  await expect(
    page.locator(
      ".component [data-preview=experience] article [data-field=contribution]",
    ),
  ).toHaveText("Built a release");
  await expect(profile.locator("dd")).toHaveText("Ada Moreno");
  await expect(name).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page.locator(".intro .source")).not.toBeVisible();
  await emit(
    [{ type: "complete", data: { feedback: result, usage: {} } }],
    true,
  );
  await expect(page.getByText(/Scan complete/)).toBeVisible();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Local edit");
  await expect(page.locator("[data-preview]")).toHaveCount(0);
  await page.locator(".company-head").click();
  await expect(page.getByText(/Story 1 · Proposal/i)).toBeVisible();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Local edit", { exact: true })).toBeVisible();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByText(/Show original resume/).click();
  await expect(page.locator(".intro .source")).toHaveText(source);
});

for (const stop of ["cancel", "failure", "delete", "disconnect"]) {
  test(
    "Profile stays local and partial scans are discarded on " + stop,
    async ({ page, context }) => {
      const { preview, stream, emit } = await upload(page);
      await expect(page.locator("[data-preview=experience]")).toBeVisible();
      expect(
        await stream.evaluate((s) =>
          s.calls.map((call) => JSON.parse(call).task),
        ),
      ).toEqual([{ ...task, profile: [] }]);
      await emit([
        {
          type: "field",
          part: "experience",
          field: "employer",
          index: 0,
          value: "Ced",
        },
      ]);
      await expect(page.locator("[data-preview=experience] dd")).toHaveText(
        "Ced",
      );
      if (stop === "delete" || stop === "disconnect") {
        const other = await context.newPage();
        await other.goto("/experience");
        if (stop === "delete") {
          await other.getByText("Resume tools", { exact: true }).click();
          await other.getByText("Delete resume").click();
          await other.getByText("Delete permanently").click();
          await expect(page.getByText(/deleted in another tab/)).toBeVisible();
        } else
          await other.evaluate(() =>
            localStorage.removeItem("offerbound.plan.v1"),
          );
      } else if (stop === "cancel") await page.getByText("Stop scan").click();
      else
        await emit(
          [{ type: "complete", data: { feedback: result, usage: {} } }],
          true,
        );
      await expect(page.locator("[data-preview]")).toHaveCount(0);
      if (stop !== "failure")
        await expect.poll(() => stream.evaluate((s) => s.aborted)).toBe(true);
      if (stop !== "delete") {
        await expect(page.getByText(/Connect or resume scan/)).toBeVisible();
        await expect(preview).toBeVisible();
        await expect(preview.locator("input:checked")).toHaveCount(0);
        await expect(page.locator(".component").first()).toContainText(
          "ada@example.test",
        );
      }
      await page.reload();
      if (stop === "delete")
        await expect(page.getByText(/Choose file/)).toBeVisible();
      else
        await expect(page.locator(".resume-review")).toContainText("Cedar Labs");
      await expect(page.locator("[data-preview]")).toHaveCount(0);
    },
  );
}

for (const finish of ["complete", "edit", "cancel", "fail"]) {
  test(
    "automatic baseline overlaps extraction, protects Profile and handles " +
      finish,
    async ({ page }, info) => {
      if (info.project.name === "mobile")
        await page.emulateMedia({ reducedMotion: "reduce" });
      const { stream, emit } = await upload(page, source, true);
      const viewport = page.getByRole("region", { name: "Resume sections" });
      await expect(viewport).toBeVisible();
      const y = await page.evaluate(() => scrollY);
      const fields = fieldsFor(task, result);
      const rest = fields.filter((e) => e.part !== "experience");
      const stories = fields.filter((e) => e.part === "experience");
      await viewport.dispatchEvent("wheel", { deltaY: 80 });
      await expect(
        page.getByRole("button", { name: "Follow scan", exact: true }),
      ).toHaveAttribute("aria-pressed", "false");
      await emit(
        stories.map((e) =>
          e.field === "contribution" ? { ...e, value: "Built a release" } : e,
        ),
      );
      await expect(page.locator(".evaluation article")).toHaveCount(0);
      await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBe(0);
      await page
        .getByRole("button", { name: "Follow scan", exact: true })
        .click();
      await expect
        .poll(() => viewport.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
      await emit(stories);
      await expect(page.locator(".evaluation article")).toContainText(
        "Preliminary",
      );
      await expect(
        page.locator("[data-section=experience].running"),
      ).toBeVisible();
      expect(await viewport.evaluate((el) => ({
        sideways: el.scrollWidth > el.clientWidth,
        clipped: el.querySelector("[data-section=experience]")!.getBoundingClientRect().left < el.getBoundingClientRect().left,
      }))).toEqual({ sideways: false, clipped: false });
      expect(await stream.evaluate((s) => s.calls.length)).toBe(1);
      expect(await page.evaluate(() => scrollY)).toBe(y);
      await emit(rest);
      await emit(
        [{ type: "complete", data: { feedback: result, usage: {} } }],
        true,
      );
      await expect(page.locator(".evaluation.running")).toBeVisible();
      await expect.poll(() => stream.evaluate((s) => s.calls.length)).toBe(2);
      const review = await stream.evaluate((s) => JSON.parse(s.calls[1]));
      expect(review).toMatchObject({
        provider: "codex",
        engine: "gpt-6.2-sol",
        task: {
          kind: "review",
          criterion: "Overall",
          version: "Resume review v1",
        },
      });
      expect(review.task.text).toContain(result.experience[0].contribution);
      await expect(page.locator(".evaluation .cap").first()).toContainText(
        review.task.version,
      );
      expect(review.task.text).not.toMatch(/Ada|example|415|https/);
      await expect
        .poll(() =>
          viewport.evaluate((el) => {
            const review = el
              .querySelector(".evaluation")!
              .getBoundingClientRect();
            const area = el.getBoundingClientRect();
            return Math.min(
              Math.abs(review.top - area.top),
              Math.abs(review.bottom - area.bottom),
            );
          }),
        )
        .toBeLessThan(18);
      if (finish === "edit") {
        await page.getByText("Edit profile").click();
        await page.getByLabel("Full name").fill("New Name");
        await expect(page.getByLabel("Full name")).toBeFocused();
      } else if (finish === "cancel") await page.getByText("Stop scan").click();
      else
        await emit(
          [
            {
              type: "complete",
              data: {
                feedback: {
                  finding: "Lead with this dashboard.",
                  excerpt: finish === "complete" ? "Cedar Labs" : "unknown",
                },
                usage: {},
              },
            },
          ],
          true,
        );
      await expect(page.getByText("Stop scan")).toHaveCount(0);
      if (finish === "complete") {
        await expect.poll(() => viewport.evaluate((el) => {
          const area = el.getBoundingClientRect();
          const finding = el.querySelector(".evaluation article:last-child p")!.getBoundingClientRect();
          return el.scrollTop > 0 && finding.top >= area.top && finding.bottom <= area.bottom;
        })).toBe(true);
        await expect(page.locator(".evaluation")).toContainText(
          "Lead with this dashboard.",
        );
      } else {
        if (finish !== "fail")
          expect(await stream.evaluate((s) => s.aborted)).toBe(true);
        await expect(page.locator(".evaluation")).not.toContainText(
          "Lead with this dashboard.",
        );
      }
      expect(await stream.evaluate((s) => s.calls.length)).toBe(2);
      await expect(page.getByText("Saved in this browser")).toBeVisible();
      await page.reload();
      if (finish === "complete") {
        await page.getByRole("button", { name: "Continue review" }).click();
        await page.getByText("Resume tools", { exact: true }).click();
        await expect(page.locator(".evaluation")).toContainText("Resume review v1");
        await expect(page.getByText("Lead with this dashboard.")).toBeVisible();
        await page.getByRole("button", { name: "Save as a resume" }).click();
        await expect(page.getByRole("button", { name: "Open resume" })).toHaveCount(1);
        await expect(page.getByRole("button", { name: "Continue review" })).toHaveCount(0);
        await page.getByRole("button", { name: "Open resume" }).click();
        await page.getByText("Resume tools", { exact: true }).click();
      } else {
        await page.getByText("Resume tools", { exact: true }).click();
        await expect(page.getByText("Lead with this dashboard.")).toHaveCount(0);
      }
      await expect(page.locator(".company-head")).toContainText("Cedar Labs");
      if (finish === "edit")
        await expect(page.getByText("New Name", { exact: true })).toBeVisible();
    },
  );
}

test("connected drop cannot review a stale draft after a concurrent edit", async ({
  page,
  context,
}) => {
  const { stream, emit } = await upload(page, source, false, "drop");
  const other = await context.newPage();
  await other.goto("/experience");
  await other.getByText("Resume tools", { exact: true }).click();
  await other.getByText("Edit profile").click();
  await other.getByLabel("Full name").fill("New Name");
  await expect(other.getByText("Saved in this browser")).toBeVisible();
  await expect(page.locator(".evaluation")).toContainText("Draft changed");
  await emit(fieldsFor(task, result).filter((e) => e.part === "experience"));
  await expect(page.locator("[data-field=contribution]")).toContainText("Built a release");
  await expect(page.locator(".evaluation article")).toHaveCount(0);
  await emit(
    [
      {
        type: "complete",
        data: {
          feedback: { ...result, profile: { ...result.profile, name: "" } },
          usage: {},
        },
      },
    ],
    true,
  );
  await expect(page.getByText(/Automatic review skipped/)).toBeVisible();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await expect(page.getByRole("button", { name: "Saved resumes" })).toBeEnabled();
  expect(await stream.evaluate((s) => s.calls.length)).toBe(1);
  await other.reload();
  await expect(other.getByText("New Name", { exact: true })).toBeVisible();
  await expect(other.getByText("Start scan")).toHaveCount(0);
});

test("clipboard paste reviews both stories once and never treats a prefix as complete", async ({
  page,
}) => {
  const short = "Built a release dashboard for 12 teams";
  const text = source.replace("- Built", "- " + short + "\n- Built");
  const { stream, emit } = await upload(page, text, true, "paste");
  const stories = fieldsFor(task, result).filter(
    (e) => e.part === "experience",
  );
  await emit(
    stories.map((e) =>
      e.field === "contribution" ? { ...e, value: short } : e,
    ),
  );
  await expect(page.locator("[data-field=contribution]")).toHaveText(short);
  await expect(page.locator(".evaluation article")).toHaveCount(0);
  await emit(stories);
  await expect(page.locator(".evaluation article")).toHaveCount(1);
  const feedback = {
    ...result,
    experience: [
      { ...result.experience[0], contribution: short },
      ...result.experience,
    ],
  };
  await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await expect(page.locator(".evaluation.running")).toBeVisible();
  await expect(page.locator(".evaluation article")).toHaveCount(0);
  const calls = await stream.evaluate((s) => s.calls);
  expect(calls).toHaveLength(2);
  expect(JSON.parse(calls[1]).task.text.split(short)).toHaveLength(3);
  await page.getByText("Stop scan").click();
});

test("a failed latest test excludes that engine even when the provider is connected", async ({
  page,
}) => {
  await page.goto("/experience");
  await page.evaluate(() =>
    localStorage.setItem(
      "offerbound.plan.v1",
      JSON.stringify({
        companies: [],
        selected: null,
        attempts: [],
        connections: ["codex"],
        profiles: [{ id: "codex", name: "Codex", provider: "codex", engine: "gpt-6.2-sol" }],
        defaultProfile: "codex",
        tests: ["Completed", "Failed"].map((outcome, i) => ({
          provider: "codex",
          engine: "gpt-6.2-sol",
          outcome,
          date: new Date(1000 + i).toISOString(),
          id: crypto.randomUUID(),
          usage: {},
        })),
      }),
    ),
  );
  await page.reload();
  await expect(page.locator(".scope")).toContainText("Choose a tested default");
});

test("Profile scope excludes standalone values but keeps unrelated words", () => {
  const text = [
    "Location: US", "Skills", "Customer: Rust", "US: Private",
    "Experience", "Acme | Engineer", "- Built customer tools.",
    "Education", "Business College", "Summary", "Worked in US.",
    "Projects", "Customer support",
  ].join("\n");
  for (const profile of [false, true]) {
    const input = prepare(text, {
      provider: "codex",
      engine: "gpt-6.2-sol",
      current: () => true,
      profile,
    }).approval?.input;
    expect(input?.task).toEqual({
      kind: "scan",
      profile: profile ? [{ field: "location", value: "US" }] : [],
      skills: [{ label: "Customer", value: "Rust" }],
      experience: ["Acme | Engineer\n- Built customer tools."],
      education: "Business College",
      summary: "",
      sections: [{ label: "Projects", value: "Customer support" }],
    });
  }
});

test("an edit during the saved revision read prevents dispatch", async ({ page }) => {
  const { stream } = await upload(page);
  await page.getByText("Stop scan").click();
  const start = page.getByRole("button", { name: "Start scan" });
  await expect(start).toBeVisible();
  const read = await page.evaluateHandle(() => {
    const get = IDBObjectStore.prototype.get;
    const state = { release: undefined as (() => void) | undefined };
    IDBObjectStore.prototype.get = function (key) {
      const request = get.call(this, key);
      if (this.name === "drafts" && this.transaction.mode === "readonly") {
        IDBObjectStore.prototype.get = get;
        request.addEventListener("success", (event) => {
          event.stopImmediatePropagation();
          state.release = () => request.dispatchEvent(new Event("success"));
        }, { once: true });
      }
      return request;
    };
    return state;
  });
  await start.click();
  await expect.poll(() => read.evaluate((r) => !!r.release)).toBe(true);
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("Local edit");
  await read.evaluate((r) => r.release!());
  await expect(page.getByText(/Scan skipped/)).toBeVisible();
  expect(await stream.evaluate((s) => s.calls.length)).toBe(1);
});

test("retry fills missing proposals and reviews only safe stories in source order", async ({
  page,
}) => {
  const first = "Built customer tools.";
  const text = "Location: US\nSkills\nRust\nExperience\n" +
    work.replace("- Built", "- " + first + "\n- Built") +
    "\n- Launched https://example.test";
  const { stream, emit } = await upload(page, text);
  const feedback = {
    ...result,
    profile: { ...result.profile, name: "" },
    sections: [],
    education: "",
    summary: "",
  };
  const complete = (output: unknown) =>
    emit([{ type: "complete", data: { feedback: output, usage: {} } }], true);
  await complete(feedback);
  await page.getByText("Scan saved original", { exact: true }).click();
  await page.getByRole("button", { name: "Start scan" }).click();
  await expect.poll(() => stream.evaluate((s) => s.calls.length)).toBe(2);
  await complete({
    ...feedback,
    experience: [...result.experience, { ...result.experience[0], contribution: first }],
  });
  await expect.poll(() => stream.evaluate((s) => s.calls.length)).toBe(3);
  const review = await stream.evaluate((s) => JSON.parse(s.calls[2]).task.text);
  expect(review.split("\n\n").map((line: string) => line.split(" · ").at(-1))).toEqual([
    first, result.experience[0].contribution,
  ]);
  await complete({ finding: "Describe the tools.", excerpt: first });
  await expect(page.locator(".evaluation")).toContainText("Partial review");
  await expect(page.locator(".evaluation")).toContainText("Some information may have stayed local");
  await page.locator(".company-head").click();
  await expect(page.getByText(/Story \d+ · From original/i)).toHaveCount(3);
  expect(review).not.toContain("https://example.test");
});

test("a restarted extraction discards its one preliminary result", async ({ page }) => {
  const { emit } = await upload(page, source, true);
  const stories = fieldsFor(task, result).filter((e) => e.part === "experience");
  await emit(stories);
  await expect(page.locator(".evaluation article")).toContainText("Preliminary");
  await emit([{ type: "started" }, ...stories]);
  await expect(page.locator(".evaluation article")).toHaveCount(0);
  await emit([{ type: "complete", data: { feedback: result, usage: {} } }], true);
  await expect(page.locator(".evaluation.running")).toBeVisible();
  await expect(page.locator(".evaluation article")).toHaveCount(0);
  await page.getByText("Stop scan").click();
});

test("repeated role headings defer a prefix and identify the later story by excerpt", async ({
  page,
}) => {
  const short = "Built tests";
  const long = "Built tests for 12 teams";
  const heading = "Acme | Engineer";
  const text = `Experience\n${heading}\n- ${short}\n\n${heading}\n- ${long}`;
  const { emit, stream } = await upload(page, text);
  const field = (field: string, value: string) => ({
    type: "field", part: "experience", index: 0, field, value,
  });
  await emit([
    field("employer", "Acme"),
    field("title", "Engineer"),
    field("contribution", short),
  ]);
  const preview = page.locator("[data-preview=experience]");
  const note = page.locator(".evaluation article").first();
  await expect(preview.locator("[data-field=contribution]")).toHaveText(short);
  await expect(note).toHaveCount(0);
  await emit([field("contribution", long)]);
  await expect(preview).toContainText(long);
  await expect(preview).not.toContainText("Story 1");
  await expect(note).toContainText(long);
  await expect(note).not.toContainText("Story 1");
  const feedback = {
    profile: { ...result.profile, name: "" },
    links: [], custom: [], skills: [], sections: [], education: "", summary: "",
    experience: [long, short].map((contribution) => ({
      employer: "Acme", title: "Engineer", dates: "", team: "", contribution,
    })),
  };
  await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await expect(page.locator(".evaluation.running")).toBeVisible();
  await expect(note).toContainText(long);
  const review = await stream.evaluate((s) => JSON.parse(s.calls[1]).task.text);
  expect(review.split("\n\n")).toEqual([
    "Acme · Engineer · " + short,
    "Acme · Engineer · " + long,
  ]);
  await page.getByText("Stop scan").click();
});

test("an unsafe unheaded role stays private and marks the review partial", async ({
  page,
}) => {
  const safe = "Beta | Engineer\n- Built tests.";
  const text = "Acme | Engineer\n- Launched https://example.test\n\n" + safe;
  const { stream, emit } = await upload(page, text);
  expect(await stream.evaluate((s) => JSON.parse(s.calls[0]).task.experience)).toEqual([safe]);
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await complete({
    profile: { ...result.profile, name: "" },
    links: [], custom: [], skills: [], sections: [], education: "", summary: "",
    experience: [{
      employer: "Beta", title: "Engineer", dates: "", team: "",
      contribution: "Built tests.",
    }],
  });
  const evaluation = page.locator(".evaluation");
  await expect(evaluation).toContainText("Partial review");
  await expect(evaluation).toContainText("Unrecognized experience may be omitted");
  expect(await stream.evaluate((s) => s.calls.join(""))).not.toMatch(/Acme|example\.test/);
  await complete({ finding: "Explain the tests.", excerpt: "Built tests." });
  await expect(evaluation).toContainText("Explain the tests.");
  await expect(evaluation).toContainText("Some information may have stayed local");
  await expect(evaluation).toContainText("Unrecognized experience may be omitted");
});

for (const [label, story] of [
  ["plain text", "Built a dashboard for\n  regional teams and"],
  ["abbreviations", "Built a dashboard for U.S.\n  regional teams in the U.K."],
]) {
  test("an unsafe continuation excludes the entire wrapped story with " + label, async ({ page }) => {
    const text = source.replace(work, work + "\n- " + story + "\n  users at https://example.test");
    const { stream, emit } = await upload(page, text, true);
    expect(await stream.evaluate((s) => JSON.parse(s.calls[0]).task.experience)).toEqual([work]);
    await emit(fieldsFor(task, result));
    await expect(page.locator(".evaluation article")).toContainText("Built a release");
    await emit([{ type: "complete", data: { feedback: result, usage: {} } }], true);
    await expect(page.locator(".evaluation")).toContainText("Partial review");
    const calls = await stream.evaluate((s) => s.calls);
    expect(calls).toHaveLength(2);
    expect(calls.join("")).not.toMatch(/Built a dashboard|regional teams|users at https/);
    await page.getByText("Stop scan").click();
    await page.locator(".company-head").click();
    await expect(page.getByText(/Story 1 · Proposal/i)).toHaveCount(1);
    await expect(page.getByText(/Story 2 · From original/i)).toHaveCount(1);
    await page.getByText(/Show original resume/).click();
    await expect(page.locator(".intro .source")).toHaveText(text);
  });
}

test("a lone truncated contribution never qualifies as automatic experience", () => {
  const role = "Acme | Engineer\n- Built a dashboard for\n users at https://example.test";
  for (const prefix of ["Experience\n", ""]) {
    const text = prefix + role;
    const entry = prepare(text, {
      provider: "codex",
      engine: "gpt-6.2-sol",
      current: () => true,
      profile: false,
    });
    expect(entry.approval).toBeUndefined();
    const detected = localCompanies(text)[0].roles[0];
    const story = detected.stories[0];
    expect(story.contribution).toBe("Built a dashboard for");
    expect(completeRewriteFacts(story, text, detected.sourceBlock)).toBe(false);
    expect(completeRewriteFacts({ ...story, detected: false }, text, detected.sourceBlock)).toBe(false);
    const cited = { ...story, detected: undefined };
    expect(isImportedStory(cited, detected.sourceBlock)).toBe(true);
    expect(completeRewriteFacts(cited, "", detected.sourceBlock)).toBe(false);
  }
});

for (const [claim, qualification] of [
  ["Reduced latency by 40%", "in simulations only."],
  ["I never", "managed a team of 12."],
]) {
  test("wrapped narrative stays intact and cannot be shared: " + claim, async ({ page }) => {
    const text = ["Experience", "Cedar Labs | Engineer", claim, qualification].join("\n");
    const role = localCompanies(text)[0].roles[0];
    expect(role.stories.map(s => s.contribution)).toEqual([claim, qualification]);
    for (const story of role.stories)
      expect(completeRewriteFacts(story, text, role.sourceBlock)).toBe(false);
    await upload(page, text, false, "local");
    await page.locator(".company-head").click();
    await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
    await expect(page.getByText("Copy from Work Experience")).toHaveCount(0);
    await page.getByText(/Show original resume/).click();
    await expect(page.locator(".intro .source")).toHaveText(text);
  });
}

test("independent sentences and list items remain eligible for rewrite", () => {
  const text = "Experience\nCedar Labs | Engineer\nBuilt dashboards.\nManaged a team of 12\n- Led hiring";
  const role = localCompanies(text)[0].roles[0];
  expect(role.stories).toHaveLength(3);
  for (const story of role.stories)
    expect(completeRewriteFacts(story, text, role.sourceBlock)).toBe(true);
});

async function rerunWithStories(page: Page) {
  await page.getByText("Rerun evaluation").click();
  const choices = page.locator(".requests").getByRole("checkbox");
  await expect(choices.first()).toBeVisible();
  for (const choice of await choices.all()) {
    await expect(choice).not.toBeChecked();
    await choice.check();
  }
}

async function expectRewriteDefault(scope: Page | Locator) {
  await expect(scope.getByText("Approve and draft rewrite").locator("..").getByText(/Default model · Codex/)).toBeVisible();
  await expect(scope.getByText("Approve and draft rewrite")).toBeDisabled();
}

test("local fragments need verification after edits while authored stories remain eligible", async ({ page }) => {
  const fragment = "Built a dashboard for";
  const text = "Experience\nCedar Labs | Engineer\n- Led hiring.\n- " + fragment +
    "\n  users at https://example.test";
  const { stream, emit } = await upload(page, text, false, "local");
  await page.locator(".company-head").click();
  await page.getByLabel(/verified the facts/).last().check();
  await page.getByText("Add story", { exact: true }).click();
  await page.getByText("Write it yourself").click();
  await page.getByRole("textbox", { name: "Story", exact: true }).fill("Designed alerts.");
  await page.getByText("Save story", { exact: true }).click();
  await page.getByLabel(/verified the facts/).last().check();
  await page.getByText(/Resume evaluation runbook/).click();
  await rerunWithStories(page);
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  for (const [index, excerpt] of ["Led hiring.", fragment, "Designed alerts."].entries()) {
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(index + 1);
    await emit([{
      type: "complete", data: { feedback: { finding: "What changed?", excerpt }, usage: {} },
    }], true);
  }
  await expect(page.getByText(/Review complete/)).toBeVisible();
  expect(await stream.evaluate(s => s.calls.join(""))).not.toContain("https://example.test");
  await page.reload();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").click();
  const cards = page.locator(".story-feedback");
  await expect(cards).toHaveCount(3);
  for (const index of [0, 1, 2]) {
    const card = cards.nth(index);
    await card.getByText("Help me rewrite").click();
    if (index === 1) {
      await expect(card.getByText(/Use complete source passages/)).toBeVisible();
      await expect(card.getByText("Approve and draft rewrite")).toHaveCount(0);
    } else {
      await expect(card.getByRole("textbox")).toBeVisible();
    }
  }
  await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
  await expect(page.getByText("Copy from Work Experience")).toHaveCount(0);
});

for (const phase of ["preliminary", "pending", "final"]) {
  test("another tab's save clears " + phase + " feedback", async ({ page, context }) => {
    const { stream, emit } = await upload(page, source, true);
    const complete = (feedback: unknown) =>
      emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await emit(fieldsFor(task, result));
    const evaluation = page.locator(".evaluation");
    await expect(evaluation).toContainText("Preliminary");
    if (phase !== "preliminary") {
      await complete(result);
      await expect(page.locator(".evaluation.running")).toBeVisible();
    }
    if (phase === "final") {
      await complete({ finding: "Lead with this dashboard.", excerpt: "Built a release dashboard" });
      await expect(evaluation).toContainText("Lead with this dashboard.");
      await page.locator(".company-head").click();
      await expect(page.getByText("Help me rewrite")).toBeVisible();
    }
    const other = await context.newPage();
    await other.goto("/experience");
    if (phase === "final") {
      await other.getByText("Continue review").click();
      await other.getByText("Resume tools", { exact: true }).click();
      await other.locator(".company-head").click();
      await other.getByText("Edit story", { exact: true }).click();
      await other.getByRole("textbox", { name: "Contribution", exact: true }).fill("Built tests.");
    } else {
      await other.getByText("Resume tools", { exact: true }).click();
      await other.getByText("Edit profile").click();
      await other.getByLabel("Full name").fill("New Name");
    }
    await expect(other.getByText("Saved in this browser")).toBeVisible();
    await expect(page.getByText(/Draft changed/).first()).toBeVisible();
    await expect(evaluation.locator("article")).toHaveCount(0);
    if (phase === "final") {
      await expect(page.getByText(/Earlier Overall finding/)).toBeVisible();
      await expect(page.getByText("Help me rewrite")).toHaveCount(0);
    }
    if (phase === "preliminary") {
      await complete(result);
      await expect(page.getByText(/Automatic review skipped/)).toBeVisible();
    }
    if (phase === "pending")
      await expect.poll(() => stream.evaluate((s) => s.aborted)).toBe(true);
    await expect(page.getByRole("button", { name: "Saved resumes" })).toBeEnabled();
    await expect(page.getByText("Retry save")).toHaveCount(0);
    expect(await stream.evaluate((s) => s.calls.length)).toBe(phase === "preliminary" ? 1 : 2);
  });
}

const scanDestination = {
  provider: "codex",
  engine: "gpt-6.2-sol",
  current: () => true,
  profile: false,
} as const;

test("large numeric imports count all eligible roles before declining a scan", () => {
  const blocks = Array.from({ length: 600 }, (_, i) =>
    "Acme | Engineer\n- Managed " + (i + 1) + " projects with 20% savings.");
  const { approval, message } = prepare("Experience\n" + blocks.join("\n\n"), scanDestination);
  expect(approval).toBeUndefined();
  expect(message).toContain("600 stories");
});

test("wrapped metrics cannot become standalone imports or rewrite facts", () => {
  for (const newline of ["\n", "\r\n"]) {
    const block = "Acme | Engineer" + newline + "- Saved 3";
    const association = { employer: "Acme", title: "Engineer", team: "", dates: "" };
    const item = { ...association, context: "", contribution: "Saved 3", outcome: "", excerpt: "Saved 3", wording: "Saved 3" };
    for (const [heading, valid] of [["million | projected savings", false], ["X | Manager", true]] as const) {
      const excerpt = [block, heading, "- Built tools."].join(newline);
      const text = "Experience" + newline + excerpt;
      const role = localCompanies(text)[0].roles[0];
      const story = role.stories[0];
      const scan = prepare(text, scanDestination).approval;
      expect(scan?.input.task.experience.includes(block) ?? false).toBe(valid);
      expect(!!validateOutput({ kind: "import", text: excerpt }, { stories: [item] })).toBe(valid);
      for (const candidate of [
        story,
        { ...story, detected: false, excerpt: "" },
        { ...story, ...item, proposal: item.wording, origin: { ...association, block } },
      ]) expect(completeRewriteFacts(candidate, text, role.sourceBlock)).toBe(valid);
    }
  }
});

for (const header of ["Beta | Analyst", "Acme | Engineer"]) {
  test("a repeated excerpt cannot approve a split quantity via " + header, async ({ page }) => {
    const first = "Acme | Engineer\n- Saved 3";
    const other = header + "\n- Saved 3 hours.";
    const text = ["Experience", first, "million | projected savings", "- Built tools.", other].join("\n");
    await upload(page, text, false, "local");
    const heads = page.locator(".company-head");
    await heads.first().click();
    const approvals = page.getByLabel(/verified the facts/);
    await expect(approvals.first()).toBeDisabled();
    if (header.startsWith("Beta")) await heads.last().click();
    await approvals.last().check();
    await expect(page.getByText("Copy approved text")).toBeEnabled();
    await page.getByText("Choose experience excerpts").click();
    const choices = page.locator(".requests .choice");
    await choices.first().getByRole("checkbox").check();
    await expect(page.getByText("Preview requests")).toBeDisabled();
    await choices.last().getByRole("checkbox").check();
    await choices.first().getByRole("checkbox").uncheck();
    await expect(page.getByText("Preview requests")).toBeEnabled();
    await page.getByText("Evaluate with runbook").click();
    await expect(choices).toHaveCount(1);
    await expect(choices).toContainText("Saved 3 hours.");
    await page.goto("/agents");
    await page.getByRole("button", { name: "Download backup" }).click();
    await expect(page.getByText(/Cannot verify local records/)).toBeVisible();
  });
}

test("only the complete occurrence supports intake, fit and rewrite across repeated headings", () => {
  for (const newline of ["\n", "\r\n"]) {
    const short = "Acme | Engineer" + newline + "- Saved 3";
    const split = [short, "million | projected savings", "- Built tools."].join(newline);
    const full = short + " hours.";
    const item = { employer: "Acme", title: "Engineer", team: "", dates: "",
      contribution: "Saved 3", excerpt: "Saved 3", wording: "Saved 3", context: "", outcome: "" };
    for (const roles of [[split, full], [full, split]]) {
      const selection = roles.join(newline);
      const text = "Experience" + newline + selection;
      const companies = localCompanies(text);
      const rows = companies[0].roles;
      expect(rows).toHaveLength(2);
      expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([full]);
      for (const role of rows) {
        const story = role.stories[0];
        story.approved = true;
        expect(completeRewriteFacts(story, text, role.sourceBlock)).toBe(role.sourceBlock === full);
      }
      expect(confirmedStories(companies, { name: "Synthetic", text }).map(s => s.contribution))
        .toEqual(["Saved 3 hours."]);
      expect(validateOutput({ kind: "import", text: selection }, { stories: [item] })).toBeUndefined();
      const draft = { companies, template: readTemplate(text), revision: 0, receipts: [], findings: [] };
      expect(() => appendSection(draft, { stories: [item] }, short, sourceChecks({ text }))).toThrow();
    }
  }
});

test("automatic intake and overall review omit a split metric but retain independent roles", async ({ page }) => {
  const safe = "Beta | Analyst\n- Built reports.";
  const text = "Experience\nAcme | Engineer\n- Saved 3\nmillion | projected savings\n- Built tools.\n" + safe;
  const { stream, emit } = await upload(page, text);
  expect(await stream.evaluate(s => JSON.parse(s.calls[0]).task.experience)).toEqual([safe]);
  const feedback = {
    profile: { ...result.profile, name: "" },
    links: [], custom: [], skills: [], sections: [], education: "", summary: "",
    experience: [{ employer: "Beta", title: "Analyst", team: "", dates: "", contribution: "Built reports." }],
  };
  await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
  expect(await stream.evaluate(s => JSON.parse(s.calls[1]).task.text)).toBe("Beta · Analyst · Built reports.");
  await page.getByText("Stop scan").click();
});

test("automatic selection keeps candidate headlines out of experience and review", () => {
  const role = "Acme | Engineer\n- Built tests.";
  for (const prefix of ["", "sam@example.test\n", "Phone: 415 555 0123\nsam@example.test\n"]) {
    for (const heading of ["Sam Rivera | Senior Engineer", "Senior Engineer | Sam Rivera"]) {
      const text = `\n${prefix}${heading}\nI build reliable systems.\nExperience\n${role}\nSummary\nSam Rivera builds systems.`;
      const detected = readTemplate(text);
      expect(localCompanies(text).map((c) => c.employer)).toEqual(["Sam Rivera", "Acme"]);
      for (const profile of [false, true]) {
        for (const template of [undefined, detected]) {
          const task = prepare(text, { ...scanDestination, profile }, template).approval!.input.task;
          expect(task.experience).toEqual([role]);
          expect(task.summary).toBe("");
          if (!profile) expect(task.profile).toEqual([]);
          const feedback = {
            profile: { ...result.profile, name: "" },
            links: [], custom: [], skills: [], sections: [], education: "", summary: "",
            experience: [{
              employer: "Sam Rivera", title: "Senior Engineer", dates: "", team: "",
              contribution: "I build reliable systems.",
            }],
          };
          expect(resolveScan(task, feedback)).toBeUndefined();
        }
      }
    }
  }
});

test("automatic selection keeps inferred preambles and later personal introductions local", () => {
  const role = "Acme | Engineer\n- Built tests.";
  for (const heading of ["Sam Rivera | Senior Engineer", "Senior Engineer | Sam Rivera"]) {
    for (const [intro, workHeading] of [
      ["- Built reliable systems.", "## Professional Experience"],
      ["- Built reliable systems.\n- I mentor engineers.", "Experience"],
      ["- Built reliable systems.\n- I mentor engineers.", ""],
      ["- Built reliable systems. I mentor engineers.", ""],
      ["- Built reliable systems.\n- I mentor engineers at https://example.test", ""],
      ["- Built reliable systems.\n- Visit https://example.test\n- I mentor engineers.", ""],
      ["- Built reliable systems.\n- Built tools.\n  I mentor engineers at https://example.test", ""],
      ["- Built systems where\n  I mentor engineers.", ""],
    ]) {
      const text = [
        "sam@example.test", heading, intro, workHeading, role, "Summary", "Sam Rivera builds systems.",
      ].join("\n");
      for (const profile of [false, true]) {
        const approval = prepare(text, { ...scanDestination, profile }).approval!;
        expect(approval.input.task.experience).toEqual([role]);
        expect(approval.input.task.summary).toBe("");
        expect(JSON.stringify(approval.input)).not.toMatch(/Sam Rivera|https:/);
        expect(approval.partial).toBe(true);
        expect(approval.input.task.profile).toEqual(
          profile ? [{ field: "email", value: "sam@example.test" }] : [],
        );
      }
    }
  }
});

test("automatic selection retains clear unheaded employment", () => {
  for (const header of [
    "Acme | Engineer",
    "Cedar Labs | Engineer",
    "North Wind | Engineer",
    "North Wind | Engineer | 2020–2024",
  ]) {
    const role = header + "\n- Built tests.";
    expect(prepare(role, scanDestination).approval?.input.task.experience).toEqual([role]);
  }
});

test("automatic selection preserves a complete story before headings and unsafe bullets", () => {
  const role = "Acme | Engineer\n- Built tests";
  for (const boundary of [
    "References", "Contact", "Contact Information", "### References",
    "- Launched https://example.test", "• Launched https://example.test",
  ]) {
    const text = `Experience\n${role}\n${boundary}\nAvailable upon request`;
    const approval = prepare(text, scanDestination).approval!;
    expect(approval.input.task.experience).toEqual([role]);
    expect(approval.partial).toBe(boundary.includes("https"));
  }
});

test("automatic selection drops a story cut off after an abbreviation", () => {
  const role = "Acme | Engineer";
  for (const cut of [
    "- Built dashboards for U.S.\n customers using https://example.test",
    "- Built dashboards for U.S.\n customers in the U.K.\n using https://example.test",
    "• Built dashboards for U.S.\n customers in the U.K.\n using https://example.test",
  ]) {
    for (const prefix of ["", "Experience\n"]) {
      expect(prepare(prefix + role + "\n" + cut, scanDestination).approval).toBeUndefined();
      const complete = role + "\n- Built tests.";
      const text = prefix + complete + "\n" + cut;
      const approval = prepare(text, scanDestination).approval!;
      expect(approval.input.task.experience).toEqual([complete]);
      expect(approval.partial).toBe(true);
      const stories = localCompanies(text)[0].roles[0].stories;
      expect(stories.map((s) => s.contribution)).toEqual([
        "Built tests.",
        cut.includes("U.K.")
          ? "Built dashboards for U.S.\n customers in the U.K."
          : "Built dashboards for U.S.",
      ]);
    }
  }
});

test("automatic selection omits an unsafe wrapped narrative without a bullet boundary", () => {
  const text = "Experience\nAcme | Engineer\nBuilt dashboards for U.S.\n customers in the U.K.\n using https://example.test";
  expect(prepare(text, scanDestination).approval).toBeUndefined();
});

for (const continuation of [" customers in the U.K.", "customers across the country."]) {
  test("a wrapped abbreviation requires the full bullet before review: " + continuation, async ({ page }) => {
    const prefix = "Built dashboards for U.S.";
    const contribution = prefix + "\n" + continuation;
    const text = "Experience\nAcme | Engineer\n- " + contribution;
    const { stream, emit } = await upload(page, text);
    const row = { employer: "Acme", title: "Engineer", team: "", dates: "", contribution };
    const fields = Object.entries({ ...row, contribution: prefix })
      .filter(([, value]) => value)
      .map(([field, value]) => ({ type: "field", part: "experience", index: 0, field, value }));
    await emit(fields);
    await expect(page.locator("[data-field=contribution]")).toHaveText(prefix);
    await expect(page.locator(".evaluation article")).toHaveCount(0);
    await emit([{ type: "field", part: "experience", index: 0, field: "contribution", value: contribution }]);
    await expect(page.locator(".evaluation article")).toContainText(continuation.trim());
    const feedback = {
      profile: { ...result.profile, name: "" },
      links: [], custom: [], skills: [], sections: [], education: "", summary: "",
      experience: [row],
    };
    await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await expect(page.locator(".evaluation.running")).toBeVisible();
    const review = await stream.evaluate((s) => JSON.parse(s.calls[1]).task.text);
    expect(review).toBe("Acme · Engineer · " + contribution);
    await page.getByText("Stop scan").click();
  });
}

test("an abbreviation does not absorb an independent action or new bullet", () => {
  for (const marker of ["", " ", "- "]) {
    const text = "Experience\nAcme | Engineer\n- Built tools for the U.S.\n" + marker + "reduced costs by 20%.";
    expect(localCompanies(text)[0].roles[0].stories.map((s) => s.contribution)).toEqual([
      "Built tools for the U.S.", "reduced costs by 20%.",
    ]);
  }
});

test("automatic selection retains Phase I and other roles at the same employer", () => {
  const first = "Cedar Labs | Engineer | 2020–2024\n- Built the Phase I dashboard.";
  const second = "Cedar Labs | Senior Engineer\n- Improved our tools.";
  expect(prepare(first, scanDestination).approval?.input.task.experience).toEqual([first]);
  const text = first + "\n\n" + second + "\nSummary\nBuilt tools at Cedar Labs.";
  const task = prepare(text, scanDestination).approval!.input.task;
  expect(task.experience).toEqual([first, second]);
  expect(task.summary).toBe("Built tools at Cedar Labs.");
  const intro = first + " I mentor engineers.";
  expect(prepare(intro + "\n\n" + second, scanDestination).approval?.input.task.experience).toEqual([second]);
});

for (const state of ["skipped", "stopped", "paused"]) {
  test("evaluation note follows the scan when " + state, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const text = state === "stopped" ? source : source.replace(work, work + "\n- Led hiring.");
    const { stream, emit } = await upload(page, text, true);
    const viewport = page.getByRole("region", { name: "Resume sections" });
    if (state === "paused") {
      await viewport.dispatchEvent("wheel", { deltaY: 80 });
      await expect(page.getByRole("button", { name: "Follow scan", exact: true })).toBeVisible();
    }
    await emit(fieldsFor(task, result).filter((e) => e.part === "profile"));
    await emit([{ type: "complete", data: { feedback: result, usage: {} } }], true);
    if (state === "stopped") {
      await expect(page.locator(".evaluation.running")).toBeVisible();
      await page.getByText("Stop scan").click();
    }
    await expect(viewport.locator(".evaluation")).toContainText(
      state === "stopped" ? "Review stopped" : "Not enough complete experience",
    );
    expect(await stream.evaluate((s) => s.calls.length)).toBe(state === "stopped" ? 2 : 1);
    if (state === "paused") {
      expect(await viewport.evaluate((el) => el.scrollTop)).toBe(0);
    } else {
      await expect.poll(() => viewport.evaluate((el) => {
        const area = el.getBoundingClientRect();
        const note = el.querySelector(".evaluation p")!.getBoundingClientRect();
        return note.top >= area.top && note.bottom <= area.bottom;
      })).toBe(true);
    }
  });
}

for (const [format, newline, contact] of [
  ["CRLF", "\r\n", "Ada Rivera | Senior Engineer | ada@example.test"],
  ["CR", "\r", "Ada Rivera | Senior Engineer\nada@example.test"],
]) {
  test(format + " paste preserves multiline evidence without counting contact as omitted work", async ({ page }) => {
    const education = "Pacific College\nComputer Science";
    const summary = "Built reliable services.\nLed release teams.";
    const text = [contact, "Experience", work, "Education", education, "Summary", summary].join("\n");
    const { stream, emit } = await upload(page, text.replaceAll("\n", newline), false, "rawPaste");
    const input = await stream.evaluate((s) => JSON.parse(s.calls[0]).task);
    expect(input).toEqual({
      kind: "scan", profile: [], skills: [], sections: [],
      experience: [work], education, summary,
    });
    const feedback = {
      ...result, profile: { ...result.profile, name: "" },
      skills: [], sections: [], education, summary,
    };
    await emit(fieldsFor(task, result).filter((e) => e.part === "experience"));
    const evaluation = page.locator(".evaluation");
    await expect(evaluation).toContainText("Preliminary");
    const complete = (feedback: unknown) =>
      emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await complete(feedback);
    await expect(evaluation).toContainText("Reviewing experience");
    const review = await stream.evaluate((s) => JSON.parse(s.calls[1]).task);
    expect(review.text).toBe(
      "Cedar Labs · Senior Software Engineer · March 2021 – Present · " +
      "Built a release dashboard for 12 teams and\n  the operations group across regions",
    );
    await complete({ finding: "Explain the release process.", excerpt: "Cedar Labs" });
    await expect(evaluation).toContainText("Validated experience review");
    await expect(evaluation).not.toContainText("Partial review");
    await page.getByText(/Show original resume/).click();
    expect(await page.locator(".intro .source").textContent()).toBe(text);
  });
}

test("clipboard scan keeps the outer page still through the final review", async ({ page }) => {
  const { emit } = await upload(page, source, true, "paste");
  const outer = () => page.evaluate(() => window.scrollY);
  const y = await outer();
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await emit(fieldsFor(task, result).filter((e) => e.part === "experience"));
  await expect(page.locator(".evaluation article")).toContainText("Preliminary");
  expect.soft(await outer()).toBe(y);
  await complete(result);
  await expect(page.locator(".evaluation.running")).toBeVisible();
  expect.soft(await outer()).toBe(y);
  await complete({ finding: "Explain the release process.", excerpt: "Cedar Labs" });
  await expect(page.locator(".evaluation")).toContainText("Validated experience review");
  await expect(page.getByText("Extract stories", { exact: true })).toBeVisible();
  expect(await outer()).toBe(y);
});

test("saved-original scan stays local when another tab retests an agent", async ({ page, context }) => {
  await upload(page, source, false, "local");
  const choose = page.getByLabel("Keep everything local");
  await choose.check();
  const other = await context.newPage();
  await other.route("**/local-assessment", (route) => route.fulfill({
    json: { feedback: { finding: "Sample", exercise: "Retry" }, usage: {} },
  }));
  await other.goto("/agents");
  await manageConnections(other);
  await other.getByText("Test Codex", { exact: true }).click();
  await expect(other.getByText("Codex test passed.")).toBeVisible();
  await expect(choose).toBeChecked();
  await expect(page.getByRole("button", { name: "Start scan" })).toBeDisabled();
});

for (const target of ["", "Harbor Labs"]) {
  test("local scan after restoring " + (target ? "only metadata" : "an identical version"), async ({page}) => {
    const {stream} = await upload(page, source, false, "local");
    await page.getByLabel("Resume name").fill("My local draft");
    await page.getByText("Save as a resume").click();
    await page.getByText("Open resume").click();
    await page.getByText("Resume tools", { exact: true }).click();
    if (target) {
      await page.getByText("Target company and role (optional)").click();
      await page.getByLabel("Target company", {exact:true}).fill(target);
    }
    await page.getByRole("button",{name:/^Version 1 ·/}).click();
    await page.getByText("Restore as draft").click();
    await page.getByText("Replace working draft").click();
    await page.getByText("Scan saved original",{exact:true}).click();
    expect(await stream.evaluate(s=>s.calls)).toEqual([]);
    await page.getByRole("button",{name:"Start scan"}).click();
    await expect.poll(()=>stream.evaluate(s=>s.calls.map(c=>JSON.parse(c)))).toEqual([
      {provider:"codex",engine:"gpt-6.2-sol",task:{...task,profile:[]}},
    ]);
    await page.getByText("Stop scan").click();
  });
}

test("an imported claim missing its negation cannot be sent for rewriting", async ({ page }) => {
  const text = "Experience\nCedar Labs | Engineer\n- Did not lead the migration.";
  const { stream, emit } = await upload(page, text, false, "local");
  const calls = () => stream.evaluate(s => s.calls.length);
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await page.getByText("Choose experience excerpts").click();
  await page.locator(".requests").getByRole("checkbox").check();
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  await expect.poll(calls).toBe(1);
  const excerpt = "lead the migration.";
  await complete({ stories: [{
    employer: "Cedar Labs", title: "Engineer", team: "", dates: "",
    context: "", contribution: excerpt, outcome: "", excerpt, wording: excerpt,
  }] });
  await expect(page.getByText(/Import complete/)).toBeVisible();
  await expect(page.locator(".restart")).toHaveCount(0);
  await page.getByText(/Resume evaluation runbook/).click();
  await page.getByText("Rerun evaluation").click();
  await page.locator(".requests").getByRole("checkbox").last().check();
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  for (const count of [2, 3, 4]) {
    await expect.poll(calls).toBe(count);
    await complete({ finding: "What did you own?", excerpt });
  }
  await expect(page.getByText(/Review complete/)).toBeVisible();
  await page.locator(".company-head").click();
  await page.getByText("Help me rewrite").first().click();
  await expect(page.getByText(/Use complete source passages/)).toBeVisible();
  await expect(page.getByText("Approve and draft rewrite")).toHaveCount(0);
  const share = page.getByText("Save role to Work Experience");
  await expect(share).toHaveCount(0);
  await page.getByLabel(/verified the facts/).last().check();
  await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
  await expect(page.getByText("Copy from Work Experience")).toHaveCount(0);
  expect(await calls()).toBe(4);
});

async function startStoryReview(page: Page) {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  await page.getByText("Scan options and limits").click();
  await page.getByLabel("Keep everything local").check();
  await page.locator("input[type=file]").setInputFiles({
    name: "ada.md", mimeType: "text/markdown", buffer: Buffer.from(source),
  });
  await page.getByText("Resume tools", { exact: true }).click();
  const { stream, emit } = await mockAgent(page);
  await page.getByText("Start scan", { exact: true }).click();
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
  return { stream, emit };
}

test("review and rewrite receipts preserve an untouched original", async ({ page, context }) => {
  const { stream, emit } = await startStoryReview(page);
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  const calls = () => stream.evaluate(s => s.calls.length);
  const finding = { finding: "What changed?", excerpt: "Built a release dashboard" };
  await complete({ ...result, profile: { ...result.profile, name: "" } });
  await expect.poll(calls).toBe(2);
  await complete(finding);
  await expect(page.getByText(/Evaluation complete/)).toBeVisible();
  const other = await context.newPage();
  await other.goto("/experience");
  await other.getByText("Continue review").click();
  await other.getByText("Resume tools", { exact: true }).click();
  const baseline = other.locator(".evaluation");
  await expect(baseline).toContainText(finding.finding);
  await page.getByText(/Resume evaluation runbook/).click();
  await rerunWithStories(page);
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  await expect.poll(calls).toBe(3);
  await complete(finding);
  await expect.poll(calls).toBe(4);
  await emit([{ type: "failed", usage: {} }], true);
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await expect(page.getByText("Scan saved original")).toBeVisible();
  await expect(page.getByText(/Draft changed/)).toHaveCount(0);
  await page.locator(".company-head").click();
  const card = page.locator(".story-feedback").first();
  await card.getByText("Help me rewrite").click();
  await expectRewriteDefault(card);
  await card.getByRole("textbox").fill("Reduced delays.");
  await card.getByLabel(/accurate on their own/).check();
  await card.getByLabel("I confirm these facts").check();
  await card.getByText("Approve and draft rewrite").click();
  await expect.poll(calls).toBe(5);
  await card.getByText("Cancel rewrite").click();
  await expect(page.getByText("Agent receipts (5)")).toBeVisible();
  await expect(page.getByText("Scan saved original")).toBeVisible();
  await expect(page.getByText(/Draft changed/)).toHaveCount(0);
  await expect(page.getByText(/Evaluation complete/)).toBeVisible();
  await page.getByRole("textbox", { name: "Impact", exact: true }).fill("Check specific outcomes.");
  await page.getByText("Save new version").click();
  await expect(page.getByText(/Resume evaluation runbook/)).toContainText("v2");
  await expect(page.getByText(/Evaluation complete/)).toBeVisible();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await expect(other.getByText(/Draft changed/)).toBeVisible();
  await expect(baseline).toHaveCount(0);
  await other.locator(".company-head").click();
  await expect(other.getByText(/Earlier Overall finding/)).toBeVisible();
  await expect(other.getByText("Help me rewrite")).toHaveCount(0);
  await other.reload();
  await other.getByText("Continue review").click();
  await other.getByText("Resume tools", { exact: true }).click();
  await expect(baseline).toContainText(finding.finding);
  await page.reload();
  await page.getByText("Continue review").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.locator(".evaluation")).toContainText(finding.finding);
  await expect(page.getByText("Scan saved original")).toBeVisible();
  await expect(page.getByText(/Draft changed/)).toHaveCount(0);
  await page.getByText("Edit profile").click();
  await page.getByLabel("Full name").fill("Morgan Lee");
  await expect(other.getByText(/Draft changed/)).toBeVisible();
  await expect(baseline).toHaveCount(0);
});

for (const edit of ["rename", "version"]) {
  test("manual extraction stops after a cross-tab " + edit, async ({ page, context }) => {
    const { stream } = await upload(page, source, false, "local");
    await page.getByText("Choose experience excerpts").click();
    await page.locator(".requests").getByRole("checkbox").check();
    await page.getByText("Preview requests").click();
    const other = await context.newPage();
    await other.goto("/experience");
    await other.getByText("Resume tools", { exact: true }).click();
    if (edit === "rename") {
      await other.getByLabel("Resume name").fill("Changed elsewhere");
      await expect(other.getByText("Saved in this browser", { exact: true })).toBeVisible();
    } else {
      await other.getByText("Save as a resume", { exact: true }).click();
      await expect(other.getByText("Open resume", { exact: true })).toBeVisible();
    }
    await page.getByText("Approve and send").click();
    await expect(page.locator(".requests [role=status]")).toContainText("Stopped before");
    expect(await stream.evaluate(s => s.calls)).toEqual([]);
    await expect(page.getByText(/Agent receipts/)).toHaveCount(0);
  });
}

for (const replaced of [false, true]) {
  test("manual extraction after a local edit " + (replaced ? "stops at a replaced lifetime" : "continues with the saved edit"), async ({ page }) => {
    const text = "Experience\n" + work + "\n\nMaple Labs | Manager\n- Led hiring.";
    const { stream, emit } = await upload(page, text, false, "local");
    await page.getByText("Choose experience excerpts").click();
    const choices = page.locator(".requests").getByRole("checkbox");
    await expect(choices).toHaveCount(2);
    await choices.first().check();
    await choices.last().check();
    await page.getByText("Preview requests").click();
    await page.getByText("Approve and send").click();
    const calls = () => stream.evaluate(s => s.calls.length);
    await expect.poll(calls).toBe(1);
    await page.getByLabel("Resume name").fill("My local edit");
    await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
    if (replaced) await competingMetadataSave(page, "replace after save");
    const item = result.experience[0];
    const feedback = { stories: [{ ...item, context: "", outcome: "", excerpt: item.contribution, wording: item.contribution }] };
    await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    if (replaced) {
      await expect(page.locator(".requests [role=status]")).toContainText("Stopped before");
      expect(await calls()).toBe(1);
    } else {
      await expect.poll(calls).toBe(2);
      await emit([{ type: "complete", data: { feedback: { stories: [] }, usage: {} } }], true);
      await expect(page.getByText(/Import complete/)).toBeVisible();
    }
    await page.reload();
    await page.getByText("Resume tools", { exact: true }).click();
    await expect(page.getByLabel("Resume name")).toHaveValue("My local edit");
    await expect(page.getByText(replaced ? "Agent receipts (1)" : "Agent receipts (2)")).toBeVisible();
    await page.locator(".company-head").first().click();
    await expect(page.getByText(/Story 1 · Proposal/)).toBeVisible();
  });
}

for (const mode of ["automatic", "manual"]) {
  test(mode + " extraction and a pending profile edit recover together", async ({ page }) => {
    const { stream, emit } = await upload(page, source, false, mode === "manual" ? "local" : "file");
    const item = result.experience[0];
    if (mode === "manual") {
      await page.getByText("Choose experience excerpts").click();
      await page.locator(".requests").getByRole("checkbox").check();
      await page.getByText("Preview requests").click();
      await page.getByText("Approve and send").click();
      await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
    }
    await page.getByText("Edit profile").click();
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      let failures = 2;
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args);
        if (this.name === "drafts") {
          if (--failures === 0) IDBObjectStore.prototype.put = put;
          request.addEventListener("success", () => this.transaction.abort());
        }
        return request;
      };
    });
    await page.getByLabel("Full name").fill("Morgan Lee");
    await expect(page.getByText(/Save failed/)).toBeVisible();
    const feedback = mode === "manual"
      ? { stories: [{ ...item, context: "", outcome: "", excerpt: item.contribution, wording: item.contribution }] }
      : { ...result, profile: { ...result.profile, name: "" } };
    await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await expect(page.getByText("Agent receipts (1)")).toBeVisible();
    await page.getByText("Retry save").click();
    await expect(page.getByText("Saved in this browser")).toBeVisible();
    await page.reload();
    await page.getByText("Resume tools", { exact: true }).click();
    await expect(page.getByText("Morgan Lee", { exact: true })).toBeVisible();
    await page.locator(".company-head").click();
    await expect(page.getByText(/Story 1 · Proposal/)).toBeVisible();
    await expect(page.getByText("Agent receipts (1)")).toBeVisible();
    await expect(page.locator(".restart")).toHaveCount(0);
  });
}

test("saved scan retry discloses and uses the current runbook", async ({ page }) => {
  const { stream, emit } = await upload(page);
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await complete({});
  await expect(page.getByText(/Scan failed/)).toBeVisible();
  await page.getByText(/Resume evaluation runbook/).click();
  const rule = "Check the release cadence.";
  await page.getByRole("textbox", { name: "Overall", exact: true }).fill(rule);
  await page.getByText("Save new version").click();
  const retry = page.locator(".resume-scan");
  await expect(retry).toContainText("Resume review v2");
  await expect(retry).toContainText(rule);
  expect(await stream.evaluate(s => s.calls.length)).toBe(1);
  await retry.getByText("Start scan").click();
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
  await complete({ ...result, profile: { ...result.profile, name: "" } });
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(3);
  expect(await stream.evaluate(s => JSON.parse(s.calls[2]).task)).toMatchObject({
    version: "Resume review v2", rubric: { criteria: { Overall: rule } },
  });
  await complete({ finding: "Check cadence.", excerpt: "Built a release dashboard" });
  await expect(page.locator(".evaluation")).toContainText("Resume review v2");
  await expect(page.getByText(/Evaluation complete/)).toBeVisible();
});

test("inline resume review asks for facts, checks a proposal and keeps the saved version intact", async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let { stream, emit } = await startStoryReview(page);
  const calls = () =>
    stream.evaluate((s) => s.calls.map((body) => JSON.parse(body).task));
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  const excerpt = "Built a release dashboard";
  const finding = "What changed for the teams using the dashboard?";
  await complete({ ...result, profile: { ...result.profile, name: "" } });
  await expect.poll(async () => (await calls()).length).toBe(2);
  await complete({ finding, excerpt });
  await expect(
    page.getByText("Evaluation complete.", { exact: false }),
  ).toBeVisible();
  await page.locator(".company-head").click();
  await page.getByLabel(/verified the facts/).check();
  await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
  await page.getByText("Save as a resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").click();
  const card = page.locator(".story-feedback").first();
  await expect(card).toContainText("Resume review v1");
  await expect(card).toContainText(finding);
  await page.getByText(/Resume evaluation runbook/).click();
  await page
    .getByRole("textbox", { name: "Impact", exact: true })
    .fill("Ask about verified time saved.");
  await page.getByText("Save new version", { exact: true }).click();
  await expect(page.getByText(/Resume evaluation runbook/)).toContainText("v2");
  await expect(page.getByText(/Earlier Overall finding/)).toBeVisible();
  await expect(page.getByText("Save version", { exact: true })).toBeDisabled();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  const submitted = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("offerbound-resumes");
      request.onsuccess = () => resolve(request.result);
    });
    const tx = db.transaction("drafts", "readwrite");
    const cursor = tx.objectStore("drafts").openCursor();
    const sent = await new Promise((resolve, reject) => {
      tx.onabort = reject;
      cursor.onsuccess = () => {
        const row = cursor.result!;
        const draft = row.value;
        delete draft.companies[0].roles[0].stories[0].id;
        row.update(draft);
        tx.oncomplete = () => resolve({
          resumeId: row.key, versionId: draft.versions[0].versionId, number: 1, label: "ada.md",
        });
      };
    });
    db.close();
    const plan = JSON.parse(localStorage.getItem("offerbound.plan.v1")!);
    const role = { id: crypto.randomUUID(), title: "Engineer", level: "", location: "" };
    const company = {
      id: crypto.randomUUID(), name: "Harbor", roles: [role], applications: [{
        id: crypto.randomUUID(), role: role.id, title: "Core", status: "Applied",
        schedule: [], next: "", notes: "", submitted: sent,
      }],
    };
    localStorage.setItem("offerbound.plan.v2", JSON.stringify({
      ...plan, companies: [company], selected: company.id,
    }));
    return sent;
  });
  const preserved = () => page.evaluate(async () => {
    async function read(name: string, store: string) {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
      });
      const values = await new Promise<unknown[]>((resolve) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
      });
      db.close();
      return values;
    }
    return {
      versions: await read("offerbound-resumes", "versions"),
      originals: await read("offerbound-resumes", "originals"),
      shared: (await indexedDB.databases()).some(db => db.name === "offerbound-experience") ? await read("offerbound-experience", "records") : [],
      submitted: JSON.parse(localStorage.getItem("offerbound.plan.v2")!).companies[0].applications[0].submitted,
    };
  });
  const before = await preserved();
  expect(before.shared).toEqual([]);
  expect(before.originals).toMatchObject([{ text: source }]);
  expect(before.versions).toHaveLength(1);
  expect(before.submitted).toEqual(submitted);
  await page.reload();
  ({ stream, emit } = await mockAgent(page));
  await expect(page.getByText("Submitted · Version 1")).toBeVisible();
  await page.getByText("Open resume", { exact: true }).click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").click();
  await page.getByText(/Resume evaluation runbook/).click();
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: /story-rewrite.md/ }).click();
  const markdown = "# Rewrite\nPreserve release team attribution.";
  await page.getByRole("dialog").getByRole("textbox").fill(markdown);
  await page.getByText("Save changes", { exact: true }).click();
  await page.goBack();
  await rerunWithStories(page);
  await page.getByText("Preview requests").click();
  expect(await calls()).toHaveLength(0);
  await page.getByText("Approve and send").click();
  for (const i of [1, 2, 3]) {
    await expect.poll(async () => (await calls()).length).toBe(i);
    const input = (await calls()).at(-1);
    expect(input).toMatchObject({
      version: "Resume review v2",
      rubric: { criteria: { Impact: "Ask about verified time saved." } },
    });
    await complete({ finding, excerpt });
  }
  await expect(page.getByText(/Review complete/)).toBeVisible();
  await expect(card).toContainText("Resume review v2");
  const answer = "Cut release preparation time by 20%.";
  const help = async () => {
    await card.getByText("Help me rewrite").click();
    await expectRewriteDefault(card);
    await card.getByRole("textbox").fill(answer);
    await expect(card.getByText("Approve and draft rewrite")).toBeDisabled();
    await card.getByLabel(/accurate on their own/).check();
    await card.getByLabel("I confirm these facts").check();
  };
  const unsavedRule = page.getByRole("textbox", { name: "Impact", exact: true });
  await unsavedRule.fill("Unfinished criterion");
  await help();
  expect(await calls()).toHaveLength(3);
  const draft = card.getByText("Approve and draft rewrite");
  await draft.click();
  await expect.poll(async () => (await calls()).length).toBe(4);
  await card.getByText("Cancel rewrite").click();
  await expect(unsavedRule).toHaveValue("Unfinished criterion");
  await expect(card.getByRole("textbox")).toHaveValue(answer);
  await draft.click();
  await expect.poll(async () => (await calls()).length).toBe(5);
  await complete({ wording: "Invented 90% savings." });
  await expect(card.getByText(/No verified proposal/)).toBeVisible();
  await expect(card.getByRole("textbox")).toHaveValue(answer);
  const proposal = {
    safe: true,
    order: ["contribution", "answer"],
    checks: {
      Scope: "Teams specified.",
      Impact: "Time saved.",
      Overall: "Action first.",
    },
  };
  for (const i of [6, 7]) {
    await draft.click();
    await expect.poll(async () => (await calls()).length).toBe(i);
    const tasks = await calls();
    expect(tasks.at(-1)).not.toHaveProperty("finding");
    expect(tasks.at(-1)).toMatchObject({
      kind: "resumeRewrite",
      document: { filename: rewriteFile, version: versions(undefined, rewriteFile).length + 1, markdown },
      answer,
      rubric: tasks[2].rubric,
      contribution: result.experience[0].contribution,
    });
    expect(JSON.stringify(tasks)).not.toMatch(
      /Ada Moreno|ada@example|415|https/,
    );
    await complete(proposal);
    await expect(
      card.getByText("Checked against Resume review v2"),
    ).toBeVisible();
    await expect(page.locator(".story-summary")).not.toContainText(answer);
    await expect(
      page.getByText("Save version", { exact: true }),
    ).toBeDisabled();
    if (i === 6) {
      await card.getByText("Dismiss proposal").click();
      await help();
    }
  }
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await card.screenshot({ path: info.outputPath("rewrite.png") });
  await card.getByText("Apply to working draft").click();
  await expect(page.getByText(/Draft changed. Use the runbook/)).toBeVisible();
  await expect(page.locator(".story-summary")).toContainText(answer);
  await expect(page.getByLabel(/verified the facts/)).toBeEnabled();
  await expect(page.getByLabel(/verified the facts/)).not.toBeChecked();
  await expect(page.getByText("Save version", { exact: true })).toBeEnabled();
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.getByRole("button", { name: /^Edit Story 1,/ }).first()).toContainText(answer);
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").click();
  await expect(page.locator(".story-summary")).toContainText(answer);
  await expect(page.getByText(/Resume evaluation runbook/)).toContainText("v2");
  expect(await preserved()).toEqual(before);
  await page.getByRole("button", { name: /^Version 1 ·.*Submitted/ }).click();
  await expect(page.locator(".snapshot")).toContainText(excerpt);
  await expect(page.locator(".snapshot")).not.toContainText(answer);
  await page.getByLabel(/verified the facts/).check();
  await expect(page.getByText("Copy from Work Experience")).toHaveCount(0);
  expect(await preserved()).toEqual(before);
  await page.getByText("Edit story", { exact: true }).first().click();
  await page
    .getByRole("textbox", { name: "Outcome", exact: true })
    .fill("Changed evidence.");
  await expect(page.getByText("Confirmed evidence")).toHaveCount(0);
  await expect(page.getByLabel(/verified the facts/).first()).toBeDisabled();
});

test("editing source facts aborts a pending rewrite and retains the edit", async ({
  page,
}) => {
  const { stream, emit } = await startStoryReview(page);
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await complete({ ...result, profile: { ...result.profile, name: "" } });
  await expect.poll(() => stream.evaluate((s) => s.calls.length)).toBe(2);
  await complete({
    finding: "How did the dashboard change releases?",
    excerpt: "Built a release dashboard",
  });
  await expect(page.getByText(/Evaluation complete/)).toBeVisible();
  await page.locator(".company-head").click();
  await page.getByText("Help me rewrite").click();
  await expectRewriteDefault(page);
  await page
    .locator(".story-feedback textarea")
    .fill("Reduced release delays.");
  await page.getByLabel(/accurate on their own/).check();
  await page.getByLabel("I confirm these facts").check();
  await page.getByText("Approve and draft rewrite").click();
  await expect.poll(() => stream.evaluate((s) => s.calls.length)).toBe(3);
  const follow = page.getByRole("button", { name: /Follow(ing)? rewrite$/ });
  await expect(follow).toBeInViewport();
  await page.keyboard.press("PageUp");
  await emit([{ type: "started" }]);
  await expect(page.getByText(/Drafting and checking against/)).toBeVisible();
  await expect(follow).toHaveAttribute("aria-pressed", "false");
  await follow.click();
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  await page.getByText("Edit story", { exact: true }).click();
  const wording = page.getByRole("textbox", { name: "Resume wording" });
  const original = await wording.inputValue();
  await wording.fill("My latest edit.");
  await expect.poll(() => stream.evaluate((s) => s.aborted)).toBe(true);
  await expect(page.getByText("Apply to working draft")).toHaveCount(0);
  await expect(page.getByText("Help me rewrite")).toHaveCount(0);
  await expect(wording).toHaveValue("My latest edit.");
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await wording.fill(original);
  await page.getByText("Help me rewrite").click();
  await expectRewriteDefault(page);
  await expect(page.locator(".story-feedback textarea")).toHaveValue("Reduced release delays.");
  await expect(page.getByLabel("I confirm these facts")).not.toBeChecked();
  await expect(page.getByText("Apply to working draft")).toHaveCount(0);
  await expect(page.getByText("Saved in this browser")).toBeVisible();
});

async function competingMetadataSave(page: Page, edit: "rename" | "runbook" | "replace after save" = "rename") {
  await page.evaluate((edit) => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      if (args[0] === "drafts" && args[1] === "readwrite") {
        IDBDatabase.prototype.transaction = transaction;
        const first = edit === "replace after save" ? transaction.apply(this, args) : undefined;
        const competing = transaction.call(this, "drafts", "readwrite");
        const cursor = competing.objectStore("drafts").openCursor();
        cursor.onsuccess = () => {
          const draft = cursor.result!.value;
          if (edit === "replace after save") {
            draft.lifetime = crypto.randomUUID();
            cursor.result!.update(draft);
            return;
          }
          if (edit === "runbook") draft.runbooks = [{
            version: "Resume review v2",
            criteria: { Scope: "Check ownership.", Impact: "Check metrics.", Overall: "Check clarity." },
          }];
          else draft.name = "Updated elsewhere";
          draft.revision++;
          draft.metadataWrites = (draft.metadataWrites ?? 0) + 1;
          cursor.result!.update(draft);
        };
        if (first) return first;
      }
      return transaction.apply(this, args);
    };
  }, edit);
}

async function failDraftWrite(page: Page) {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "drafts") {
        IDBObjectStore.prototype.put = put;
        request.addEventListener("success", () => this.transaction.abort());
      }
      return request;
    };
  });
}

async function pendingRewrite(page: Page, answer = "Reduced delays.") {
  const { stream, emit } = await startStoryReview(page);
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await complete({ ...result, profile: { ...result.profile, name: "" } });
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
  await complete({ finding: "What changed?", excerpt: "Built a release dashboard" });
  await expect(page.getByText(/Evaluation complete/)).toBeVisible();
  await page.locator(".company-head").click();
  await page.getByText("Help me rewrite").click();
  await expectRewriteDefault(page);
  await page.locator(".story-feedback textarea").fill(answer);
  await page.getByLabel(/accurate on their own/).check();
  await page.getByLabel("I confirm these facts").check();
  await page.getByText("Approve and draft rewrite").click();
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(3);
  return { stream, complete };
}

async function proposedRewrite(page: Page) {
  const { complete } = await pendingRewrite(page);
  await complete({
    safe: true, order: ["contribution", "answer"],
    checks: { Scope: "Clear.", Impact: "Clear.", Overall: "Clear." },
  });
  await expect(page.getByText("Apply to working draft")).toBeEnabled();
}

test("a conflicting runbook save retires a published rewrite on Apply", async ({ page }) => {
  await proposedRewrite(page);
  await competingMetadataSave(page, "runbook");
  await page.getByText("Apply to working draft").click();
  await expect(page.getByText(/Reopen before continuing/)).toBeVisible();
  await expect(page.getByText("Apply to working draft")).toHaveCount(0);
  await expect(page.getByText("Proposed wording")).toHaveCount(0);
  await expect(page.locator(".story-summary")).not.toContainText("Reduced delays.");
  const answer = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answer).toHaveValue("Reduced delays.");
  await expect(answer).toHaveJSProperty("readOnly", true);
});

for (const failure of ["conflict", "storage failure"]) {
  test("rewrite receipt preserves the answer without publishing a proposal on " + failure, async ({ page }) => {
    const { complete } = await pendingRewrite(page);
    if (failure === "conflict") await competingMetadataSave(page, "runbook");
    else await failDraftWrite(page);
    await complete({
      safe: true, order: ["contribution", "answer"],
      checks: { Scope: "Clear.", Impact: "Clear.", Overall: "Clear." },
    });
    await expect(page.getByText(failure === "conflict" ? /Reopen before continuing/ : /Save failed/)).toBeVisible();
    await expect(page.getByText("Cancel rewrite")).toHaveCount(0);
    await expect(page.getByText("Proposed wording")).toHaveCount(0);
    await expect(page.getByText("Apply to working draft")).toHaveCount(0);
    const answer = page.getByRole("textbox", { name: /Your answer/ });
    await expect(answer).toHaveValue("Reduced delays.");
    await expect(answer).toHaveJSProperty("readOnly", failure === "conflict");
    if (failure === "storage failure") {
      await page.getByText("Retry save").click();
      await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
      await expect(page.getByText("Apply to working draft")).toHaveCount(0);
      await expect(page.locator(".story-feedback textarea")).toHaveValue("Reduced delays.");
    }
  });

  test("Apply preserves the answer and original wording on " + failure, async ({ page }) => {
    await proposedRewrite(page);
    if (failure === "conflict") await competingMetadataSave(page);
    else await failDraftWrite(page);
    await page.getByText("Apply to working draft").click();
    await expect(page.getByText(/Could not apply the rewrite/)).toBeVisible();
    await expect(page.locator(".story-summary")).not.toContainText("Reduced delays.");
    await expect(page.getByText("Retry save")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Saved resumes" })).toBeEnabled();
    await page.getByText("Dismiss proposal").click();
    await page.getByText("Help me rewrite").click();
    await expect(page.locator(".story-feedback textarea")).toHaveValue("Reduced delays.");
    await page.reload();
    await page.getByText("Continue review").click();
    await page.getByText("Resume tools", { exact: true }).click();
    await page.locator(".company-head").click();
    await expect(page.locator(".story-summary")).not.toContainText("Reduced delays.");
    if (failure === "conflict") await expect(page.getByLabel("Resume name")).toHaveValue("Updated elsewhere");
  });
}

test("rescanning archives a canceled answer only for the current session", async ({ page }) => {
  const { stream, complete } = await pendingRewrite(page);
  await page.getByText("Cancel rewrite").click();
  await page.getByText("Scan saved original").click();
  await page.getByRole("button", { name: "Start scan" }).click();
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(4);
  await complete({ ...result, profile: { ...result.profile, name: "" } });
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(5);
  await complete({ finding: "New finding.", excerpt: "Built a release dashboard" });
  await expect(page.getByText(/Evaluation complete/)).toBeVisible();
  const archive = page.locator("details").filter({ has: page.getByText(/Earlier scan ·/) });
  await archive.locator("summary").click();
  const answer = archive.getByRole("textbox", { name: "Your answer" });
  await expect(answer).toHaveValue("Reduced delays.");
  await expect(answer).toHaveJSProperty("readOnly", true);
  await expect(archive.getByRole("button")).toHaveCount(0);
  await page.getByText("Help me rewrite").click();
  await expect(page.locator(".story-feedback textarea")).toHaveValue("");
  await page.reload();
  await page.getByText("Continue review").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await archive.locator("summary").click();
  await expect(answer).toHaveCount(0);
});

test("clearing a contribution keeps the pending answer readable until the story returns", async ({ page }) => {
  const { stream } = await pendingRewrite(page);
  await page.getByText("Edit story", { exact: true }).click();
  const contribution = page.getByRole("textbox", { name: "Contribution", exact: true });
  const original = await contribution.inputValue();
  await contribution.fill("");
  await expect.poll(() => stream.evaluate(s => s.aborted)).toBe(true);
  const retained = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(retained).toHaveValue("Reduced delays.");
  await expect(retained).toHaveJSProperty("readOnly", true);
  await expect(page.getByText("Help me rewrite")).toHaveCount(0);
  await expect(page.getByText("Apply to working draft")).toHaveCount(0);
  await contribution.fill(original);
  await expect(retained).toHaveCount(0);
  await page.getByText("Help me rewrite").click();
  await expectRewriteDefault(page);
  await expect(page.locator(".story-feedback textarea")).toHaveValue("Reduced delays.");
  await expect(page.getByLabel("I confirm these facts")).not.toBeChecked();
});

async function openManualReview(page: Page, { stream, complete }: Awaited<ReturnType<typeof pendingRewrite>>, excerpt: string) {
  const start = await stream.evaluate(s => s.calls.length);
  await page.getByText(/Resume evaluation runbook/).click();
  await page.getByText("Rerun evaluation").click();
  const requests = page.locator(".requests");
  await expect(requests.locator("input:checked")).toHaveCount(0);
  await expect(page.getByText("Approve and send")).toHaveCount(0);
  await requests.getByRole("checkbox", { name: excerpt }).check();
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  for (const count of [start + 1, start + 2, start + 3]) {
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(count);
    await complete({ finding: "Who used it?", excerpt });
  }
  await expect(page.getByText(/Review complete/)).toBeVisible();
  await expect(page.getByText("Approve and send")).toHaveCount(0);
  const manual = page.locator(".story-feedback").filter({ hasText: "Who used it?" }).filter({ hasText: excerpt }).first();
  await manual.getByText("Help me rewrite").click();
  return manual;
}

async function answerManualReview(page: Page, agent: Awaited<ReturnType<typeof pendingRewrite>>, excerpt = "Built a release dashboard") {
  const manual = await openManualReview(page, agent, excerpt);
  await expectRewriteDefault(manual);
  await manual.getByRole("textbox").fill("The operations team.");
  return manual;
}

test("restored metrics require review of qualifiers before a subsequent rewrite", async ({ page, browser }) => {
  const earlier = "Supported 20+ teams. Saved ≥20% in simulations only.";
  const action = "Launched a pilot.";
  const fragment = "Reduced latency by 40%";
  const text = "Experience\nCedar Labs | Engineer\n- " + fragment + "\n  in simulations only at https://example.test";
  const local = await upload(page, text, false, "local");
  await page.locator(".company-head").click();
  await page.getByLabel(/verified the facts/).check();
  await page.getByText("Add story", { exact: true }).click();
  await page.getByText("Guide me").click();
  await page.getByLabel("Situation").fill("During onboarding.");
  await page.getByLabel("Your action or behavior").fill(action);
  await page.getByText("Review wording").click();
  await page.getByText("Save story", { exact: true }).click();
  const agent = {
    stream: local.stream,
    complete: (feedback: unknown) => local.emit([{ type: "complete", data: { feedback, usage: {} } }], true),
  };
  const first = await answerManualReview(page, agent, action);
  expect(await agent.stream.evaluate(s => s.calls.join(""))).not.toContain(fragment);
  await first.getByRole("textbox").fill(earlier);
  await first.getByLabel("I confirm these facts").check();
  await first.getByText("Approve and draft rewrite").click();
  await expect.poll(() => agent.stream.evaluate(s => s.calls.length)).toBe(4);
  const proposal = {
    safe: true, order: ["context", "contribution", "answer"],
    checks: { Scope: "Clear.", Impact: "Clear.", Overall: "Clear." },
  };
  await agent.complete(proposal);
  await page.getByText("Apply to working draft").click();
  await expect(page.locator(".story-summary").filter({ hasText: action })).toContainText(earlier);
  await page.getByLabel(/verified the facts/).last().check();
  await page.getByText("Save as a resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.goto("/agents");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const restored = await browser.newPage();
  try {
    await restored.goto("/agents");
    await connectSyntheticAgents(restored);
    await restored.reload();
    await manageConnections(restored);
    await expect(restored.getByRole("button", { name: "Test Codex" })).toBeVisible();
    await restored.getByLabel("Backup file").setInputFiles({
      name: "restore.json", mimeType: "application/json", buffer: await readFile(await (await download).path()),
    });
    await expect(restored.getByRole("region", { name: "Backup and restore" }).getByRole("status")).toContainText("Read-only preview");
    await restored.getByLabel("I confirm the changes").check();
    await restored.getByRole("button", { name: "Restore backup" }).click();
    await expect(restored.getByText(/Restore complete/)).toBeVisible();
    await restored.goto("/experience");
    await restored.getByText("Open and edit", { exact: true }).click();
    await restored.locator(".company-head").click();
    await expect(restored.getByLabel(/verified the facts/).first()).not.toBeChecked();
    await expect(restored.getByLabel(/verified the facts/).last()).toBeChecked();
    const authored = "Designed alerts.";
    await restored.getByText("Add story", { exact: true }).click();
    await restored.getByText("Write it yourself").click();
    await restored.getByRole("textbox", { name: "Story", exact: true }).fill(authored);
    await restored.getByText("Save story", { exact: true }).click();
    await restored.getByText("Edit story", { exact: true }).last().click();
    const citation = restored.getByRole("textbox", { name: /Source excerpt/ });
    await citation.fill(fragment);
    const approval = restored.getByLabel(/verified the facts/).last();
    await expect(approval).toBeDisabled();
    await citation.clear();
    await expect(approval).toBeEnabled();
    await approval.check();
    await restored.getByText("Done editing", { exact: true }).click();
    const { stream, emit } = await mockAgent(restored);
    const complete = (feedback: unknown) =>
      emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await expect(restored.getByText(/Save role to Work Experience|Update shared profile|Copy from Work Experience/)).toHaveCount(0);
    const blocked = await openManualReview(restored, { stream, complete }, fragment);
    await expect(blocked.getByRole("alert")).toContainText("full original is unavailable");
    await expect(blocked.getByText("Approve and draft rewrite")).toHaveCount(0);
    await blocked.getByText("Cancel").click();
    await restored.getByText(/Resume evaluation runbook/).click();
    const manual = await answerManualReview(restored, { stream, complete }, action);
    await expect(manual.getByText("Current wording", { exact: true })).toBeVisible();
    await expect(manual).toContainText(earlier);
    await expect(manual.getByText(/Earlier confirmed answers/)).toHaveCount(0);
    const answer = earlier + " The operations team.";
    await manual.getByRole("textbox").fill(answer);
    await manual.getByLabel("I confirm these facts").check();
    const send = manual.getByText("Approve and draft rewrite");
    await expect(send).toBeDisabled();
    await manual.getByLabel(/reviewed the current wording/).check();
    await send.click();
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(7);
    expect(await stream.evaluate(s => JSON.parse(s.calls[6]).task.previousAnswers)).toBeUndefined();
    await complete(proposal);
    await manual.getByText("Apply to working draft").click();
    await expect(restored.locator(".story-summary").filter({ hasText: action })).toContainText(answer);
    await restored.getByText(/Resume evaluation runbook/).click();
    const fresh = await answerManualReview(restored, { stream, complete }, authored);
    await fresh.getByLabel("I confirm these facts").check();
    await fresh.getByText("Approve and draft rewrite").click();
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(11);
    await complete({ ...proposal, order: ["contribution", "answer"] });
    await fresh.getByText("Apply to working draft").click();
    await expect(restored.locator(".story-summary").filter({ hasText: authored })).toContainText("The operations team.");
  } finally {
    await restored.close();
  }
});

test("successive rewrites retain confirmed qualifications and numbers", async ({ page }) => {
  const earlier = "Saved 20% in simulations only.";
  const next = "The operations team.";
  const agent = await pendingRewrite(page, earlier);
  const proposal = {
    safe: true, order: ["contribution", "answer"],
    checks: { Scope: "Clear.", Impact: "Clear.", Overall: "Clear." },
  };
  await agent.complete(proposal);
  await page.getByText("Apply to working draft").click();
  await expect(page.locator(".story-summary")).toContainText(earlier);
  const approval = page.getByLabel(/verified the facts/);
  await approval.check();
  await page.getByText("Edit story", { exact: true }).click();
  await page.getByLabel("Story title").fill("Release dashboard");
  await expect(approval).not.toBeChecked();
  await expect(approval).toBeEnabled();
  await page.getByText("Done editing", { exact: true }).click();
  await approval.check();
  await page.getByRole("button", { name: /^Role location/ }).click();
  await page.getByLabel("Role location").fill("Remote");
  await expect(approval).not.toBeChecked();
  await expect(approval).toBeEnabled();
  await approval.check();
  await page.getByText("Save as a resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").click();
  const manual = await answerManualReview(page, agent);
  await expect(manual.getByText(earlier, { exact: true })).toBeVisible();
  await expect(manual.getByLabel("I confirm these facts")).not.toBeChecked();
  const calls = () => agent.stream.evaluate(s => s.calls.map(body => JSON.parse(body).task));
  expect(await calls()).toHaveLength(6);
  await manual.getByLabel(/accurate on their own/).check();
  await manual.getByLabel("I confirm these facts").check();
  const send = manual.getByText("Approve and draft rewrite");
  await send.click();
  await expect.poll(async () => (await calls()).length).toBe(7);
  expect((await calls()).at(-1)).toMatchObject({ previousAnswers: [earlier], answer: next });
  await agent.complete(proposal);
  await expect(manual.getByText(/No verified proposal/)).toBeVisible();
  await expect(manual.getByText("Apply to working draft")).toHaveCount(0);
  await send.click();
  await expect.poll(async () => (await calls()).length).toBe(8);
  await agent.complete({ ...proposal, order: ["contribution", "answer", "previousAnswers"] });
  await expect(manual.getByText(/No verified proposal/)).toBeVisible();
  await expect(manual.getByRole("textbox")).toHaveValue(next);
  await expect(manual.getByText("Apply to working draft")).toHaveCount(0);
  await send.click();
  await expect.poll(async () => (await calls()).length).toBe(9);
  await agent.complete({ ...proposal, order: ["contribution", "previousAnswers", "answer"] });
  await manual.getByText("Apply to working draft").click();
  await expect(page.locator(".story-summary")).toContainText(earlier + " " + next);
  await page.reload();
  await page.getByText("Open resume", { exact: true }).click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").click();
  await page.getByText("Confirmed evidence", { exact: true }).click();
  await expect(page.getByText(earlier, { exact: true })).toBeVisible();
  await expect(page.getByText(next, { exact: true })).toBeVisible();
  await expect(page.getByLabel(/verified the facts/)).toBeEnabled();
  await page.getByText(/Show original resume/).click();
  await expect(page.locator(".intro .source")).toHaveText(source);
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  await expect(page.locator(".snapshot")).toContainText(earlier);
  await expect(page.locator(".snapshot")).not.toContainText(next);
});

test("role edits reopen approval without losing confirmed evidence", async ({ page }) => {
  await proposedRewrite(page);
  await page.getByText("Apply to working draft").click();
  await page.getByText("Confirmed evidence", { exact: true }).click();
  const evidence = page.getByText("Reduced delays.", { exact: true });
  const approval = page.getByLabel(/verified the facts/);
  await page.getByText("Edit role", { exact: true }).click();
  for (const [label, value] of [
    ["Company", "Maple Labs"], ["Role title", "Engineer"],
    ["Team", "Delivery"], ["Start date", "2020"],
  ]) {
    await approval.check();
    const field = page.getByRole("textbox", { name: label, exact: true });
    const original = await field.inputValue();
    await field.fill(value);
    await expect(evidence).toBeVisible();
    await field.fill(original);
    await expect(approval).toBeEnabled();
    await expect(approval).not.toBeChecked();
  }
  await approval.check();
  await page.getByLabel("Present", { exact: true }).uncheck();
  await page.getByLabel("End date").fill("2025");
  await expect(evidence).toBeVisible();
  await page.getByLabel("Present", { exact: true }).check();
  await expect(approval).toBeEnabled();
  await expect(approval).not.toBeChecked();
});

for (const field of ["Context", "Contribution", "Outcome", "Source excerpt", "Resume wording"]) {
  test("changing " + field + " clears confirmed evidence", async ({ page }) => {
    await proposedRewrite(page);
    await page.getByText("Apply to working draft").click();
    const evidence = page.getByText("Confirmed evidence", { exact: true });
    await expect(evidence).toBeVisible();
    const approval = page.getByLabel(/verified the facts/);
    await approval.check();
    await page.getByText("Edit story", { exact: true }).click();
    await page.getByRole("textbox", { name: field, exact: true }).fill("Changed evidence.");
    await expect(evidence).toHaveCount(0);
    await expect(approval).not.toBeChecked();
  });
}

test("removing a story keeps baseline and manual answers separate and read-only", async ({ page }) => {
  const agent = await pendingRewrite(page);
  await page.getByText("Cancel rewrite").click();
  await answerManualReview(page, agent);
  await page.getByText("Edit story", { exact: true }).click();
  page.once("dialog", dialog => dialog.accept());
  await page.getByText("Remove story", { exact: true }).click();
  const answers = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(answers).toHaveCount(2);
  await expect(answers.nth(0)).toHaveValue("Reduced delays.");
  await expect(answers.nth(1)).toHaveValue("The operations team.");
  for (const answer of await answers.all()) await expect(answer).toHaveJSProperty("readOnly", true);
  await expect(page.getByText("Help me rewrite")).toHaveCount(0);
  await expect(page.getByText("Approve and draft rewrite")).toHaveCount(0);
  await page.reload();
  await page.getByText("Continue review").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(answers).toHaveCount(0);
});

for (const action of ["unchanged", "dismiss", "edit story", "edit profile"]) {
  test("pending Apply with " + action, async ({ page }) => {
    await proposedRewrite(page);
    const apply = page.getByText("Apply to working draft");
    const snapshot = () => page.evaluate(async () => {
      const open = indexedDB.open("offerbound-resumes");
      const db = await new Promise<IDBDatabase>(resolve => {
        open.onsuccess = () => resolve(open.result);
      });
      const read = db.transaction("drafts").objectStore("drafts").getAll();
      db.close();
      return new Promise<{ revision: number; wording: string }>(resolve => {
        read.onsuccess = () => {
          const [draft] = read.result;
          resolve({ revision: draft.revision, wording: draft.companies[0].roles[0].stories[0].wording });
        };
      });
    });
    const before = await snapshot();
    const paused = await page.evaluateHandle(() => {
      const open = IDBFactory.prototype.open;
      const gate = { release: null as null | (() => void) };
      IDBFactory.prototype.open = function (...args) {
        const request = open.apply(this, args);
        if (args[0] === "offerbound-resumes") {
          IDBFactory.prototype.open = open;
          request.addEventListener("success", event => {
            event.stopImmediatePropagation();
            gate.release = () => request.dispatchEvent(new Event("success"));
          }, { once: true });
        }
        return request;
      };
      return gate;
    });
    await apply.click();
    await expect.poll(() => paused.evaluate(g => !!g.release)).toBe(true);
    if (action === "dismiss") {
      await page.getByText("Dismiss proposal").click();
      await page.getByText("Help me rewrite").click();
    } else if (action === "edit story") {
      await page.getByText("Edit story", { exact: true }).click();
      await page.getByRole("textbox", { name: "Resume wording" }).fill("Edited wording.");
    } else if (action === "edit profile") {
      await page.getByText("Edit profile").click();
      await page.getByLabel("Full name").fill("Morgan Lee");
    }
    await expect(page.getByText("Saved in this browser")).toBeVisible();
    await paused.evaluate(g => g.release!());
    if (action === "unchanged") {
      await expect(page.locator(".story-summary")).toContainText("Reduced delays.");
      expect(await snapshot()).toEqual({
        revision: before.revision + 1,
        wording: result.experience[0].contribution + ". Reduced delays.",
      });
      return;
    }
    if (action === "edit profile") {
      await page.getByText("Dismiss proposal").click();
      await page.getByText("Help me rewrite").click();
    }
    await expect(page.getByRole("textbox", { name: /Your answer/ })).toHaveValue("Reduced delays.");
    expect(await snapshot()).toEqual({
      revision: before.revision + (action === "dismiss" ? 0 : 1),
      wording: action === "edit story" ? "Edited wording." : before.wording,
    });
  });
}

test("a stale rewrite retains the answer without blocking navigation", async ({ page, context }) => {
  const { stream } = await pendingRewrite(page);
  const other = await context.newPage();
  await other.goto("/experience");
  await other.getByText("Continue review").click();
  await other.getByText("Resume tools", { exact: true }).click();
  await other.getByText("Edit profile").click();
  await other.getByLabel("Full name").fill("New name");
  await expect(other.getByText("Saved in this browser")).toBeVisible();
  await expect.poll(() => stream.evaluate(s => s.aborted)).toBe(true);
  const retained = page.getByRole("textbox", { name: "Your answer", exact: true });
  await expect(retained).toHaveValue("Reduced delays.");
  await expect(retained).toHaveJSProperty("readOnly", true);
  await expect(page.getByText("Help me rewrite")).toHaveCount(0);
  await expect(page.getByText("Approve and draft rewrite")).toHaveCount(0);
  await expect(page.getByText("Apply to working draft")).toHaveCount(0);
  await expect(page.getByText(/Reopen before continuing/)).toBeVisible();
  await page.getByRole("button", { name: "Saved resumes" }).click();
  await page.getByText("Continue review").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.getByText("New name", { exact: true })).toBeVisible();
});

test("a baseline conflict restores the previous evaluation after a competing metadata save", async ({ page }) => {
  const { stream, emit } = await upload(page);
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  const extraction = { ...result, profile: { ...result.profile, name: "" } };
  const excerpt = "Built a release dashboard";
  await complete(extraction);
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
  await complete({ finding: "Previous evaluation.", excerpt });
  await expect(page.getByText(/Evaluation complete/)).toBeVisible();
  await page.getByText("Scan saved original").click();
  await page.getByRole("button", { name: "Start scan" }).click();
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(3);
  await complete(extraction);
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(4);
  await competingMetadataSave(page);
  await complete({ finding: "Discarded evaluation.", excerpt });
  await expect(page.getByText(/Reopen before continuing/)).toBeVisible();
  await expect(page.locator(".evaluation")).toContainText("Previous evaluation.");
  await expect(page.getByText(/Discarded evaluation/)).toHaveCount(0);
  await expect(page.getByText(/Evaluation complete/)).toHaveCount(0);
  await expect(page.getByText("Retry save")).toHaveCount(0);
});

test("a failed baseline write remains recoverable without a success message", async ({ page }) => {
  const { stream, emit } = await upload(page);
  const complete = (feedback: unknown) =>
    emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await complete({ ...result, profile: { ...result.profile, name: "" } });
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
  await failDraftWrite(page);
  await complete({ finding: "Explain the impact.", excerpt: "Built a release dashboard" });
  await expect(page.getByText(/Save failed/)).toBeVisible();
  await expect(page.getByText(/Evaluation complete/)).toHaveCount(0);
  await page.getByText("Retry save").click();
  await expect(page.getByText("Saved in this browser")).toBeVisible();
  await expect(page.getByText(/Save failed/)).toHaveCount(0);
  await page.reload();
  await page.getByText("Continue review").click();
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(page.locator(".evaluation")).toContainText("Explain the impact.");
});

test("duplicated wording requires reconfirming qualifications before replacement", async ({ page }) => {
  const qualification = "These measurements were simulations only.";
  const agent = await pendingRewrite(page, qualification);
  const proposal = {
    safe: true, order: ["contribution", "answer"],
    checks: { Scope: "Clear.", Impact: "Clear.", Overall: "Clear." },
  };
  await agent.complete(proposal);
  await page.getByText("Apply to working draft").click();
  await page.getByLabel(/verified the facts/).check();
  await page.getByText("Save as a resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.getByRole("button", { name: /^Version 1 ·/ }).click();
  await page.getByText("Duplicate for a role").click();
  await page.getByText("Create draft", { exact: true }).click();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").click();
  await expect(page.getByText("Confirmed evidence")).toHaveCount(0);
  const manual = await answerManualReview(page, agent);
  await manual.getByLabel("I confirm these facts").check();
  const send = manual.getByText("Approve and draft rewrite");
  await expect(send).toBeDisabled();
  await expect(manual.locator("p.response").filter({ hasText: qualification })).toBeVisible();
  const answer = "The operations team. " + qualification;
  await manual.getByRole("textbox").fill(answer);
  await manual.getByLabel("I confirm these facts").check();
  await manual.getByLabel(/I reviewed the current wording/).check();
  await send.click();
  await expect.poll(() => agent.stream.evaluate(s => s.calls.length)).toBe(7);
  await agent.complete(proposal);
  await manual.getByText("Apply to working draft").click();
  await expect(page.locator(".story-summary")).toContainText(answer);
});

test("unchanged guided wording needs only the ordinary rewrite consent", async ({ page }) => {
  const { stream, emit } = await upload(page, source, false, "local");
  await page.locator(".company-head").click();
  await page.getByText("Add story", { exact: true }).click();
  await page.getByText("Guide me").click();
  await page.getByLabel("Situation").fill(" During onboarding. ");
  await page.getByLabel("Your action or behavior").fill("Built dashboards.");
  await page.getByText("Review wording").click();
  await expect(page.getByLabel("Proposed wording")).toHaveValue("During onboarding. Built dashboards.");
  await page.getByText("Save story", { exact: true }).click();
  await page.getByText(/Resume evaluation runbook/).click();
  await rerunWithStories(page);
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  for (const count of [1, 2, 3]) {
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(count);
    await emit([{
      type: "complete", data: { feedback: { finding: "Who used them?", excerpt: "Built dashboards." }, usage: {} },
    }], true);
  }
  await expect(page.getByText(/Review complete/)).toBeVisible();
  const card = page.locator(".story-feedback").first();
  await card.getByText("Help me rewrite").click();
  await expectRewriteDefault(card);
  await card.getByRole("textbox").fill("New hires used them.");
  await card.getByLabel("I confirm these facts").check();
  await expect(card.getByLabel(/I reviewed the current wording|accurate on their own/)).toHaveCount(0);
  await expect(card.getByText("Approve and draft rewrite")).toBeEnabled();
});

test("mixed separators keep the original scan scope and require local review", () => {
  const block = "Cedar Labs | Engineer\n- Reduced latency by 40%.";
  const continuation = [
    "", "  ", "- This figure was a projection only. See https://example.test",
    "", "  Measured in simulations.", "", "- Production results are unknown.",
  ].join("\n");
  for (const boundary of ["Maple Labs | Engineer", "Education", "## Projects"]) {
    const original = block + "\n" + continuation;
    const text = ["Experience", original, "", boundary, "- Built tools."].join("\n");
    const role = localCompanies(text)[0].roles[0];
    expect(role.sourceBlock).toBe(block);
    expect(role.stories).toHaveLength(1);
    expect(isImportedStory(role.stories[0], role.sourceBlock)).toBe(true);
    expect(completeRewriteFacts(role.stories[0], text, role.sourceBlock)).toBe(true);
    expect(prepare(text, scanDestination).approval!.input.task.experience[0]).toBe(block);
  }
});

test("ambiguous title boundaries keep imported claims eligible for local review", () => {
  const block = "Cedar Labs | Engineer\n- Led the migration";
  for (const heading of [
    "Senior Manager", "Manager at Maple Labs", "Manager 2021 - 2022", "  Maple Labs | Manager",
    "Maple Labs | Manager", "### Maple Labs | Manager", "Only in simulations | production impact unknown",
  ]) {
    const text = ["Experience", block, heading, "- Managed a private project."].join("\n");
    const role = localCompanies(text)[0].roles[0];
    expect(isImportedStory(role.stories[0], role.sourceBlock)).toBe(true);
    expect(completeRewriteFacts(role.stories[0], text, role.sourceBlock)).toBe(true);
  }
});

test("imports require standalone review regardless of neighboring roles or sections", () => {
  const first = "Cedar Labs | Engineer\n- Built tools.";
  const second = "Maple Labs | Manager\n- Led hiring.";
  for (const separator of ["\n", "\n\n", "\nEducation\nUniversity\nExperience\n"]) {
    const text = "Experience\n" + first + separator + second;
    const companies = localCompanies(text);
    for (const [index, block] of [first, second].entries()) {
      const role = companies[index].roles[0];
      expect(role.sourceBlock).toBe(block);
      expect(isImportedStory(role.stories[0], role.sourceBlock)).toBe(true);
      expect(isImportedStory({ ...role.stories[0], detected: false, excerpt: "" }, role.sourceBlock)).toBe(true);
      expect(completeRewriteFacts(role.stories[0], text, role.sourceBlock)).toBe(true);
    }
  }
});

for (const [scenario, before, after] of [
  ["a pipe-separated qualification", "", "\nOnly in simulations | production impact unknown\n- Built monitoring tools."],
  ["an unassigned preceding qualification", "All metrics below are projections.\n\n", ""],
  ["a single imported bullet", "", ""],
]) {
  test(scenario + " stays private and requires consent before rewriting", async ({ page }) => {
    const excerpt = "Reduced latency by 40%.";
    const text = "Experience\n" + before + "Cedar Labs | Engineer\n- " + excerpt + after;
    const { stream, emit } = await upload(page, text, false, "local");
    await page.locator(".company-head").click();
    await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
    await expect(page.getByText("Copy from Work Experience")).toHaveCount(0);
    await page.getByText(/^Show original resume ·/).click();
    await expect(page.locator(".intro .source")).toHaveText(text);
    await page.getByText(/Resume evaluation runbook/).click();
    await rerunWithStories(page);
    await page.getByText("Preview requests").click();
    await page.getByText("Approve and send").click();
    for (const count of [1, 2, 3]) {
      await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(count);
      await emit([{ type: "complete", data: { feedback: { finding: "How was it measured?", excerpt }, usage: {} } }], true);
    }
    await expect(page.getByText(/Review complete/)).toBeVisible();
    const card = page.locator(".story-feedback").first();
    await card.getByText("Help me rewrite").click();
    await expectRewriteDefault(card);
    await card.getByRole("textbox").fill("I measured this in a simulation.");
    await card.getByLabel("I confirm these facts").check();
    const send = card.getByText("Approve and draft rewrite");
    await expect(send).toBeDisabled();
    await expect(card).toContainText("Show original resume");
    await card.getByLabel(/accurate on their own/).check();
    await send.click();
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(4);
    expect(await stream.evaluate(s => s.calls.join(""))).not.toMatch(/All metrics below|production impact unknown|Built monitoring tools/);
    await card.getByText("Cancel rewrite").click();
  });
}

for (const scenario of [
  "omitted role passages", "excluded bullets", "blank separators",
  "title-like continuation", "continuation with employer", "continuation with dates",
]) {
  const continuation = scenario.includes("continuation");
  const claim = continuation ? "Led the migration" : "Reduced latency by 40%.";
  const after = scenario === "continuation with employer" ? "only as acting manager at Cedar Labs"
    : scenario === "continuation with dates" ? "only as acting manager 2021 - 2022"
    : continuation ? "only as acting manager" : "This figure was a projection only.";
  const excluded = scenario !== "omitted role passages" && scenario !== "blank separators";
  const separator = continuation ? "\n " : scenario === "blank separators" ? "\n\n- " : "\n- ";
  const suffix = scenario === "excluded bullets" ? " See https://example.test" : "";
  test("automatic rewrites require local review of " + scenario, async ({ page }) => {
    const before = "Built a prototype.";
    const bullets = excluded ? [claim] : scenario === "blank separators" ? [claim, after] : [before, claim, after];
    const original = excluded ? [claim, after + suffix] : bullets;
    const { stream, emit } = await upload(page, source.replace(work.split("- ")[1], original.join(separator)));
    const complete = (feedback: unknown) =>
      emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await complete({
      ...result, profile: { ...result.profile, name: "" },
      experience: bullets.map(contribution => ({ ...result.experience[0], contribution })),
    });
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
    await complete({ finding: "How was this measured?", excerpt: claim });
    await expect(page.getByText(/Evaluation complete/)).toBeVisible();
    await page.locator(".company-head").click();
    const card = page.locator(".story-feedback");
    await card.getByText("Help me rewrite").click();
    await expectRewriteDefault(card);
    await card.getByRole("textbox").fill("I ran a simulation.");
    await card.getByLabel("I confirm these facts").check();
    const send = card.getByText("Approve and draft rewrite");
    await expect(send).toBeDisabled();
    await expect(card).toContainText("Show original resume");
    await page.getByText(/^Show original resume ·/).click();
    await expect(page.locator(".intro .source")).toContainText(after);
    const standalone = card.getByLabel(/accurate on their own/);
    await standalone.check();
    await card.getByRole("textbox").fill("I projected the change in a simulation.");
    await expect(standalone).not.toBeChecked();
    await standalone.check();
    await card.getByLabel("I confirm these facts").check();
    await send.click();
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(3);
    const request = await stream.evaluate(s => s.calls[2]);
    expect(request).toContain(claim);
    expect(request).not.toContain(before);
    expect(request).not.toContain(after);
    if (excluded) {
      expect(await stream.evaluate(s => s.calls.join(""))).not.toMatch(/acting manager|projection only|https:\/\/example\.test/);
    }
    await card.getByText("Cancel rewrite").click();
  });

  test("a remaining imported story stays isolated with " + scenario, async ({ page }) => {
    const qualification = after + suffix;
    const text = "Experience\nCedar Labs | Engineer\n- " + claim + separator + qualification;
    await upload(page, text, false, "local");
    await page.locator(".company-head").click();
    if (!excluded) {
      await page.getByText("Edit story", { exact: true }).last().click();
      page.once("dialog", dialog => dialog.accept());
      await page.getByText("Remove story", { exact: true }).click();
    }
    await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
    await expect(page.getByText("Copy from Work Experience")).toHaveCount(0);
    await page.getByText(/Show original resume/).click();
    await expect(page.locator(".intro .source")).toHaveText(text);
  });
}

test("editing a story clears manual previews and keeps completed findings", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const excerpt = "Built a dashboard.";
  const { stream, emit } = await upload(page, "Experience\nCedar Labs | Engineer\n- " + excerpt, false, "local");
  await page.locator(".company-head").click();
  await page.getByText(/Resume evaluation runbook/).click();
  await rerunWithStories(page);
  await switchToClaude(page);
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
  const follow = page.getByRole("button", { name: /Follow(ing)? review$/ });
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  await page.locator(".live").dispatchEvent("wheel", { deltaY: -80 });
  await expect(follow).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(() => window.scrollTo(0, 0));
  const finding = "Who used the dashboard?";
  await emit([{ type: "complete", data: { feedback: { finding, excerpt }, usage: {} } }], true);
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
  const preview = "What changed after release?";
  await emit([{ type: "started" }, { type: "finding", fields: { finding: preview } }]);
  await expect(page.getByText(preview, { exact: false })).toHaveCount(2);
  await expect(follow).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await follow.dispatchEvent("click");
  await expect(follow).toBeInViewport();
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  await page.getByText("Edit story", { exact: true }).click();
  const contribution = page.getByRole("textbox", { name: "Contribution", exact: true });
  await contribution.fill("Built tests.");
  await expect(page.getByText(preview, { exact: false })).toHaveCount(0);
  await expect.poll(() => stream.evaluate(s => s.aborted)).toBe(true);
  await expect(page.locator(".live")).toHaveCount(0);
  await expect(contribution).toHaveValue("Built tests.");
  await page.getByText(/Earlier Scope finding/).click();
  await expect(page.getByText("Feedback · " + finding)).toBeVisible();
});

test("manual feedback matching a title and a contribution stays in the summary", async ({ page }) => {
  const { stream, emit } = await upload(page, "Experience\nAcme | Engineer\n- Built tools.\n\nBeta | Manager\n- Hired an Engineer.", false, "local");
  await page.getByText(/Resume evaluation runbook/).click();
  await rerunWithStories(page);
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  for (const count of [1, 2, 3]) {
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(count);
    await emit([{ type: "complete", data: {
      feedback: { finding: "Clarify responsibilities.", excerpt: "Engineer" }, usage: {},
    } }], true);
  }
  await expect(page.getByText(/Review complete/)).toBeVisible();
  const summary = page.locator("section:has(> h2:text-is('Whole-resume findings'))");
  await expect(summary.locator("q")).toHaveText(["Engineer", "Engineer", "Engineer"]);
  await page.locator(".company-head").filter({ hasText: "Beta" }).click();
  await expect(page.locator(".story-feedback")).toHaveCount(0);
  await expect(page.getByText("Help me rewrite")).toHaveCount(0);
});

for (const [excerpt, contribution] of [
  ["Engineer", "Hired an Engineer."],
  ["Acme · Engineer", "Filled Acme · Engineer openings."],
  ["X", "Published reports on X."],
  ["Led a team of 3", "Published reports on X."],
]) {
  const unique = excerpt === "Led a team of 3";
  test("automatic feedback " + (unique ? "links to Acme for " : "stays in the summary for ambiguous ") + excerpt, async ({ page }) => {
    const experience = [
      { employer: "Acme", title: "Engineer", team: "", dates: "", contribution: "Led a team of 3" },
      { employer: "X", title: "Manager", team: "", dates: "", contribution: "Built tools." },
      { employer: "Beta", title: "Analyst", team: "", dates: "", contribution },
    ];
    const source = experience.map(row => row.employer + " | " + row.title + "\n- " + row.contribution).join("\n\n");
    const { stream, emit } = await upload(page, "Experience\n" + source);
    const complete = (feedback: unknown) =>
      emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await complete({
      profile: { ...result.profile, name: "" },
      links: [], custom: [], skills: [], sections: [], education: "", summary: "",
      experience,
    });
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
    await complete({ finding: "Clarify responsibilities.", excerpt });
    await expect(page.locator(".evaluation q")).toHaveText(excerpt);
    if (unique) {
      await page.locator(".company-head").filter({ hasText: "Acme" }).click();
      await expect(page.locator(".story-feedback q")).toHaveText(excerpt);
      await expect(page.getByText("Help me rewrite")).toBeVisible();
      return;
    }
    await page.locator(".company-head").filter({ hasText: "Beta" }).click();
    await expect(page.locator(".story-feedback")).toHaveCount(0);
    await expect(page.getByText("Help me rewrite")).toHaveCount(0);
  });
}

for (const excerpt of ["Led hiring.", "Built dashboards."]) {
  const extra = excerpt === "Built dashboards.";
  test("ambiguous promotion feedback stays in the summary for " + excerpt, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const block = "Senior Engineer\n- Led hiring.";
    const { stream, emit } = await upload(page, "Experience\n" + block + "\n\nBeta | " + block + (extra ? "\n- " + excerpt : ""), false, "local");
    await switchToClaude(page);
    await page.getByLabel("Keep everything local").uncheck();
    await page.getByRole("button", { name: "Start scan" }).click();
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
    const feedback = {
      profile: { ...result.profile, name: "" },
      links: [], custom: [], skills: [], sections: [], education: "", summary: "",
      experience: ["", "Beta"].map(employer => ({
        employer, title: "Senior Engineer", team: "", dates: "", contribution: "Led hiring.",
      })),
    };
    if (extra) feedback.experience.push({ ...feedback.experience[1], contribution: excerpt });
    await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
    const viewport = page.getByRole("region", { name: "Resume sections" });
    const preview = "Which team was involved? ".repeat(100);
    await emit([{ type: "finding", fields: { finding: preview } }]);
    await expect(page.locator(".evaluation")).toContainText(preview);
    await expect.poll(() => viewport.evaluate(el =>
      el.querySelector(".evaluation > p:first-of-type")!.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom
    )).toBe(true);
    await page.locator(".company-head").filter({ hasText: "Beta" }).click();
    const finding = extra ? "Who used the dashboards?" : "How many hires were made?";
    await emit([{ type: "finding", fields: { finding } }]);
    await expect(page.locator(".evaluation")).toContainText(finding);
    await expect(page.getByText(finding, { exact: false })).toHaveCount(1);
    await expect(page.getByText(/Overall review ·/)).toHaveCount(0);
    await emit([{ type: "complete", data: { feedback: { finding, excerpt }, usage: {} } }], true);
    await expect(page.locator(".evaluation q")).toHaveText(excerpt);
    await expect(page.locator(".story-feedback")).toHaveCount(0);
  });
}

for (const blank of [true, false]) {
  test(`legacy authored stories on ${blank ? "blank drafts" : "imported roles"} support sharing and rewriting`, async ({ page }) => {
    const excerpt = "Built dashboards.";
    await upload(page, "Experience\nCedar Labs | Engineer\n- Built tools.", false, "local");
    await page.evaluate(async (blank) => {
      const db = await new Promise<IDBDatabase>(resolve => {
        const request = indexedDB.open("offerbound-resumes");
        request.onsuccess = () => resolve(request.result);
      });
      const tx = db.transaction(["originals", "drafts"], "readwrite");
      const cursor = tx.objectStore("drafts").openCursor();
      await new Promise<void>((resolve, reject) => {
        tx.onabort = reject;
        tx.oncomplete = () => resolve();
        cursor.onsuccess = () => {
          const row = cursor.result!;
          if (blank) tx.objectStore("originals").put({ blank: true, name: "Blank draft", text: "" }, row.key);
          const draft = row.value;
          const role = draft.companies[0].roles[0];
          if (blank) {
            delete role.sourceBlock;
            delete role.sourceEmployer;
          }
          Object.assign(role.stories[0], {
            detected: false, excerpt: "", approved: true, context: "Cedar Labs",
            contribution: "Built dashboards.", wording: "Built dashboards.",
          });
          row.update(draft);
        };
      });
      db.close();
    }, blank);
    await page.reload();
    if (!blank) await page.getByText("Resume tools", { exact: true }).click();
    await page.locator(".company-head").click();
    await page.getByText("Edit story", { exact: true }).click();
    const citation = page.getByRole("textbox", { name: /Source excerpt/ });
    await citation.fill("Built tools.");
    await expect(page.getByLabel(/verified the facts/)).toBeDisabled();
    await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
    await page.reload();
    if (!blank) await page.getByText("Resume tools", { exact: true }).click();
    await page.locator(".company-head").click();
    await page.getByText("Edit story", { exact: true }).click();
    await citation.clear();
    await expect(page.getByLabel(/verified the facts/)).toBeEnabled();
    await page.getByLabel(/verified the facts/).check();
    await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
    await page.reload();
    if (!blank) await page.getByText("Resume tools", { exact: true }).click();
    const { stream, emit } = await mockAgent(page);
    await page.locator(".company-head").click();
    if (blank) {
      page.once("dialog", dialog => dialog.dismiss());
      await page.getByText("Save role to Work Experience").click();
    } else {
      await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
    }
    await page.getByText(/Resume evaluation runbook/).press("Enter");
    await rerunWithStories(page);
    await page.getByText("Preview requests").click();
    await page.getByText("Approve and send").click();
    for (const count of [1, 2, 3]) {
      await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(count);
      await emit([{ type: "complete", data: { feedback: { finding: "Who used them?", excerpt }, usage: {} } }], true);
    }
    await expect(page.getByText(/Review complete/)).toBeVisible();
    const card = page.locator(".story-feedback").first();
    await card.getByText("Help me rewrite").click();
    await expectRewriteDefault(card);
    await card.getByRole("textbox").fill("The support team used them.");
    await card.getByLabel("I confirm these facts").check();
    if (blank) await expect(page.getByText(/Show original resume/)).toHaveCount(0);
    else {
      await expect(card.getByText("Approve and draft rewrite")).toBeDisabled();
      await card.getByLabel(/accurate on their own/).check();
    }
    await expect(card.getByText("Approve and draft rewrite")).toBeEnabled();
  });
}

test("manual findings cannot cite generated labels", async ({ page }) => {
  const { stream, emit } = await upload(page, "Experience\nCedar Labs | Engineer\n- Built dashboards.", false, "local");
  await page.getByText(/Resume evaluation runbook/).click();
  await rerunWithStories(page);
  await page.getByText("Preview requests").click();
  await page.getByText("Approve and send").click();
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
  await emit([{ type: "complete", data: {
    feedback: { finding: "Unsupported finding", excerpt: "Contribution" }, usage: {},
  } }], true);
  await expect(page.getByText(/Request failed/)).toBeVisible();
  await expect(page.getByText("Unsupported finding")).toHaveCount(0);
  expect(await stream.evaluate(s => s.calls.length)).toBe(1);
});

for (const conflict of [true, false]) {
  test("manual approval requires a saved runbook after " + (conflict ? "a competing v2" : "a storage failure"), async ({ page }) => {
    const { stream, emit } = await upload(page, source, false, "local");
    await page.getByText(/Resume evaluation runbook/).click();
    const rule = "Ask about deployment frequency.";
    const impact = page.getByRole("textbox", { name: "Impact", exact: true });
    await impact.fill(rule);
    if (conflict) await competingMetadataSave(page, "runbook");
    else await failDraftWrite(page);
    await page.getByText("Save new version").click();
    await expect(page.getByText(/Save failed/)).toBeVisible();
    await rerunWithStories(page);
    await page.getByText("Preview requests").click();
    const approve = page.getByText("Approve and send");
    const preview = page.locator(".requests pre").nth(1);
    await expect(preview).toContainText(rule);
    await expect(approve).toBeDisabled();
    await page.locator(".company-head").click();
    await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
    await expect(page.getByText("Update shared profile")).toHaveCount(0);
    await expect(page.getByText("Start scan")).toHaveCount(0);
    await page.getByText("Retry save").click();
    await expect(impact).toHaveValue(rule);
    await expect(preview).toContainText(rule);
    expect(await stream.evaluate(s => s.calls)).toEqual([]);
    if (conflict) {
      await expect(page.getByText("Unsaved in this browser", { exact: true })).toBeVisible();
      await expect(approve).toBeDisabled();
      return;
    }
    await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
    await expect(page.getByText("Update shared profile")).toHaveCount(0);
    await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
    await approve.click();
    for (const count of [1, 2, 3]) {
      await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(count);
      expect(await stream.evaluate(s => JSON.parse(s.calls.at(-1)!).task)).toMatchObject({
        version: "Resume review v2", rubric: { criteria: { Impact: rule } },
      });
      await emit([{ type: "complete", data: {
        feedback: { finding: "What changed?", excerpt: "Built a release dashboard" }, usage: {},
      } }], true);
    }
    await expect(page.getByText(/Review complete/)).toBeVisible();
  });
}

test("a monetary descriptor preserves the count qualifier during approval", async ({ page }) => {
  await upload(page, "Experience\nAcme | Engineer\n- Closed 20+ $1M deals.", false, "local");
  await page.locator(".company-head").click();
  const approval = page.getByLabel(/verified the facts/);
  await expect(approval).toBeEnabled();
  await page.getByText("Edit story", { exact: true }).click();
  await page.getByLabel("Resume wording").fill("Closed 20 $1M deals.");
  await expect(approval).toBeDisabled();
  await page.getByLabel("Resume wording").fill("Closed 20+ deals.");
  await expect(approval).toBeEnabled();
});

test("an arithmetic operator cannot become an approved signed fact", async ({ page }) => {
  const original = "Managed $20K + $5K.";
  await upload(page, "Experience\nAcme | Engineer\n- " + original, false, "local");
  await page.locator(".company-head").click();
  const approval = page.getByLabel(/verified the facts/);
  await expect(approval).toBeEnabled();
  await page.getByText("Edit story", { exact: true }).click();
  const excerpt = page.getByLabel("Source excerpt");
  const contribution = page.getByRole("textbox", { name: "Contribution", exact: true });
  const wording = page.getByLabel("Resume wording");
  await excerpt.fill("+ $5K");
  await contribution.fill("+ $5K");
  await wording.fill("+$5K");
  await expect(approval).toBeDisabled();
  await excerpt.fill(original);
  await expect(approval).toBeDisabled();
  await contribution.fill("$5K");
  await wording.fill("$5K");
  await expect(approval).toBeEnabled();
});

test("trailing whitespace cannot turn a monetary sum into approved evidence", async ({ page }) => {
  const claim = "Managed $20K+";
  const original = claim + " 5K€.";
  await upload(page, "Experience\nAcme | Engineer\n- " + original, false, "local");
  await page.locator(".company-head").click();
  const approval = page.getByLabel(/verified the facts/);
  await expect(approval).toBeEnabled();
  await page.getByText("Edit story", { exact: true }).click();
  const excerpt = page.getByLabel("Source excerpt");
  const contribution = page.getByRole("textbox", { name: "Contribution", exact: true });
  const wording = page.getByLabel("Resume wording");
  await excerpt.fill(claim + " ");
  await contribution.fill(claim);
  await wording.fill(claim);
  await expect(approval).toBeDisabled();
  await excerpt.fill(original);
  await contribution.fill(original);
  await wording.fill("Managed $20K.");
  await expect(approval).toBeEnabled();
});

for (const [sum, first] of [["$20K+$5K", "$20K"], ["20K€+ 5K€", "20K€"]]) {
  test("monetary addition cannot justify a lower bound during approval for " + sum, async ({ page }) => {
    await upload(page, "Experience\nAcme | Engineer\n- Managed " + sum + ".", false, "local");
    await page.locator(".company-head").click();
    const approval = page.getByLabel(/verified the facts/);
    await expect(approval).toBeEnabled();
    await page.getByText("Edit story", { exact: true }).click();
    await page.getByLabel("Resume wording").fill("Managed " + first + "+.");
    await expect(approval).toBeDisabled();
    await page.getByLabel("Resume wording").fill("Managed " + first + ".");
    await expect(approval).toBeEnabled();
  });
}

test("a numbered bullet cannot supply a dashboard count", async ({ page }) => {
  await upload(page, "Experience\nAcme | Engineer\n2. Built dashboards.", false, "local");
  await page.locator(".company-head").click();
  const approval = page.getByLabel(/verified the facts/);
  await expect(approval).toBeEnabled();
  await page.getByText("Edit story", { exact: true }).click();
  await page.getByRole("textbox", { name: "Contribution", exact: true }).fill("2. Built dashboards.");
  await page.getByLabel("Resume wording").fill("Built 2 dashboards.");
  await expect(approval).toBeDisabled();
});

test("monetary bullets remain eligible for approval and backup restore", async ({ page, browser }) => {
  const contribution = "$2 million saved.";
  await upload(page, "Experience\nAcme | Engineer\n- " + contribution, false, "local");
  await page.locator(".company-head").click();
  const approval = page.getByLabel(/verified the facts/);
  await expect(approval).toBeEnabled();
  await page.getByText("Edit story", { exact: true }).click();
  await page.getByRole("textbox", { name: "Contribution", exact: true }).fill("- " + contribution);
  await page.getByLabel("Resume wording").fill("-" + contribution);
  await expect(approval).toBeDisabled();
  await page.getByRole("textbox", { name: "Contribution", exact: true }).fill(contribution);
  await page.getByLabel("Resume wording").fill(contribution);
  await page.getByText("Done editing", { exact: true }).click();
  await approval.check();
  await page.getByText("Save as a resume", { exact: true }).click();
  await expect(page.getByText("Open resume", { exact: true })).toBeVisible();
  await page.goto("/agents");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const restored = await browser.newPage();
  try {
    await restored.goto("/agents");
    await restored.getByLabel("Backup file").setInputFiles({
      name: "restore.json", mimeType: "application/json", buffer: await readFile(await (await download).path()),
    });
    await restored.getByLabel("I confirm the changes").check();
    await restored.getByRole("button", { name: "Restore backup" }).click();
    await expect(restored.getByText(/Restore complete/)).toBeVisible();
    await restored.goto("/experience");
    await restored.getByText("Open and edit", { exact: true }).click();
    await restored.locator(".company-head").click();
    const review = restored.getByLabel(/verified the facts/);
    await expect(review).not.toBeChecked();
    await review.check();
    await expect(restored.getByText("Copy approved text")).toBeEnabled();
    await expect(restored.locator(".story-summary")).toContainText(contribution);
  } finally {
    await restored.close();
  }
});

for (const action of ["Update shared profile", "Save role to Work Experience"]) {
  test(action + " rejects a source changed during confirmation", async ({ page, context }) => {
    await page.goto("/experience");
    await page.getByText("Start a blank resume").click();
    await page.getByText("Edit profile").click();
    await page.getByLabel("Full name").fill("Alex Chen");
    await page.getByText("Done editing").click();
    await page.getByText("Add company").click();
    await page.getByText("Edit role").click();
    await page.getByLabel("Company", { exact: true }).fill("Acme");
    await page.getByLabel("Role title").fill("Engineer");
    await page.getByText("Done editing").click();
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.locator(".company-head").click();
    const other = await context.newPage();
    await other.goto("/experience");
    const consent = page.waitForEvent("dialog");
    const sharing = page.getByText(action).click();
    const dialog = await consent;
    try {
      await other.getByLabel("Resume name").fill("Changed elsewhere");
      await expect(other.getByText("Saved in this browser", { exact: true })).toBeVisible();
    } finally {
      await dialog.accept();
      await sharing;
    }
    await expect(page.getByText(/could not be updated|Could not add role/)).toBeVisible();
    if (action === "Update shared profile") {
      await other.getByText("Use current shared profile").click();
      await expect(other.getByText("Shared profile is empty.")).toBeVisible();
    } else {
      await other.getByText("Copy from Work Experience").click();
      await expect(other.getByText("No shared roles yet.")).toBeVisible();
    }
  });
}

test("clearing an imported excerpt cannot authorize a clipped fact", async ({ page }) => {
  const original = "Saved 20+ hours.";
  await upload(page, "Experience\nAcme | Engineer\n- " + original, false, "local");
  await page.locator(".company-head").click();
  await page.getByText("Edit story", { exact: true }).click();
  await page.getByLabel("Story title").fill("Savings");
  const citation = page.getByLabel("Source excerpt");
  const contribution = page.getByRole("textbox", { name: "Contribution", exact: true });
  const wording = page.getByLabel("Resume wording");
  await citation.clear();
  await contribution.fill("Saved 20 hours.");
  await wording.fill("Saved 20 hours.");
  const approval = page.getByLabel(/verified the facts/);
  await expect(approval).toBeDisabled();
  await expect(page.getByText("Save role to Work Experience")).toHaveCount(0);
  await expect(page.getByText("Saved in this browser", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").click();
  await expect(approval).toBeDisabled();
  await page.getByText("Edit story", { exact: true }).click();
  await citation.fill(original);
  await expect(approval).toBeDisabled();
  await contribution.fill(original);
  await wording.fill(original);
  await expect(approval).toBeEnabled();
});

test("returning from Settings never repeats an authorized scan", async ({ page }) => {
  const { stream } = await upload(page);
  await page.getByRole("navigation").getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/agents$/);
  await page.goBack();
  await page.getByText("Stop scan").click();
  await expect.poll(() => stream.evaluate((s) => s.aborted)).toBe(true);
  expect(await stream.evaluate((s) => s.calls)).toHaveLength(1);
});

test("repairing an unavailable default retains the next resume and requires fresh consent", async ({ page }) => {
  const { stream } = await upload(page, source, false, "local");
  await page.getByText("Import another resume").click();
  await page.getByText("Paste text", { exact: true }).click();
  const paste = page.getByLabel("Paste resume");
  await paste.fill(source);
  await page.getByText("Scan options and limits").click();
  await page.locator(".scope").getByRole("link").click();
  await page.getByLabel("Default agent and model").selectOption("");
  await page.goBack();
  await expect(paste).toHaveValue(source);
  await expect(page.getByLabel(/Include Profile/)).toHaveCount(0);
  await page.locator(".scope").getByRole("link", { name: "Settings" }).click();
  await setDefault(page, "Claude Code");
  await page.goBack();
  await expect(paste).toHaveValue(source);
  await expect(page.getByLabel("Keep everything local")).toBeChecked();
  await page.getByLabel("Keep everything local").uncheck();
  await expect(page.getByLabel(/Include Profile/)).toHaveCount(0);
  expect(await stream.evaluate((s) => s.calls)).toHaveLength(0);
  await page.getByText("Scan text", { exact: true }).click();
  await expect.poll(() => stream.evaluate(s => s.calls.map(c => JSON.parse(c)))).toEqual([
    { provider: "claude", engine: "claude-sonnet-5-6", task: { ...task, profile: [] } },
  ]);
  await page.getByText("Stop scan").click();
});

const portfolio = [
  "# Mira Vale",
  "mira@example.test",
  "## Professional Summary",
  "Builds displays.",
  "**Technical skills:** Glass, Timber",
  "## Work Experience",
  "### Birch Studio | Designer\n**May 2021 - Present | Remote**",
  "#### Gallery\n**May 2023 - Present**",
  "**Product/Domain:** Retail, Furniture",
  "**Tech stack:** CAD, Ink",
  "- Designed fixtures:\n  * Built stools.\n  * Built tables.",
  "#### Workshop\n**May 2021 - May 2023**",
  "- Designed a bench.",
  "### Elm House | Designer/Lead\n**May 2018 - May 2021 | Glen, CA**",
  "**Tools:** CAD",
  "+ Made lamps.",
  "### Elm House | Designer (Contract)\n**2016 - 2018 | Remote**",
  "1. Painted signs.",
  "## Education",
  "Bay College",
].join("\n\n");

const portfolioStories = [
  ...["Designed fixtures:", "Built stools.", "Built tables.", "Designed a bench."].map(contribution => ({
    employer: "Birch Studio", title: "Designer", dates: "May 2021 - Present", team: "", contribution,
  })),
  { employer: "Elm House", title: "Designer/Lead", dates: "May 2018 - May 2021", team: "", contribution: "Made lamps." },
  { employer: "Elm House", title: "Designer (Contract)", dates: "2016 - 2018", team: "", contribution: "Painted signs." },
];

for (const method of ["file", "drop"] as const) {
  test(method + " scans dated groups and nested lists under repeated employers", async ({ page }) => {
    const { stream, emit } = await upload(page, portfolio, false, method);
    const input: ScanTask = await stream.evaluate(s => JSON.parse(s.calls[0]).task);
    expect(input.experience).toHaveLength(3);
    expect(input.skills).toEqual([{ label: "Technical skills", value: "Glass, Timber" }]);
    expect(input.education).toBe("Bay College");
    expect(input.summary).toBe("Builds displays.");
    expect(input.sections).toEqual([]);
    expect(JSON.stringify(input)).not.toContain("mira@example.test");
    await expect(page.getByText("Start scan")).toHaveCount(0);
    const feedback = {
      ...result, profile: { ...result.profile, name: "" }, skills: input.skills,
      summary: input.summary, education: input.education, sections: [], experience: portfolioStories,
    };
    expect(validateScan(input, feedback)).toEqual(feedback);
    for (const patch of [
      { employer: "Elm House" }, { dates: "May 2023 - Present" },
      { contribution: "CAD, Ink" }, { contribution: "Made lamps." },
    ]) {
      expect(validateScan(input, {
        ...feedback, experience: [{ ...portfolioStories[0], ...patch }],
      })).toBeUndefined();
    }
    await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(2);
    const review = await stream.evaluate(s => JSON.parse(s.calls[1]).task);
    expect(review.kind).toBe("review");
    expect(review.text).not.toContain("Mira");
    for (const { contribution } of portfolioStories) expect(review.text).toContain(contribution);
    await emit([{ type: "complete", data: {
      feedback: { finding: "Describe the finish.", excerpt: "Painted signs." }, usage: {},
    } }], true);
    await expect(page.locator(".evaluation")).toContainText("Validated experience review");
    await expect(page.locator(".company-head")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Save as a resume", exact: true })).toHaveCount(1);
    await page.getByText(/Show original resume/).click();
    expect(await page.locator(".intro .source").textContent()).toBe(portfolio);
  });
}

test("list context cannot absorb another section or assign its dates to the role", () => {
  const groups = localCompanies(portfolio);
  expect(groups.map(group => group.roles.length)).toEqual([1, 2]);
  for (const { roles } of groups)
    for (const role of roles)
      for (const story of role.stories)
        expect(completeRewriteFacts(story, portfolio, role.sourceBlock)).toBe(true);
  for (const heading of ["References", "Profile", "Education", "Skills"]) {
    const text = "## Experience\n### Pine | Engineer\n\n- Built tools.\n\n#### " +
      heading + "\n**2020 - 2021**\n- Unrelated details.";
    expect(prepare(text, scanDestination).approval?.input.task.experience)
      .toEqual(["### Pine | Engineer\n\n- Built tools."]);
  }
});

test("a long structured resume keeps every role in a single bounded scan", () => {
  const blocks = Array.from({ length: 8 }, (_, i) =>
    "### Studio " + i + " | Engineer\n**2020 - 2022 | Dublin**\n\n" +
    Array.from({ length: 7 }, (_, j) => "- Built tool " + j + ".").join("\n\n"));
  const text = "## Employment\n" + blocks.join("\n\n");
  expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual(blocks);
  expect(localCompanies(text).map(group => group.roles[0].location)).toEqual(Array(8).fill(""));
});

test("formatted private labels and list-item roles never become prior employer evidence", () => {
  const sensitive = "### Pine | Engineer\n\n**2020 - 2022 | Visa sponsorship required**\n\n- Built tools.";
  expect(prepare("## Experience\n" + sensitive, scanDestination).approval).toBeUndefined();
  const block = "### Pine | Engineer\n**Oct 2020 - Dec 2022**\n\n- Built tools.";
  for (const tail of [
    "- Oak Labs · Remote\n  - Managed teams.", "- Oak Labs (Remote)\n  - Managed teams.", "- **Oak** (Senior Engineer)\n  - Managed teams.",
    "#### Oak, Senior Engineer, Platform\n**2021 - 2022**\n- Managed teams.",
    "- Oak GmbH\n  - Managed teams.", "- Oak Systems\n  - Managed teams.", "- Oak, Senior Engineer, Platform\n  - Managed teams.",
    "**Tools:** Ruby · **Work authorization:** US citizen",
    "#### Oak GmbH\n**2021 - 2022**\n- Managed teams.",
    "#### Project A\n**Feb 2020 - May 2020**\n- Managed teams.",
    "#### Project Atlas (Phase 2)\n2018 - 2019\n- Managed teams.",
    "- **Work authorization** US citizen", "* __Visa__ unrestricted",
    "- **Work   authorization** US citizen", "- Oak | Senior Engineer, Platform\n  - Managed teams.",
    "#### Oak GmbH\n**2018 - 2020**\n- Managed teams.",
    "- Oak | Manager\n  - Managed teams.", "#### Oak Ltd\n**2018 - 2020**\n- Managed teams.",
  ]) {
    const combined = block + "\n\n" + tail;
    const source = "## Experience\n" + combined;
    expect(prepare(source, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(localCompanies(source).flatMap(c => c.roles.map(r => r.sourceBlock))).toEqual([block]);
    expect(scanTask.safeParse({ ...task, experience: [combined] }).success).toBe(false);
  }
});

test("spaced dates and trailing tools stay with the heading and outside the story", () => {
  const block = [
    "### Pine | Engineer", "**2020 - 2022 | Dublin**", "#### Project A",
    "**2020 - 2021**", "- Built tools.\n**Tools:** Ruby", "- **Tools**: Ink",
  ].join("\n\n");
  const source = "## Experience\n" + block;
  expect(prepare(source, scanDestination).approval?.input.task.experience).toEqual([block]);
  expect(localCompanies(source)[0].roles[0]).toMatchObject({
    dates: "2020 - 2022", location: "", stories: [{ contribution: "Built tools." }],
  });
});

test("an ambiguous subsection stays local without hiding a later sibling role", () => {
  const first = "### Pine | Engineer\n- Built tools.";
  const second = "### Cedar | Engineer\n- Made desks.";
  const unknown = "#### Other notes\n- Unassigned detail.";
  const source = ["## Employment", first, unknown, second].join("\n\n");
  const approval = prepare(source, scanDestination).approval;
  expect(approval?.input.task.experience).toEqual([first, second]);
  expect(approval?.partial).toBe(true);
  expect(JSON.stringify(approval?.input)).not.toContain("Unassigned detail");
  expect(localCompanies(source).map(c => c.employer)).toEqual(["Pine", "Cedar"]);
});

test("lowercase nouns in a list do not turn a contribution into an employer", () => {
  const block = "Pine | Engineer\n- Maintenance of distributed systems\n- Reduced latency by 30%.";
  const source = "Experience\n" + block;
  expect(prepare(source, scanDestination).approval?.input.task.experience).toEqual([block]);
  expect(localCompanies(source)[0].roles[0].stories).toHaveLength(2);
});

test("embedded private labels stay out of every selected section", () => {
  const block = "### Pine | Engineer\n\n- Built tools.";
  for (const label of [
    "Work-authorization:", "Work_authorization:", "**Work‑authorisation:**", "__Work_authorization__",
    "Full_name:", "Full-name:", "**Work_**authorization:", "**Work authorization:**", "__Work   authorisation__", "~~Visa~~", "[Phone]:", "`References`",
    "**Full name:**", "Name:", "__Full   name__", "Email:", "Location:", "Address:",
    "**GitHub:**", "Portfolio:", "LinkedIn:", "Website:", "Social:", "Link:",
    "GitHub -", "Full name -", "Full   name\t", "Name –", "Portfolio =", "Social |",
    "GitHub username:", "**GitHub handle:**", "Portfolio website:", "Social account ID:",
    "GitHub profile URL -", "LinkedIn user name:", "GitHub (username):", "Portfolio [personal]:",
    "**GitHub (public account):**", "Social （personal）:", "Website for contact:",
    "Full name (legal):", "**Full name [preferred]:**", "__Name (legal)__", "Location （home）:",
    "Phone [personal]:", "Email (primary):", "Address {home}:", "Referee (former manager):",
  ]) {
    const row = "Ruby, " + label + " confidential";
    const combined = block + "\n**Tools:** " + row;
    const text = ["## Experience", combined, "## Education", row, "## Summary", row,
      "## Skills", "CAD", row, "## Projects", row].join("\n");
    const selected = prepare(text, scanDestination).approval!.input.task;
    expect(selected.experience).toEqual([block]);
    expect(JSON.stringify(selected)).not.toContain("confidential");
    expect(scanTask.safeParse({ ...task, experience: [combined] }).success).toBe(false);
  }
});

test("dated employment qualifiers remain verbatim without inventing a location", () => {
  for (const suffix of ["Full Time", "Platform Team", "Dublin", "Location: Dublin", "Remote"]) {
    const block = "Pine | Engineer\n2020 - 2022 | " + suffix + "\n- Built tools.";
    const text = "Experience\n" + block;
    expect(localCompanies(text)[0].roles[0]).toMatchObject({
      sourceBlock: block, dates: "2020 - 2022",
      location: suffix === "Remote" ? "Remote" : suffix === "Location: Dublin" ? "Dublin" : "",
    });
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
  }
});

test("collaborator bullets survive recognition and confirmed legacy exports", () => {
  for (const contribution of [
    "Collaboration with the product manager", "Collaboration with the\n  Product Manager",
    "Automated workflows with Jenkins, GitHub Actions and Docker.",
    "Collaboration with the product manager (contract)", "Rebuilt dashboards | reduced errors",
    "Support for the product manager, with hiring.",
  ]) {
    const block = "Pine | Engineer\n- " + contribution;
    const text = "Experience\n" + block;
    const companies = localCompanies("Experience\nPine | Engineer\n- Built tools.");
    const role = companies[0].roles[0];
    role.sourceBlock = block;
    Object.assign(role.stories[0], { contribution, excerpt: "- " + contribution, wording: contribution, approved: true });
    const draft = { revision: 0, companies, template: readTemplate(text), receipts: [], findings: [] };
    expect(approvedText({ id: "synthetic", draft, source: { name: "Synthetic", text } })).toBe(contribution);
    expect(restoredOriginal([draft], { name: "Synthetic", text }).blocks).toEqual([block]);
    expect(localCompanies(text)[0].roles[0].stories[0].contribution).toBe(contribution);
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
  }
});

test("saved-original scans extend legacy blocks without replacing approved or edited stories", () => {
  const old = "Pine | Engineer\n- Built tools.";
  const block = old + "\n\n- Made desks.";
  const text = "Experience\n" + block;
  const input = { ...task, experience: [block] };
  const experience = ["Built tools.", "Made desks."].map(contribution =>
    ({ employer: "Pine", title: "Engineer", dates: "", team: "", contribution }));
  const resolved = resolveScan(input, { ...result, experience })!;
  for (const state of ["approved", "edited", "removed", "untouched"]) {
    const companies = localCompanies("Experience\n" + old);
    const stories = companies[0].roles[0].stories;
    if (state === "approved") stories[0].approved = true;
    if (state === "edited") stories[0].wording = "My saved edit";
    if (state === "removed") stories.pop();
    const initial = { revision: 0, companies, template: readTemplate(text), receipts: [], findings: [] };
    const draft = structuredClone(initial);
    applyScan(draft, initial, input, resolved, text);
    expect(draft.companies).toHaveLength(1);
    expect(draft.companies[0].roles).toHaveLength(1);
    const role = draft.companies[0].roles[0];
    expect(role.stories.slice(0, -1)).toEqual(stories);
    expect(role.stories.at(-1)?.proposal).toBe("Made desks.");
    expect(confirmedStories(draft.companies, { name: "Synthetic", text }))
      .toEqual(state === "approved" ? stories : []);
  }
});

test("dated projects consume identical bullets once per occurrence in source order", () => {
  const block = ["### Pine | Engineer", "2020 - 2022", "#### Gallery", "2020 - 2021",
    "- Maintained dashboards.", "- Built tools.", "#### Workshop", "2021 - 2022",
    "- Maintained dashboards."].join("\n");
  const repeated = { employer: "Pine", title: "Engineer", team: "", dates: "2020 - 2022", contribution: "Maintained dashboards." };
  const rows = [repeated, repeated, { ...repeated, contribution: "Built tools." }];
  const input = { ...task, experience: [block] };
  expect(validateScan(input, { ...result, experience: [...rows, repeated] })).toBeUndefined();
  expect(resolveScan(input, { ...result, experience: rows })?.stories.map(s => s.item.contribution))
    .toEqual(["Maintained dashboards.", "Built tools.", "Maintained dashboards."]);
  for (const protect of [true, false]) {
    const { draft, apply } = scanDraft([block], rows);
    const stories = draft.companies[0].roles[0].stories;
    const ids = stories.map(s => s.id);
    stories[0].approved = protect;
    apply();
    expect(stories.map(s => s.id)).toEqual(ids);
    expect(stories.map(s => s.proposal)).toEqual([protect ? "" : repeated.contribution, "Built tools.", repeated.contribution]);
    expect(stories[0].approved).toBe(protect);
  }
  const { draft: initial, apply } = scanDraft([block], rows);
  apply();
  const resolved = resolveScan(input, { ...result, experience: rows })!;
  const partial = scanDraft([block], [repeated, rows[2]]);
  partial.apply();
  for (const state of ["unchanged", "edited", "reordered", "extra", "approved", "changed excerpt"]) {
    const saved = structuredClone(partial.draft);
    const prior = saved.companies[0].roles[0].stories;
    if (state === "edited") prior[2].context = "Saved context";
    if (state === "reordered") prior.reverse();
    if (state === "extra") prior.push({ ...prior[2], id: crypto.randomUUID() });
    if (state === "approved") prior[2].approved = true;
    if (state === "changed excerpt") prior[2].excerpt = "Other source";
    const draft = structuredClone(saved);
    const mapped = applyScan(draft, saved, input, resolved, "Experience\n" + block);
    const current = draft.companies[0].roles[0].stories;
    if (state !== "unchanged") {
      expect([...mapped]).toEqual([current[1]]);
      expect(current).toEqual(prior);
      continue;
    }
    expect([...mapped]).toEqual(current);
    expect(current.map(s => s.id)).toEqual(prior.map(s => s.id));
    expect(current.map(s => s.proposal)).toEqual([repeated.contribution, "Built tools.", repeated.contribution]);
    const reviewed = reviewStories(draft.companies).filter(row => mapped.has(row.story));
    const review = { kind: "review", role: "General resume", level: "Unspecified",
      criterion: "Overall", version: runbook.version, text: block } as const;
    expect(linkFinding(review, reviewed, "Built tools.", 2)?.storyId).toBe(prior[1].id);
    expect(linkFinding(review, reviewed, repeated.contribution, 2)).toBeUndefined();
  }
  for (const state of ["unchanged", "extra", "removed", "edited", "reordered", "changed origin"]) {
    const draft = structuredClone(initial);
    const current = draft.companies[0].roles[0].stories;
    if (state === "extra") current.push({ ...current[0], id: crypto.randomUUID() });
    if (state === "removed") current.pop();
    if (state === "edited") current[0].wording = "Saved edit";
    if (state === "reordered") current.reverse();
    if (state === "changed origin") current[0].origin!.employer = "Other";
    const mapped = applyScan(draft, initial, input, resolved, "Experience\n" + block);
    expect([...mapped]).toEqual(state === "unchanged" ? current : [current[1]]);
  }
});

test("inline skills preserve summary prose as separate exact scan excerpts", () => {
  const text = "## Summary\nBuilds displays.\n**Technical skills:** CAD\nDesigns furniture.";
  const template = readTemplate(text);
  expect(template.summary).toBe("Builds displays.\nDesigns furniture.");
  for (const detected of [template, undefined]) {
    const selected = prepare(text, scanDestination, detected).approval!.input.task;
    expect(selected.skills).toEqual([{ label: "Technical skills", value: "CAD" }]);
    expect(selected.summary).toBe("");
    expect(selected.sections).toEqual([
      { label: "Summary", value: "Builds displays." },
      { label: "Summary", value: "Designs furniture." },
    ]);
  }
});

test("technology names survive skills and list context without sharing profile labels", () => {
  const block = "### Pine | Engineer\n\n- Built tools.\n**Tools:** Jenkins, GitHub Actions and Docker.";
  const text = "## Skills\nPython, GitHub Actions\nGitHub Actions\n## Experience\n" + block;
  const selected = prepare(text, scanDestination).approval!.input.task;
  expect(selected.skills.map(row => row.value)).toEqual(["Python, GitHub Actions", "GitHub Actions"]);
  expect(selected.experience).toEqual([block]);
});

test("context labels cannot assign a second job's work to the preceding employer", () => {
  const prefix = "Pine | Engineer\n- Built tools.";
  for (const label of ["Project: Oak | Senior Engineer", "**Projects:** Senior Engineer at Oak",
    "Product/Domain： Oak, Designer", "Tools: Oak | Senior Engineer", "Tech stack: Head of Operations at Oak"]) {
    for (const marker of ["- ", ""]) {
      const block = prefix + "\n" + marker + label + "\n - Led hiring.";
      const text = "Experience\n" + block;
      expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(["Built tools."]);
      expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([prefix]);
      expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(false);
    }
  }
  for (const label of ["Project: Atlas", "Tools: Python, SQL", "Domain: Finance"]) {
    const block = prefix + "\n- " + label + "\n- Shipped releases.";
    expect(localCompanies("Experience\n" + block)[0].roles[0].stories.map(s => s.contribution))
      .toEqual(["Built tools.", "Shipped releases."]);
  }
});

test("nested job titles stay out of the preceding role regardless of case", () => {
  const block = "Pine | Engineer\n\n- Built tools.";
  for (const title of [
    "Project Atlas (Senior Engineer)", "Managed Services Engineer:", "**Managed Services Engineer**:", "**Managed Services Engineer:**",
    "Project Manager: Oak", "Oak: Project Manager", "**Project Manager**： Oak", "Oak： **Project Manager**",
    "Managed Services Engineer", "**Managed Services Engineer**", "Managed Services Director of Operations",
    "Managed services engineer for Oak", "Senior engineer for Oak", "senior engineer for Oak",
    "Chief of Staff", "Head of Product for Europe", "Director of Engineering for Europe",
    "Head of Operations", "**Head of Operations**", "Senior engineer", "senior engineer", "Senior Engineer", "**Product manager**", "Oak | senior engineer",
    "Oak | Research and Development Manager", "Research and Development Manager at Oak",
    "Oak · Director for Research and Development Manager", "Oak, Research and Development Manager",
    "Oak | Director of Engineering", "Director of Engineering at Oak", "Oak · VP of Product",
    "Oak, Director of Engineering", "Oak, Head of Operations", "Head of Operations (Oak)",
    "Oak（Head of Operations）", "Head of Operations，Oak",
    "Managed Services Engineer | Oak", "Managed Services Engineer at Oak",
    "Managed Services Engineer, Oak Labs", "Managed Services Engineer (Oak Labs)",
    "Oak Labs (Managed Services Engineer)", "Managed Services Engineer ▪ Oak Labs",
    "Managed Services Engineer / Oak Labs", "Managed Services Engineer（Oak Labs）",
    "Managed Services Director of Operations · Oak", "Oak | Managed Services Engineer",
    ...[" | ", " · ", " • ", " / ", "/", " ▪ ", " ● ", " ◦ ", "\t", "  ", " - ", " – ", " at "].flatMap(separator =>
      ["Oak" + separator + "Head of Operations", "Head of Operations" + separator + "Oak"]),
  ]) {
    const combined = block + "\n\n- " + title + "\n  - Managed a team.";
    const text = "Experience\n" + combined;
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(localCompanies(text).flatMap(c => c.roles.flatMap(r => r.stories.map(s => s.contribution))))
      .toEqual(["Built tools."]);
    expect(scanTask.safeParse({ ...task, experience: [combined] }).success).toBe(false);
  }
});

test("shortened and repeated originals retain saved roles and exact citations on rescan", () => {
  for (const newline of ["\n", "\r\n"]) {
    const short = "Pine | Engineer" + newline + "- Built tools.";
    const original = short + newline + "- Oak Labs";
    const input = { ...task, experience: [short] };
    const experience = [{ employer: "Pine", title: "Engineer", dates: "", team: "", contribution: "Built tools." }];
    const resolved = resolveScan(input, { ...result, experience })!;
    for (const count of [1, 2]) {
      const text = ["Experience", ...Array(count).fill(original)].join(newline);
      const companies = localCompanies(text.replaceAll("Oak Labs", "Made desks."));
      for (const role of companies[0].roles) {
        role.sourceBlock = original;
        Object.assign(role.stories[1], { contribution: "Oak Labs", excerpt: "- Oak Labs", wording: "Oak Labs", approved: true });
      }
      const initial = { revision: 0, companies, template: readTemplate(text), receipts: [], findings: [] };
      const draft = structuredClone(initial);
      applyScan(draft, initial, input, resolved, text);
      expect(draft.companies).toEqual(companies);
      const source = { name: "Synthetic", text };
      expect(approvedText({ id: "synthetic", draft, source })).toBe(Array(count).fill("Oak Labs").join("\n\n"));
      expect(restoredOriginal([draft], source).blocks).toEqual([original]);
      const item = draft.companies[0].roles[0].stories[1];
      item.wording = "Oak Labs served 50 clients.";
      expect(confirmedStories(draft.companies, source)).not.toContain(item);
      item.wording = item.contribution;
      item.excerpt = "Unrelated evidence";
      expect(confirmedStories(draft.companies, source)).not.toContain(item);
    }
  }
});

test("explicit contact separators keep handles out of skill extraction", () => {
  for (const separator of [" - ", " – ", " = ", " | ", "\t", "  ", " (username): ", " [account]: ", " public profile: "]) {
    const text = "## Skills\nGitHub Actions\nGitHub" + separator + "mira-dev";
    expect(prepare(text, scanDestination).approval?.input.task.skills)
      .toEqual([{ label: "", value: "GitHub Actions" }]);
  }
});

test("title-first lookahead cannot consume section headings and their dates", () => {
  const content = "2020 - 2022\n\n- Studied computing.";
  for (const heading of ["## Education", "Education", "**Education**", "#### Education", "## Skills", "## Profile", "## Summary", "### Notes", "#### Notes"]) {
    const block = ["### Engineer", heading, content].join("\n");
    const text = "## Experience\n" + block;
    const template = readTemplate(text);
    expect(localCompanies(text)).toEqual([]);
    expect(prepare(text, scanDestination).approval?.input.task.experience ?? []).toEqual([]);
    expect(roleLines(block)[0]).toBe("### Engineer");
    expect(roleBlocks(block)).not.toEqual([block]);
    expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(false);
    if (heading.includes("Education")) expect(template.education).toBe(content);
    if (heading.includes("Summary")) expect(template.summary).toBe(content);
    if (heading.includes("Skills")) expect(template.skills.map(row => row.value)).toEqual(["2020 - 2022", "Studied computing."]);
    if (heading.includes("Notes")) expect(template.sections).toContainEqual({ label: "Notes", value: content });
  }
  const block = "### Engineer\nPine\n2020 - 2022\n\n- Built tools.";
  expect(localCompanies("## Experience\n" + block)[0]).toMatchObject({
    employer: "Pine", roles: [{ title: "Engineer", dates: "2020 - 2022", sourceBlock: block }],
  });
});

test("saved wrapped citations survive independently of new outbound label checks", () => {
  for (const tail of ["Slack, LinkedIn and Teams", "GitHub - internal automation"]) {
    const contribution = "Integrated tools with\n " + tail;
    const block = "Pine | Engineer\n- " + contribution;
    const source = { name: "Synthetic", text: "Experience\n" + block };
    for (const proposal of [false, true]) {
      const companies = localCompanies("Experience\nPine | Engineer\n- Built tools.");
      const role = companies[0].roles[0];
      role.sourceBlock = block;
      const story = Object.assign(role.stories[0], {
        contribution, wording: contribution, excerpt: "- " + contribution, approved: true,
        proposal: proposal ? contribution : "", detected: !proposal,
        origin: proposal ? { block, employer: "Pine", title: "Engineer", team: "", dates: "" } : undefined,
      });
      const draft = { revision: 0, companies, template: readTemplate(source.text), receipts: [], findings: [] };
      expect(approvedText({ id: "synthetic", draft, source })).toBe(contribution);
      expect(restoredOriginal([draft], source).blocks).toEqual([block]);
      if (tail.startsWith("Slack")) expect(completeRewriteFacts(story, source.text, block)).toBe(true);
      else expect(prepare(source.text, scanDestination).approval).toBeUndefined();
      story.wording = "Integrated 12 tools.";
      expect(confirmedStories(companies, source)).toEqual([]);
    }
  }
});

test("context rows cannot splice nonadjacent text into a contribution", () => {
  for (const context of ["**Tools:** SQL", "- **Tools:** SQL", "Tech stack: SQL", "Product/Domain: Finance"]) {
    const block = "Pine | Engineer\n- Built dashboards\n" + context;
    const text = "Experience\n" + block + "\n for sales";
    const role = localCompanies(text)[0].roles[0];
    expect(role.sourceBlock).toBe(block);
    expect(role.stories.map(s => s.contribution)).toEqual(["Built dashboards"]);
    expect(completeRewriteFacts(role.stories[0], text, block)).toBe(true);
    const input = prepare(text, scanDestination).approval!.input.task;
    expect(input.experience).toEqual([block]);
    const row = { employer: "Pine", title: "Engineer", dates: "", team: "", contribution: "Built dashboards" };
    expect(validateScan({ ...task, experience: input.experience }, { ...result, experience: [row] })).toBeDefined();
    expect(validateScan({ ...task, experience: input.experience }, { ...result, experience: [
      { ...row, contribution: "Built dashboards\n for sales" },
    ] })).toBeUndefined();
    const next = block + "\n- Made reports\n for sales";
    expect(localCompanies("Experience\n" + next)[0].roles[0].stories.map(s => s.contribution))
      .toEqual(["Built dashboards", "Made reports\n for sales"]);
  }
});

test("subordinate Markdown titles stay attached to their employer through scan and backup", () => {
  for (const before of ["\n", "\n\n", "\r\n  \r\n", "\n\n\n\n\n"]) for (const gap of ["\n", "\n\n"]) {
    const header = "### Pine" + before + "#### Senior Engineer";
    const block = header + gap + "- Built tools.";
    const text = "## Experience\n" + block;
    const source = { name: "Synthetic", text };
    const companies = localCompanies(text);
    expect(companies).toMatchObject([{ employer: "Pine", roles: [{
      title: "Senior Engineer", sourceBlock: block, stories: [{ contribution: "Built tools." }],
    }] }]);
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(roleBlocks(block)).toEqual([block]);
    expect(roleLines(block)[0]).toBe(header);
    const item = companies[0].roles[0].stories[0];
    item.approved = true;
    expect(confirmedStories(companies, source)).toEqual([item]);
    expect(restoredOriginal([{ companies }], source).blocks).toEqual([block]);
  }
  for (const heading of ["## Senior Engineer", "### Senior Engineer", "#### Education", "#### Skills"]) {
    for (const gap of ["\n", "\n\n"]) {
      const text = "## Experience\n### Pine" + gap + heading + "\n- Built tools.";
      expect(localCompanies(text).some(c => c.employer === "Pine")).toBe(false);
    }
  }
});

test("saved promotion citations survive expanded grouping but reject duplicate or changed evidence", () => {
  for (const newline of ["\n", "\r\n"]) {
    const first = "Pine | Engineer" + newline + "- Built tools.";
    const promotion = "Senior Engineer" + newline + "- Led hiring.";
    const original = ["Experience", first, promotion].join(newline);
    const text = original + newline + newline + "- Mentored staff.";
    const row = { employer: "", title: "Senior Engineer", dates: "", team: "", contribution: "Led hiring." };
    const { draft, apply } = scanDraft([promotion], [row], original);
    apply();
    const role = draft.companies[0].roles[1];
    const item = role.stories[0];
    item.approved = true;
    const source = { name: "Synthetic", text };
    const record = { id: "synthetic", draft, source };
    expect(approvedText(record)).toBe("Led hiring.");
    expect(restoredOriginal([draft], source).blocks).toEqual([first, promotion]);
    const restored = restoredOriginal([draft]);
    expect(sourceChecks(restored).supports(item, { employer: "Pine", ...role })).toBe(true);
    expect(sourceChecks({ text: "", blocks: [promotion] }).supports(item, { employer: "Pine", ...role })).toBe(false);
    for (const changed of [text + newline + promotion, text.replace("Pine", "Elm"),
      text.replace("Led hiring.", "Led hiring. Only in simulations."), text.replace("Senior", "Other Senior")]) {
      expect(confirmedStories(draft.companies, { ...source, text: changed })).toEqual([]);
    }
    expect(sourceChecks(source).supports(item, { employer: "Elm", ...role })).toBe(false);
    item.wording = "Led hiring for 12 teams.";
    expect(approvedText(record)).toBe("");
    expect(() => restoredOriginal([draft], source)).toThrow();
  }
});

test("saved promotion headings survive export and repeated backup without relaxing new scans", () => {
  for (const [employer, title] of [["Pine", "Social Media Manager"], ["Social Studio", "Senior Engineer"]]) {
    const first = employer + " | Engineer\n- Built tools.";
    const block = title + "\n- Led campaigns.";
    const source = { name: "Synthetic", text: ["Experience", first, block].join("\n") };
    const companies = localCompanies("Experience\nPine | Engineer\n- Built tools.\nSenior Engineer\n- Led campaigns.");
    const [parent, promotion] = companies[0].roles;
    companies[0].employer = employer;
    Object.assign(parent, { sourceBlock: first, sourceEmployer: employer });
    Object.assign(promotion, { title, sourceBlock: block, sourceEmployer: employer });
    const item = Object.assign(promotion.stories[0], {
      approved: true, detected: false, proposal: "Led campaigns.", wording: "Led campaigns.",
      origin: { block, employer: "", title, team: "", dates: "" },
    });
    const draft = { revision: 0, companies, template: readTemplate(source.text), receipts: [], findings: [] };
    expect(approvedText({ id: "synthetic", draft, source })).toBe("Led campaigns.");
    const restored = restoredOriginal([draft], source);
    expect(restored.blocks).toEqual([first, block]);
    expect(restoredOriginal([draft], restored)).toEqual(restored);
    expect(sourceChecks(restored).supports(item, { employer, ...promotion })).toBe(true);
    expect(() => restoredOriginal([draft], { ...source, text: source.text.replace(employer, "Oak") })).toThrow();
    expect(scanTask.safeParse({ ...task, experience: [employer === "Pine" ? block : first] }).success).toBe(false);
  }
});

test("legacy unbulleted prose stays exportable without becoming a new role", () => {
  const contribution = "Collaboration with the product manager (contract)";
  const block = "Pine | Engineer\n" + contribution;
  const companies = localCompanies("Experience\nPine | Engineer\nBuilt tools.");
  const role = companies[0].roles[0];
  role.sourceBlock = block;
  const story = Object.assign(role.stories[0], { contribution, wording: contribution, excerpt: contribution, approved: true });
  const source = { name: "Synthetic", text: "Experience\n" + block };
  expect(confirmedStories(companies, source)).toEqual([story]);
  expect(restoredOriginal([{ companies }], source).blocks).toEqual([block]);
  story.excerpt = "Unrelated text";
  expect(confirmedStories(companies, source)).toEqual([]);
});

test("rescans map only unchanged one-to-one proposals without mutating the draft", () => {
  const text = "Experience\n" + work;
  const input = { ...task, experience: [work] };
  const resolved = resolveScan(input, result)!;
  for (const state of ["unchanged", "edited", "changed origin", "duplicate", "removed"]) {
    const { draft: initial, apply } = scanDraft([work], result.experience, text);
    apply();
    const stories = initial.companies[0].roles[0].stories;
    if (state === "duplicate") stories.push({ ...stories[0], id: crypto.randomUUID() });
    if (state === "changed origin") stories[0].origin!.employer = "Other";
    const draft = structuredClone(initial);
    const current = draft.companies[0].roles[0].stories;
    if (state === "edited") current[0].wording = "My saved wording";
    if (state === "removed") current.pop();
    const before = structuredClone(draft);
    const mapped = applyScan(draft, initial, input, resolved, text);
    expect([...mapped]).toEqual(state === "unchanged" ? [current[0]] : []);
    expect(draft).toEqual(before);
  }
});

test("intact saved multiline citations preserve approved prose through backup and rewrite", () => {
  const contribution = "Collaboration with the product manager (contract)";
  for (const newline of ["\n", "\r\n"]) {
    const block = ["Pine | Engineer", "2020 - 2022", contribution].join(newline);
    const source = { name: "Synthetic", text: "Experience" + newline + block };
    for (const proposal of [false, true]) {
      const companies = localCompanies(source.text.replace(contribution, "Built tools."));
      const role = companies[0].roles[0];
      role.sourceBlock = block;
      const story = Object.assign(role.stories[0], {
        contribution, wording: contribution, excerpt: contribution, approved: true,
        proposal: proposal ? contribution : "", detected: !proposal,
        origin: proposal ? { block, employer: "Pine", title: "Engineer", team: "", dates: "2020 - 2022" } : undefined,
      });
      expect(confirmedStories(companies, source)).toEqual([story]);
      expect(restoredOriginal([{ companies }], source).blocks).toEqual([block]);
      expect(completeRewriteFacts(story, source.text, block)).toBe(true);
      expect(completeRewriteFacts(story, source.text + newline + " only in simulations", block)).toBe(false);
      if (story.origin) {
        story.origin.dates = role.dates = "2019 - 2022";
        expect(confirmedStories(companies, source)).toEqual([]);
        story.origin.dates = role.dates = "2020 - 2022";
      }
      story.wording = "Consulted 12 managers.";
      expect(confirmedStories(companies, source)).toEqual([]);
      story.wording = contribution;
      story.excerpt = "Unrelated text";
      expect(confirmedStories(companies, source)).toEqual([]);
    }
  }
});

test("competing periods cannot replace the cited role dates or claim ambiguous work", () => {
  const other = "Oak | Designer\n- Made desks.";
  for (const header of ["Pine | Engineer\n2020 - 2024", "Pine | Engineer | 2020 - 2024"]) {
    for (const gap of ["\n", "\n\n"]) {
      const block = header + gap + "2022 - 2023\n- Built tools.";
      const text = ["Experience", block, other].join("\n\n");
      expect(roleLines(block)[0]).toBe(header);
      expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(false);
      expect(localCompanies(text).map(c => c.employer)).toEqual(["Oak"]);
      expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([other]);
    }
  }
});

test("standalone contact prefixes stay private even with product or handle qualifiers", () => {
  const block = "Pine | Engineer\n- Built tools.";
  for (const prefix of ["GitHub", "Portfolio", "Website", "LinkedIn", "Link", "Social",
    "**GitHub**", "GitHub Enterprise username:", "GitHub Actions profile:", "GitHub Pages"]) {
    const row = prefix + " mira-dev";
    const combined = block + "\n**Tools:** Ruby, " + row;
    const text = ["## Experience", combined, "## Summary", row, "## Education", row,
      "## Skills", "GitHub Actions", row, "## Projects", row].join("\n");
    const selected = prepare(text, scanDestination).approval!.input.task;
    expect(selected.experience).toEqual([block]);
    expect(selected.skills).toEqual([{ label: "", value: "GitHub Actions" }]);
    expect(JSON.stringify(selected)).not.toContain("mira-dev");
    expect(scanTask.safeParse({ ...task, experience: [combined] }).success).toBe(false);
  }
});

test("saved competing periods retain authentic approvals without admitting new role assignments", () => {
  for (const newline of ["\n", "\r\n"]) {
    const heading = "Pine | Engineer | 2020 - 2024";
    const block = [heading, "2022 - 2023", "- Built tools."].join(newline);
    const source = { name: "Synthetic", text: "Experience" + newline + block };
    expect(localCompanies(source.text)).toEqual([]);
    expect(prepare(source.text, scanDestination).approval?.input.task.experience ?? []).toEqual([]);
    for (const proposal of [true, false]) {
      const companies = localCompanies(source.text.replace(heading, "Pine | Engineer"));
      const role = companies[0].roles[0];
      role.sourceBlock = block;
      const story = Object.assign(role.stories[0], {
        approved: true, detected: !proposal, proposal: proposal ? "Built tools." : "",
        origin: proposal ? { block, employer: "Pine", title: "Engineer", team: "", dates: "2022 - 2023" } : undefined,
      });
      expect(confirmedStories(companies, source)).toEqual([story]);
      expect(restoredOriginal([{ companies }], source).blocks).toEqual([block]);
      expect(completeRewriteFacts(story, source.text, block)).toBe(true);
      expect(confirmedStories(companies, { ...source, text: source.text.replace("2023", "2025") })).toEqual([]);
      story.wording = "Built 12 tools.";
      expect(confirmedStories(companies, source)).toEqual([]);
      expect(() => restoredOriginal([{ companies }], source)).toThrow();
    }
  }
});

test("action statements with role separators keep surrounding contributions together", () => {
  for (const gap of ["\n", "\n\n"]) {
    for (const contribution of ["Worked with the Managed Services Engineer", "Managed a team of engineers.",
      "Mentored junior engineer", "Hired senior designer", "Hired Senior Designer", "Mentored a new engineer", "Worked as Product Manager", "Reported to Senior Engineer",
      "Hired Senior Designer (Contract)", "Mentored Junior Engineer（Remote）",
      "Did not lead the migration", "Worked with the Chief of Staff",
      "Worked with the Head of Product for Europe", "Reported to Director of Engineering for Europe",
      "Worked with the product manager at Pine.", "Filled Acme · Engineer openings.",
      "Worked with the product manager at Pine", "Hired an analyst at Oak.", "Hired an analyst at Oak"]) {
      const claims = ["Built tools.", contribution, "Shipped the release."];
      const block = ["Pine | Engineer", ...claims.map(claim => "- " + claim)].join(gap);
      const text = "Experience\n" + block;
      expect(localCompanies(text)[0].roles[0].stories.map(story => story.contribution)).toEqual(claims);
      expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
      expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(true);
    }
  }
});

test("qualified profile labels never become skill values", () => {
  for (const label of ["Full name (legal)", "Name [preferred]", "**Full name (legal)**", "Location (home)"]) {
    const text = "## Skills\nCAD\n" + label + ": Mira Vale";
    expect(prepare(text, scanDestination).approval?.input.task.skills).toEqual([{ label: "", value: "CAD" }]);
  }
});

test("legacy wrapped titles retain exact approved passages for export, backup and rewrite", () => {
  for (const tail of ["Product Manager (contract)", "Senior Engineer II (part time)"]) {
    const contribution = "Mentored a new\n " + tail;
    const block = "Pine | Engineer\n- " + contribution;
    const source = { name: "Synthetic", text: "Experience\n" + block };
    for (const proposal of [false, true]) {
      const companies = localCompanies("Experience\nPine | Engineer\n- Built tools.");
      const role = companies[0].roles[0];
      role.sourceBlock = block;
      const story = Object.assign(role.stories[0], {
        contribution, wording: contribution, excerpt: "- " + contribution, approved: true,
        detected: !proposal, proposal: proposal ? contribution : "",
        origin: proposal ? { block, employer: "Pine", title: "Engineer", team: "", dates: "" } : undefined,
      });
      const draft = { revision: 0, companies, template: readTemplate(source.text), receipts: [], findings: [] };
      expect(approvedText({ id: "synthetic", draft, source })).toBe(contribution);
      expect(restoredOriginal([draft], source).blocks).toEqual([block]);
      expect(completeRewriteFacts(story, source.text, block)).toBe(true);
      expect(confirmedStories(companies, { ...source, text: source.text.replace(tail, "Assistant") })).toEqual([]);
      story.wording = "Mentored 12 people.";
      expect(confirmedStories(companies, source)).toEqual([]);
      story.wording = contribution;
      story.excerpt = "Mentored a new";
      expect(confirmedStories(companies, source)).toEqual([]);
      expect(completeRewriteFacts(story, source.text, block)).toBe(false);
    }
  }
});

test("mixed prose leaves the complete preceding list available for recognition", () => {
  for (const gap of ["\n\n", "\n**Tools:** CAD\n"]) {
    const block = "Pine | Engineer\n- Built tools." + gap + "- Made desks.";
    const next = "Oak | Designer\n- Drew plans.";
    const text = ["Experience", block, "Shipped fixtures.", next].join("\n");
    expect(localCompanies(text).flatMap(c => c.roles.map(role => role.sourceBlock))).toEqual([block, next]);
    expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(["Built tools.", "Made desks."]);
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block, next]);
    expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(true);
  }
});

test("current parenthesized titles remain approvable through export, backup and rewrite", () => {
  for (const title of ["Designer (Contract)", "Engineer II (Part Time)"]) {
    const block = "Pine | " + title + "\n- Painted signs.";
    const source = { name: "Synthetic", text: "Experience\n" + block };
    const companies = localCompanies(source.text);
    const role = companies[0].roles[0];
    expect(role.title).toBe(title);
    const story = role.stories[0];
    const draft = { revision: 0, companies, template: readTemplate(source.text), receipts: [], findings: [] };
    expect(sourceChecks(source).supports(story, { employer: "Pine", ...role })).toBe(true);
    story.approved = true;
    expect(approvedText({ id: "synthetic", draft, source })).toBe("Painted signs.");
    expect(restoredOriginal([draft], source).blocks).toEqual([block]);
    expect(completeRewriteFacts(story, source.text, block)).toBe(true);
    story.excerpt = "Unrelated text";
    expect(confirmedStories(companies, source)).toEqual([]);
  }
});

test("contact tokens stay private across list separators while technology workflows survive", () => {
  const block = "Pine | Engineer\n- Built tools.";
  for (const separator of [" / ", " + ", " & ", " • ", " ~ ", " :: ", " "]) {
    const row = "Ruby" + separator + "GitHub mira-dev";
    const combined = block + "\n**Tools:** " + row;
    const text = ["Experience", combined, "Summary", row, "Education", row, "Skills",
      "Ruby / GitHub Actions workflows", row, "Projects", row].join("\n");
    const selected = prepare(text, scanDestination).approval!.input.task;
    expect(selected.experience).toEqual([block]);
    expect(selected.skills).toEqual([{ label: "", value: "Ruby / GitHub Actions workflows" }]);
    expect(JSON.stringify(selected)).not.toContain("mira-dev");
    expect(scanTask.safeParse({ ...task, experience: [combined] }).success).toBe(false);
  }
});

test("bare private fields stay out of every selected section across list separators", () => {
  const block = "Pine | Engineer\n- Built tools.";
  for (const label of ["Address 123 Main Street", "Phone confidential", "Email confidential",
    "Contact confidential", "Name confidential", "Full name confidential", "Location confidential",
    "Visa confidential", "References confidential", "Referee confidential", "**Address** confidential"]) {
    for (const separator of [" / ", " + ", " & ", " ▪ ", " "]) {
      const row = "Ruby" + separator + label;
      const combined = block + "\n**Tools:** " + row;
      const text = ["Experience", combined, "Summary", row, "Education", row, "Skills",
        "CAD", row, "Projects", row].join("\n");
      const selected = prepare(text, scanDestination).approval!.input.task;
      expect(selected.experience).toEqual([block]);
      expect(selected.skills).toEqual([{ label: "", value: "CAD" }]);
      expect(JSON.stringify(selected)).not.toMatch(/confidential|123 Main Street/);
      expect(scanTask.safeParse({ ...task, experience: [combined] }).success).toBe(false);
    }
  }
  const prose = "Pine | Engineer\n- Updated the website to address accessibility issues.";
  expect(prepare("Experience\n" + prose, scanDestination).approval?.input.task.experience).toEqual([prose]);
});

test("dated project headings cannot attach a slash-separated job to the parent role", () => {
  const block = "### Pine | Engineer\n2020 - 2024\n\n- Built tools.";
  for (const title of ["Managed Services Engineer:", "managed services engineer：", "Managed Services Engineer", "Managed Services Director of Operations",
    "Project Manager: Oak", "Oak: Project Manager", "**Project Manager**： Oak", "Oak： **Project Manager**",
    "Managed services engineer for Oak", "Senior engineer for Oak", "senior engineer for Oak",
    "Oak / Head of Operations", "Oak/Head of Operations", "Head of Operations/Oak",
    "Head of Operations ▪ Oak",
    "Oak, Head of Operations", "Head of Operations, Oak", "Oak (Head of Operations)", "Head of Operations (Oak)"]) {
    const combined = block + "\n\n#### " + title + "\n2021 - 2022\n- Managed a team.";
    const text = "## Experience\n" + combined;
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(["Built tools."]);
  }
  // A clear leadership title is its own dated job, never part of the parent.
  for (const title of ["Chief of Staff", "Head of Product for Europe", "Director of Engineering for Europe", "Head of Operations"]) {
    const child = "#### " + title + "\n2021 - 2022\n- Managed a team.";
    const text = "## Experience\n" + block + "\n\n" + child;
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block, child]);
    expect(localCompanies(text).map(c => [c.employer, ...c.roles.map(r => r.title)])).toEqual([["Pine", "Engineer"], ["", title]]);
  }
  const project = block + "\n\n#### CI/CD\n2021 - 2022\n- Shipped releases.";
  expect(prepare("## Experience\n" + project, scanDestination).approval?.input.task.experience).toEqual([project]);
});

test("Markdown around dates cannot supply missing role names", () => {
  for (const marker of ["**", "__", "*", "~~", "`"]) {
    const dates = "2020 - 2022";
    const title = "Engineer (Contract)";
    const formatted = marker + dates + marker;
    for (const heading of [title + " | " + formatted, formatted + " | " + title]) {
      const block = "### " + heading + "\n- Built tools.";
      const text = "## Experience\n" + block;
      expect(localCompanies(text)).toMatchObject([{ employer: "", roles: [{
        title, dates, team: "", location: "", sourceBlock: block,
      }] }]);
      expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
      const row = { employer: "", title, dates, team: "", contribution: "Built tools." };
      const input = { ...task, experience: [block] };
      const scan = validateScan(input, { ...result, experience: [row] });
      if (marker === "~~") expect(scan).toBeUndefined();
      else expect(scan).toBeDefined();
      expect(validateScan(input, { ...result, experience: [{ ...row, employer: marker }] })).toBeUndefined();
    }
  }
});

test("private label word separators cannot disclose authorization through skill pairs", () => {
  for (const separator of ["-", "_", " – ", "‑", "__", " \t "]) {
    const text = "## Skills\nCAD\nWork" + separator + "authorization: US citizen";
    expect(prepare(text, scanDestination).approval?.input.task.skills).toEqual([{ label: "", value: "CAD" }]);
  }
});

test("contact words in action prose keep the complete role and its metrics", () => {
  const source = "Skills\nCAD\nSummary\nManaged social media ◆ hidden-handle";
  expect(JSON.stringify(prepare(source, scanDestination).approval!.input)).not.toContain("hidden-handle");
  for (const action of ["Built location-based alerts, reducing latency by 30%.", "Optimized email campaigns.", "Developed email campaigns.", "Managed social media campaigns.",
    "Improved phone support.", "Led contact center operations."]) {
    const claims = [action, "Increased conversions by 20%."];
    for (const gap of ["\n", "\n\n"]) {
      const block = ["Pine | Engineer", ...claims.map(claim => "- " + claim)].join(gap);
      const text = ["Summary", action, "Experience", block, "Education", action, "Projects", action].join("\n");
      const selected = prepare(text, scanDestination).approval!.input.task;
      expect(selected.experience).toEqual([block]);
      expect(selected.summary).toBe(action);
      expect(selected.education).toBe(action);
      expect(selected.sections).toContainEqual({ label: "Projects", value: action });
      expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(claims);
      expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(true);
    }
  }
});

test("flat occupational headings stop attribution even without a nested bullet", () => {
  const block = "Pine | Engineer\n- Built tools.";
  for (const title of ["Managed Services Engineer", "Managed services director of operations"]) {
    const combined = block + "\n- " + title + "\n- Managed a team.";
    const text = "Experience\n" + combined;
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(["Built tools."]);
    expect(scanTask.safeParse({ ...task, experience: [combined] }).success).toBe(false);
  }
});

test("supporting bullets preserve measurable parent achievements", () => {
  for (const gap of ["\n", "\n\n"]) {
    const claims = ["Saved $2M annually", "Consolidated vendor contracts."];
    const block = "Pine | Engineer\n- " + claims[0] + gap + "  - " + claims[1];
    const text = "Experience\n" + block;
    expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(claims);
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(scanStoryCount([block])).toBe(2);
  }
});

test("tool list dedents and nested actions preserve the exact scan contributions", () => {
  for (const gap of ["\n", "\n\n"]) {
    for (const [label, action, tool = "  - SQL"] of [
      ["Tools:", "Won a design award."],
      ["Tools:", "Hired Senior Designer", "- SQL"],
      ["- Tools:", "Hired Senior Designer (Contract)", "- SQL"],
      ["- **Tech stack:**", "Mentored Junior Engineer（Remote）", "- SQL"],
      ["**Technologies:**", "Deployed Kubernetes", "- SQL"],
      ["**Technologies:**", "Won a design award."],
      ["- Tools:", "Automated CI/CD"],
      ["- Tools:", "Automated CI/CD", "- SQL"],
      ["Tools:", "Automated CI/CD", "- SQL"],
      ["Tech stack:", "Automated CI/CD", "- SQL"],
      ["- **Technologies:**", "Managed Infrastructure", "- SQL"],
      ["- Tools:", "Deployed Kubernetes"],
      ["Tools:", "Optimized queries"],
      ["**Tools:** Ink", "Configured Docker"],
    ]) {
      const block = ["Pine | Engineer", "- Built fixtures.", label, tool,
        "- " + action, "  - Shipped releases."].join(gap);
      const text = "Experience\n" + block;
      const claims = ["Built fixtures.", action, "Shipped releases."];
      const input = prepare(text, scanDestination).approval!.input.task;
      expect(input.experience).toEqual([block]);
      expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(claims);
      expect(scanStoryCount(input.experience)).toBe(3);
      const experience = claims.map(contribution => ({
        employer: "Pine", title: "Engineer", team: "", dates: "", contribution,
      }));
      expect(resolveScan({ ...task, experience: [block] }, { ...result, experience })?.stories
        .map(s => s.item.contribution)).toEqual(claims);
    }
  }
});

const listActions = ["Streamlined deployments across regions", "Streamlined deployments across regions.",
  "Integrated Stripe with Salesforce", "Consolidated vendor contracts.",
  "Consolidated 12 warehouses", "Consolidated infrastructure", "Managed teams", "Automated releases",
  "Won a design award.", "Drove adoption", "Sold subscriptions", "Brought services online"];

test("supporting bullets preserve hiring and mentoring contributions", () => {
  for (const action of ["Mentored junior engineer", "Hired Senior Designer", "Designed fixtures:",
    "Optimized queries", ...listActions]) {
    for (const gap of ["\n", "\n\n"]) {
      const block = "Pine | Engineer\n- " + action + gap + "  - Reviewed pull requests.";
      const text = "Experience\n" + block;
      expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution))
        .toEqual([action, "Reviewed pull requests."]);
      expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
      expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(true);
    }
  }
});

test("compound project names retain dated and nested work under the explicit role", () => {
  for (const heading of ["#### CI/CD Migration\n2021 - 2022", "- CI/CD Migration",
    "#### Project Atlas (Phase 2)\n2021 - 2022", "- Project Atlas (Phase 2)"]) {
    const block = "### Pine | Engineer\n2020 - 2024\n\n" + heading + "\n  - Shipped releases.";
    const text = "## Experience\n" + block;
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(["Shipped releases."]);
    expect(scanStoryCount([block])).toBe(1);
    expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(true);
  }
});

test("nested tool lists stay out of stories until the next peer contribution", () => {
  for (const label of ["**Tools:**", "**Tools:** Ink", "Tech stack: Ink", "**Technologies**:"]) {
    const tools = "- " + label + "\n  - CAD\n\n  - SQL\n    - SQLite";
    const block = "Pine | Engineer\n- Built fixtures.\n" + tools + "\n- Shipped releases.";
    const text = "Experience\n" + block;
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution))
      .toEqual(["Built fixtures.", "Shipped releases."]);
    expect(scanStoryCount([block])).toBe(2);
    expect(localCompanies("Experience\nPine | Engineer\n" + tools)).toEqual([]);
  }
});

test("flat tool lists keep technical names and subsequent tools out of scan evidence", () => {
  for (const tools of ["Tools:\n- Managed Kubernetes\n- SQL", "**Tech stack:**\n- **Managed Kubernetes**\n\n- SQL"]) {
    const block = "Pine | Engineer\n- Built tools.\n" + tools;
    const text = "Experience\n" + block;
    const input = { ...task, experience: prepare(text, scanDestination).approval!.input.task.experience };
    expect(input.experience).toEqual([block]);
    expect(scanStoryCount(input.experience)).toBe(1);
    expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(["Built tools."]);
    const claim = { employer: "Pine", title: "Engineer", team: "", dates: "", contribution: "Built tools." };
    expect(validateScan(input, { ...result, experience: [claim] })).toBeDefined();
    for (const contribution of ["Managed Kubernetes", "SQL"]) {
      expect(validateScan(input, { ...result, experience: [{ ...claim, contribution }] })).toBeUndefined();
    }
  }
});

test("tool lists keep peer achievements and stop at new employers", () => {
  for (const tools of ["Tools:\n- CAD\n- SQL", "- Tools:\n - Python, SQL",
    "- Tools:\n- Python\n- SQL", "- **Technologies:**\n\n- CAD\n- SQL",
    "- Tools:\n - Managed Kubernetes\n - SQL", "Tools:\n  - Managed Kubernetes\n\n  - SQL",
    "- Tools:\n  - Automated CI/CD\n    - Shipped releases.\n  - SQL",
    "- **Tools:** Ink\n  - CAD\n    - Managed Kubernetes\n  - SQL",
    "Tools:\n- CAD\n  - Managed Kubernetes\n- SQL",
    "Tools:\n- SQL\n - Built reports.\n- Python",
    "- **Tech stack:**\n- **SQL**\n\n  - Built reports.\n\n- Python",
    "Technologies:\n- Cloud Storage\n  - Built reports.\n- SQL",
    "- Tools:\n - Embedded C\n - SQL", "Tools:\n- Embedded software\n- SQL",
    "- Tools:\n - Embedded Linux for ARM\n - SQL", "Tools:\n- Encrypted data storage.\n- SQL",
    "Tools:\n- Distributed tracing with agents.\n- SQL",
    "**Tech stack:**\n- **Distributed tracing with agents**\n- SQL",
    "Tools:\n- Managed Services\n- SQL", "- Tools:\n - Automated testing\n - SQL",
    "Tools:\n- Unified communications\n- Shared storage\n- SQL",
    "Tools:\n - Embedded Linux\n - SQL", "- **Tools:**\n  - Embedded Linux\n  - SQL",
    "Tech stack:\n- Distributed Systems\n- SQL", "Tools:\n- Embedded systems\n- SQL",
    "Tools:\n- Embedded linux\n- SQL", "Tools:\n- Encrypted storage\n- SQL",
    "- Tools:\n - Python.\n - SQL", "- Tools:\n - Python,\n SQL",
    "Tools:\n- Python.\n- SQL", "- **Tools:** Ink\n  - Python,\n    SQL\n  - CAD",
    "**Technologies:**\n\n- Python, SQL\n\n- CAD", "Technologies:\n- CAD",
    "Tech stack:\n  - Python, SQL", "- **Tools:** Ink\n  - Python, SQL"]) {
    const prefix = "Pine | Engineer\n- Built fixtures.\n" + tools;
    expect(scanStoryCount([prefix])).toBe(1);
    expect(localCompanies("Experience\n" + prefix)[0].roles[0].stories.map(s => s.contribution))
      .toEqual(["Built fixtures."]);
    const claim = { employer: "Pine", title: "Engineer", team: "", dates: "", contribution: "Built fixtures." };
    const input = { ...task, experience: [prefix] };
    expect(validateScan(input, { ...result, experience: [claim] })).toBeDefined();
    expect(validateScan(input, { ...result, experience: [{ ...claim, contribution: "SQL" }] })).toBeUndefined();
    for (const action of ["Shipped releases.", "Saved $2M annually", "Deployed Kubernetes to production.",
      "Optimized query latency from 500 ms to 100 ms.", "Shortened builds from 12 minutes to 4 minutes",
      ...listActions]) {
      const block = prefix + "\n- " + action;
      const text = "Experience\n" + block;
      const selected = prepare(text, scanDestination).approval!.input.task;
      expect(selected.experience).toEqual([block]);
      expect(selected.skills).toEqual([]);
      expect(roleBlocks(block)).toEqual([block]);
      expect(scanStoryCount([block])).toBe(2);
      const stories = localCompanies(text)[0].roles[0].stories;
      expect(stories.map(s => s.contribution)).toEqual(["Built fixtures.", action]);
      expect(completeRewriteFacts(stories[1], text, block)).toBe(true);
    }
    for (const job of ["Oak, Designer", "Project Manager: Oak", "Oak | Engineer"]) {
      const block = prefix + "\n  - " + job + "\n    - Led hiring.";
      const text = "Experience\n" + block;
      expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(["Built fixtures."]);
      expect(prepare(text, scanDestination).approval!.input.task.experience).toEqual([prefix]);
      expect(scanTask.safeParse({ ...task, experience: [block] }).success).toBe(false);
    }
  }
  for (const skills of ["## Technologies\n- CAD", "Technologies:\nCAD"]) {
    expect(readTemplate("Experience\nPine | Engineer\n- Built fixtures.\n" + skills).skills)
      .toEqual([{ label: "", value: "CAD" }]);
  }
});

test("nested project labels provide context without adding to the story count", () => {
  for (const label of ["Project Atlas (Phase 2)", "**Project Atlas**", "**Project Atlas**:",
    "Distributed Systems", "**Embedded Systems**", "Embedded Linux", "Encrypted Storage",
    "Embedded C", "Embedded software", "**embedded software:**",
    "Embedded Linux for ARM", "**Embedded Linux for ARM:**", "Encrypted data storage.",
    "Distributed tracing with agents.",
    "Managed Services", "**Automated testing:**", "Shared storage",
    "Embedded systems", "Distributed systems", "**Encrypted storage:**",
    "**Project Atlas:**", "__Project Atlas__：", "~~Release Pipeline~~:",
    "**Gallery:**", "**Gallery**:", "__Gallery__"]) {
    const block = "Pine | Engineer\n- " + label + "\n  - Shipped releases.";
    const text = "Experience\n" + block;
    expect(prepare(text, scanDestination).approval?.input.task.experience).toEqual([block]);
    expect(localCompanies(text)[0].roles[0].stories.map(s => s.contribution)).toEqual(["Shipped releases."]);
    expect(scanStoryCount([block])).toBe(1);
  }
});

test("scan selection excludes inline identifiers from labels and values", () => {
  for (const row of ["Account\tID\tmira-dev", "Account ID mira-dev", "Account ID\nmira-dev",
    "Account_ID mira-dev", "Account-ID\nmira-dev", "**Account–ID** mira-dev", "Account\nID mira-dev",
    "**Account**\n**ID**\nmira-dev", "CAD | Account\nID mira-dev", "Account ID: mira-dev", "Account-ID: mira-dev", "Account_ID: mira-dev",
    "Account–ID: mira-dev", "Account\nID: mira-dev", "User\nID: mira-dev", "User\nName: mira-dev", "CAD [Username: mira-dev]", "CAD [Handle: mira-dev]", "CAD [Account: mira-dev]",
    "CAD [User ID: mira-dev]", "CAD 【User-ID mira-dev】", "CAD Username: mira-dev", "CAD #Handle=mira-dev",
    "CAD (User-ID: mira-dev)", "CAD (User Name: mira-dev)", "CAD (Username: mira-dev)",
    "CAD (Handle: mira-dev)", "CAD (Account: mira-dev)", "CAD | User-ID: mira-dev", "**Tools:** CAD | User-Name: mira-dev",
    "CAD | User ID: mira-dev", "CAD\t**Handle:** mira-dev", "CAD  Username: mira-dev",
    "CAD • Account: mira-dev", "**Tools:** CAD | User ID: mira-dev", "Tools: CAD / **Handle**: mira-dev",
    "CAD | User ID mira-dev | SQL", "CAD\t**Username** mira-dev\tSQL", "CAD • Handle mira-dev • SQL"]) {
    const source = ["Skills", "Rust", row, "mira-team", "**Tools:** SQL", "Summary", row,
      "Education", row, "Projects", row, "Experience", "Pine | Engineer", "- Built tools.", "- " + row].join("\n");
    for (const scan of [prepare(source, scanDestination), prepare(source, scanDestination, normalizeImport(source).fields.template, true)]) {
      const task = scan.approval!.input.task;
      expect.soft(task.skills.map(skill => skill.value), row).toEqual(["Rust", "SQL"]);
      expect.soft(JSON.stringify(task), row).not.toMatch(/mira-dev|mira-team/);
    }
  }
});

test("scan selection excludes account fields and continuations across sections", () => {
  for (const field of ["Summary", "Education", "Projects", "Awards", "Certifications", "Languages",
    "Experience\nPine | Engineer\n- Built tools.\n-"]) {
    const source = "Skills\nCAD\n" + field + (field.endsWith("-") ? " " : "\n") + "Handle: mira-dev";
    for (const scan of [prepare(source, scanDestination), prepare(source, scanDestination, normalizeImport(source).fields.template, true)]) {
      expect(scan.approval!.input.task.skills.map(row => row.value)).toEqual(["CAD"]);
      expect.soft(JSON.stringify(scan.approval!.input), field).not.toContain("mira-dev");
    }
  }
  for (const field of ["User\nID: mira-dev", "User\nName: mira-dev", "Handle:\nmira-dev", "Handle: mira-dev"]) {
    const source = "Skills\nCAD\n" + field + "\nmira-team\n**Tools:** SQL\nRust";
    expect(prepare(source, scanDestination).approval!.input.task.skills.map(row => row.value)).toEqual(["CAD", "SQL", "Rust"]);
  }
  for (const prose of ["Handle support requests across regions.", "Support (handle requests across regions)", "CAD | Handle support requests across regions | SQL"])
    expect(prepare("Summary\n" + prose, scanDestination).approval!.input.task.summary).toBe(prose);
});

test("wrapped private labels stay local across scan sections", () => {
  for (const field of ["- Current work\n authorization: US citizen", "**Work\n authorisation:** US citizen",
    "**Work\n authorization:**\nUS citizen", "- Work\n  authorisation:\n\n- US citizen",
    "Full\n name:\nMira Vale", "**Full\n  name:**\n- Mira Vale",
    "Full\n name: Mira Vale", "Authorization: US citizen"]) {
    const text = ["## Skills", "CAD", field, "**Tools:** SQL", "## Summary", field,
      "## Education", field, "## Projects", field, "## Experience", "Pine | Engineer", "- Built tools.", field].join("\n");
    const selected = prepare(text, scanDestination).approval!.input.task;
    expect(selected.skills).toEqual([{ label: "", value: "CAD" }, { label: "Tools", value: "SQL" }]);
    expect(JSON.stringify(selected)).not.toMatch(/US citizen|Mira Vale/);
  }
});

test("private skill continuations stay local while adjacent skills remain eligible", () => {
  for (const label of ["GitHub:", "**GitHub:**", "- **Work authorization**:", "1. Work_authorization:"]) {
    const text = "## Technical Skills\nCAD\n" + label + "\n  mira-dev\n\n  - **Tools:** confidential\n- SQL";
    const template = readTemplate(text);
    expect(template.skills.some(pair => pair.value.includes("mira-dev") && pair.value.includes("confidential"))).toBe(true);
    expect(prepare(text, scanDestination).approval?.input.task.skills).toEqual([
      { label: "", value: "CAD" }, { label: "", value: "SQL" },
    ]);
  }
});

test("flat private skill values stay with empty labels after indentation is lost", () => {
  for (const label of ["Work authorization:", "- **Work authorization:**", "1. **GitHub**:", "__GitHub__",
    "**Personal GitHub**", "1. __Current work authorization__", "Preferred contact address",
    "**Work authorization status**", "GitHub public identity", "- __Location preference__",
    "**GitHub username**", "GitHub user-name", "- __LinkedIn_profile_URL__", "1. GitHub (personal)",
    "**Full name [preferred]**", "Work_authorization（current）", "[GitHub handle]", "GitHub account ID ="]) {
    for (const value of ["US citizen", "- mira-dev", "1. **mira-dev**"]) {
      const text = ["## Skills", "CAD", label, value, "SQL", "**Languages:** SQL", "**Tools:** Ruby"].join("\n");
      expect(prepare(text, scanDestination).approval?.input.task.skills).toEqual([
        { label: "", value: "CAD" }, { label: "Languages", value: "SQL" }, { label: "Tools", value: "Ruby" },
      ]);
    }
  }
});

test("private lists and qualified values stay local before independent skills", () => {
  for (const group of [
    "Preferred contact method.\n Signal: mira-dev",
    "**Preferred contact method.**\nSignal: mira-dev",
    "Work authorization: US citizen\nNo sponsorship required",
    "**Work authorization:** US citizen\n- No sponsorship required",
    "Work authorization:\nUS citizen\nNo sponsorship required",
    "**Personal GitHub**\nmira-dev\nmira-team",
    "- **Personal GitHub**\n- mira-dev\nPersonal: mira-team",
    "Work authorization:\n- US citizen\n- No sponsorship required",
    "**Work authorization status**\n- US citizen\n- No sponsorship required",
    "**Work authorization:**\n1. US citizen\n\n2. **No sponsorship required**",
    "GitHub:\nPersonal: mira-dev\nWork: mira-team",
    "**GitHub username**\n- mira-dev\n- mira-team",
    "- **GitHub:**\n- **Personal:** mira-dev\n- **Work:** mira-team",
  ]) {
    for (const section of ["Skills", "Summary"]) {
      const text = ["## " + section, "**Languages:** SQL", group, "**Tools:** CAD"].join("\n");
      const selected = prepare(text, scanDestination).approval!.input.task;
      expect(selected.skills).toEqual([{ label: "Languages", value: "SQL" }, { label: "Tools", value: "CAD" }]);
      expect(JSON.stringify(selected)).not.toMatch(/citizen|sponsorship|mira-/);
    }
  }
});

test("private headings leave explicit technologies and separate skills eligible", () => {
  for (const field of ["Work authorization status: US citizen", "GitHub public identity = mira-dev"]) {
    const text = ["Skills", field, "GitHub Actions", "SQL", "**Tools:** Ruby"].join("\n");
    expect(prepare(text, scanDestination).approval?.input.task.skills).toEqual([
      { label: "", value: "GitHub Actions" }, { label: "", value: "SQL" }, { label: "Tools", value: "Ruby" },
    ]);
  }
});

test("flat private continuations require an independent skill boundary", () => {
  for (const group of ["Work authorization:\nUS\nUK", "**Work authorization status**\nUS\nSQL\nGitHub Actions"]) {
    const text = ["Skills", "CAD", group, "**Tools:** Python", "Education", "Design School"].join("\n");
    const selected = prepare(text, scanDestination).approval!.input.task;
    expect(selected.skills).toEqual([{ label: "", value: "CAD" }, { label: "Tools", value: "Python" }]);
    expect(selected.education).toBe("Design School");
  }
});

test("dedenting from private values resumes independent skill rows", () => {
  for (const marker of ["", "- ", "1. "]) {
    const text = ["## Skills", marker + "**GitHub:**", "  - mira-dev", "", "  - mira-team",
      marker + "Python", marker + "SQL"].join("\n");
    expect(prepare(text, scanDestination).approval?.input.task.skills).toEqual([
      { label: "", value: "Python" }, { label: "", value: "SQL" },
    ]);
  }
});

test("contact conjunctions need action prose to qualify for sharing", () => {
  for (const site of ["GitHub", "LinkedIn"]) {
    for (const join of ["for", "and", "or", "to", "with"]) {
      const label = site + " " + join + " work";
      const block = "Pine | Engineer\n- Built tools.";
      const text = ["Experience", block, "- " + label, "Summary", label, "Education", label,
        "Skills", label, "mira-dev", "**Tools:** CAD", "Projects", label].join("\n");
      const selected = prepare(text, scanDestination).approval!.input.task;
      expect(selected.experience).toEqual([block]);
      expect(selected.skills).toEqual([{ label: "Tools", value: "CAD" }]);
      expect(JSON.stringify(selected)).not.toContain(label);
    }
    const prose = "Pine | Engineer\n- Used " + site + " for recruiting.";
    expect(prepare("Experience\n" + prose, scanDestination).approval?.input.task.experience).toEqual([prose]);
  }
});

test("qualified private headings need more than an -ed suffix to count as prose", () => {
  for (const label of ["Preferred Social Media", "Registered Email Delivery", "Updated contact information", "**Updated contact information**",
    "Preferred contact method", "Preferred contact method.", "Preferred github for work",
    "Preferred LinkedIn for work.", "**Preferred work authorization status**", "Registered email account"]) {
    const block = "Pine | Engineer\n- Built tools.";
    const text = ["Experience", block, "- " + label, "Summary", label, "Education", label,
      "Skills", "CAD", label, "mira-dev", "**Tools:** GitHub Actions", "Projects", label].join("\n");
    const selected = prepare(text, scanDestination).approval!.input.task;
    expect(selected.experience).toEqual([block]);
    expect(selected.skills).toEqual([{ label: "", value: "CAD" }, { label: "Tools", value: "GitHub Actions" }]);
    expect(selected.summary).toBe("");
    expect(selected.education).toBe("");
    expect(selected.sections).toEqual([]);
  }
});

async function expectCentered(card: Locator) {
  await expect.poll(() => card.evaluate(el => {
    const { top, height } = el.getBoundingClientRect();
    const header = document.querySelector("header")!;
    const inset = getComputedStyle(header).position === "sticky" ? header.getBoundingClientRect().bottom : 0;
    const ideal = scrollY + top + height / 2 - (innerHeight + inset) / 2;
    const clamped = Math.max(0, Math.min(ideal, document.documentElement.scrollHeight - innerHeight));
    return Math.abs(scrollY - clamped);
  })).toBeLessThan(2);
}

test("validated rows alone advance Follow during a delayed upload", async ({ page }) => {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  const { stream, emit } = await mockAgent(page);
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/comma.markdown");
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
  const task: ScanTask = JSON.parse(await stream.evaluate(s => s.calls[0])).task;
  expect(task.experience).toHaveLength(2);
  expect(task.profile).toEqual([]);
  const review = page.locator(".resume-review");
  const stories = review.locator(".review-role li");
  await expect(review.locator("#section-profile")).toContainText("Riley Stone");
  await expectCentered(review.locator("#section-summary"));
  await expect(review.locator(".running")).toHaveAttribute("id", "section-summary");
  await expect(review.locator("#section-education")).toHaveCount(0);
  await expect(review.locator("#section-experience .inline-value")).toHaveCount(0);
  const experience = ["Built deployment tools for\n  three product groups.", "Shipped alerts.",
    "Tuned queries.", "Built dashboards."].map((contribution, i) => ({
      title: i < 2 ? "Senior Engineer" : "Engineer", employer: "Cedar Labs",
      team: i < 2 ? "Platform" : "Search", dates: i < 2 ? "2023 - Present" : "2020 - 2023", contribution,
    }));
  const feedback = { experience, profile: { name: "", email: "", location: "", phone: "", authorization: "" },
    links: [], custom: [], skills: task.skills, education: "", summary: task.summary, sections: [] };
  const events: unknown[] = [{ type: "started" }];
  const present = project(task, event => events.push(event));
  const intro = '{"summary":' + JSON.stringify(task.summary) + ',';
  present(intro);
  await emit(events.splice(0));
  await expect(review.locator("#section-summary")).toContainText(task.summary);
  await expect(review.locator(".running")).toHaveAttribute("id", "section-skills");
  await expectCentered(review.locator("#section-skills"));
  const prefix = intro + '"skills":' + JSON.stringify(task.skills) + ',"experience":[';
  present(prefix);
  await emit(events.splice(0));
  await expect(review.locator("#section-skills")).toContainText("Rust");
  await expectCentered(review.locator("#section-experience"));
  const row = JSON.stringify(experience[0]);
  present(prefix + row.slice(0, -1));
  expect(events).not.toContainEqual(expect.objectContaining({ type: "accepted" }));
  await emit(events.splice(0));
  await expect(review.locator("#section-experience")).toHaveAttribute("aria-busy", "true");
  await expect(stories).toHaveCount(0);
  let stoppedAt = 0;
  for (let i = 0; i < experience.length; i++) {
    present(prefix + experience.slice(0, i + 1).map(r => JSON.stringify(r)).join(","));
    expect(events).toContainEqual({ type: "accepted", part: "experience", index: Math.floor(i / 2), story: i % 2 });
    await emit(events.splice(0));
    await expect(stories).toHaveText(experience.slice(0, i + 1).map(r => r.contribution));
    await expect(review).toContainText("Riley Stone");
    if (i === 0) {
      await expect(stories.first()).toBeInViewport();
      await page.getByText("Follow on", { exact: true }).click();
      stoppedAt = await page.evaluate(() => scrollY);
    }
    if (i === 1) {
      expect(await page.evaluate(() => scrollY)).toBe(stoppedAt);
      await page.getByText("Follow off", { exact: true }).click();
    }
    if (i === 3) await expect(stories.last()).toBeInViewport();
  }
  const first = await stories.first().elementHandle();
  present(JSON.stringify(feedback));
  await emit(events.splice(0));
  await expect(review).toContainText("Builds accessible sites.");
  await expect(review.locator(".running")).toHaveCount(0);
  await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await expect(review).toContainText("Riley Stone");
  expect(await first!.evaluate(el => el.isConnected)).toBe(true);
  await expect(stories).toHaveText(experience.map(r => r.contribution));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const outcome of ["failed", "canceled"]) {
  test("delayed upload hides pending values when " + outcome, async ({ page }) => {
    await page.goto("/experience");
    await connectSyntheticAgents(page);
    await page.reload();
    const { stream, emit } = await mockAgent(page);
    await page.locator("input[type=file]").setInputFiles("tests/fixtures/rows.markdown");
    await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
    await emit([{ type: "started" }, { type: "field", part: "experience", index: 0,
      field: "contribution", value: "Built deployment" }]);
    if (outcome === "failed") await emit([{ type: "failed", usage: {} }], true);
    else await page.getByText("Stop scan", { exact: true }).click();
    await expect(page.locator(".resume-review")).toContainText("Scan " + outcome);
    await expect(page.locator(".resume-review .inline-value, .resume-review .running")).toHaveCount(0);
    await page.getByText("Review local results").click();
    await expect(page.locator(".review-role li")).toHaveCount(4);
  });
}

test("only closed, exact, same-role rows trigger acceptance with dotted periods", async () => {
  const text = (await readFile("tests/fixtures/comma.markdown", "utf8"))
    .replace("2023 - Present", "2023.02–Present").replace("2020 - 2023", "2020.01–2023.01");
  const input = prepare(text, { provider: "codex", engine: "gpt-6.2-sol", current: () => true,
    profile: false }).approval!.input.task;
  expect(input.experience).toHaveLength(2);
  const first = { employer: "Cedar Labs", title: "Senior Engineer", team: "Platform",
    dates: "2023.02–Present", contribution: "Shipped alerts." };
  for (const [row, count] of [[first, 1], [{ ...first, contribution: "Tuned queries." }, 0],
    [{ ...first, contribution: "Shipped" }, 0], [{ ...first, team: "Search" }, 0]] as const) {
    const events: unknown[] = [];
    const send = project(input, e => { if (e.type === "accepted") events.push(e); });
    const fragment = '{"experience":[' + JSON.stringify(row);
    send(fragment.slice(0, -1));
    expect(events).toEqual([]);
    send(fragment);
    send(fragment + "]}");
    expect(events).toHaveLength(count);
  }
});

test("ordered scan buffers later sections and verifies local assignments before education", async ({ page }, info) => {
  const appearance = info.project.name === "mobile" ? "dark" : "light";
  await page.addInitScript(appearance => localStorage.setItem("offerbound.preferences.v1",
    JSON.stringify({ appearance })), appearance);
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  const { stream, emit } = await mockAgent(page);
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/assignments.markdown");
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
  const task: ScanTask = JSON.parse(await stream.evaluate(s => s.calls[0])).task;
  expect(task.profile).toEqual([]);
  expect(task.experience).toEqual([]);
  expect(task.skills).toHaveLength(2);
  const review = page.locator(".resume-review");
  const beam = review.locator(".running");
  await expect(review).toHaveCSS("color-scheme", appearance);
  await expect(review).toContainText("Jordan Willow");
  await expect(review).not.toContainText(/Lantern Museum|Planning|North Valley University/);
  await expect(beam).toHaveAttribute("id", "section-summary");
  await expect(beam).toBeInViewport({ ratio: 0.95 });
  expect(await beam.evaluate(el => getComputedStyle(el, "::before").animationName)).toBe("beam");
  const gradient = await beam.evaluate(el => getComputedStyle(el, "::before").backgroundImage);
  const stops = appearance === "light"
    ? ["rgb(22, 106, 98)", "rgb(77, 159, 208)", "rgb(47, 143, 131)"]
    : ["rgb(118, 211, 195)", "rgb(158, 191, 255)", "rgb(161, 227, 219)"];
  for (const stop of stops) expect(gradient).toContain(stop);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => beam.evaluate(el => getComputedStyle(el, "::before").animationName)).toBe("none");
  await page.getByText("Pause scan", { exact: true }).click();
  await expect(beam).toHaveCount(0);
  await page.getByText("Resume scan", { exact: true }).click();
  const events: unknown[] = [{ type: "started" }];
  const present = project(task, event => events.push(event));
  const ahead = '{"skills":[' + JSON.stringify(task.skills[0]) + '],"summary":' + JSON.stringify(task.summary);
  present(ahead.slice(0, ahead.indexOf(',"summary"')));
  await emit(events.splice(0));
  await expect(beam).toHaveAttribute("id", "section-summary");
  await expect(review).not.toContainText("Planning");
  present(ahead + ',');
  await emit(events.splice(0));
  await expect(beam).toHaveAttribute("id", "section-skills");
  await expect(review).toContainText("Planning");
  await expect(review).not.toContainText(/Lantern Museum|North Valley University/);
  // A new provider attempt discards all previously accepted coordinates.
  await emit([{ type: "started" }]);
  await expect(beam).toHaveAttribute("id", "section-summary");
  const retry = project(task, event => events.push(event));
  const prefix = '{"summary":' + JSON.stringify(task.summary) + ',"skills":' + JSON.stringify(task.skills);
  retry(prefix);
  await emit(events.splice(0));
  await expect(review.locator(".review-role li")).toHaveCount(6);
  await expect(beam).toHaveAttribute("id", "section-education");
  await expect(review).not.toContainText("North Valley University");
  const feedback = { summary: task.summary, skills: task.skills, education: task.education, experience: [],
    profile: { name: "", email: "", phone: "", location: "", authorization: "" }, links: [], custom: [], sections: [] };
  retry(JSON.stringify(feedback));
  await emit(events.splice(0));
  await expect(review).toContainText("North Valley University");
  await expect(beam).toHaveCount(0);
  await emit([{ type: "complete", data: { feedback, usage: {} } }], true);
  await expect(review.locator(".needs-review summary")).toContainText("1 unassigned line");
  await expect(beam).toHaveCount(0);
});

test("Follow centers the active card and keeps tall results below sticky chrome", async ({ page }) => {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addStyleTag({ content: "header {position:sticky;top:0;z-index:5;background:var(--panel)}" });
  const { stream, emit } = await mockAgent(page);
  const bullets = Array.from({ length: 14 }, (_, i) =>
    "Built tool " + i + " to display upcoming museum events and map visitor entrances. " +
    "Prepared exhibit plans and coordinated gallery access. ".repeat(4).trim());
  const text = ["# Sky Hill", "## Summary", "I build exhibits.", "## Experience",
    "Cedar Labs | Engineer | 2021 - Present", ...bullets.map(b => "- " + b),
    "## Education", "Example College"].join("\n");
  await page.locator("input[type=file]").setInputFiles({ name: "tall.md", mimeType: "text/markdown", buffer: Buffer.from(text) });
  await expect.poll(() => stream.evaluate(s => s.calls.length)).toBe(1);
  const task: ScanTask = JSON.parse(await stream.evaluate(s => s.calls[0])).task;
  expect(task.experience).toHaveLength(1);
  const review = page.locator(".resume-review");
  const work = review.locator("#section-experience");
  await expectCentered(review.locator("#section-summary"));
  const events: unknown[] = [{ type: "started" }];
  const present = project(task, e => events.push(e));
  const rows = bullets.map(contribution => ({ contribution, employer: "Cedar Labs", title: "Engineer", team: "", dates: "2021 - Present" }));
  async function release(count: number) {
    present('{"summary":' + JSON.stringify(task.summary) + ',"experience":' + JSON.stringify(rows.slice(0, count)).slice(0, -1));
    await emit(events.splice(0));
  }
  await release(0);
  await expect(work).toHaveAttribute("aria-busy", "true");
  await expectCentered(work);
  const pause = page.getByText("Pause scan", { exact: true });
  await pause.click();
  const pausedAt = await page.evaluate(() => scrollY);
  await release(10);
  expect(await page.evaluate(() => scrollY)).toBe(pausedAt);
  await expect(work.locator("li")).toHaveCount(0);
  await page.getByText("Resume scan", { exact: true }).click();
  await expect(work.locator("li")).toHaveCount(10);
  await expect(pause).toBeFocused();
  const checkTall = async () => {
    const bounds = await work.evaluate(el => {
      const row = el.querySelector("li:last-child")!.getBoundingClientRect();
      const title = el.querySelector("h2")!.getBoundingClientRect();
      const chrome = document.querySelector("header")!.getBoundingClientRect();
      return { tall: el.clientHeight > innerHeight - chrome.bottom, title: title.top >= chrome.bottom - 1,
        row: row.top >= title.bottom && row.bottom <= innerHeight };
    });
    expect(bounds).toEqual({ tall: true, title: true, row: true });
  };
  await checkTall();
  const latest = work.locator("li").last();
  await expect(latest.locator("button")).toBeVisible();
  await expect(latest.locator("button")).toBeDisabled();
  const followOn = page.getByText("Follow on", { exact: true });
  const followOff = page.getByText("Follow off", { exact: true });
  await expect(followOn).toBeVisible();
  await page.mouse.wheel(0, -200);
  await expect(followOff).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await release(12);
  await expect(work.locator("li")).toHaveCount(12);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await followOff.click();
  await checkTall();
  await expect(followOn).toBeVisible();
  await work.locator(".review-section > summary").focus();
  await expect(followOff).toBeVisible();
  await followOff.click();
  await expect(followOn).toBeVisible();
  await expect(latest.locator("button")).toBeVisible();
  await latest.locator("summary").focus();
  await expect(followOff).toBeVisible();
  await page.keyboard.press("Space");
  await expect(latest.locator("button")).toBeHidden();
  await page.getByText("Stop scan", { exact: true }).click();
});

test("manual line placement takes precedence over the destination block", async () => {
  const text = await readFile("tests/fixtures/rich.markdown", "utf8");
  const { fields, matches } = normalizeImport(text);
  const company = fields.companies[0];
  const role = company.roles[1];
  const row = reviewDocument({ text, matches }, fields).rows.find(r => r.text === "Northern Lights")!;
  placeStory(fields, row, role.id!);
  const item = role.stories.at(-1)!;
  const original = { name: "Synthetic", text };
  const association = { employer: company.employer, ...role };
  expect(sourceChecks(original).supports(item, association)).toBe(true);
  item.approved = true;
  const version = structuredClone(fields);
  const retained = restoredOriginal([fields, version], original);
  expect(sourceChecks(retained).supports(item, association)).toBe(true);
  Object.assign(item, { excerpt: "- Built the index.", contribution: "Built the index.", wording: "Built the index." });
  expect(sourceChecks(original).supports(item, association)).toBe(false);
  expect(completeReviewStory(item, role, company.employer, text)).toBe(false);
  expect(() => restoredOriginal([fields], original)).toThrow();
  item.approved = false;
  const exported = restoredOriginal([fields, version], original);
  expect(item.sourceLine).toBeUndefined();
  expect(item.excerpt).toBe("- Built the index.");
  expect(completeReviewStory(item, role, company.employer, text)).toBe(false);
  for (const restored of [exported, restoredOriginal([fields, version], exported)])
    expect(sourceChecks(restored).supports(item, association)).toBe(false);
  item.approved = true;
  expect(() => restoredOriginal([fields, version])).toThrow();
});
