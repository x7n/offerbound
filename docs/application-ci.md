# Application CI

The `app` check passes only when lint, typechecking, the production build, and
all four Playwright shards pass. The Documentation workflow still checks
Markdown and whitespace. Each shard builds the same revision and runs a slice
of the existing desktop and mobile projects with two workers. Playwright keeps
files together when sharding. Compare `npm test -- --list` with the combined
output of `npm test -- --list --shard=N/4` for N from 1 through 4 to audit
coverage. On the #105 starting revision, those lists matched exactly across
2,130 test cases.

Each shard stops Playwright after 20 minutes, within a 25-minute step and a
30-minute job. The extra time allows the reporter and artifact upload to finish.
The list reporter writes test names and outcomes as tests end. On failure or
ordinary cancellation, the shard attempts to upload the log, failure
screenshots, and completed traces for 14 days. Find the artifact under the
workflow run as `playwright-shard-N-attempt-M`. A force-cancel, hard job limit,
or runner loss can prevent upload. A test interrupted before its trace is
finalized may have only its log entry.

## Issue #105 evidence

- Before sharding, the [passing #98 attempt](https://github.com/x7n/offerbound/actions/runs/52957668267/attempts/2)
  took 19m51s and passed all 1,932 tests. The [latest unsplit baseline for #119](https://github.com/x7n/offerbound/actions/runs/53093270209)
  took 26m30s with a 30-minute job limit. Its test step took 24m42s.
- [The first attempt on #98's final head](https://github.com/x7n/offerbound/actions/runs/52957668267/attempts/1)
  was cancelled after 20m16s. Its progress log contains one failure marker and
  no test name, failure summary, or trace. The rerun passed on the same head.
  The suspected desktop résumé flake did not reproduce locally across two
  desktop runs of `resume.spec.ts`, `first-upload.spec.ts`, and
  `structure.spec.ts` (364 passes). The original failing test remains unknown.
- The hosted [failure and timeout probes](https://github.com/x7n/offerbound/actions/runs/53121261906)
  each produced a downloadable log with the intentionally failed test's name
  and a completed `trace.zip`. This held after an assertion failure, a
  Playwright suite timeout, and a GitHub Actions step timeout. The aggregate
  `app` check failed as expected.
- In the hosted [cancellation probe](https://github.com/x7n/offerbound/actions/runs/53121578982),
  each of the three shards cancelled during the test step uploaded the failed
  test's name and a valid trace ZIP. The shard cancelled during setup had no
  test diagnostics to upload. The aggregate `app` check failed.
- The [implementation PR checks](https://github.com/x7n/offerbound/pull/126/checks)
  show the hosted shard results and durations.
- The coordinator will run the full No Mistakes gate on combined `main` after
  the batch merges. This ticket uses local checks and the hosted PR checks.
