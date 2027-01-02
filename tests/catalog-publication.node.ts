import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { catalog } from "../catalog/contract.ts";
import { contribution, json, prepareRelease } from "../catalog/publication.ts";
const source = { category: "original", url: "https://github.com/synthetic/catalog", attribution: "Synthetic" };
const company = { id: "fjord", version: 1, name: "Fjord", aliases: [], source };
const employer = { id: "port", version: 1 };
const family = { id: "engineering", version: 1 };
const type = { id: "design", version: 1 };
const format = { id: "diagram", version: 1 };
const base = catalog.parse({
  schemaVersion: 1, version: 1,
  companies: [{ ...employer, name: "Port", aliases: [], source }],
  families: [{ ...family, name: "Engineering", levels: ["senior"], source }],
  types: [{ ...type, name: "Design", source }],
  formats: [{ ...format, type, source, steps: ["Sketch", "Explain"].map((title, i) => ({
    id: "step-" + i, title, sections: [{ id: "section-" + i, title, optional: false,
      fields: [{ id: "input-" + i, label: title, required: true, kind: i ? "long-text" : "excalidraw" }] }],
  })) }],
  questions: [{ id: "bridge", version: 1, practiceId: "77b425d9-e59e-49be-a4d7-c743ddd1160b",
    title: "Bridge", prompt: "Design a bridge", format, source }],
  rubrics: [{ id: "clarity", version: 1, type, source, criteria: [{ name: "Clarity", expectation: "Label the diagram" }] }],
  processes: [{ id: "hiring", version: 1, company: employer, family, role: "Engineer", source,
    rounds: [{ id: "onsite", name: "Onsite", type }] }],
});
const staged = { companies: [], families: [], types: [], formats: [], questions: [], rubrics: [], processes: [] };
const commit = "a".repeat(40);
const nextCommit = "b".repeat(40);
const repo = "synthetic/catalog";
const empty = { retirements: [], takedowns: [] };

function issue(label: string, value: unknown) {
  return { title: "Synthetic contribution", body: `### Catalog ${label}\n\n\`\`\`json\n${json(value).trimEnd()}\n\`\`\`\n` };
}

test("validates each contribution, flags duplicate questions, and previews ordered controls", () => {
  const q = { ...base.questions[0], id: "synthetic-question", practiceId: "3bba5b85-9ed9-4cb1-bab0-fe6cc6b990ea" };
  const samples = [
    issue("company", { companies: [company] }),
    issue("role process", { processes: [{ ...base.processes[0], id: "fictional-process", role: "Researcher" }] }),
    issue("question type or format", { formats: [{ ...base.formats[0], version: 2 }] }),
    issue("question", { questions: [q] }),
    issue("rubric", { rubrics: [{ ...base.rubrics[0], version: 2 }] }),
  ];
  const proposals = samples.map(sample => contribution(sample, base, empty));
  assert.deepEqual(proposals[0].added, { ...staged, companies: [company] });
  assert.deepEqual(proposals[2].preview[0].steps.map(step => step.title), ["Sketch", "Explain"]);
  assert.match(json(proposals[2].preview), /excalidraw/);
  assert.match(json(proposals[3].warnings), /Possible duplicate/);
  assert.throws(() => contribution(issue("company", { companies: [{ ...company, source: { ...source, url: "http://localhost" } }] }), base, empty));
  assert.throws(() => contribution(issue("question", { questions: [{ ...q, format: { ...q.format, version: 500 } }] }), base, empty));
  assert.doesNotThrow(() => contribution(issue("company", { companies: [
    { ...company, version: 3 }, { ...base.companies[0], version: 3 },
  ] }), base, empty));
  assert.throws(() => contribution(issue("company", { companies: base.companies }), base, empty), /Duplicate version/);
  const policy = { ...empty, takedowns: [
    { collection: "formats" as const, ...format },
    { collection: "questions" as const, id: "bridge", version: 1 },
  ] };
  assert.throws(() => contribution(samples[3], base, policy), /Unknown question dependency/);
  assert.doesNotThrow(() => contribution(samples[0], base, policy));
  assert.throws(() => contribution(issue("company", { families: [base.families[0]] }), base, empty), /this form/);
});

