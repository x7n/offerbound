import { connectSyntheticAgents } from "./profiles";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { versionText } from "../resume/VersionText";
import { sourceChecks, type Draft, type ResumeVersion } from "../resume/store";
import { normalizeImport, reviewDocument, placeStory, skillTokens } from "../resume/recognition";
import { prepare } from "../resume/Sharing";
const rich = readFileSync("tests/fixtures/rich.markdown", "utf8");
const plain = readFileSync("tests/fixtures/plain.txt", "utf8");

for (const source of [rich, plain]) {
  test("normalized intake " + source.split("\n")[0], () => {
    const { fields, matches } = normalizeImport(source);
    const document = reviewDocument({ text: source, matches }, fields);
    expect(reviewDocument({ text: source }, fields)).toEqual(document);
    const { template, companies, rows } = document;
    expect(companies).toHaveLength(1);
    const [{ employer, roles }] = companies;
    expect(employer).toBe("Cedar Labs");
    expect(roles.map((r) => [r.title, r.team, r.dates])).toEqual([
      ["Senior Software Engineer", "Platform Team", "2022 - Present"],
      ["Software Engineer", "Search Team", "2019 - 2022"],
    ]);
    expect(roles.map((r) => r.stories.map((s) => s.contribution))).toEqual(
      source === rich
        ? [
            ["Built release tools.", "Reduced build time."],
            ["Built the index.", "Maintained search."],
          ]
        : [
            ["Shipped alerts.", "Improved testing."],
            ["Built search.", "Tuned queries."],
          ],
    );
    for (const role of roles) {
      expect(source.includes(role.sourceBlock!)).toBe(true);
      for (const story of role.stories) {
        expect(role.sourceBlock).toContain(story.excerpt);
        expect(sourceChecks({ text: source }).supports(story, { employer, ...role })).toBe(true);
      }
    }
    expect(roles[1].summary).toBeUndefined();
    expect(roles[1].skills).toBeUndefined();
    const unmatched = rows.filter((r) => r.label === "Unassigned");
    if (source === plain) {
      expect(template.summary).toBe("");
      expect(template.skills).toEqual([]);
      expect(template.authorization).toBe("");
      expect(unmatched).toEqual([]);
      return;
    }
    expect(template).toMatchObject({
      name: "Alex Rivera",
      email: "alex@example.test",
      phone: "(415) 555-0131",
      location: "Seattle, WA",
      authorization: "US citizen",
      summary: "I build accessible sites.",
      custom: [{ label: "Time zone", value: "Pacific" }],
      links: [
        { label: "GitHub", value: "https://github.com/example" },
        { label: "Portfolio", value: "https://alex.test" },
      ],
      skills: [{ label: "Languages", value: "JavaScript, Go" }],
      sections: [],
    });
    expect(roles[0]).toMatchObject({ summary: "Owned the release platform.", skills: ["Rust", "SQL"] });
    expect(unmatched).toEqual([{ label: "Unassigned", line: 7, end: 7, text: "Northern Lights" }]);
    const task = prepare(source, {
      provider: "codex",
      engine: "gpt-6.2-sol",
      current: () => true,
      profile: false,
    }).approval!.input.task;
    expect(task.profile).toEqual([]);
    expect(JSON.stringify(task)).not.toMatch(/Alex Rivera|Pacific|example.test|Northern Lights/);
    placeStory(document, unmatched[0], roles[1].id!);
    expect(roles[1].stories.at(-1)).toMatchObject({
      excerpt: "Northern Lights",
      sourceLine: 7,
      approved: false,
    });
  });
}

async function records(page: Page): Promise<Draft[]>;
async function records(page: Page, store: "versions"): Promise<ResumeVersion[]>;
async function records(page: Page, store: "drafts" | "versions" = "drafts"): Promise<Draft[] | ResumeVersion[]> {
  return page.evaluate(async (store) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("offerbound-resumes");
      request.onsuccess = () => resolve(request.result);
    });
    return new Promise<Draft[] | ResumeVersion[]>((resolve) => {
      const request = db.transaction(store).objectStore(store).getAll();
      request.onsuccess = () => {
        db.close();
        resolve(request.result);
      };
    });
  }, store);
}

