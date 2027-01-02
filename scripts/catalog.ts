import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalog, staging } from "../catalog/contract.ts";
import { appendRecords, compose, contribution, dispositions, digest, effectiveBundle, json, manifestSchema, prepareRelease } from "../catalog/publication.ts";

const repository = process.env.GITHUB_REPOSITORY ?? "x7n/offerbound";
if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("Invalid repository.");
const repo = `repos/${repository}`;
const updateBranch = "catalog-updates";
const stagingFile = "catalog/staging.json";
const manifestFile = "manifest.json";

function gh(args: string[], input?: unknown, missing = false) {
  const result = spawnSync("gh", args, {
    input: input === undefined ? undefined : JSON.stringify(input),
    maxBuffer: 20 * 1024 * 1024,
  });
  const stderr = result.stderr?.toString().trim();
  if (missing && /\(HTTP 404\)/.test(stderr ?? "")) return undefined;
  if (result.status !== 0) throw new Error(stderr || result.error?.message || "GitHub CLI failed.");
  return result.stdout;
}

function api<T>(path: string, input?: unknown, method = "POST"): T {
  const output = gh(["api", path, ...(input === undefined ? [] : ["--method", method, "--input", "-"])], input);
  return JSON.parse(output!.toString()) as T;
}

type Ref = { object: { sha: string } };
function ref(name: string) {
  const output = gh(["api", `${repo}/git/ref/${name}`], undefined, true);
  return output && (JSON.parse(output.toString()) as Ref).object.sha;
}

function read(path: string, at: string): unknown {
  return JSON.parse(gh(["api", `${repo}/contents/${path}?ref=${at}`, "-H", "Accept: application/vnd.github.raw+json"])!.toString());
}

function requireMaintainer() {
  const { login, id } = api<{ login: string; id: number }>("user");
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid GitHub user ID.");
  const { role_name: role } = api<{ role_name: string }>(`${repo}/collaborators/${encodeURIComponent(login)}/permission`);
  if (role !== "admin" && role !== "maintain") throw new Error("A repository maintainer or admin is required.");
  return id;
}

function defaultBranch() {
  const name = api<{ default_branch: string }>(repo).default_branch;
  const tip = ref(`heads/${encodeURIComponent(name)}`);
  if (!tip) throw new Error("Default branch is unavailable.");
  return { name, tip };
}

function gitCommit(sha: string) {
  return api<{ tree: { sha: string }; parents: { sha: string }[] }>(`${repo}/git/commits/${sha}`);
}

function treeWithFile(path: string, content: string, parent?: string) {
  const baseTree = parent && gitCommit(parent).tree.sha;
  const tree = api<{ sha: string }>(`${repo}/git/trees`, {
    base_tree: baseTree,
    tree: [{ path, mode: "100644", type: "blob", content }],
  });
  return tree.sha;
}

function createCommit(tree: string, message: string, parent?: string) {
  return api<{ sha: string }>(`${repo}/git/commits`, {
    message, tree, parents: parent ? [parent] : [],
  }).sha;
}

function createRef(name: string, sha: string) {
  api(`${repo}/git/refs`, { ref: `refs/${name}`, sha });
}

function inspectIssue(operation: string, number: string, approval?: string) {
  if (!/^[1-9]\d*$/.test(number)) throw new Error("Supply a GitHub issue number.");
  if (operation === "accept") requireMaintainer();
  const readIssue = () => api<{ title: string; body: string | null; state: string; pull_request?: unknown }>(`${repo}/issues/${number}`);
  const issue = readIssue();
  if (issue.pull_request || (issue.state !== "open" && !(operation === "validate-event" && process.env.ISSUE_ACTION === "edited"))) {
    if (operation === "validate-event") return;
    throw new Error("An open contribution issue is required.");
  }
  if (operation === "validate-event" && process.env.ISSUE_ACTION === "edited") {
    comment(number, "The issue was edited. Any earlier approval applies only to its original revision and PR payload.");
  }
  const branch = defaultBranch();
  const { source, staged, policy } = sourceAt(branch.tip);
  const { previous } = publishedCatalog();
  const effective = effectiveBundle(source, policy, previous);
  const revision = { title: issue.title, body: issue.body };
  const issueRevision = digest(json(revision));
  if (operation === "validate-event") {
    let result: string[];
    try {
      const { warnings } = contribution(revision, effective);
      result = [
        "Catalog contract validation passed.",
        ...warnings,
        "An issue edit never updates a previously accepted PR. Preview the current revision before acceptance.",
      ];
    } catch {
      result = ["Catalog validation failed. Check JSON, sources, and exact dependency revisions against the catalog contract."];
    }
    const current = readIssue();
    if (current.title === revision.title && current.body === revision.body) {
      comment(number, [...result, `Revision: \`${issueRevision}\``].join("\n\n"));
    }
    return;
  }

  const proposed = contribution(revision, effective);
  const changes = json(appendRecords(staged, proposed.added));
  const expected = digest(json({ repository, number, branch, revision, changes }));
  if (operation === "preview-issue") {
    console.log(json({ issue: Number(number), revision: issueRevision, approval: expected,
      records: proposed.added, formats: proposed.preview, warnings: proposed.warnings }));
    return;
  }

  if (approval !== expected) throw new Error("The issue or catalog base changed. Preview again.");
  const head = `catalog/issue-${number}-${approval}`;
  const tree = treeWithFile(stagingFile, changes, branch.tip);
  let commit = ref(`heads/${head}`);
  if (commit) {
    const existing = gitCommit(commit);
    if (existing.tree.sha !== tree || existing.parents.length !== 1 || existing.parents[0].sha !== branch.tip) {
      throw new Error("The accepted branch differs from the reviewed payload.");
    }
  } else {
    commit = createCommit(tree, `Accept catalog issue #${number}`, branch.tip);
    createRef(`heads/${head}`, commit);
  }
  type Side = { ref: string; sha: string; repo: { full_name: string } };
  type Pull = { html_url: string; body: string | null; base: Side; head: Side };
  const open = api<Pull[]>(
    `${repo}/pulls?state=open&head=${encodeURIComponent(`${repository.split("/")[0]}:${head}`)}`,
  );
  const body = `Closes #${number}\n\nAccepted issue revision: \`${issueRevision}\`\n\nApproval: \`${approval}\``;
  const pull = open[0] ?? api<Pull>(`${repo}/pulls`, {
    head, base: branch.name, title: `Accept catalog contribution #${number}`,
    body,
  });
  if (pull.body !== body || pull.base.repo.full_name !== repository || pull.base.ref !== branch.name || pull.base.sha !== branch.tip ||
      pull.head.repo.full_name !== repository || pull.head.ref !== head || pull.head.sha !== commit) {
    throw new Error("The pull request differs from the reviewed approval or branches.");
  }
  console.log(pull.html_url);
}