test("publishes full bundles with distinct retirements and takedowns and restores selected entries", () => {
  const q = base.questions[0];
  const otherCompany = { ...company, id: "fictional-ferry", name: "Fictional Ferry" };
  const source = catalog.parse({ ...base, companies: [...base.companies, company, otherCompany] });
  const policy = {
    retirements: [{ collection: "companies" as const, id: company.id }, { collection: "companies" as const, id: otherCompany.id }],
    takedowns: [{ collection: "questions" as const, id: q.id, version: q.version }],
  };
  const first = prepareRelease({ repository: repo, commit, source, policy });
  assert.equal(first.manifest.tag, "catalog-v1");
  assert.equal(first.manifest.bundleSha256, createHash("sha256").update(first.bundle).digest("hex"));
  const full = catalog.parse(JSON.parse(first.bundle));
  assert.deepEqual(full.companies, source.companies);
  assert.equal(full.questions.length, source.questions.length - 1);
  const previous = { version: first.manifest.version, source, policy };
  const correction = prepareRelease({
    repository: repo, commit: nextCommit, source, previous,
    policy: { ...policy, retirements: policy.retirements.slice(1) },
  });
  assert.deepEqual(correction.preview.restored, [`companies/${company.id}`]);
  assert.equal(correction.manifest.tag, "catalog-v2");
  assert.deepEqual(correction.manifest.retirements, [policy.retirements[1]]);
  assert.deepEqual(correction.manifest.takedowns, policy.takedowns);
  assert.throws(() => prepareRelease({ repository: repo, commit: nextCommit, source, previous, policy: empty }), /Keep published takedowns/);
  assert.throws(() => prepareRelease({ repository: repo, commit: nextCommit, source: base, previous, policy }), /Published record changed/);
  assert.throws(() => prepareRelease({
    repository: repo, commit, source, policy: { ...empty, takedowns: [{ collection: "formats", id: q.format.id, version: q.format.version }] },
  }), /Unknown question dependency/);
});

