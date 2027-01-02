# Pull request quality policy

Keep each PR independently reviewable against main. State the user intent,
scope, exclusions and observable evidence. Use synthetic examples throughout,
including in screenshots and review prompts.

## Before publishing

1. Start with a clean, committed branch. Fetch the intended base and rebase onto
`origin/main`. For initial offline work, use local `main` and repeat against the
remote before publication. Inspect the complete diff and confirm the branch
contains only the intended change.
2. Have a reviewer independent of the author assess the diff against the
request. Ask them to look for missing cases, privacy leaks, contradictions and
unsupported claims. Resolve findings and repeat affected checks after edits.
Escalate changes to product intent to the owner.
3. Run applicable repository checks on the base and branch. Record commands,
results and pre-existing failures separately. An empty base has no test suite.
For docs, walk through each intended outcome with a synthetic case, including a
failure path. Cite the sections that establish the expected result. For
executable changes, demonstrate the behavior end to end and run relevant tests
and builds.
4. Check terminology, decisions, proposals, links and entry points across
affected documents. Preview Markdown and check heading hierarchy, lists and
tables. Run the checks below from the repository root.
5. Hold publication until the checks and independent review pass. Record skipped
checks and blockers explicitly. Review the final commit range again if the base
or head changes.

```sh
git diff --check origin/main...HEAD
git diff --name-status origin/main...HEAD
empty_tree=$(git hash-object -t tree /dev/null)
git diff --check "$empty_tree" HEAD -- '*.md' .github/workflows/docs.yml
npx --yes --ignore-scripts markdownlint-cli2@0.24.2 '**/*.md'
```

[Application](.github/workflows/app.yml) and
[Documentation](.github/workflows/docs.yml) run on pull requests and pushes
to `main`. Each workflow cancels superseded runs for the same PR. Each push
to `main` runs independently. Batch local changes before publishing.

Documentation lints tracked files with the lowercase
`*.md` extension. It checks those files and the workflow itself for whitespace
errors against an empty tree, even in a shallow checkout. The job has
read-only access and pins actions to commit hashes. Keep the local lint
version aligned with the version bundled in the action.

## Using No Mistakes safely

Every contributor and agent must publish every change (including code, docs,
tests, configuration and assets) through the full [No Mistakes
pipeline](https://github.com/kunchenguid/no-mistakes). Run the gate on the
feature branch for every new PR and update, including fix commits. Let the
gate open or update the PR, then verify hosted checks on the new head. The
only exception concerns who opens the catalog review PR below. Never
bypass the gate, skip steps, use `no_ci` or push directly to the default or
a protected branch. If the gate is unavailable, hold changes locally and
report the blocker.

[Issue #122](https://github.com/x7n/offerbound/issues/122) authorizes the
[catalog acceptance command][accept]
to open a linked review PR from the approved issue revision. Run the full
No Mistakes gate against that existing PR before any update or merge.
Hosted checks must pass on the latest head before merge.

[accept]: docs/public-catalog.md#propose-and-review-contributions

GitHub does not enforce this requirement here. Confirm a trusted
installation, Git worktree support, a verified origin and default branch,
authenticated GitHub access with push, PR and checks permissions, and an
approved runnable agent. Review agent data access, cost, telemetry and automatic
repair settings first. Keep private material out of agent inputs.

Use a dedicated, private `NM_HOME` outside the checkout for every command.
Before initialization, set these [intent controls][privacy] in its
`config.yaml` and select only an authorized agent. This example uses Codex.

```yaml
agent: codex
intent:
  enabled: false
  publish_intent: false
```

Both upstream settings default to true in v1.106.1. The first switch disables
discovery of intent from local agent transcripts. The second omits the
generated Intent section from the PR. Explicit intent bypasses discovery but
still reaches validation agents. Omission cannot redact the diff, commit
messages or other PR content. Keep all inputs synthetic and inspect the PR.

With setup authorized, set `NO_MISTAKES_TELEMETRY=0` before daemon startup.
Run `no-mistakes init --skip-user-skill` once. This avoids installing user
skills but may register a background service. Inspect `"$NM_HOME/config.yaml"`
directly to confirm `intent.enabled` and `intent.publish_intent` are both false.
Run `git remote -v` to check the gate remote and destination. Use
`no-mistakes doctor` to check the data directory and runner health.
Refresh the isolated daemon after config changes.

Only after publication is authorized, replace the example intent with the
complete synthetic scope and run from the committed feature branch.

```sh
no-mistakes axi run --base-branch main --no-publish-intent \
  --intent 'Document the candidate journey for a fictional job opening.'
```

Inspect findings with `no-mistakes axi status`. The gate can forward commits
and open a PR automatically. Never use it as a dry run. Local manual checks
alone do not establish that the automated gate ran.

[privacy]: https://kunchenguid.github.io/no-mistakes/reference/global-config/#intent

## After publication

The author owns the PR until merge readiness. Check the published diff,
conflicts and unresolved reviews. Confirm that both PR checks, `app` and
`Markdown and whitespace`, passed on the latest PR head SHA. Feature branch
pushes have no separate checks. A missing check or a canceled run does
not verify the head. For transient failures, rerun only the failed jobs.
Investigate failures, review repairs and repeat relevant validation against the
new head. Confirm the final head is mergeable with all required checks and
reviews satisfied. Leave merging to the owner.