function comment(number: string, body: string) {
  api(`${repo}/issues/${number}/comments`, { body });
}

function sourceAt(commit: string) {
  const seed = catalog.parse(read("catalog/bundle.json", commit));
  const staged = staging.parse(read(stagingFile, commit));
  return {
    staged, source: compose(seed, staged),
    policy: dispositions.parse(read("catalog/dispositions.json", commit)),
  };
}

function precedes(oldCommit: string, newCommit: string) {
  let current: string | undefined = newCommit;
  while (current && current !== oldCommit) current = gitCommit(current).parents[0]?.sha;
  return current === oldCommit;
}

function publishedCatalog() {
  const updateTip = ref(`heads/${updateBranch}`);
  const previous = updateTip ? manifestSchema.parse(read(manifestFile, updateTip)) : undefined;
  return { updateTip, previous };
}

function release(operation: string, commit: string, approval?: string) {
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Supply the full default-branch commit SHA.");
  const reviewer = requireMaintainer();
  if (!precedes(commit, defaultBranch().tip)) throw new Error("Select a commit on the default branch.");
  const { updateTip, previous } = publishedCatalog();
  if (previous && !precedes(previous.commit, commit)) throw new Error("The release would move the catalog backwards.");
  const candidate = prepareRelease({
    repository, commit, ...sourceAt(commit),
    previous: previous ? { version: previous.version, source: sourceAt(previous.commit).source,
      policy: { retirements: previous.retirements, takedowns: previous.takedowns } } : undefined,
  });
  const expected = digest(json({ reviewer, manifest: candidate.manifest }));
  if (operation === "preview-release") {
    console.log(json({ ...candidate.preview, approval: expected }));
    return;
  }
  if (approval !== expected) throw new Error("Release preview changed. Preview again.");

  const tag = candidate.manifest.tag;
  const existingTag = ref(`tags/${tag}`);
  if (existingTag && existingTag !== commit) throw new Error("Catalog tag already points to another commit.");
  if (!existingTag) createRef(`tags/${tag}`, commit);
  const directory = mkdtempSync(join(tmpdir(), "catalog-release-"));
  try {
    const asset = join(directory, "catalog-bundle.json");
    writeFileSync(asset, candidate.bundle);
    const existingRelease = gh(["api", `${repo}/releases/tags/${tag}`], undefined, true);
    if (existingRelease) {
      const { draft } = JSON.parse(existingRelease.toString()) as { draft: boolean };
      if (draft) throw new Error("Finish or remove the incomplete draft release before retrying.");
    } else {
      gh(["release", "create", tag, asset, "--repo", repository, "--verify-tag", "--latest=false",
        "--title", `Catalog ${candidate.manifest.version}`, "--notes", `Catalog snapshot from ${commit}.`]);
    }
    const published = gh(["release", "download", tag, "--repo", repository, "--pattern", "catalog-bundle.json", "--output", "-"]);
    if (digest(published!) !== candidate.manifest.bundleSha256) throw new Error("Published asset differs from the preview.");
    const tree = treeWithFile(manifestFile, json(candidate.manifest), updateTip || undefined);
    const next = createCommit(tree, `Publish ${tag}`, updateTip || undefined);
    if (updateTip) api(`${repo}/git/refs/heads/${updateBranch}`, { sha: next, force: false }, "PATCH");
    else createRef(`heads/${updateBranch}`, next);
    console.log(`https://raw.githubusercontent.com/${repository}/${updateBranch}/${manifestFile}`);
  } finally {
    rmSync(directory, { recursive: true });
  }
}

const [operation, target, approval] = process.argv.slice(2);
try {
  switch (operation) {
    case "preview-issue":
    case "accept":
    case "validate-event":
      inspectIssue(operation, target, approval);
      break;
    case "preview-release":
    case "publish":
      release(operation, target, approval);
      break;
    default:
      throw new Error("Use preview-issue, accept, preview-release or publish.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