test("CLI checks maintainer permission, binds approval, flags edits and publishes a synthetic release", () => {
  const directory = mkdtempSync(join(tmpdir(), "catalog-cli-test-"));
  const fixturePath = join(directory, "fixture.json");
  const tracePath = join(directory, "trace.jsonl");
  const original = { title: "Fjord", body: '### Catalog company\n\n```json\n{"companies":[{"id":"fjord","version":1,"name":"Fjord","aliases":[],"source":{"category":"original","url":"https://github.com/synthetic/catalog","attribution":"Synthetic"}}]}\n```' };
  const revision = "69e39850337c09f956038a13e05cd4369af89154ec1ae7ec21b0abbeb1a392cc";
  const env = {
    ...process.env, PATH: directory + delimiter + process.env.PATH, GITHUB_REPOSITORY: repo,
    CATALOG_TEST_FIXTURE: fixturePath, CATALOG_TEST_TRACE: tracePath, ISSUE_ACTION: "edited",
    GH_TOKEN: "",
  };
  const run = (operation: string, target: string, approval?: string) => spawnSync(process.execPath,
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/catalog.ts", operation, target, ...(approval ? [approval] : [])],
    { env, encoding: "utf8" });
  const configure = (role: string, edited = false, options = {}) => writeFileSync(fixturePath, json({
    role, base, staged, commit, nextCommit, repo, ...options, issue: edited ? { ...original, title: "Edited contribution" } : original,
  }));
  type Call = { path: string; payload?: { body?: string; content?: string; ref?: string; tree?: { path: string; content: string }[] } };
  const trace = () => readFileSync(tracePath, "utf8").trim().split("\n").map(line => JSON.parse(line) as Call);
  try {
    writeFileSync(join(directory, "gh"), `#!/usr/bin/env node\n(${fakeGitHub.toString()})();\n`, { mode: 0o755 });
    configure("write");
    const preview = run("preview-issue", "42");
    assert.equal(preview.status, 0, preview.stderr);
    const approval = JSON.parse(preview.stdout).approval;
    assert.equal(JSON.parse(preview.stdout).revision, revision);
    assert.match(run("accept", "42", approval).stderr, /maintainer or admin/);
    assert.match(run("publish", commit, "old-preview").stderr, /maintainer or admin/);
    assert.equal(trace().some(call => !!call.payload), false);

    configure("maintain", true);
    assert.match(run("accept", "42", approval).stderr, /Preview again/);
    const editedPreview = JSON.parse(run("preview-issue", "42").stdout);
    assert.notEqual(editedPreview.approval, approval);
    configure("maintain");
    const accepted = run("accept", "42", approval);
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.equal(accepted.stdout.trim(), "https://github.com/synthetic/catalog/pull/7");
    const writes = trace().filter(call => call.payload);
    const files = writes[0].payload!.tree!;
    assert.deepEqual(files.map(file => file.path), ["catalog/staging.json"]);
    assert.deepEqual(JSON.parse(files[0].content), { ...staged, companies: [company] });
    assert.match(writes[3].payload!.body!, /Closes #42/);
    assert.match(writes[3].payload!.body!, new RegExp(revision));

    configure("maintain", true, { closed: true, staged: JSON.parse(files[0].content) });
    assert.match(run("accept", "42", editedPreview.approval).stderr, /open contribution issue/);
    assert.equal(run("validate-event", "42").status, 0);
    const afterEdit = trace().filter(call => call.payload).slice(writes.length);
    assert.equal(afterEdit.length, 1);
    assert.match(afterEdit[0].payload!.body!, /earlier approval applies only to its original revision and PR payload/);

    const head = "catalog/issue-42-" + approval;
    for (const mismatch of ["tree", "parent", "base", "head", "none"]) {
      configure("maintain", false, { head, mismatch });
      const retry = run("accept", "42", approval);
      if (mismatch === "none") assert.equal(retry.status, 0, retry.stderr);
      else assert.match(retry.stderr, /differs from the reviewed/);
    }
    configure("maintain", false, { staged: JSON.parse(files[0].content) });
    const releasePreview = run("preview-release", commit);
    assert.equal(releasePreview.status, 0, releasePreview.stderr);
    assert.deepEqual(JSON.parse(releasePreview.stdout).added["companies/fjord@1"], company);
    assert.match(run("preview-release", nextCommit).stderr, /default branch/);
    const { manifest, approval: releaseApproval } = JSON.parse(releasePreview.stdout);
    configure("maintain", false, { manifest: { ...manifest, commit: nextCommit } });
    assert.match(run("preview-release", commit).stderr, /move the catalog backwards/);
    configure("maintain", false, { staged: JSON.parse(files[0].content) });
    assert.match(run("publish", nextCommit, releaseApproval).stderr, /default branch/);
    assert.match(run("publish", commit, "old-preview").stderr, /Preview again/);
    const published = run("publish", commit, releaseApproval);
    assert.equal(published.status, 0, published.stderr);
    assert.match(published.stdout, /catalog-updates\/manifest\.json/);
    const releaseCalls = trace();
    assert.ok(releaseCalls.some(call => call.payload?.ref === "refs/tags/catalog-v1"));
    assert.ok(releaseCalls.some(call => call.payload?.ref === "refs/heads/catalog-updates"));
    assert.ok(releaseCalls.some(call => call.path === "release create catalog-v1 --verify-tag --latest=false"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

// This subprocess fixture rejects unknown calls and never uses the network.
function fakeGitHub() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { appendFileSync, readFileSync, writeFileSync } = require("node:fs");
  const state = JSON.parse(readFileSync(process.env.CATALOG_TEST_FIXTURE, "utf8"));
  const tracePath = process.env.CATALOG_TEST_TRACE!;
  const [command, path, ...args] = process.argv.slice(2);
  const payload = args.includes("--input") ? JSON.parse(readFileSync(0, "utf8")) : undefined;
  const log = (path: string) => appendFileSync(tracePath, JSON.stringify({ path, payload }) + "\n");
  const reply = (data: unknown) => console.log(JSON.stringify(data));
  if (command === "release" && path === "create") {
    writeFileSync(tracePath + ".asset", readFileSync(args[1]));
    log(`release create ${args[0]} ${args.filter(arg => arg.startsWith("--verify") || arg.startsWith("--latest")).join(" ")}`);
    return;
  }
  if (command === "release" && path === "download") {
    process.stdout.write(readFileSync(tracePath + ".asset"));
    return;
  }
  if (command !== "api") throw new Error("Unexpected command " + command);
  log(path);
  const endpoint = `repos/${state.repo}`;
  if (path === "user") return reply({ login: "tester" });
  if (path === endpoint) return reply({ default_branch: "main" });
  const relative = path.slice(endpoint.length);
  if (relative === "/collaborators/tester/permission") return reply({ role_name: state.role });
  if (relative === "/issues/42") return reply({ ...state.issue, state: state.closed ? "closed" : "open" });
  if (relative === "/issues/42/comments") return reply({});
  if (relative === "/git/ref/heads/main") return reply({ object: { sha: state.commit } });
  if (state.manifest && relative === "/git/ref/heads/catalog-updates") return reply({ object: { sha: "updates" } });
  if (relative === "/contents/manifest.json?ref=updates") return reply(state.manifest);
  if (state.head && relative === "/git/ref/heads/" + state.head) return reply({ object: { sha: "accepted" } });
  if (relative.startsWith("/git/ref/") || relative.startsWith("/releases/tags/")) {
    console.error("gh: Not Found (HTTP 404)");
    process.exitCode = 1;
    return;
  }
  if (relative.startsWith("/contents/catalog/staging.json?ref=")) return reply(state.staged);
  if (relative.startsWith("/contents/catalog/bundle.json?ref=")) return reply(state.base);
  if (relative.startsWith("/contents/catalog/dispositions.json?ref=")) return reply({ retirements: [], takedowns: [] });
  if (relative === "/git/commits/" + state.commit) return reply({
    tree: { sha: "tree" }, parents: [{ sha: "root" }, { sha: state.nextCommit }],
  });
  if (relative === "/git/commits/root") return reply({ parents: [] });
  if (relative === "/git/commits/accepted") return reply({
    tree: { sha: state.mismatch === "tree" ? "unrelated-files" : "synthetic-sha" },
    parents: [{ sha: state.mismatch === "parent" ? "root" : state.commit }],
  });
  if (relative === "/git/trees" || relative === "/git/commits") return reply({ sha: "synthetic-sha" });
  if (relative === "/git/refs") return reply({});
  const repo = { full_name: state.repo };
  const pull = {
    html_url: "https://github.com/synthetic/catalog/pull/7",
    base: { repo, ref: state.mismatch === "base" ? "other" : "main", sha: state.commit },
    head: { repo, ref: state.head ?? payload?.head, sha: state.mismatch === "head" ? "other" : state.head ? "accepted" : "synthetic-sha" },
  };
  if (relative.startsWith("/pulls?")) return reply(state.head ? [pull] : []);
  if (relative === "/pulls") return reply(pull);
  throw new Error("Unexpected path " + path);
}
