# Mac target migration test

[Issue #135](https://github.com/x7n/offerbound/issues/135) establishes a
test-only transfer between a website workspace and a fresh Mac workspace.
The regular Settings build shows the existing v1/v2 JSON backup. The
migration build also shows **Mac target migration test** in Settings.
Use synthetic records and keep the unencrypted artifact local.

## Archive contract

The `.offerbound-export` file is a ZIP with four fixed UTF-8 JSON entries.
The `manifest.json` declares format `offerbound.complete-export`, integer
version 1, scope `target-slice`, UTC creation time, export UUID, producer
version, and an empty attachment list. It describes three ordered
collections under `records/` by path, row count, uncompressed byte length,
and SHA-256 digest. The scope identifies this partial test artifact so a
later complete importer can distinguish it from a full workspace export.

- `companies.json` keeps stable IDs, names, priority, archive and pursuit
  state, and cooldown data.
- `roles.json` keeps stable IDs, owning company IDs, titles, levels,
  locations, and configured interview stages.
- `goals.json` keeps stable IDs, owning company and optional role IDs,
  target dates, and weekly hours.

The same schema and link checks apply to export and import. Inspection
requires declared entries only, rejects duplicate keys and IDs, and
checks exact paths, metadata, ZIP CRCs, sizes, counts, digests, and ownership.
The slice accepts stored ZIP members with a 256 KiB per-entry cap and a
1 MiB archive cap. Only exact known paths are read. Nothing is extracted
to disk by the app.

## Snapshot and publication

Export takes the shared library lock, rejects an unresolved restore
journal, and projects the supported fields from a single active Plan
value. It rechecks that value before releasing the lock. Export never
creates or upgrades a library.

Preview validates the archive and checks Plan, General preferences,
Resume and Experience for an empty destination. Import rechecks
emptiness and the preview's Plan under the exclusive library lock.
It records a restore journal, stages the new Plan generation, and flips
the existing generation pointer once. Plan readers see the old empty
workspace until publication. Recovery discards an unpublished generation
or preserves the committed generation. The test Settings entry point
recovers target migration journals on reopen. Resume and Experience also
retain their common restore recovery path.

Standalone roles, logos, applications, practice records, resume content,
attachments, saved setup, and companion history are outside this test
slice. Full archive coverage and the packaged native picker and
real-data release acceptance remain in issues #136 through #139.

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
  tests/target-migration.spec.ts tests/backup.spec.ts tests/targets.spec.ts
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
empty, including General preferences.

## Issue #135 verification

- The regular build passed 204 desktop and mobile checks, including the
  gate-off assertion and the relevant legacy backup and Targets suites.
  The same backup and Targets suites passed 202 checks on the base.
- The gated build passed 12 desktop and mobile migration checks. The
  suite asserted unchanged source storage, stable IDs, fields and order,
  a role-owned goal, rejection before publication, and empty or complete
  recovery for injected failures around the generation write.
- The packaged sidecar served the gated static build to Playwright
  WebKit on Apple Silicon. All six migration checks passed in that browser
  profile.
- The packaged native WKWebView imported a synthetic archive with
  programmatic file selection. A scratch-only probe used the Settings
  preview and confirmation, reopened the saved role in Targets, and
  verified record parity and the goal again after a clean app relaunch.
  The harness used a distinct bundle identifier and fixed loopback port.
  The system file picker and real-data transfer remain in #139.
