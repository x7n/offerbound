# Resume evaluation

This page records how the bundled `resume-evaluation.md` Runbook, its report
and the check before applying a rewrite work together. The
[README](../README.md#scan-a-resume-with-a-connected-agent) covers day-to-day
use. Job-description tailoring is a separate workflow.

## Default Runbook

- Default v8 is the approved four-section text in
  [documents.ts](../resume/documents.ts). A test pins its exact digest.
- Saved custom Runbooks stay active. **Load defaults** and **Save changes** in
  Settings save the new default as the next version.
- Earlier evaluations, rewrites and receipts keep the version they used.
- The Runbook is written in Chinese. Requests ask for feedback in the main
  language of the resume.

## Report format

An evaluation returns one record per resume item, then one report for the
whole resume. The page shows them in the approved order.

1. **Overall assessment** gives the overall judgment.
2. **Fix first** lists up to three ranked priorities. Each cites a passage and
   gives a problem and next step. **Worth keeping** cites up to two strengths.
3. The resume sections show their own findings.
4. **Facts to confirm** asks for each fact once and names the advice it settles.

Priorities and strengths need an exact quote from the evaluated text. Entries
that fail this check are left out and counted on the page. A question can stand
without a quote when the resume has no relevant text, such as missing AI
practice. If a validated rewrite keeps its pass over a new finding, priorities
and questions that cite that item are removed from the report.

A long resume can need several requests. Only the last one writes the report.
It receives the verified results of the earlier requests and can cite only
text it received. No extra request is made for the report. If part of the
resume could not be considered, the report says **Limited context**.

If a run stops or the report cannot be verified, the page explains why and
keeps the section results.

## Check before applying

A story or role rewrite is rechecked with the resume Summary in one request.
Other roles and skills go along as evidence for the Summary. The role heading,
role summary and every story in the role are part of the same check.

- If the role is ready and Summary still matches, apply the change as usual.
- If Summary has a gap, the page quotes it and explains the problem. The
  button reads **Apply anyway**, so the decision stays with the candidate.
  The Summary finding is saved with the evaluation.
- If the role and Summary are too long to check together, the page says that
  Summary was not rechecked. The same **Apply anyway** choice appears. This
  includes a Summary that is too long to send on its own.
- If the reply has no verified Summary result, the page says so and keeps the
  verified role rewrite. The same **Apply anyway** choice appears.
- If some other roles or skills could not be included, the page says
  **Limited context**. They are too long or a story has no Contribution. This
  does not block the change.

A resume without a Summary has no extra step. If the edited text itself has no
verified result, nothing can be applied and the page offers a retry. When
Summary was not rechecked, no Summary result is saved and it stays unchecked.

After a rewrite is applied, report entries about the changed text disappear.
The rest stay with a note that the report predates the change.

## Compatibility

The report is an optional field, so the evaluation version stays at 6.
Evaluations saved without it open as before, with no report or warning.

If you have not saved an evaluation Runbook, results from an applied rewrite
stay visible after the bundled default changes. A new evaluation uses the new
default and does not reuse a pass from the earlier one.

## Verification and limits

Automated tests cover the review, rewrite, recheck and apply journey on desktop
and at 320px with synthetic resumes, including a career that starts in 1999.
Both agent adapters are tested with substitute command-line programs.

On 2026-12-31, three live runs per request type used Claude Sonnet 5.6 and one
synthetic resume with 26 years of experience. All returned complete, verified
results. Evaluations took 22 to 24 seconds and rechecks 8 to 17 seconds,
against the 90-second server limit. This is a small sample.

- Codex had no usage available, so its live output was not checked.
- Quote checks prove that cited text exists. They do not prove that advice or
  ranking is right, or that a claim is true.
- Editing resume text by hand moves the evaluation and its report to
  **Earlier evaluations** in **Resume tools**. Evaluate again for a new report.
- Later requests see earlier results and any role text that fits, not always
  the full text of every role.
