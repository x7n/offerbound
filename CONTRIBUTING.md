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
tables. Run the checks below from the repository root for this foundation
change, substituting the fetched base when available.
5. Hold publication until the checks and independent review pass. Record skipped
checks and blockers explicitly. Review the final commit range again if the base
or head changes.

```sh
git diff --check main...HEAD
git diff --name-status main...HEAD
npx --yes --ignore-scripts markdownlint-cli2@0.18.1 \
  README.md CONTRIBUTING.md docs/product-foundation.md
```

## Using No Mistakes later

The [official workflow](https://github.com/kunchenguid/no-mistakes) can automate
the gate. This repository does not enforce it on GitHub. Confirm a trusted
installation, Git worktree support, a verified origin and default branch,
authenticated GitHub access with push, PR and checks permissions, and an
approved runnable agent. Review agent data access, cost, telemetry and automatic
repair settings first. Keep private material out of agent inputs.

With setup authorized, run `no-mistakes init --skip-user-skill` once.
Inspect the gate remote and destination. This flag avoids installing user skills.
Only after
publication is authorized, run `git push no-mistakes <branch>` from the feature
branch and inspect findings with `no-mistakes`. This can forward commits and
open a PR automatically. Never use it as a dry run. Local manual checks alone do
not establish that the automated gate ran.

## After publication

The author owns the PR until merge readiness. Check the published diff, CI,
conflicts and unresolved reviews. Report absent CI separately from passing CI.
Investigate failures, review repairs and repeat relevant validation against the
new head. Confirm the final head is mergeable with all required checks and
reviews satisfied. Leave merging to the owner.
