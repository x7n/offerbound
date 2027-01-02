import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalog } from "../catalog/contract.ts";
import { contribution, dispositions, digest, json, manifestSchema, prepareRelease } from "../catalog/publication.ts";

const repository = process.env.GITHUB_REPOSITORY ?? "x7n/offerbound";
if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("Invalid repository.");
const repo = `repos/${repository}`;
const updateBranch = "catalog-updates";
const manifestFile = "manifest.json";

function gh(args: string[], input?: unknown, missing = false) {
  const result = spawnSync("gh", args, {
    input: input === undefined ? undefined : JSON.stringify(input),
    encoding: "utf8", maxBuffer: 20 * 1024 * 1024,
  });
  if (missing && /\(HTTP 404\)/.test(result.stderr ?? "")) return undefined;
  if (result.status !== 0) throw new Error(result.stderr?.trim() || result.error?.message || "GitHub CLI failed.");
  return result.stdout as string;
}

function api<T>(path: string, input?: unknown, method = "POST"): T {
  const output = gh(["api", path, ...(input === undefined ? [] : ["--method", method, "--input", "-"])], input);
  return JSON.parse(output!) as T;
}

type Ref = { object: { sha: string } };
function ref(name: string) {
  const output = gh(["api", `${repo}/git/ref/${name}`], undefined, true);
  return output && (JSON.parse(output) as Ref).object.sha;
}

function read(path: string, at: string): unknown {
  return JSON.parse(gh(["api", `${repo}/contents/${path}?ref=${at}`, "-H", "Accept: application/vnd.github.raw+json"])!);
}

function requireMaintainer() {
  const actor = api<{ login: string }>("user").login;
  const { role_name: role } = api<{ role_name: string }>(`${repo}/collaborators/${encodeURIComponent(actor)}/permission`);
  if (role !== "admin" && role !== "maintain") throw new Error("A repository maintainer or admin is required.");
}

function defaultBranch() {
  const name = api<{ default_branch: string }>(repo).default_branch;
  const tip = ref(`heads/${encodeURIComponent(name)}`);
  if (!tip) throw new Error("Default branch is unavailable.");
  return { name, tip };
}

function commitWithFile(path: string, content: string, message: string, parent?: string) {
  const baseTree = parent && api<{ tree: { sha: string } }>(`${repo}/git/commits/${parent}`).tree.sha;
  const tree = api<{ sha: string }>(`${repo}/git/trees`, {
    base_tree: baseTree,
    tree: [{ path, mode: "100644", type: "blob", content }],
  });
  return api<{ sha: string }>(`${repo}/git/commits`, {
    message, tree: tree.sha, parents: parent ? [parent] : [],
  }).sha;
}

function createRef(name: string, sha: string) {
  api(`${repo}/git/refs`, { ref: `refs/${name}`, sha });
}

