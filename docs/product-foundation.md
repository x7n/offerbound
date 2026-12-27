# Offerbound product foundation

Offerbound helps a candidate answer three questions. What should I work on
today? What can I demonstrate for this role? Which claims can I stand behind
when I apply?

This is the master product specification for a standalone responsive web app.
The decisions below define intended behavior. The release proposal is open for
prioritization. All examples are fictional.

## Career goal and scope

The first candidate wants a Staff infrastructure role and starts before any
suitable vacancy exists. A career goal records role family, level, desired scope
and constraints. A target pairs a company with that goal and the preparation it
calls for. A job represents a particular opening with its own requirements,
stage and next action. A target can have zero or many jobs. Closing one job
leaves the preparation history intact.

Start with one candidate on desktop and mobile. Treat every private record and
file as belonging to a candidate from the beginning. Future users must be able
to pursue different goals at the same companies without seeing one another's
activity.

## Where work happens

- **Today** answers what to do next. Show a reason for each suggested action,
  such as a due recall attempt or an upcoming screen. Let the candidate choose,
  defer or dismiss it.
- **Targets** connects a career goal to companies and expected interview areas.
  Select one company or prepare across a set. Label assumptions and their
  sources so expectations can be corrected.
- **Practice** holds questions, attempts, feedback and follow-ups. Work here or
  record an external session. Return to the evidence behind a recommendation.
- **Jobs** tracks openings from discovery to outcome. Compare a posting with
  experience, tailor materials and record what happened after applying.
- **Experience** stores reusable facts, project stories, supporting evidence and
  approved resume wording. Correct a fact here and identify affected drafts.

### Interaction decisions

The **Prism Refraction** study sets the visual direction. Keep the working
surface quiet, with restrained spectral accents for focus and selection. Use
text and shape alongside color. Preserve readable contrast, keyboard focus and a
clear primary action.

