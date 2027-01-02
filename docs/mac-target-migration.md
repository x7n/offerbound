# Mac migration test

[Issue #135](https://github.com/x7n/offerbound/issues/135) establishes a
test-only transfer between a website workspace and a fresh Mac workspace.
The regular Settings build shows the existing v1/v2 JSON backup. The
migration build also shows **Mac target migration test** in Settings.
Use synthetic records and keep the unencrypted artifact local.

## Archive contract

The `.offerbound-export` file is a ZIP with fixed UTF-8 JSON entries.
The `manifest.json` declares format `offerbound.complete-export`, integer
version 1, scope `target-setup-slice`, UTC creation time, export UUID, producer
version, and an empty attachment list. It describes ordered
collections under `records/` by path, row count, uncompressed byte length,
and SHA-256 digest. The scope identifies this partial test artifact so a
later complete importer can distinguish it from a full workspace export.

- `companies.json` keeps stable IDs, names, priority, archive and pursuit
  state, and cooldown data.
- `roles.json` keeps stable IDs, owning company IDs, titles, levels,
  locations, and configured interview stages.
- `goals.json` keeps stable IDs, owning company and optional role IDs,
  target dates, and weekly hours.
- `setup.json` contains one record with effective General settings
  including a compatible legacy time zone, named agent profiles and the
  saved default, connection test receipts with their final outcomes,
  reference Markdown revisions, rubrics, watch settings
  and role selection, dismissals, pending links, and target selection.
  The setup record distinguishes source companion availability from
  archived history availability. An available snapshot contains completed
  opening report fields and role-linked matches, plus the usage ledger
  and its coverage start date.

Setup can travel without any companies. Version 1 `target-slice` archives
from #135 still require at least one company and import only the three
target collections without applying setup.

The same schema and link checks apply to export and import. Inspection
requires declared entries only, rejects duplicate keys and IDs, and
checks exact paths, metadata, ZIP CRCs, sizes, counts, digests, and ownership.
The slice accepts stored ZIP members with a 256 KiB per-entry cap and a
1 MiB archive cap. Only exact known paths are read. Nothing is extracted
to disk by the app.

## Snapshot and publication

Export takes the shared library and workspace writer locks, rejects an
unresolved journal, and reads the active Plan and effective General
settings. On loopback the same-origin companion endpoint reads the
watch and usage SQLite stores synchronously in the process that owns
their writes. The watch read uses the browser's owned tenant token.
The endpoint omits that token, the next check time, and any in-flight
attempt. A hosted-only source marks the companion unavailable
and retains any previously imported history. A companion read error
prevents download. Export neither schedules a check nor creates or
upgrades a library.

Preview validates the archive and checks Plan, General preferences,
Resume and Experience for an empty destination. Import checks again
under the exclusive library lock and the workspace writer lock.

In the gated build, Plan and General writes journal their new value in
IndexedDB before writing to Web Storage. Recovery replays an edit whose
renderer stopped before applying the durable journal. A projection error
retains the entire journal, even after one key was written. WebKit can
grant a writer lock before the previous renderer’s Web Storage changes
arrive. The latest committed values remain in IndexedDB after projection.
A later writer compares the generation and the values it read against
that record. A stale writer receives a save error. The record also
blocks import even when the destination renderer has an older view.
A target generation reservation similarly blocks writes from a renderer
that still sees the pre-import workspace. Regular website saves retain
their synchronous behavior.

Import records a restore journal, stages the new Plan and commits the
serialized generation to IndexedDB before flipping the existing Plan
pointer. Readers see the empty workspace until the pointer changes.
Recovery discards a staged generation before the durable decision or
replays the committed generation if the pointer write was interrupted.
Setup and companion history travel inside the staged Plan generation.
General reads the restored defaults from that generation until the
next local General edit. Openings shows imported matches as read-only
history. Settings opens **AI usage** on the imported snapshot or shows
that history was unavailable. Choose **Show local usage** to view or
clear the destination's usage without changing the imported snapshot.
Re-export retains imported history and adds companion usage recorded
since the import. An imported watch needs a local start action. Each
saved agent profile needs a successful local test before it can run.
Imported test receipts never provide local authorization.

Settings recovers target migration journals on reopen. Resume and
Experience retain their common restore recovery path.

Standalone roles, logos, applications, practice records, resume content
and attachments are outside this slice. Full archive coverage, the
packaged native picker, and real-data release acceptance remain in
issues #136, #137, and #139.

## Local verification

Run the regular production build for a gate-off check. Build again
with the test gate for the synthetic Settings and Targets journey,
malformed archives, concurrent edits, interrupted publication, and
existing backup regression suite.

```sh
npm ci
npm run lint
npm run typecheck
npm run build
npm test -- tests/target-migration.spec.ts
NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST=1 npm run build
NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST=1 npm test -- \
  tests/setup-migration.spec.ts tests/target-migration.spec.ts \
  tests/backup.spec.ts tests/targets.spec.ts
```

To verify the same Settings and Targets paths using Playwright WebKit,
install its browser with `npx playwright install webkit` and add
`OFFERBOUND_TEST_WEBKIT=1` to the gated test command. Use
`OFFERBOUND_LIVE=1 OFFERBOUND_TEST_PORT=<port>` to run against an already
started loopback instance. Playwright supplies its own isolated browser
contexts and uses programmatic file selection.

For packaged Mac verification, build a scratch copy of the branch with
`NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST=1 OFFERBOUND_MIGRATION_STATIC=1`
and `npm run build -- --webpack`. Use its `out/` as the static site
payload in the local Tauri feasibility harness. Use a test bundle
identifier and dedicated loopback port to isolate native WebKit storage.
The harness is a local verification dependency and stays outside this PR.

Use Settings to download the synthetic archive from a source with one
company, two roles and a dated goal on the second role. Open Settings in
the isolated Mac profile, preview the archive, and import it. In Targets,
open the company and the second role. Quit and reopen the same profile,
then verify the role order, IDs, goal date and weekly hours. Compare the
source inventory before and after downloading. The profile must start
empty, including General preferences. Use a fresh isolated profile for
each candidate build. Earlier unpublished prototypes used fence records
without authoritative values. Keep their scratch profiles separate
because the current test build cannot verify those records as writable.

## Issue #135 verification

- The gated build passed 34 Chromium and 17 WebKit checks covering
  unchanged source storage, stable IDs, fields and order, a role-owned
  goal, and malformed archives.
  Deterministic overlap checks put each writer first for both Plan and
  General. The writer-versus-writer checks hold stale Plan and General
  values after another renderer saves in the same generation. Recovery
  checks interrupt ordinary edits, fail projection after the watch tenant
  write, and interrupt import at staging, before projection, and after
  publication. The overlap harness waits for Settings recovery and holds
  one lock request. WebKit dev and production runs verified that the
  General Appearance callback acquired, held, and released that lock.
- The broader regular-build run passed 588 desktop and mobile checks. The
  Usage integration run passed 263. The final regular build passed 204
  Settings, legacy backup, and gate-off checks, including synchronous
  General notification during the change event. A gated legacy backup run
  passed 32 checks.
- A packaged native WKWebView probe used programmatic file selection in
  isolated scratch storage. It exercised Settings preview and confirmation,
  then reopened the role and compared target fields, IDs, order, and goal
  details after clean app relaunch. The system file picker and real-data
  transfer remain in #139.

## Issue #138 acceptance fixtures

The setup suite launches the loopback companion with synthetic SQLite
files under a disposable home. It compares the source ledger and watch
files byte for byte, checks coverage and linked matches through Settings
and Openings after reload, and checks for local runtime requests during
and after import. It also exercises hosted-only export, a failing SQLite
read, rollback after staging a Plan with General settings, a stale
source generation, and a version 1 target-only archive. It checks that
re-export retains companion history and that a failed local retest
blocks the same model across restored profiles. The existing backup
suite covers v1/v2 import and optional defaults.