async function shared(page: Page, seed = false) {
  return page.evaluate(async (seed) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("offerbound-experience", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("records");
      request.onsuccess = () => resolve(request.result);
    });
    const tx = db.transaction("records", seed ? "readwrite" : "readonly");
    const store = tx.objectStore("records");
    if (seed)
      store.add(
        { revision: 1, contact: "private@example.test", companies: [], receipts: [], findings: [] },
        "shared",
      );
    const result = store.get("shared");
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
    });
    db.close();
    return result.result;
  }, seed);
}

test("upload, place exact evidence, save, reopen and keep pasted resume independent", async ({ page }) => {
  const calls: string[] = [];
  await page.route("**/local-resume", (route) => {
    calls.push(route.request().postData()!);
    return route.abort();
  });
  await page.goto("/experience");
  const before = await shared(page, true);
  await expect(page.getByRole("group", { name: "Resume views" })).toHaveCount(0);
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/rich.markdown");
  const review = page.locator(".resume-review");
  await expect(review).toContainText("Resume workspace › Review");
  await expect(review).not.toContainText(/shared profile|Copy from Work Experience|private@example.test/i);
  await expect(review.locator(".review-role")).toHaveCount(2);
  await expect(review.locator(".review-role").nth(1)).toContainText("Maintained search.");
  await page.getByRole("button", { name: "Edit Languages, Go" }).click();
  await page.getByLabel("Languages", { exact: true }).fill("Ruby");
  await page.getByLabel("Languages", { exact: true }).press("Enter");
  await page.locator(".needs-review summary").click();
  await expect(page.locator("blockquote")).toHaveText("Northern Lights");
  await page.getByLabel("Move to role").selectOption({ index: 2 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Add as story" }).click();
  await expect(review.locator(".needs-review")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit Story 3" }).click();
  await page.getByLabel("Story 3", { exact: true }).fill("Coordinated Northern Lights.");
  await page.getByLabel("Story 3", { exact: true }).press("Enter");
  await page.getByRole("button", { name: "Save resume", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved resumes" })).toBeVisible();
  const [first] = await records(page);
  expect(first.template.skills).toEqual([{ label: "Languages", value: "JavaScript, Ruby" }]);
  expect(first.companies[0].roles[1].stories[2]).toMatchObject({
    sourceLine: 7,
    excerpt: "Northern Lights",
    contribution: "Coordinated Northern Lights.",
    approved: false,
  });
  await page.getByText("Import resume", { exact: true }).click();
  await page.getByText("Paste text", { exact: true }).click();
  await page.getByLabel("Paste resume").fill(plain);
  await page.getByText("Scan text", { exact: true }).click();
  await page.getByRole("button", { name: "Edit Full name" }).click();
  await page.getByLabel("Full name", { exact: true }).fill("Morgan Lane");
  // Click directly from the active field, without a separate commit gesture.
  await page.getByRole("button", { name: "Save resume", exact: true }).click();
  await expect(page.locator(".resume-row")).toHaveCount(2);
  await page.reload();
  await page.locator(".resume-row").filter({ hasText: "rich.markdown" }).getByText("Open resume").click();
  await expect(review).toContainText("Coordinated Northern Lights.");
  await expect(review).not.toContainText("Original · Line");
  await expect(page.getByText(/Review source matches|Show original resume/)).toHaveCount(0);
  await expect(review).not.toContainText("Morgan");
  await page.getByRole("tab", { name: "Original" }).click();
  await expect(page.locator(".source")).toHaveText(rich);
  const [saved, other] = await records(page);
  expect(saved).toEqual(first);
  expect(other.template.name).toBe("Morgan Lane");
  expect(await shared(page)).toEqual(before);
  expect(calls).toEqual([]);
});

test("connected file scan stays in place and reopening sends no additional request", async ({ page }) => {
  await page.goto("/experience");
  await connectSyntheticAgents(page);
  await page.reload();
  await expect(page.locator(".intake-disclosure")).toContainText("Profile stays local");
  const calls: string[] = [];
  const gate = Promise.withResolvers<void>();
  await page.route("**/local-resume", async (route) => {
    calls.push(route.request().postData()!);
    await gate.promise;
    const feedback = {
      profile: { name: "", email: "", phone: "", location: "", authorization: "" },
      links: [],
      custom: [],
      skills: [],
      summary: "",
      education: "",
      sections: [],
      experience: [
        {
          employer: "Cedar Labs",
          title: "Senior Software Engineer",
          team: "Platform Team",
          dates: "2022 - Present",
          contribution: "Shipped alerts.",
        },
        {
          employer: "Cedar Labs",
          title: "Senior Software Engineer",
          team: "Platform Team",
          dates: "2022 - Present",
          contribution: "Improved testing.",
        },
        {
          employer: "Cedar Labs",
          title: "Software Engineer",
          team: "Search Team",
          dates: "2019 - 2022",
          contribution: "Built search.",
        },
        {
          employer: "Cedar Labs",
          title: "Software Engineer",
          team: "Search Team",
          dates: "2019 - 2022",
          contribution: "Tuned queries.",
        },
      ],
    };
    await route.fulfill({
      contentType: "application/x-ndjson",
      body: [
        { type: "started" },
        { type: "field", part: "experience", index: 0, field: "title", value: "Senior Software Engineer" },
        { type: "complete", data: { feedback, usage: {} } },
      ]
        .map((event) => JSON.stringify(event) + "\n")
        .join(""),
    });
  });
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/plain.txt");
  await page.getByText("Pause scan", { exact: true }).click();
  const section = await page.locator("#section-experience").elementHandle();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).not.toMatch(/Morgan|morgan@example/);
  gate.resolve();
  await expect(page.getByText("Save resume", { exact: true })).toBeDisabled();
  await page.getByText("Resume scan", { exact: true }).click();
  await expect(page.locator(".resume-review")).toContainText("Resume workspace › Review");
  expect(await section!.evaluate((el) => el.isConnected)).toBe(true);
  expect((await records(page))[0].receipts[0]).toMatchObject({ outcome: "Completed" });
  await page.getByRole("button", { name: "Edit Story 1, Shipped alerts." }).click();
  await page.getByLabel("Story 1", { exact: true }).fill("Delivered alerts.");
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(page.locator(".resume-review")).toContainText("Tuned queries.");
  expect((await records(page))[0].companies[0].roles[0].stories[0]).toMatchObject({
    contribution: "Delivered alerts.", wording: "Delivered alerts.", proposal: "Shipped alerts.",
  });
  expect(calls).toHaveLength(1);
  await page.getByText("Resume tools", { exact: true }).click();
  await expect(
    page.getByText(/Use current shared profile|Copy from Work Experience|Update shared profile/i),
  ).toHaveCount(0);
});

test("repeated unassigned text stays separate after explicit placement and profile correction", () => {
  const text = rich.replace("Northern Lights", "Northern Lights\nNorthern Lights");
  const { fields, matches } = normalizeImport(text);
  const before = reviewDocument({ text, matches }, fields);
  const unmatched = before.rows.filter((row) => row.label === "Unassigned");
  expect(unmatched.map((row) => row.line)).toEqual([7, 8]);
  placeStory(fields, unmatched[1], fields.companies[0].roles[0].id!);
  fields.template.name = "Corrected Name";
  const after = reviewDocument({ text, matches }, fields);
  expect(after.rows.filter((row) => row.label === "Unassigned")).toEqual([unmatched[0]]);
  expect(after.rows.find((row) => row.line === 1)?.text).toContain("Alex Rivera");
});

for (const name of ["rows", "comma", "stacked", "table", "tsv"]) {
  test("multi-row source mapping " + name, () => {
    const raw = readFileSync("tests/fixtures/" + (name === "tsv" ? "table" : name) + ".markdown", "utf8");
    const text = name === "tsv" ? raw.replace(/^\| ---.*\n/m, "").replace(/^\| (.*) \|$/gm,
      (_, line: string) => line.split(" | ").join("\t")) : raw;
    const { fields, matches } = normalizeImport(text);
    const { companies, rows } = reviewDocument({ text, matches }, fields);
    expect(companies.map(c => c.employer)).toEqual(["Cedar Labs"]);
    const table = name === "table" || name === "tsv";
    const team = name === "stacked" ? " Team" : "";
    const roles = companies[0].roles;
    expect(roles.map(r => [r.title, r.team, r.dates, ...r.stories.map(s => s.contribution)])).toEqual(table ? [
      ["Engineer", "Search", "2020 - 2023", "Built search.", "Tuned queries."],
      ["Senior Engineer", "Platform", "2023 - Present", "Built alerts.", "Shipped tools."],
    ] : [
      ["Senior Engineer", "Platform" + team, "2023 - Present", "Built deployment tools for\n  three product groups.", "Shipped alerts."],
      ["Engineer", "Search" + team, "2020 - 2023", "Tuned queries.", "Built dashboards."],
    ]);
    for (const role of roles) for (const story of role.stories) {
      expect(story.excerpt).toContain(story.contribution);
      if (table) expect(text.split("\n")[story.sourceLine! - 1]).toEqual(story.excerpt);
      expect(sourceChecks({ text }).supports(story, { employer: "Cedar Labs", ...role })).toBe(true);
    }
    expect(rows.filter(r => r.label === "Unassigned").map(r => r.text)).toEqual(
      table ? [expect.stringContaining("Uncertain ownership.")] : [],
    );
    if (table) {
      const task = prepare(text, { provider: "codex", engine: "gpt-6.2-sol", current: () => true,
        profile: false }).approval!.input.task;
      expect(JSON.stringify(task)).not.toMatch(/Cedar Labs|Uncertain ownership|Taylor/);
    }
  });
}

test("multi-row table upload keeps incomplete evidence separate on reopen", async ({ page }) => {
  await page.goto("/experience");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/table.markdown");
  const roles = page.locator(".review-role");
  await expect(roles).toHaveCount(2);
  await expect(roles.first().locator("li button")).toHaveText(["Built search.", "Tuned queries."]);
  await expect(roles.last().locator("li button")).toHaveText(["Built alerts.", "Shipped tools."]);
  await page.locator(".needs-review summary").click();
  await expect(page.locator(".needs-review")).toContainText("Uncertain ownership.");
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(roles.locator("li")).toHaveCount(4);
  await expect(page.locator(".needs-review summary")).toContainText("1 unassigned line");
});

const assignments = readFileSync("tests/fixtures/assignments.markdown", "utf8");
test("dated assignments bind local context and exact evidence without filling gaps", () => {
  const { fields, matches } = normalizeImport(assignments);
  const { template, companies, rows } = reviewDocument({ text: assignments, matches }, fields);
  expect(template).toMatchObject({
    custom: [{ label: "Headline", value: "Engineering Manager | Accessibility | Design Systems" }],
    authorization: "Authorized to work locally - no sponsorship required",
    summary: "I build museum exhibits and accessible tools.",
    skills: [{ label: "Leadership", value: "Planning, Coaching" }, { label: "Technical", value: "TypeScript, CSS" }],
    sections: [],
  });
  expect(companies.map(c => c.employer)).toEqual(["Lantern Museum", "Dune Arts"]);
  const jobs = companies.flatMap(c => c.roles);
  expect(jobs.map(r => [r.title, r.team, r.dates, r.location, r.skills, r.stories.length])).toEqual([
    ["Engineering Manager", "Visitor Services", "May 2023 - Present", "Maple, OR", ["TypeScript", "CSS"], 2],
    ["Engineering Manager", "Collection Tools, Archives & Research", "Jan 2020 - Apr 2023", "Maple, OR", ["SQL", "Ruby"], 2],
    ["Senior Developer", "", "2016 - 2019", "Riverside", ["Go", "SVG"], 2],
  ]);
  expect(jobs[0].assignment?.tenure).toBe("Jan 2020 - Present");
  expect(jobs.map(r => r.summary)).toEqual(["A kiosk for guest check-in.", "An archive for exhibit curators.",
    "A tool for planning gallery layouts."]);
  expect(jobs[0].stories[0].contribution).toBe("Delivered accessible check-in for\n  three busy entrances.");
  expect(rows.filter(r => r.label === "Unassigned").map(r => r.text)).toEqual(["Unclear placement"]);
  const source = sourceChecks({ text: assignments });
  for (const { employer, roles } of companies) for (const role of roles) {
    const cited = role.assignment!.lines.map(i => assignments.split("\n")[i - 1]).join("\n");
    for (const value of [employer, role.title, role.team, role.dates, role.location!, role.summary!, ...role.skills!])
      expect(cited).toContain(value);
    for (const story of role.stories) {
      expect(source.supports(story, { employer, ...role })).toBe(true);
      expect(assignments.split("\n").slice(story.sourceLine! - 1).join("\n").startsWith(story.excerpt)).toBe(true);
    }
  }
  const input = prepare(assignments, { provider: "codex", engine: "gpt-6.2-sol", profile: true,
    current: () => true }, template, true).approval!.input.task;
  expect(input.profile).toEqual([]);
  expect(JSON.stringify(input)).not.toMatch(/Willow|sponsorship|Lantern|Unclear placement|example.test/);
});

test("dated assignments remain independently editable and cited after reopening", async ({ page }) => {
  await page.goto("/experience");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/assignments.markdown");
  const review = page.locator(".resume-review");
  await expect(review.locator(".review-role")).toHaveCount(3);
  await expect(review.locator(".review-role li")).toHaveCount(6);
  await expect(review.locator(".review-role li button").first()).toHaveCSS("display", "block");
  await expect(review).not.toContainText("Original · Line");
  await expect(review.locator(".needs-review summary")).toContainText("1 unassigned line");
  await page.getByRole("button", { name: "Edit Team, Visitor Services" }).click();
  await page.getByLabel("Team", { exact: true }).fill("Welcome Team");
  await page.getByLabel("Team", { exact: true }).press("Enter");
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(review).toContainText("Welcome Team");
  await expect(review.locator(".review-role li")).toHaveCount(6);
  await expect(review).toContainText("Overall tenure");
  await expect(review.locator(".running")).toHaveCount(0);
});

for (const [name, text, unmatched] of [["plain.txt", plain, 0], ["rich.markdown", rich, 1]] as const) {
  test("resume tabs preserve in-progress edits and original text " + name, async ({ page }) => {
    let requests = 0;
    await page.route("**/local-resume", route => { requests++; return route.abort(); });
    await page.goto("/experience");
    await page.locator("input[type=file]").setInputFiles("tests/fixtures/" + name);
    const structured = page.getByRole("tab", { name: "Structured" });
    const original = page.getByRole("tab", { name: "Original" });
    await expect(structured).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(/Review source matches|Show original resume/)).toHaveCount(0);
    await expect(page.locator(".needs-review")).toHaveCount(unmatched);
    if (unmatched) {
      await page.locator(".needs-review summary").click();
      await page.getByLabel("Move to role").selectOption({ index: 1 });
    }
    const before = await records(page);
    await page.getByRole("button", { name: "Edit Full name" }).click();
    const input = page.getByLabel("Full name", { exact: true });
    await input.fill("Uncommitted name");
    await original.click();
    await expect(page.getByRole("tabpanel", { name: "Original" })).toBeVisible();
    await expect(page.locator(".source")).toHaveText(text);
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await expect(page.locator(".needs-review")).not.toBeVisible();
    await original.press("ArrowLeft");
    await expect(structured).toBeFocused();
    await expect(input).toHaveValue("Uncommitted name");
    await structured.press("End");
    await expect(original).toBeFocused();
    await original.press("Home");
    await expect(structured).toBeFocused();
    await expect(input).toHaveValue("Uncommitted name");
    if (unmatched) await expect(page.getByRole("button", { name: "Add as story" })).toBeEnabled();
    expect(await records(page)).toEqual(before);
    expect(requests).toBe(0);
    await page.getByText("Save resume", { exact: true }).click();
    await page.getByText("Open resume", { exact: true }).click();
    await expect(structured).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".resume-review")).toContainText("Uncommitted name");
    await original.click();
    await expect(page.locator(".source")).toHaveText(text);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(requests).toBe(0);
  });
}

test("compact dated groups preserve nested stories, optional metadata and private boundaries", () => {
  const text = readFileSync("tests/fixtures/compact-assignments.markdown", "utf8");
  const { fields, matches } = normalizeImport(text);
  const { companies, rows, template } = reviewDocument({ text, matches }, fields);
  expect(companies.map(c => c.employer)).toEqual(["River Arts", "Prairie Studio", "Lake Arts"]);
  const roles = companies.flatMap(c => c.roles);
  expect(roles.map(r => [r.team, r.dates, r.stories.length])).toEqual([
    ["Membership", "Jan 2023 – Present", 3], ["Box Office", "Jan 2020 – Dec 2022", 2],
    ["", "2017 – 2019", 3], ["", "2014 – 2017", 2],
  ]);
  expect(roles.slice(0, 3).every(r => !r.summary && !r.skills)).toBe(true);
  expect(roles[3]).toMatchObject({ summary: "An application for community performances.", skills: ["Ruby", "SQL"] });
  expect(rows.filter(r => r.label === "Unassigned").map(r => r.text)).toEqual(["Unclear ownership"]);
  expect(template.sections).toEqual([]);
  const skills = "Coaching • Planning • Research";
  const tokens = skillTokens(skills);
  expect(tokens.map(t => t.value)).toEqual(["Coaching", "Planning", "Research"]);
  for (const token of tokens) expect(skills.slice(token.start, token.end)).toBe(token.value);
  const checks = sourceChecks({ text });
  for (const { employer, roles } of companies) for (const role of roles) for (const story of role.stories) {
    expect(text.split("\n")[story.sourceLine! - 1]).toEqual(story.excerpt);
    expect(checks.supports(story, { employer, ...role })).toBe(true);
  }
  expect(roles.flatMap(r => r.stories.map(s => s.excerpt))).toEqual(text.split("\n").filter(l => /^\s*- /.test(l)));
  const task = prepare(text, { provider: "codex", engine: "gpt-6.2-sol", current: () => true,
    profile: false }, template, true).approval!.input.task;
  expect(JSON.stringify(task)).not.toMatch(/Casey|address workflows|Unclear ownership/);
});

test("structured edits replace approved wording while retaining its evidence", async ({ page }) => {
  await page.goto("/experience");
  await page.locator("input[type=file]").setInputFiles("tests/fixtures/rich.markdown");
  await page.getByText("Resume tools", { exact: true }).click();
  await page.locator(".company-head").first().click();
  await page.getByText("Edit story", { exact: true }).first().click();
  await page.getByRole("textbox", { name: "Resume wording" }).first().fill("Created release tools.");
  await page.getByText("Done editing", { exact: true }).first().click();
  await page.getByLabel(/verified the facts/).first().check();
  await page.getByText("Back to review", { exact: true }).click();
  const story = page.getByRole("button", { name: /^Edit Story 1,/ }).first();
  await expect(story).toHaveText("Created release tools.");
  await story.click();
  await page.getByLabel("Story 1", { exact: true }).fill("Developed release tools.");
  await page.getByText("Save resume", { exact: true }).click();
  await page.getByText("Open resume", { exact: true }).click();
  await expect(story).toHaveText("Developed release tools.");
  const saved = versionText((await records(page, "versions"))[0]);
  expect(saved).toContain("Developed release tools.");
  expect(saved).not.toContain("Created release tools.");
  expect((await records(page))[0].companies[0].roles[0].stories[0]).toMatchObject({
    wording: "Developed release tools.", contribution: "Built release tools.",
    excerpt: "- Built release tools.", approved: false,
  });
});
