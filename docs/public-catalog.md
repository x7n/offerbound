# Public practice catalog

[Issue #121](https://github.com/x7n/offerbound/issues/121) establishes the
versioned JSON catalog in the Offerbound repository. It supersedes the
earlier separate-repository YAML proposal in the product foundation.
The app bundles [version 1](../catalog/bundle.json), validated by the
[TypeScript contract](../catalog/contract.ts).

## Record and dependency versions

- Use stable lowercase IDs and positive integer revisions. References name
  both the ID and version. Revisions can skip numbers. A question has a
  stable UUID for practice routing.
- Bundle entities include companies, shared role families, question types,
  formats, questions, rubrics, and role-specific interview processes.
- Each record identifies the source category, a public HTTP or HTTPS reference,
  and attribution. Reference URLs use a public domain name outside the
  [IANA special-use registry](https://www.iana.org/assignments/special-use-domain-names)
  and infrastructure domains. An example answer is optional.
- A company can have aliases. Its optional logo key must name an approved
  bundled mark. The current bundle uses initials, consistent with the
  [company marks policy](company-logos.md).
- Keep published versions immutable. Bump a record's version for changes
  and cite the exact compatible dependencies in its replacement.
  The app chooses the latest bundled question revision for a fresh attempt.

## Practice

Open Question Bank and choose **Forecast demand for a ferry network** under
Public catalog. The fictional Tidepool Transit company, interview process,
question, format and criteria were written for issue #121. Their source fields
link to the issue. Repository-wide catalog content clearance is tracked in
[issue #130](https://github.com/x7n/offerbound/issues/130).

Formats render steps and sections in JSON order. Inputs have stable IDs and
support short text, long text, one or multiple choices, and Excalidraw.
An optional section can be skipped. Once started, its required inputs apply.
Evaluation and submission require all applicable inputs. An unsupported diagram
edit blocks both until the edit is corrected or the saved diagram is restored.
The evaluation request includes labeled responses, choice labels and compact
allowlisted geometry, text, and relationships. The practice view shows when the
mapped
response exceeds the evaluation limit. Editable scenes and editor metadata
stay local.

One rubric applies. Resolve matching scopes in company, question, role-family
and shared-level order, then take the latest matching rubric version.
Company matching comes from the attempt context. A company role process can
map local level labels to a shared family level. The renderer labels an
unscoped rubric **General criteria**.

Existing session storage keeps the prompt, format, selected rubric and
catalog revision together with the response IDs and editable scene. This
snapshot travels with the draft, submission, evaluations and local backup.
Restarting a submission uses its saved version. Existing private practice
and starter links continue to use their own formats.

## Propose and review contributions

Sign in to GitHub and choose one of the five [catalog issue forms][forms].
Use the record shape in [the bundle](../catalog/bundle.json). Enter a JSON
object with one or more nonempty arrays under the form's collection keys.
The company, role process, question, and rubric forms take `companies`,
`processes`, `questions`, and `rubrics` respectively. The type and format
form takes `types`, `formats`, or both. Include exact dependency revisions.
Review the public issue preview before submitting. Contributors can follow
validation and discussion on the issue.

At the default branch tip, the workflow combines the bundled seed with
[staged records](../catalog/staging.json). It validates JSON, sources, and exact
dependencies after applying takedowns. Intake and publication both reject
policies that omit any previously published takedown. Validation flags
potential duplicates by comparing question titles, prompts, and type names
against the latest remaining revisions. It flags a format if any surviving
revision under another ID matches its exact type revision and ordered steps,
including sections, fields, and choices. Check source rights and
near-duplicates during review.
For a type with its first question, merge a general rubric for that type
before proposing the question.

From a trusted checkout with Node 24, installed dependencies, and an
authenticated GitHub CLI, a maintainer can review the exact records, validation
warnings, and the ordered format steps, sections, inputs, and choices:

```sh
node scripts/catalog.ts preview-issue ISSUE_NUMBER
node scripts/catalog.ts accept ISSUE_NUMBER APPROVAL
```

Copy the approval value from the preview. The command checks the authenticated
account's repository role and binds approval to this issue, its title and
body, default branch tip, and prepared staging file. An intervening edit or
branch advance requires another preview. Acceptance opens a linked PR that
changes only staging. Merging leaves the app's bundled seed and the published
catalog unchanged. Retries check the entire tree, its sole parent, and the
PR base, head, and exact description. Keep the generated issue link,
revision, and approval intact. The workflow flags edits even on closed
issues when the current or previous body begins with a catalog form
heading. Edits leave the accepted branch intact. If a new revision supersedes
the PR, close it before accepting the replacement. Follow the
[catalog PR gate policy](../CONTRIBUTING.md#using-no-mistakes-safely)
before updating or merging the generated PR.

## Preview and publish a batch

Choose a full SHA on the default branch's first-parent history at or after
the last published catalog commit. Select the merge commit for a merged PR.
Publication combines the seed and staged records at that SHA. Preview lists
new revisions that survive takedowns, all current dispositions, and restored
entries with at least one surviving revision. Only a repository
maintainer or admin can preview or publish. Use the same GitHub account
for both commands. Approval binds the manifest to the reviewer’s GitHub
user ID.

```sh
node scripts/catalog.ts preview-release DEFAULT_BRANCH_COMMIT
node scripts/catalog.ts publish DEFAULT_BRANCH_COMMIT APPROVAL
```

The first release increments the bundled seed version so that saved practice
snapshots keep a distinct version. Each later release increments the higher
of the seed and last published versions.

Publication creates a `catalog-vN` tag and a GitHub release with the
complete `catalog-bundle.json` for that version. It leaves the GitHub Latest
app release selection alone. Once the uploaded asset matches the preview
checksum, publication advances the [catalog update manifest][manifest] on
the `catalog-updates` branch. That stable URL becomes available after the
first publication. Clients can check it independently of app releases. It
contains the source commit, version, bundle URL, SHA-256, retirements, and
takedowns. Merging catalog records leaves the published version in place.
If a release exists but publication stopped before advancing the manifest,
rerun the same approved publish command. Resolve any incomplete draft before
retrying.

## Correct an individual entry

Make corrections in the default branch, then preview and publish a new batch.
To restore earlier content, copy it into the affected record's next revision
and review its dependencies. Published revisions remain immutable.

In [dispositions.json](../catalog/dispositions.json), a retirement names a
collection and stable ID. It tells clients to stop offering new practice
while leaving existing history available. Remove that individual retirement
to restore it in a corrective release. A takedown names a collection, ID, and
exact revision. The full release bundle omits it, and every subsequent
manifest retains the takedown for background checks. Keep the original
records in the source. Take down every revision that would have a broken
dependency in the same batch. Adding a corrected revision alone leaves
the older reference in place. Review all affected revisions when the same
material appears more than once.

Client refresh and takedown reconciliation are tracked by [#124][refresh].
Contributor entry points and notifications are tracked by [#123][intake]
and [#125][notifications].

[forms]: https://github.com/x7n/offerbound/issues/new/choose
[manifest]: https://raw.githubusercontent.com/x7n/offerbound/catalog-updates/manifest.json
[refresh]: https://github.com/x7n/offerbound/issues/124
[intake]: https://github.com/x7n/offerbound/issues/123
[notifications]: https://github.com/x7n/offerbound/issues/125
