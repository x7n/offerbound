# System design practice

[#36](https://github.com/x7n/offerbound/issues/36) implements the system
design slice of [#14](https://github.com/x7n/offerbound/issues/14). The
[company question lifecycle](behavioral-practice.md#launch-and-persistence)
covers how to launch and resume drafts and earn interview coverage
(QB-3, QB-4, PH-1 and PH-2). Coding practice and catalog publication are
outside this workflow.

## Author and resume

- QB-2. Enter the design prompt and any constraints or areas to probe,
  then save the question. Choose **Edit question** to open **Question focus**.
  Select focus areas or use Distributed cache or Analytics dashboard
  to add missing checks. Edit the
  checks, priorities and optional Junior, Senior and Staff expectations.
  Preview the prompt, constraints and exclusions before saving. Saving
  versions the brief. Existing drafts retain the previous version.
- SD-1. Read the full description when available. Read prompt returns there
  from the compact heading. Jump between Requirements & scale, Entities &
  interfaces, High-level architecture and Deep dives on one page. Use
  Previous and Next at the end of a section to move between neighbors.
  Check marks indicate saved input or diagram evidence. Estimates are
  suggestions.
  Functional and non-functional requirements and exclusions are separate
  fields. Deep dives repeats the non-functional targets for reference.
  Optional capacity estimates support requirements and scope.
- SD-2. High-level architecture includes the bundled
  Excalidraw editor. Edits to shapes
  and text save locally without contacting a model. Earlier free-form notes
  appear as Design notes. Watch for Unsaved if local storage fills up. Retry
  saving before leaving. Invisible elements stay editable but cannot
  qualify a blank design for feedback or completion.
  The editor follows the [Appearance setting](../README.md#settings), including
  in saved diagrams, and starts in Light. Changing it recolors an open editor
  without saving a new diagram revision or clearing undo history. Diagrams
  store no theme. Excalidraw adapts shape colors for display in Dark, so the
  same shape looks different in each theme while its saved color stays the same.

### Framework source and adaptations

[Roundbook DesignSteps](https://github.com/x7n/interview-roundbook/blob/c0e1948755d3e50da70618c30c42dfca1adf71e7/ui/src/DesignSteps.tsx)
credits Hello Interview and defines the order, time guidance, jump links,
progress markers and requirement reminders. Its
[design tests](https://github.com/x7n/interview-roundbook/blob/c0e1948755d3e50da70618c30c42dfca1adf71e7/tests/e2e/design.spec.ts)
cover editable checklists and a separate optional flow diagram.
Offerbound keeps its local text fields, one architecture canvas, versioned
attempts and explicit sharing consent. Capacity estimates are optional.

## Review and assessment

- Expand Evaluation rubric to see the target level, competency guidance
  and active focus areas. Unspecified anchors use the built-in evaluation
  rubric. See [company workspace](../README.md#company-workspace) for the
  separate **Answer rubrics** settings.
- Each section can contain separate unscored checks. For example, Check
  capacity sends the capacity evidence with the brief, excluding the
  requirements answer. Editing the checked input or changing the level
  invalidates its check. Any diagram edit invalidates the Architecture
  check. You can edit other sections afterward without losing the check.
  A check never finishes an attempt or rewrites the answer.
- Evaluate full design requests one finding per competency. Requirements
  and scope, architecture and data flow, technical depth and trade-offs,
  and clarity of reasoning each use the full answer with diagram evidence.
  Each documented company signal receives separate feedback. Each company
  request includes all answers and one signal's source, private notes
  and example.
- Review the tested destination and exact payload before approving either
  action. Each request can incur charges. Diagram evidence includes visible
  shapes, styles, arrow direction, bindings, frame names and labels. It
  excludes image bytes, links and editor state. No other questions, profile,
  resume or prior feedback are included. If the plan changes during a
  request, the result is discarded. Review again before retrying.
- Progress appears beside each answer. Reduced motion keeps text status.
  Only validated final findings count. A conflict scores 1 Below bar,
  insufficient evidence 2 Needs detail, and supported work 3 Meets bar or
  4 Exceeds bar. Overall is the mean of all four scores, using equal weights
  unless the question supplies weights for the selected level. Select a
  competency score to jump to its finding and supporting evidence.
- Checks and full evaluations also go out of date when the company name,
  role title or level, interview label, rubric version or runbook version
  changes. Previous reports retain the question, answer, diagram and its
  revision, target, version numbers and request receipts.
- Submit answer records the current answer and diagram. Only a current
  full evaluation marks the attempt as evaluated. After any edit, evaluate
  again or submit unassessed. [Restarting a saved answer](../README.md#company-workspace)
  creates a separately editable copy of the scene.

## Verification

Run `npm test -- tests/design.spec.ts tests/behavioral.spec.ts` after a
production build. The desktop and mobile cases use synthetic data and
intercept design requests. They exercise both launch scopes, drawing and
restoration, consent, retry, stale findings and level-specific results.
