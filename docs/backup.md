# Local backup and restore

In [Settings](../README.md#settings) under **Backup & Restore**, review the
coverage and exclusions before choosing **Download backup**. Save the
unencrypted JSON privately. It may contain contact details, private answers,
source excerpts and anything pasted into free text, including sensitive links.
Offerbound does not scan your writing for secrets. No agent, server, upload,
watch enrollment or authorization is required to read a file or restore its contents.

Choose **Inspect backup** and select the file. The preview reports counts by
record type, including IDs absent here, identical records and conflicting
content under the same ID. Only exported fields count. Ordered lists retain
their order. Comparisons describe this browser at inspection time. Reinspect
after editing or switching tabs. A matching ID does not verify ownership or
authenticity. Inspect only files you trust.

A conflict blocks the entire restore. If the preview is correct, confirm the
changes and choose **Restore backup**. Identical records are skipped. The
restore keeps local agent settings and history. Authorize connections
separately on a new device. Start each restored watch explicitly in Openings.
Its board and frequency are prefilled. Restoring does not send role titles
to the watch service or change active subscriptions.

## Version 1 contract

Downloads and inspections support UTF-8 JSON up to 16 MiB and 10,000 array
entries in total, including nested lists. An empty snapshot looks like this.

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
inspection. If the error identifies the file, choose an intact version 1
export. Do not edit its version number.

Both actions also check the records in this browser. If the error names
local records, review those records before retrying. For example, deleting
a resume used by a linked practice story or tailored copy can block both
download and comparison, even with a valid file. Keep the original resume
and its saved versions while those links exist.

- Companies and roles retain IDs, goals, stages and expected interviews.
  Goals require a date or weekly budget.
  Board, cadence and pause preferences belong to the company. Follow flags
  belong to roles. Openings keep ID, role, title, location and date.
  Applications include scheduling history, the applied date, follow-up date
  and completion status, and the submitted resume link when recorded. The
  submitted version ID must match the immutable version at the recorded
  one-based position in that resume's history. Opening and interview links
  must stay within the same role.
- Private questions, practice sessions with question snapshots and interview
  practice entries retain their IDs. Each question version must be consistent
  across sessions. Behavioral sessions can include pasted or linked stories.
  For System Design, the backup includes only saved answer text and private
  question focus areas. Topics, checks, priorities and guidance for Junior,
  Senior and Staff must match in order across snapshots of the same question
  version. Older questions and sessions may omit focus. The backup omits
  diagrams, structured design fields, and feedback reports. Coding questions can
  have independent practice logs but no sessions. Role selections must be
  unique. Only Behavioral questions can select criteria, each once from
  the evaluation rubric. Round sessions must match the expected role and
  format (Other accepts either session type). A finished round session
  requires a matching practice entry with the same ID. Independent logs
  remain separate.
  Only one unfinished session may exist per question ID, format, role and
  round. Each round allows one paused log, for New practice only.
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
  unapproved story wording and proposals. A linked practice story must
  match both the story ID and text in that exact version.
  Tailored copies require the source version and saved opening. No
  latest-version substitution occurs.
  Download and inspection check generated version labels for submissions,
  tailored copies and linked stories against the referenced version.
  Full story labels must also match the employer, role and optional story
  title saved in that version. Older unnumbered labels remain valid.
  Only an existing version 2 resume database is read. A missing database is
  empty. An older database requires opening Experience separately first.
  Older drafts keep their original resume IDs. For drafts without a template,
  the backup places a single email address in the email field and other
  contact text in a custom Contact details field. This conversion leaves
  the stored draft unchanged. Records without stable IDs cannot be exported.

## Version 2 and compatibility

The default download keeps the version 1 contract. Checking **Include General
defaults** produces version 2 with the same records and one required
`defaults` object. For example, a device using dark mode, UTC and weekly
checks exports the following settings.

```json
{
  "appearance": "dark",
  "timeZone": "UTC",
  "cadence": "Weekly"
}
```

Appearance accepts system, light or dark. The time zone must be empty
(device), UTC or a supported zone. Frequency accepts Daily, Weekly or
Every 6 hours. Applying defaults requires a second opt-in during preview.
The version 1 reader migrates records in memory with no defaults, keeping the
receiving device's preferences. The source file stays unchanged. Unknown
versions and extensions fail before any write.

## Commit and recovery

[Restore](../backup/restore.ts) checks the combined references and previews
additions before confirmation. The browser plan and resume snapshot are
checked again under the resume library's Web Lock. A changed preview must
be inspected again. An existing application, answer or resume never gets
replaced. Restored originals are blank placeholders. Source labels for
openings and practice are marked as restored.

The [library](../resume/store.ts) upgrades to IndexedDB version 3 on use.
One transaction adds new drafts, originals, immutable versions and a journal
of their keys. A single localStorage plan write commits the matching restore
ID, new plan records and any selected defaults together. A failed write
rolls back just the journaled additions. After interruption, the next library
open checks that ID before showing any records. It keeps committed additions
or removes uncommitted ones. Inspection stays read-only and stops if recovery
is pending. Open Experience to finish recovery, then inspect again.

## Coverage limits

Shared Profile and Work Experience records stored separately from resumes
are excluded. Only content saved in a resume draft or version is included
from those records. The snapshot also omits original documents, full source text,
copy history, review and assessment evidence, scans, evaluation and rewrite
history, runbook signals, practice reuse links, logos, opening sources and
descriptions, practice source labels, pending links, watch dismissals and
runtime reports. No public catalog content, agent profiles, connection
receipts, credentials, tenant tokens, paths, local service
files or authorization state are read into the format.

This branch covers the records in the original
[export](https://github.com/x7n/offerbound/pull/44). Integration for
[#30](https://github.com/x7n/offerbound/issues/30) still needs the separate
shared Profile and Work Experience database, archive flags and submitted
application version references from
[the resume library](https://github.com/x7n/offerbound/pull/43), and
[system design](https://github.com/x7n/offerbound/pull/39) diagrams and
evaluation history. Unsupported fields in files are rejected. A local plan
that would lose fields on save blocks restore. The service's watch database,
matches and dismissals stay on the device.

## Synthetic walkthrough

[Browser fixtures](../tests/backup.spec.ts) restore two versions, reopen both
in Experience and verify a linked story still points to the first version.
Reimporting the file yields no additions. A different company name under
the same ID blocks restore. A broken story link or future schema fails
inspection. Other cases exercise a quota failure, interrupted recovery
before and after commit, an aborted version write, a stale preview and the
separate version 2 defaults choice.
