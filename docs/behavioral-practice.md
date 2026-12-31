# Question Bank and company practice

This slice of [#14](https://github.com/x7n/offerbound/issues/14) covers private
questions and behavioral practice. See also [system design
practice](system-design-practice.md). The [company workspace
guide](../README.md#company-workspace) lists which question types support
practice.
Public changes belong in
[#17](https://github.com/x7n/offerbound/issues/17).

## Question Bank at `/practice`

- QB-1 and QB-2. The global list shows each private ID once. Company, type
  and behavioral category filters intersect. Global Add starts with All
  companies, including future targets. A company view starts with that
  company. Editing either projection updates the original versioned record.
  Legacy records stay with their original company and retain its role rules.
- QB-3 and PH-1. Unfiltered practice is independent. Choosing a company
  uses that company’s sessions and runbook. A role-only prompt requires a
  matching role or an explicit role choice. The URL keeps filters and launch
  context for Back and reload. The saved draft retains its prompt snapshot.
- PH-2. Private history follows the attempt context. Starter questions keep
  their catalog IDs, existing deep links, Today coverage and assessment links.
  A global starter launch leaves the current target selection intact.

## Launch and persistence

- QB-1 and QB-2. Standalone company browsing defaults to all types and
  roles. Trim-check the prompt, preserve formatting and snapshot its type,
  details, source, tags, selected criteria and version. Empty role lists
  mean all roles in this company.
- QB-3 and QB-4. Select a prompt or its practice button to open the
  saved draft or start writing immediately ([#70](https://github.com/x7n/offerbound/issues/70)).
  Back to questions restores the list and filters. A shared prompt keeps
  one ID. The selected company owns this attempt, independent of which
  company owns the question. Browse questions
  on an expected interview locks its role and compatible type. Other interviews
  allow any supported type. Leave round returns to standalone browsing.
- PH-1. The session identity includes question type, company and question IDs,
  target level and optional role and round IDs. Start at the highest supported
  level in the launch scope or choose a level if none is configured. Changing
  the level resumes its draft or copies the current answer into a new one.
  Save the response locally while editing.
  Reopen the original question snapshot after edits. Clearing the response
  removes the draft unless it retains a diagram, feedback requests or
  rewrite history.
  Submit answer seals a nonblank response with the current round label.
  A complete, current evaluation marks the submission as evaluated.
  Earlier requests keep their usage receipts. Matching legacy feedback
  stays readable without counting toward the new score.
  See the [practice instructions](../README.md#company-workspace) for
  scoring and restarting saved answers. Retrying a failed assessment
  requires fresh approval. If only local storage failed, Retry saving
  keeps the result without another assessment request.
- PH-2. See the [company workspace guide](../README.md#company-workspace)
  for finding past submissions when filters hide a question. Only round launches
  also write a practice record for that exact role and interview in the same
  transaction. Drafts and standalone sessions add no round coverage. An
  unassessed response can count toward coverage. Evaluation never changes
  starter proficiency.

## Evaluation and editing

- BP-1. Write Situation, Behavior and Impact, paste a story or browse the
  latest saved versions.
  Only stories confirmed from saved versions include source IDs in local
  practice history. Pasted stories carry no resume identifiers.
  No resume is read automatically. Review the exact text and tested destination
  before sending. Each scored category or individual check uses a separate
  local agent request. Completed findings appear in order. Active cards
  use the shared orb and border beam, with readable progress even when
  animation is disabled.
- RB-1 through RB-3. The [versioned rubric](../runbook.ts) uses the
  selected target level. Expand a mapped category to see its expectations
  or Scoring rubric to see how verdicts count. After saving a private
  behavioral question, open Edit
  question and expand Evaluation details to edit or clear the competency
  and criteria. An empty selection uses all criteria. Mapped categories use
  these checks and receive their own scores. Without tags, the checks
  themselves are scored. The overall score averages the category scores,
  using equal weights unless the question specifies weights for the level.
  Below bar scores 1, insufficient evidence 2 and meets bar 3. Company
  signals appear separately. Each finding gives an
  expectation, verbatim evidence when present, judgment, explanation and
  follow-up. Below bar requires contrary evidence. Missing evidence warrants
  Insufficient evidence. Core requests exclude company signals. Each documented
  signal gets separate feedback. Without a source or note there is no basis.
- RB-4. Signal changes advance the company runbook version. Keep old results
  with their target, answer revision, question snapshot, rubric, expectations,
  signal provenance and request receipts. Show stale feedback separately.
  Failed requests allow another explicit review and retry.
- BP-2. Supply additional evidence for one finding. Review sharing again.
  Proposals order both inputs as intact passages. Reject
  unknown indices and invented excerpts. Only Apply rewrite revises the
  response and invalidates its active feedback.

## Verification

Run `npm test -- tests/behavioral.spec.ts tests/interviews.spec.ts` after
building. Both Playwright projects cover bank scope, history and agent consent.
For a synthetic live run, start the loopback server with `PORT` set to a
dedicated port. Set `OFFERBOUND_LIVE=1` and `OFFERBOUND_TEST_PORT` to use
that server and run `npm test -- tests/behavioral.spec.ts --workers=1`
so both projects share the server one at a time. This contacts Codex and
may incur charges.

### Synthetic coaching comparison

For [#102](https://github.com/x7n/offerbound/issues/102), compare the
[criterion prompt](../coaching.ts) at `aa29911` and with the revised guidance.
Use the General baseline, all five checks, no categories, company or role.
Send each expectation from `anchors` separately through the local runtime
with Claude Code `claude-sonnet-5-6`.

- Question: "Tell me about a time you handled a technical disagreement."
- Answer: "Our team disagreed on the design. We discussed it and eventually
  agreed."

In one run of the original prompt and two of the revised prompt, all five
judgments stayed at Insufficient evidence. The original questions each
combined several requests. The original ownership card asked "In that design
disagreement, what were you personally responsible for, what did you do to
help reach the decision, and what was decided and resulted from it?" The
revised card asked "What did you personally do, if anything, during the team's
discussion of the design?" The other revised questions targeted stakes,
options, input and results. Every revised card suggested retrying one part.
Some still paired two related facts, such as a result and how it was checked,
and not every card named a strength.

With the same ownership expectation, "I am stuck. I once disagreed with a
teammate about caching, but I do not know how to tell it." kept the candidate
on the caching story. "I organized an office picnic. Everyone had fun."
received a whole-answer retry on the selected question.

For the revised ownership card only, supply this synthetic follow-up:

> I took responsibility for comparing polling with webhooks. I showed the team
> that polling would miss our latency target, and the team chose webhooks
> based on my comparison.

Both rewrites returned `[1,0]`. Sending the combined answer back to that
expectation alone yielded Meets bar, "No revision is needed for this
expectation" and a question marked optional. This isolated check gives no
overall score. These few samples show the intended behavior without
guaranteeing it for other answers or models.

A fresh evaluation in practice sends the question, current answer and one
expectation per check. It omits the earlier follow-up, so it judges the
revised evidence without knowing which gap was chosen. Applying a rewrite
invalidates the prior evaluation, and evaluating again runs all configured
checks.