function inspectIssue(operation: string, number: string, approval?: string) {
  if (!/^[1-9]\d*$/.test(number)) throw new Error("Supply a GitHub issue number.");
  if (operation === "accept") requireMaintainer();
  const issue = api<{ title: string; body: string | null; state: string; pull_request?: unknown }>(`${repo}/issues/${number}`);
  if (issue.pull_request || issue.state !== "open") {
    if (operation === "validate-event") return;
    throw new Error("An open contribution issue is required.");
  }
  const branch = defaultBranch();
  const base = catalog.parse(read("catalog/bundle.json", branch.tip));
  const revision = { title: issue.title, body: issue.body };
  const editNotice = process.env.ISSUE_ACTION === "edited"
    ? "\n\nThe issue was edited. Any earlier approval applies only to its original revision and PR payload."
    : "";
  let proposed;
  try {
    proposed = contribution(revision, base, `${repository}#${number}`);
  } catch (error) {
    if (operation !== "validate-event") throw error;
    comment(number, digest(json(revision)),
      "Catalog validation failed. Check JSON, sources, and exact dependency revisions against the catalog contract." + editNotice);
    return;
  }
  if (operation === "preview-issue") {
    console.log(json({ issue: Number(number), revision: proposed.issueRevision, approval: proposed.approval,
      records: proposed.added, formats: proposed.preview, warnings: proposed.warnings }));
    return;
  }

  if (operation === "validate-event") {
    comment(number, proposed.issueRevision, [
      "Catalog contract validation passed.",
      ...proposed.warnings,
      `Revision: \`${proposed.issueRevision}\``,
      "An issue edit never updates a previously accepted PR. Preview the current revision before acceptance.",
    ].join("\n\n") + editNotice);
    return;
  }

  if (approval !== proposed.approval) throw new Error("The issue or catalog base changed. Preview again.");
  const head = `catalog/issue-${number}-${approval}`;
  const changes = json(proposed.bundle);
  const existing = ref(`heads/${head}`);
  if (existing) {
    if (json(catalog.parse(read("catalog/bundle.json", existing))) !== changes) {
      throw new Error("The accepted branch differs from the reviewed payload.");
    }
  } else {
    const commit = commitWithFile("catalog/bundle.json", changes, `Accept catalog issue #${number}`, branch.tip);
    createRef(`heads/${head}`, commit);
  }
  const open = api<{ html_url: string }[]>(
    `${repo}/pulls?state=open&head=${encodeURIComponent(`${repository.split("/")[0]}:${head}`)}`,
  );
  const pull = open[0] ?? api<{ html_url: string }>(`${repo}/pulls`, {
    head, base: branch.name, title: `Accept catalog contribution #${number}`,
    body: `Closes #${number}\n\nAccepted issue revision: \`${proposed.issueRevision}\`\n\nApproval: \`${approval}\``,
  });
  console.log(pull.html_url);
}

function comment(number: string, revision: string, body: string) {
  api(`${repo}/issues/${number}/comments`, { body: `${body}\n\n<!-- catalog-validation:${revision} -->` });
}

function sourceAt(commit: string) {
  return {
    source: catalog.parse(read("catalog/bundle.json", commit)),
    policy: dispositions.parse(read("catalog/dispositions.json", commit)),
  };
}

function precedes(oldCommit: string, newCommit: string) {
  if (oldCommit === newCommit) return true;
  return api<{ merge_base_commit: { sha: string } }>(
    `${repo}/compare/${oldCommit}...${newCommit}?per_page=1`,
  ).merge_base_commit.sha === oldCommit;
}

function release(operation: string, commit: string, approval?: string) {
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Supply the full default-branch commit SHA.");
  if (operation === "publish") requireMaintainer();
  if (!precedes(commit, defaultBranch().tip)) throw new Error("Select a commit on the default branch.");
  const updateTip = ref(`heads/${updateBranch}`);
  const previous = updateTip && manifestSchema.parse(read(manifestFile, updateTip));
  if (previous && !precedes(previous.commit, commit)) throw new Error("The release would move the catalog backwards.");
  const candidate = prepareRelease({
    repository, commit, ...sourceAt(commit),
    previous: previous ? { version: previous.version, ...sourceAt(previous.commit) } : undefined,
  });
  if (operation === "preview-release") {
    console.log(json(candidate.preview));
    return;
  }
  if (approval !== candidate.preview.approval) throw new Error("Release preview changed. Preview again.");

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
      const { draft } = JSON.parse(existingRelease) as { draft: boolean };
      if (draft) throw new Error("Finish or remove the incomplete draft release before retrying.");
    } else {
      gh(["release", "create", tag, asset, "--repo", repository, "--verify-tag", "--latest=false",
        "--title", `Catalog ${candidate.manifest.version}`, "--notes", `Catalog snapshot from ${commit}.`]);
    }
    const published = gh(["release", "download", tag, "--repo", repository, "--pattern", "catalog-bundle.json", "--output", "-"]);
    if (digest(published!) !== candidate.manifest.bundleSha256) throw new Error("Published asset differs from the preview.");
    const next = commitWithFile(manifestFile, json(candidate.manifest), `Publish ${tag}`, updateTip || undefined);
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
