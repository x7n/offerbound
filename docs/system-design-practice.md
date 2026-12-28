# System design practice

[#36](https://github.com/x7n/offerbound/issues/36) implements the system
design slice of [#14](https://github.com/x7n/offerbound/issues/14). The
[company question lifecycle](behavioral-practice.md#launch-and-persistence)
also applies here. Coding practice and catalog publication are outside this
workflow.

## Author and resume

- QB-2. Add a private System design question. Select focus areas or use
  Distributed cache or Analytics dashboard to add missing checks. Edit the
  checks, priorities and optional Junior, Senior and Staff expectations.
  Preview the prompt, constraints and exclusions before saving. Saving
  versions the brief. Existing drafts retain the previous version.
- QB-3, QB-4 and PH-1. Open the question directly or browse from an expected
  interview. The draft belongs to that company, question, type, optional role
  and optional interview. Resume from the same scope.
- SD-1. Write functional and non-functional requirements, core entities,
  API, architecture notes and deep dives in any order. Data flow and
  capacity are optional. Record average and peak requests per second, raw
  storage and assumptions as needed.
- SD-2. Architecture opens the bundled Excalidraw editor. Edits to shapes
  and text save locally without contacting a model. Earlier free-form notes
  appear as Design notes. Watch for Unsaved if local storage fills up. Retry
  saving before leaving.

## Review and assessment

- Choose the target level. Unknown levels start at General. Unspecified
  anchors use the shared rubric. The model receives active focus areas only.
- Check a populated section for unscored feedback. Edit its evidence or
  change level to invalidate it. Other sections remain editable after the
  request. A check never finishes an attempt or rewrites the answer.
- Evaluate full design requests one finding per answered section and
  separate feedback per documented company signal. Review the tested
  destination and exact payload before approving. Each request can incur
  charges. Diagram evidence includes shape geometry, bindings and labels,
  excluding image bytes, links and editor state. No other questions,
  profile, resume or prior feedback are included.
- Progress appears beside each answer. Reduced motion keeps text status.
  Only validated final findings count. A conflict scores 1 Below bar,
  insufficient evidence 2 Needs detail, and supported work 3 Meets bar or
  4 Exceeds bar. Empty optional sections show Skipped. Other empty sections
  stay unscored. Follow the summary links to the evidence and next step.
- PH-2. Finish practice records the current answer and diagram, with or
  without evaluation. Editing after evaluation requires a fresh evaluation
  for an assessed finish. Previous reports keep their question, answer,
  diagram revision, level, rubric, runbook and receipts. Only an expected
  interview launch contributes round coverage. No starter proficiency
  changes.

## Verification

Run `npm test -- tests/design.spec.ts tests/behavioral.spec.ts` after a
production build. The desktop and mobile cases use synthetic data and
intercept design requests. They exercise both launch scopes, drawing and
restoration, consent, retry, stale findings and level-specific results.