Adapt the layout to the task. A practice session can fill the screen with
conversation. Job tracking needs a pipeline with a focused detail view.
Follow the [adaptive workspace guidance](information-architecture.md#shell-and-wayfinding)
for resume review. Preserve the selection, scroll position and unsaved work
across layout changes. Keep agent assistance attached to the task.
A candidate can finish a manual task without opening a conversation.

## Evidence and preparation

A preparation scope combines the goal, selected companies and relevant interview
areas. Show shared requirements once in the combined view and retain each
company's context. Evidence can support multiple targets when the skill and
assessment criteria match. Do not transfer credit for a company-specific
requirement without supporting evidence.

Keep three questions distinct and show the underlying attempts for each.

- **Coverage** asks which in-scope areas the candidate has attempted. Show the
  denominator and uncovered areas. Viewing a prompt alone does not count.
- **Demonstrated proficiency** asks what the candidate actually showed against
  explicit criteria. Record the prompt, response or artifact, date, evaluator,
  rubric version, criterion findings and assistance context. Mark missing or
  insufficient evidence as unassessed. A weak rating requires observed evidence
  of a shortfall.
- **Retention** asks what the candidate can still demonstrate after a delay.
  Link a later recall attempt to prior evidence. Until a comparable follow-up
  exists, show retention as unknown. A due date alone says nothing about
  forgetting.

Preserve the rubric version used for each evaluation. When criteria change, keep
the original result and label any new assessment separately. Avoid comparing
incompatible scores. Distinguish hints or solutions received during an attempt
from feedback requested after submission. Preserve the submitted answer before
coaching. An assisted solution cannot establish independent performance.

External practice can be recorded with its source, date, topic, assistance and
optional notes or artifacts. A self-reported attempt can contribute to coverage.
Without enough evidence to assess a criterion, leave it unassessed. Manual entry
and explicit imports do not imply continuous synchronization.

## Candidate control and trust

### Experience and applications

Store structured facts separately from generated prose. Each resume claim must
trace to saved facts and receive candidate approval before export. Show
supporting facts next to proposed wording. Ask for missing details or omit them.
Never infer ownership, scale, titles or metrics. Invalidate approval for
affected wording when a fact changes and require review again.

A fit check maps each job requirement to evidence, gaps or uncertainty. Missing
documentation is a reason to ask a question. It cannot establish that the
candidate lacks the skill. Export approved versions to PDF or Word. The
candidate submits applications externally and records submission manually.
Exporting a resume never advances the application stage.

### Agent and usage

Let the candidate bring their own agent. Start from a named task such as
reviewing one answer or tailoring a resume. For manual tasks, show the destination and selected
evidence before sharing. Allow removal or cancellation. Share only the approved
selection. Treat returned content as a proposal subject to the same evidence and
approval rules as any other draft.

For [automatic resume intake](../README.md#resume-studio), disclose the
tested model, shared categories and optional local mode before file
selection, drop or paste. This action starts extraction and authorizes
one review of validated experience. Keep Profile local unless the
candidate opts into sharing it for that extraction.

Track usage by task and category, such as practice feedback, fit analysis or
resume tailoring. Show provider-reported units and cost where available. Mark
unavailable data explicitly, including for external sessions. Label partial
totals and keep missing values distinct from zero. Manual work remains available
if an agent fails or is disconnected.

### Data boundaries and architecture

Use one Next.js and TypeScript codebase with Supabase for authentication,
Postgres and file storage. Enforce candidate isolation on records and files.
Route app-initiated AI calls through one module for consistent evidence
selection, approval and usage handling.

Maintain the public catalog in a separate GitHub repository as small,
PR-reviewed YAML files. Consume the latest released catalog and retain the
version referenced by historical work. Public content can include reusable
questions and rubrics. Goals, targets, job activity, resumes, answers,
evaluations, usage and progress stay private. No candidate activity writes back
to the catalog.

Accept pasted postings first. Later board watching can use supported Greenhouse,
Lever and Ashby feeds. Keep discovery separate from applying.

## Example journeys and acceptance evidence

### Prepare before a vacancy

A candidate chooses Staff infrastructure and targets Cedar Harbor and Lumen
Vale. Both expect incident leadership. Only Cedar Harbor expects capacity
planning. With no jobs saved, Today can still suggest an incident exercise.
After one relevant attempt, the combined view shows one of two areas covered.
Both company views link to the same attempt. Removing Cedar Harbor from the
filter changes the denominator to one without deleting history.

### Distinguish practice from proof

The candidate logs an external incident drill with no answer attached. Coverage
advances, proficiency is unassessed and retention is unknown. In a recorded
retry, the candidate proposes a rollback but misses the rubric's required safety
check. The evaluator cites the omission. A hint during the retry is recorded.
Coaching after submission leaves the original answer intact. A later unaided
attempt can demonstrate recall against comparable criteria.

### Apply with a defensible resume

A Cedar Harbor role opens. The candidate pastes it, links the target and asks
their agent to compare the posting with one selected migration story. An
unrelated project stays private. The agent suggests a 40% latency reduction
without a source. The candidate removes the number and approves only the
supported wording. Usage is marked unavailable if the agent reports none. The
job remains open after export. Only the candidate records applying.

## Proposed MVP and sequencing

The [local preparation workflow](../README.md) precedes the broader MVP.
The established build order for the MVP is tracker, resume tailoring, fit checks,
question bank expansion, then board watching. Evaluate tailoring and fit early
with consented resumes in a private setting. Keep repository fixtures synthetic.

For the first usable release, propose a thin path through all five areas. Start
with one goal, multiple targets, manual jobs and a Today list. Add a fact-backed
draft, approval and a requirement comparison. Include manual external practice
logging and evidence review before investing in a large question bank. Support
explicit handoff and return of selected context for an external agent. Defer
direct provider integrations, automated scheduling and feed ingestion.

Validate the release by walking the three journeys above on desktop and mobile.
Open decisions include the initial rubric scales, recall intervals, supported
agent exchange formats and the format for full resume exports. The
[resume studio](../README.md#resume-studio) covers story exports.

## Non-goals

Exclude scraping, automated submissions, invented experience, guaranteed hiring
predictions and a single readiness score. The first release does not require
team collaboration, a built-in replacement for external practice tools or
automatic synchronization with them.
