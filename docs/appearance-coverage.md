# Appearance coverage

This matrix records the pages and states checked for the
[Classic theme](prism.md) on 2026-12-31. Each row was checked in Light and
Dark at 1280 by 800, 1024 by 640 and 320 px wide, at 100% zoom, with
synthetic data. States that need an agent use substitute responses in the
browser tests, on desktop and at 320 px.

## Shell

- **Toolbar and sidebar**: Open, hidden, hover, focus, current section.
- **Openings under Targets**: Open, folded, Escape, All openings on a company.
- **Phone navigation**: Two columns, hidden, current section.
- **Status and error messages**: Saved, save error, unreadable plan, loading.
- **Unknown address**: Page unavailable, link to Today.

## Pages

- **`/`**: First visit, attention list, next interview, drafts, coverage,
  attempts, Orbit playing, paused and still.
- **`/targets`**: Active, Archived, empty, no matches, add target,
  suggestions.
- **`/targets?company=`**: Overview, Interview Process, Questions,
  Applications, Runbook, Openings, unavailable target.
- **Interview Process**: View, edit, reorder, paste rounds, live draft, saved.
- **Company Applications**: List, one application, schedule, debrief.
- **Company Openings**: Search, results, watch active, paused and unconfirmed,
  resume fit.
- **`/openings`**: Empty, pasted link, saved posting, watch report.
- **`/applications`**: Table, stacked rows, filter, no matches, empty.
- **`/experience`**: Import by file and text, saved resumes, blank draft,
  scan, review, checks, rewrites, versions, export.
- **`/practice`**: List, filters, details, no matches, pages.
- **Behavioral practice**: Draft, evaluation, rewrite, history, submitted
  answer.
- **System design practice**: All steps, Excalidraw editor, evaluation,
  history.
- **Starter question**: Draft, unavailable focus, saved.
- **`/assess`**: Request, sharing preview, running, result, failure.
- **`/agents`**: Agents, setup, usage, runbooks, appearance, backup and
  restore.

## Dialogs

Add role, edit role, preparation goal, manage priority, log or edit an
application, schedule and debrief, add or edit a question, company references,
answer rubrics, runbook editor, and backup confirmation.

## Automated checks

- [brand.spec.ts](../tests/brand.spec.ts) checks each section in both modes,
  the sidebar, Openings, reloads, Settings contrast, the content gutter at
  1920, 1280, 1024 and 320 px, and the Settings width when opened from a list.
- [applications.spec.ts](../tests/applications.spec.ts) and
  [plan.spec.ts](../tests/plan.spec.ts) check status colors and labels.
- [design.spec.ts](../tests/design.spec.ts) checks the editor in both modes.

One manual audit on 2026-12-31 also measured text contrast across 40 captured
states in both modes. All 4,388 pieces of app text reached 4.5:1, or 2.5:1 when
disabled. The only item flagged was an empty input inside Excalidraw.

## Limits

- Checks used Chromium on macOS. Hosted tests use Chromium on Linux, where the
  system font is wider.
- No live agent request was made.
