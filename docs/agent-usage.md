# AI usage

**Settings > AI usage** shows how much the connected agents were used for
resume evaluation, behavioral answer evaluation, system design evaluation
and Floating Bot chat. It defaults to This month in the device’s time zone. Spend
by workflow ranks known costs and can also group by agent or model. Open a row
for input and output tokens, AI calls and incomplete cost calls. Run counts and
cost per run display dashes because the existing records have no run IDs.
Select a day in the Daily spend chart to open Daily values at that date.

When the selected dates include Floating Bot calls, **Floating Bot usage**
shows calls, input, cached input and output. Company and question type
each group the same calls, so
a call in both tables counts once in the overall totals. Company links
use the current company name and open the matching company page.
The ledger retains usage for a deleted company and shows it as unavailable.
Input includes any prior messages the agent read. Cached input shows cache
reads as part of input, and Claude Code input also includes cache writes.
When a call lacks a complete input count, its group shows input as unknown
and still shows the reported cached input and output counts.
Groups that include Floating Bot calls use the same input definition for
every call in the group, including evaluations. Evaluation-only groups
continue to show the reported evaluation input field.

## What is recorded

`npm run local` sends every agent request through one place in
[the server](../local/server.ts). When a metered request ends, fails or is
canceled, the server adds one row to `~/.offerbound/<port>/usage.sqlite`.

- A row holds the start time, feature, agent, requested model, token counts,
  estimated cost and the price version used. Prompts, answers, resume text,
  names and results are never written.
- A Floating Bot row can also hold the company ID and interview question
  type from the current page context sent with that message. Only
  [recognized question types](../floating/protocol.ts) are stored.
  Calls without a company or recognized type still count under **No company**
  or **No question type** in the corresponding table. Prior messages
  can contribute to provider-reported tokens. They supply no attribution.
  Restoring a conversation does not write a usage row.
- Resume evaluation includes the review that follows a scan, manual resume
  reviews and the check before applying a rewrite.
- Resume scans, imports, rewrites, fit checks, interview process drafts,
  starter question assessments and connection tests are not counted.
- Each port has its own log. Deleting a resume or practice answer does not
  change past usage. JSON backups exclude the log. For the separate test
  archive, see [Mac migration](mac-target-migration.md#archive-contract).

Evaluations made before the log existed are read from the receipts saved with
them in this browser. Receipts dated after the log started are skipped, because
the log already has those requests. If the log cannot be read, the page uses
saved receipts alone and says so.

Clear usage history in the separate Usage history section requires confirmation
and an available local server. It clears the ledger across all dates, including
usage from requests already running when you clear it. The browser stores
a cutoff so older evaluation receipts do not repopulate this report in that
browser. The saved evaluations and receipts remain available
in their original workflows.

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

Estimated spend adds known costs and shows a separate count of AI calls with
unknown costs. A day with calls and no known cost reads **Unknown**. A day
with no calls reads zero.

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
Update this page as well.

## Verification and limits

[Tests](../tests/usage.spec.ts) run the local server with substitute command-line
programs and check ranking, chart navigation, both themes, dense fixtures,
clearing and reloading history, and changing company and question context
in one Floating Bot conversation on a migrated ledger. Visual checks cover
320px, 768px, and 1280px. Verification uses synthetic agent responses and
usage. The partial-counter regression checks that a reported cache read
remains visible when the provider omits a counter needed for total input.

The approved dashboard revision of [issue #114](https://github.com/x7n/offerbound/issues/114)
uses the existing records. Expanded workflow coverage, retry and run attribution,
and metering write-failure reporting are follow-up scope.

- Totals depend on what each agent reports. Offerbound cannot check them
  against provider records.
- A canceled request may still have used tokens that no agent reported.
- Imported usage is a snapshot. In the local usage view, Settings reads the
  log when opened and when the page becomes visible. If a Floating Bot
  request finishes while Settings stays open and visible, reload Settings
  to see its usage.
- Someone must add a row when OpenAI changes its prices. Until then, estimates
  use the last checked price.
- Receipts restored from another device appear only if they are dated before
  this device's log started.
- Custom dates cover up to 366 days. Days follow this device's time zone.
