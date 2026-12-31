# Agent usage

**Settings > Agent Usage** shows how much the connected agents were used by
three features: resume evaluation, behavioral answer evaluation and system
design evaluation. It reports only what Offerbound recorded.

## What is recorded

`npm run local` sends every agent request through one place in
[the server](../local/server.ts). When an evaluation ends, fails or is
canceled, the server adds one row to `~/.offerbound/<port>/usage.sqlite`.

- A row holds the start time, feature, agent, requested model, token counts,
  estimated cost and the price version used. Prompts, answers, resume text,
  names and results are never written.
- Resume evaluation includes the review that follows a scan, manual resume
  reviews and the check before applying a rewrite.
- Resume scans, imports, rewrites, fit checks, interview process drafts,
  starter question assessments and connection tests are not counted.
- The log stays on this device and is not part of a backup. Each port has its
  own log. Deleting a resume or practice answer does not change past usage.

Evaluations made before the log existed are read from the receipts saved with
them in this browser. Receipts dated after the log started are skipped, because
the log already has those requests. If the log cannot be read, the page uses
saved receipts alone and says so.

## What each agent reports

- **Claude Code** reports input, output, cache read and cache write as separate
  counts, plus its own cost estimate. The model it used must match the request.
- **Codex** reports input (including cached input), output, cache read and cache
  write. It reports no cost. For resume evaluation and system design, the model
  is checked when the request starts. For behavioral answers and other resume
  reviews, Codex does not name the model, so the page shows the requested one.

The token total is input plus output for Codex. For Claude Code it also adds
cache read and cache write. If a count needed for the total is missing, the
request is **unreported**. Canceled requests are usually unreported.

## Estimated USD

An estimate is not a bill. A ChatGPT or Claude subscription is not charged
this way.

- Claude Code requests use the estimate that Claude Code returned.
- Codex requests use the dated rows in [prices.ts](../prices.ts). These are
  [OpenAI's Standard API prices](https://developers.openai.com/api/docs/pricing),
  checked on 2026-12-31. Cache writes use the 30 minute rate.
- A request is **unpriced** if its model has no row, it predates the first row,
  a count is missing, or its input is above the row's limit. A price is never
  borrowed from a similar model.
- Each logged request keeps the cost and price version from the day it ran.

The page names the sources behind a total and how many requests used each one.
Unpriced and unreported requests are left out of totals and counted beside
them. A day with only such requests reads **Unknown**. A day with no requests
reads zero.

### Add a price row

1. Open the provider's official price page and find the exact model ID.
2. Append a row to `rates` in [prices.ts](../prices.ts). Give it a new
   `version`, the source link and the date you checked it.
3. Set `from` to the UTC date the row takes effect, no earlier than the date
   you can verify. The latest matching row wins.
4. Keep earlier rows unchanged. Logged requests refer to their version.
5. Update the date above and run `npx playwright test tests/usage.spec.ts`.

## Add a feature

Map its request kind in `featureOf` in [local/usage.ts](../local/usage.ts) and
add its label in [usage.ts](../usage.ts). The view needs no other change.
Update the note under the daily values and this page as well.

## Verification and limits

[Tests](../tests/usage.spec.ts) run the local server with substitute command-line
programs and check the page on desktop and at 320px with synthetic usage. No
live agent requests were made for this feature.

- Totals depend on what each agent reports. Offerbound cannot check them
  against provider records.
- A canceled request may still have used tokens that no agent reported.
- Someone must add a row when OpenAI changes its prices. Until then, estimates
  use the last checked price.
- Receipts restored from another device appear only if they are dated before
  this device's log started.
- Custom dates cover up to 366 days. Days follow this device's time zone.
