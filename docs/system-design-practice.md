# System design practice

[#36](https://github.com/x7n/offerbound/issues/36) implements the system
design slice of [#14](https://github.com/x7n/offerbound/issues/14). The
[company question lifecycle](behavioral-practice.md#launch-and-persistence)
covers how to launch and resume drafts and earn interview coverage
(QB-3, QB-4, PH-1 and PH-2). Coding practice and catalog publication are
outside this workflow.

## Author and resume

- QB-2. Add a private System design question. Select focus areas or use
  Distributed cache or Analytics dashboard to add missing checks. Edit the
  checks, priorities and optional Junior, Senior and Staff expectations.
  Preview the prompt, constraints and exclusions before saving. Saving
  versions the brief. Existing drafts retain the previous version.
- SD-1. Write functional and non-functional requirements, core entities,
  API, architecture notes and deep dives in any order. Data flow and
  capacity are optional. Record average and peak requests per second, raw
  storage and assumptions as needed.
- SD-2. Architecture opens the bundled Excalidraw editor. Edits to shapes
  and text save locally without contacting a model. Earlier free-form notes
  appear as Design notes. Watch for Unsaved if local storage fills up. Retry
  saving before leaving. Invisible elements stay editable but cannot
  qualify a blank design for feedback or completion.

## Review and assessment

- Choose the target level. Unknown levels start at General. Unspecified
  anchors use the shared rubric. The model receives active focus areas only.
- Check a populated section for unscored feedback. Only that section's
  answer goes with the brief. Editing the section or changing the level
  invalidates its check. Any diagram edit invalidates the Architecture
  check. You can edit other sections afterward without losing the check.
  A check never finishes an attempt or rewrites the answer.
- Evaluate full design requests one finding per answered section and
  separate feedback per documented company signal. Each scored request
  includes the other answers as context. Each company request includes
  all answers and one signal's source, private notes and example.
- Review the tested destination and exact payload before approving either
  action. Each request can incur charges. Diagram evidence includes visible
  shapes, styles, arrow direction, bindings, frame names and labels. It
  excludes image bytes, links and editor state. No other questions, profile,
  resume or prior feedback are included. If the plan changes during a
  request, the result is discarded. Review again before retrying.
- Progress appears beside each answer. Reduced motion keeps text status.
  Only validated final findings count. A conflict scores 1 Below bar,
  insufficient evidence 2 Needs detail, and supported work 3 Meets bar or
  4 Exceeds bar. Empty optional sections show Skipped. Other empty sections
  stay unscored. Follow the summary links to the evidence and next step.
- Checks and full evaluations also go out of date when the company name,
  role title or level, interview label, rubric version or runbook version
  changes. Previous reports retain the question, answer, diagram and its
  revision, target, version numbers and request receipts.
- Finish practice records the current answer and diagram. Only a current
  full evaluation marks the attempt as evaluated. After any edit, evaluate
  again or finish unassessed.

## Verification

Run `npm test -- tests/design.spec.ts tests/behavioral.spec.ts` after a
production build. The desktop and mobile cases use synthetic data and
intercept design requests. They exercise both launch scopes, drawing and
restoration, consent, retry, stale findings and level-specific results.
