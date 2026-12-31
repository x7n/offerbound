# Question Bank and company practice

This slice of [#14](https://github.com/x7n/offerbound/issues/14) covers private
questions and behavioral practice. See also [system design
practice](system-design-practice.md). The [company workspace
guide](../README.md#company-workspace) lists which question types support
practice.
Public changes belong in
[#17](https://github.com/x7n/offerbound/issues/17).

## Question Bank at `/practice`

- QB-1 and QB-2. The global list shows each private ID once, eight per
  page. Search, company, type and behavioral category intersect. Details
  and Practice are separate actions. Coding and Recruiter Screen are view
  only. Global Add starts with All
  companies, including future targets. A company view starts with that
  company. Editing either projection updates the original versioned record.
  Legacy records stay with their original company and retain its role rules.
- QB-3 and PH-1. Unfiltered practice is independent. Choosing a company
  uses that company’s sessions and runbook. A role-only prompt requires a
  matching role or an explicit role choice. The URL keeps the search,
  filters, page and launch context for Back and reload. The saved
  draft retains its prompt snapshot.
- PH-2. Private history follows the attempt context. Starter questions are
  not listed in the bank. They keep their catalog IDs, existing deep links,
  Today coverage and assessment links. Starter history below the list shows
  independent attempts under All companies. Choosing a company shows its
  company-wide and role attempts, labeled by role. A link with a role shows
  only that role's attempts.

### One answer workspace

For [#96](https://github.com/x7n/offerbound/issues/96), Question Bank and
Company Questions both render [PracticeWorkspace](../PracticeWorkspace.tsx)
through `Questions` in [CompanyLibrary](../CompanyLibrary.tsx). They already
shared the editors, sessions and canonical question. The bank page lacked the
Company styles, so headings, notes and controls had different sizes. It now
uses the same style wrapper. The Company workflow is unchanged.

- The company filter is the explicit target choice in the bank. It selects
  company scope without a role. Choose a role from a role-specific question
  or start from the company to attach one.
- Independent and company attempts at one question never share a draft or
  history. Round coverage still requires a round launch.
- Search, filters and pages update the list in place, so typing keeps focus.
  Back to questions also returns focus to the question.
- Starter questions keep their existing single-response form. Moving their
  attempts into this workspace would change saved history and coverage.
- The list holds only local questions. Public catalog entries and their
  publishing flow remain in [#17](https://github.com/x7n/offerbound/issues/17).

## Launch and persistence

- QB-1 and QB-2. Standalone company browsing defaults to all types and
  roles. Trim-check the prompt, preserve formatting and snapshot its type,
  details, source, tags, selected criteria and version. Empty role lists
  mean all roles in this company.
- QB-3 and QB-4. In a company, select a prompt or its practice button. In
  the bank, choose Practice or Resume. Either opens the
  saved draft or a new answer, ready for writing ([#70](https://github.com/x7n/offerbound/issues/70)).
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
  requires another explicit action. If only local storage failed, Retry saving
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
  No resume is read automatically. The tested destination, request count,
  shared content and possible charges appear above Evaluate answer, with the
  exact text in a preview. Choosing Evaluate answer authorizes one run and
  starts it at once ([#87](https://github.com/x7n/offerbound/issues/87)).
  Editing, reopening or autosaving never starts one, and further clicks
  during a run send nothing. Progress, cancellation and errors appear beside
  the action. Score this submission and Propose rewrite still open Review
  before sharing. Each scored category or individual check uses a separate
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
  follow-up. The [criterion prompt](../coaching.ts) asks the explanation to
  name one strength and, unless the verdict is Meets bar, one improvement
  with a local or whole-answer retry. A Meets bar follow-up is optional.
  Below bar requires contrary evidence. Missing evidence warrants
  Insufficient evidence. Core requests exclude company signals. Each documented
  signal gets separate feedback. Without a source or note there is no basis.
- RB-4. Signal changes advance the company runbook version. Keep old results
  with their target, answer revision, question snapshot, rubric, expectations,
  signal provenance and request receipts. Show stale feedback separately.
  After a failure, choose Evaluate answer again to rerun every check,
  including any that had completed.
- BP-2. Supply additional evidence for one finding. Review sharing again.
  Proposals order both inputs as intact passages. Reject
  unknown indices and invented excerpts. Only Apply rewrite revises the
  response and invalidates its active feedback.

## Verification

Run `npm test -- tests/behavioral.spec.ts tests/interviews.spec.ts` after
building. Both Playwright projects cover bank scope, history and agent consent.
`tests/question-bank.spec.ts` compares the text, size and typography of the
workspace controls from both entry points for each question type.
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
judgments stayed at Insufficient evidence. All five original questions combined
several requests, and no original card labeled a strength or a retry
scope. The original ownership card asked "In that design disagreement, what were
you personally responsible for, and what specific action did you take that
affected the decision the team reached?" The revised ownership cards asked "What
did you personally do during the design discussion?" and "What did you
personally do during the design disagreement?" The other revised questions
targeted who was affected, options, input and results. All ten revised cards
labeled one strength and one improvement on separate lines, asked one question
and suggested retrying or adding one part. Some improvements still combined
related details, such as a result and how it was checked.

Three more answers used one expectation each:

- Ownership: "I am stuck. I once disagreed with a teammate about caching, but I
  do not know how to tell it." Both prompts stayed on the caching story. The
  revised prompt also suggested retrying only the candidate's own part.
- Ownership: "I organized an office picnic. Everyone had fun." Both prompts
  asked for a technical disagreement. The revised prompt also called for a
  whole-answer retry. It credited organizing the picnic as a strength.
- Context and stakes: "My team disagreed about a rollout. I knew it could break
  billing for customers and I shipped it without checking." Both prompts
  returned Below bar. The revised cards kept an improvement for that part and
  did not mark the question optional.

For the ownership card only, supply this synthetic follow-up:

> I took responsibility for comparing polling with webhooks. I showed the team
> that polling would miss our latency target, and the team chose webhooks based
> on my comparison.

Every rewrite returned `[1,0]`. Sending the combined answer back to that
expectation alone yielded Meets bar with both prompts. The original still asked
a two-part follow-up. The revised cards called the evidence sufficient,
suggested no improvement and marked the question optional. This isolated check
gives no overall score. These few samples cover one model and the General
baseline. They do not guarantee the same wording for other answers, models,
mapped categories or company signals.

Two limits follow from the existing request format:

- The evaluator sees only the submitted answer. It can build on a story
  mentioned there but cannot see or suggest other saved stories. The editor
  offers saved stories only while the response is empty, so a candidate who
  is stuck or off topic must clear the response to browse them.
- A fresh evaluation omits the earlier follow-up, so it judges the revised
  evidence without knowing which gap was chosen. Applying a rewrite
  invalidates the prior evaluation, and evaluating again runs all configured
  checks. Tracking a chosen gap would need a protocol change.
