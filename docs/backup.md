# Local backup and inspection

In [Settings](../README.md#settings) under **Backup & Restore**, review the
coverage and exclusions before choosing **Download backup**. Save the
unencrypted JSON privately. It may contain contact details, private answers,
source excerpts and anything pasted into free text, including sensitive links.
Offerbound does not scan your writing for secrets. No agent, server, upload,
watch enrollment or authorization is involved in either action.

Choose **Inspect backup** and select the file. The preview counts records in
the file by type, including IDs absent here, identical records and conflicting
content under the same ID. Records found only in this browser are omitted.
Only exported fields count, including list order within a record. Reinspect
after editing or switching tabs to refresh the comparison. A matching ID
does not verify ownership or authenticity. No restore, replacement or
automatic migration is available.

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
  and completion status, and the submitted resume link when recorded.
  Each scheduled interview includes its private debrief if saved. Inspection
  counts a difference in that note as a conflict for the same application ID.
  The submitted version ID must match the immutable version at the recorded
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

## Coverage limits

Shared Profile and Work Experience records stored separately from resumes
are excluded. Only content saved in a resume draft or version is included
from those records. The snapshot also omits original documents, full source text,
copy history, review and assessment evidence, scans, evaluation and rewrite
history, runbook signals, practice reuse links, logos, opening sources and
descriptions, practice source labels, pending links, watch dismissals and
runtime reports. No public catalog content, agent profiles, connection
receipts, credentials, tenant tokens, device preferences, paths, local service
files or authorization state are read into the format.

The remaining work in [#30](https://github.com/x7n/offerbound/issues/30)
includes portable defaults, explicit migrations, conflict resolution, atomic
restore and rollback. This first slice
([#42](https://github.com/x7n/offerbound/issues/42)) cannot recover a workspace.

## Synthetic walkthrough

[Browser fixtures](../tests/backup.spec.ts) download two saved versions and
an answer linked to a story in only one version. Inspection reports both
versions identical. Changing a company name gives a conflict and changing a
starter answer ID gives an addition. Pointing the story at the other version
rejects the file. Neither success nor failure writes to the workspace.
