# Local backup and restore

In [Settings](../README.md#settings), expand **What’s in a backup?** to
review coverage and exclusions before choosing **Download backup**. Save the
unencrypted JSON privately. It may contain contact details, private answers,
source excerpts and anything pasted into free text, including sensitive links.
Offerbound does not scan your writing for secrets. The browser reads and
restores the file locally without sending it to a server. No agent,
watch enrollment or authorization is needed.

Choose **Upload backup** and select the file. The preview reports counts by
record type, including IDs absent here, identical records and conflicting
content under the same ID. Only exported fields count. Comparison ignores
object key order but preserves list order. The preview reflects this browser
at inspection time. Reinspect after editing or switching tabs.
A matching ID does not verify ownership or
authenticity. Inspect only files you trust.

A conflict blocks the entire restore. If the preview is correct, confirm the
changes and choose **Restore backup**. Identical records are skipped. The
restore keeps local agent settings and history. Authorize connections
separately on a new device. Start each restored watch explicitly in Openings.
Its board and frequency are prefilled. Restoring does not send role titles
to the watch service. Preview blocks additions that would change an active
subscription.

## Version 1 contract

Downloads and inspections support UTF-8 JSON up to 16 MiB and 10,000 array
entries in total. Nested lists count too, including points and coordinates
inside each diagram in an answer or report. An empty version 1 file looks like this.

```json
{
  "format": "offerbound.local-backup",
  "schemaVersion": 1,
  "companies": [],
  "standaloneRoles": [],
  "attempts": [],
  "drafts": [],
  "versions": []
}
```

The [record schema](../backup/format.ts) and [resume adapter](../backup/resumes.ts)
define the allowed fields. All five arrays are required. Unknown fields,
unsupported versions, duplicate record identities and broken references fail
inspection. If the error identifies the file, choose an intact export.
Do not edit its version number.

Both actions also check the records in this browser. If the error names
local records, review those records before retrying. For example, deleting
a resume used by a linked practice story or tailored copy can block both
download and comparison, even with a valid file. Keep the original resume
and its saved versions while those links exist.

- Companies and roles retain IDs, goals, stages and expected interviews.
  Only version 2 supports optional interview prep notes.
  Preview checks the combined workspace for duplicate company names and
  standalone role titles, ignoring case and extra whitespace. Roles within
  one company must differ in title, level or location.
  Goals require a date or weekly budget.
  Board, cadence and pause preferences belong to the company. Follow flags
  belong to roles. Openings keep ID, role, title, location and date.
  Applications include scheduling history, the applied date, follow-up date
  and completion status, and the submitted resume link when recorded.
  Each [scheduled interview](../interviews.ts) can include an onsite group
  and private recruiter notes. Current and previous slots can each have
  their own time zone. Restore
  keeps saved zones even when the receiving device cannot resolve them.
  Restore preserves private debriefs exactly, including line breaks. Older
  schedules can omit the note. Unknown schedule fields fail inspection.
  A different note for the same application ID counts as a conflict.
  The submitted version ID must match the immutable version at the recorded
  one-based position in that resume's history. Opening and interview links
  must stay within the same role.
- Version 2 also accepts optional top-level `questions` and `sessions` for
  private records created without a company and independent practice. These
  share the ID and version checks of company records. Independent sessions
  have no company, role or interview round. Existing company records stay
  nested. Starter catalog responses remain in `attempts`.
- Private questions, practice sessions with question snapshots and interview
  practice entries retain their IDs. Each question version must be consistent
  across sessions. Recruiter Screen questions require version 2, as do
  optional sources and shared tags on questions and snapshots. Sources and
  ordered tag IDs and labels must agree for the same question version.
  Within a question, tag IDs and case-insensitive labels must be unique.
  Across questions and snapshots in the combined workspace, each tag ID
  must keep one label ignoring case. Different IDs can share a label.
  Behavioral sessions can include pasted or linked stories.
  For System Design, version 1 includes only saved answer text and private
  question focus areas. Topics, checks, priorities and guidance for Junior,
  Senior and Staff must match in order across snapshots of the same question
  version. Older questions and sessions may omit focus. Version 1 omits
  diagrams, structured design fields, and feedback reports. Only Behavioral
  and System design questions support answer sessions. Coding questions
  can still have independent practice logs. Role selections must be unique.
  Only Behavioral questions can select criteria, each once from
  the evaluation rubric. Round sessions must match the expected role and
  format (Other accepts either session type). A finished round session
  requires a matching practice entry with the same ID. Independent logs
  remain separate.
  Each company and the independent Question Bank have separate drafts.
  Within each, only one unfinished session may exist per question ID,
  format, role, round and effective target level. Restore resolves legacy
  draft levels in their original workspace before combining roles. An
  explicitly unassigned draft remains separate from level-specific drafts.
  Each round allows one paused log, for New practice only.
  Completed and paused independent logs must reference existing roles,
  rounds and any linked questions. Only explicit question version 1 proves
  the original role scope, format and prompt. Older questions without a
  version could be edited in place, so their logs retain the original prompt
  just like logs for later versions. Starter answers cannot share IDs
  with interview practice. They carry only a catalog ID and version alongside
  the candidate's own scope, answer, ID and timestamp.
  Export requires the saved prompt to match the known catalog entry.
- Resume drafts and immutable versions include profile and work experience
  content, structured schools, target company and target role. Drafts also
  include archive status, revision and ordered saved version IDs. Older
  records may omit optional fields. Revision covers at least the saved version
  count. Working drafts may be blank. Saved versions require profile or
  experience content. Tailored drafts require a saved version. Immutable
  versions use the pair of resume and version IDs. Backups include
  unapproved story wording and proposals.
  A linked practice story must match both the story ID and text in that exact
  version.
  Tailored copies require the source version and saved opening. No
  latest-version substitution occurs.
  Download and inspection check generated version labels for submissions,
  tailored copies and linked stories against the referenced version.
  Full story labels must also match the employer, role and optional story
  title saved in that version. Older unnumbered labels remain valid.
  Inspection reads existing version 2 and 3 resume databases. A missing
  database is empty. An older database requires opening Resume separately first.
  Older drafts keep their original resume IDs. For drafts without a template,
  the backup places a single email address in the email field and other
  contact text in a custom Contact details field. This conversion leaves
  the stored draft unchanged. Records without stable IDs cannot be exported.

## Version 2 and compatibility

Downloads use version 2. It extends the five required version 1 arrays.

- For each draft and saved version, the backup keeps a confirmed metric
  as separate evidence only if it appears in the story's wording and the
  story facts alone cannot support it. Restored metrics support number
  checks only. Version 1 files cannot include this evidence.
  Saved wording can contain entire answers even though separate rewrite
  answers stay out of the snapshot.
- The optional `imported` flag on a draft keeps restored imports separate
  from shared records, even when no roles were extracted. Earlier files
  without the flag can still identify imports by retained source blocks
  or cited lines. Without either, older drafts open as blank drafts.
- The optional `template.layout` list on a draft or saved version keeps the
  [section order and headings](resume-structure.md) of an import. Earlier files
  without it use the standard order.
- The optional `shared` object holds one revision of the shared Profile
  and Work Experience library. A different revision or content under that
  single identity blocks restore. Shared records retain profile fields, roles
  and story wording. The editor's empty template and story defaults are valid.
  Resume summaries, skills, education, source citations, proposals and approvals
  cannot be added through shared records.
- Company records retain [target details](../targetList.ts) when present,
  including priority, archive status, pursuit outcome and cooldown scope,
  date and source. Differences in these details count as company conflicts
  even when the list does not display the source.
- Version 2 stores customized criteria in the optional `answerRubrics`
  field, keyed by question type. Different customizations for the same
  type count as a conflict.
- Companies can include runbook signals (including company references),
  the runbook revision and links to reused practice.
  Private questions and their snapshots can carry level weights
  for the [applicable scoring names](../runbook.ts). Sessions can include
  guided answers, target levels, behavioral evaluations, story references,
  structured design answers, vector diagrams and feedback reports.
  New submissions record the target identity at submission. Older records
  may omit it. Drafts keep rewrite history. New submissions keep rewrite
  receipts and the final answer. History travels with the owning record.
  Behavioral evaluations interrupted between requests can retain successful
  findings when more checks remained. Inspection checks reconstructible
  requests against the editor's input limits, including remaining known
  signals. These limits do not restrict unevaluated drafts.
  A different history under the same session ID is a conflict.
- Starter assessments retain the candidate's submitted answer and feedback.
  Public prompt and rubric text come from the exact catalog version. Historical
  receipts record the provider, engine, usage, outcome, time and ID. They
  cannot authorize a connection or enable a model.
- [Diagram and evidence validation](../backup/history.ts) projects vector
  geometry, labels and bindings from each answer and report. It checks
  paths, arrowheads, elbow bindings, pen pressure and text layout in both
  copies. Report tasks and evidence must agree with the saved answer and
  historical target. Later company, role and round renames remain valid.
  Full design reports cover all four competencies and documented signals.
  Legacy reports retain their section-based checks. Interrupted reports keep
  a partial history ending in a failed or canceled request. Behavioral
  rewrites reference a finding and preserve both input passages. Evaluation
  order applies within each [evaluation scope](../answer.ts). Returning to
  a previous target can reactivate its earlier evaluation. A completed
  evaluation stays active through interrupted retries in the same scope.
  Only the active evaluation for that scope at the latest runbook revision
  can supply an applied rewrite. Applying it ends requests for that revision.
  Feedback must match the receipt outcome. Checks use the saved criteria,
  signals, focus and level anchors. Finished status and linked assistance
  must agree with the recorded history.
  Version 1 omitted assessment status and history,
  so its original log labels are preserved. Later runbook changes do not
  invalidate a previously completed assessment. A session marked evaluated
  needs a completed evaluation or full score for its final answer at the
  latest runbook revision in its history. Within each company and
  runbook revision, full design reports and behavioral evaluations must agree
  on the ordered signals they record. Interrupted runs can stop at any prefix.
  Answer and runbook revisions can repeat within a session but cannot go
  backward. Each diagram edit, changed field or level change between saved
  snapshots requires its own answer revision. Initial structured fields and
  diagram edits count toward the first revision. Inherited Design notes and
  a saved or role-derived level can predate those edits. Legacy designs
  without a role or saved practice level start from General.
  Replay ignores empty optional histories and
  compares starter assessments newest first. Only completed practice from
  another round and starter answers can be reused.
  Embedded files, custom data, links and editor state are excluded. Unsupported
  elements such as images block export instead of losing part of a drawing.

Checking **Include General defaults** adds an optional `defaults` object.
This example shows dark mode and weekly checks with a legacy UTC preference.

```json
{
  "appearance": "dark",
  "timeZone": "UTC",
  "cadence": "Weekly"
}
```

Appearance accepts system, light or dark. The legacy time zone field accepts
an empty string, UTC or a supported zone for compatibility. Restoring this
preference has no effect on interview times or zones.
Frequency accepts Daily, Weekly or
Every 6 hours. Applying defaults requires a second opt-in during preview.
The version 1 reader migrates records in memory with no defaults, keeping the
receiving device's preferences. Version 1 save times are normalized to
milliseconds. A timestamp requiring finer precision fails before restore.
The source file stays unchanged. Unknown
versions and extensions fail before any write.

## Commit and recovery

[Restore](../backup/restore.ts) checks the combined references and previews
additions before confirmation. The browser plan and resume snapshot are
checked again under the resume library's Web Lock. A changed preview must
be inspected again. An existing application, answer or resume never gets
replaced. The restored resume keeps role and proposal blocks and cited lines
from the draft and its versions. Table and assignment stories can cite a
line or consecutive lines instead of a role block. Export checks those lines
against the original. An edited excerpt that no longer matches keeps its
text but loses its line attribution. The optional `unverifiedExcerpt` flag
keeps that story ineligible for approval across restores and further edits,
even if its text matches the destination role block. Older backups without
the flag remain readable. Each approved citation must still
support the story facts. Clearing draft wording does not discard its source
block or grant approval. Blocks and excerpts share the overall backup size
limit. For an approved promotion that inherits its employer, the
draft or a saved version must show the promotion under that employer.
Missing or conflicting employer evidence blocks restore.
Manual approvals also need a contribution and wording with supported numbers.
Restored imports keep their approval history. The
[qualification review after restore](../README.md#review-a-story-and-revise-its-wording)
stays local and does not transfer in backups.
An unnamed draft matching its latest version keeps that version's display name.
Each restored draft gets a fresh browser-local ID alongside its portable ID
and revision. This prevents stale edits, retries and deletion confirmations
from affecting a restored resume. The local ID stays out of backup files.
The file cannot establish the authenticity of the original document.
Source labels for
openings and practice are marked as restored.

The [library](../resume/store.ts) upgrades to IndexedDB version 3 on use.
One transaction adds new drafts, originals, immutable versions and a journal
of their keys. Every restore journals both plan generations, including
changes limited to plan records or General defaults. A second transaction
adds shared Experience and its restore ID to the separate Experience
database when needed. Only absent keys can
be added. Plan and General saves queue a shared Web Lock before checking
for pending publication. This relies on request ordering for the same
lock name and JavaScript running each synchronous save to completion.
An earlier save finishes before its shared lock callback can release the
lock. Restore sets the pending marker before requesting exclusive access,
so later saves see the marker and stop. Once earlier requests drain, restore
compares the preview again while holding the exclusive lock. It stages the
plan and selected defaults under a fresh localStorage key and publishes
its generation ID in one write. Recovery removes the inactive plan
and clears the pending marker under the library lock.
Storage must temporarily accommodate both plans. Later edits to General
defaults use the separate preferences key and the selected defaults' ID.
They never rewrite the plan. A failed restore write
rolls back just the journaled additions. After interruption, the next library
open checks that ID before showing any records. It keeps committed additions
or removes uncommitted ones. Inspection stays read-only and stops if recovery
is pending. Open Resume to finish recovery, then inspect again.

## Coverage limits

The snapshot omits original documents, full source text, copy history,
resume scans, resume evaluation findings, fit reviews, draft evaluation rules,
Markdown runbooks from Settings, logos, opening sources and descriptions,
practice source labels, pending links, watch dismissals and service reports.
The service's watch database remains on the device. Agent profiles, connection
tests, credentials, tenant tokens, device paths and authorization are excluded.
The [agent usage log](agent-usage.md) also stays on the device.
User-written text may itself contain sensitive data.

A local plan that would lose fields on save blocks restore.

## Synthetic walkthrough

[Browser fixtures](../tests/backup.spec.ts) restore two versions, reopen both
in Resume and verify a linked story still points to the first version.
Reimporting the file yields no additions. A different company name under
the same ID blocks restore. A broken story link or future schema fails
inspection. Other cases exercise a quota failure, interrupted recovery
before and after commit, an aborted version write, a stale preview and the
separate version 2 defaults choice. The [design walkthrough](../tests/design.spec.ts)
draws a shape, checks and scores the answer with synthetic feedback, then
opens the restored diagram and scores in a fresh browser context.
