# Offerbound information architecture

A candidate can start preparing for a Staff infrastructure role months
before a company posts an opening. They should be able to save the company,
practice a design question and collect evidence of their work without ever
creating a job.

**Chosen direction.** Follow the [sitemap](#sitemap-and-ownership) order.
Use Prism Refraction, an adaptive workspace and a personal agent
that works within a task. Support one candidate first. Keep each person's
activity private as more people join.

**Proposal.** The menu labels below the first level, defaults, transitions,
component behavior and journey checks below are recommendations. The visual
values under Prism come from the design study.

## Sitemap and ownership

The first entry in each row opens by default. Each section owns the records
people edit there. A summary elsewhere links to the same record.

| Section | Local navigation | Why open it? |
| --- | --- | --- |
| Today | Daily plan, Readiness | Decide what to do next. |
| Targets | Companies, Roles, Goals | Choose a direction early. |
| Openings | Pipeline, Job detail | Review a posting and prepare to apply. |
| Applications | Status list, Interviews, Offers | Track interview rounds. |
| Experience | Saved resumes, [other areas](#experience) | Reuse evidence. |
| Practice | Plan, Questions, Mock, History, Readiness | Rehearse and assess. |

### Today

- **Daily plan** owns today's order, time blocks and deferrals. Lead with
  one next action, its reason and the time available. Follow with upcoming
  interviews and remaining work. On an empty day offer Add a target and
  Start practice. Neither requires connecting an agent.
- **Readiness** summarizes Practice by goal and skill. Show the latest
  assessment date, count of assessed attempts for the selected goal and
  skill, and a link to those sessions. Use the same filters as Practice.
  Use “No evidence yet” for an unassessed skill. Never infer a low score
  from missing data.
- Moving a rehearsal to tomorrow changes the daily plan. Rescheduling a
  real interview opens Applications. Completing a session in Practice updates
  its linked task wherever the task appears.

### Targets

- **Companies** opens a private shortlist. Add a company by name, using
  shared catalog matches only during lookup. Allow a private unmatched
  entry. A saved interest holds priority, notes and reminders per person.
  There is no catalog browsing destination. Matching the company later
  preserves those private fields and reveals no other person's interest.
- **Company detail** contains Overview, Roles and Interview process.
  Capture expected stages, sources, dates and uncertainties. A role can
  refine the company process. Link to actual rounds in Applications.
- **Roles** lists the candidate's roles across companies. Each role opens
  under its company and can exist without a posting. Removing the last
  role leaves the company on the shortlist.
- **Goals** expresses outcomes such as “Lead cross-team reliability
  design.” Link a goal to zero or more companies or roles and open the
  relevant Practice plan. A broad goal can precede choosing a company.

### Practice

- **Plan** owns the longer preparation sequence, skill priorities and
  suggested repetitions. Schedule one item into Today or start it now.
- **Questions** owns reusable prompts. A generic question can stand alone
  or link to many roles, companies and expected stages. Each can reference
  many questions. Filter by those links without copying prompts. Unlinking
  a question preserves other links and past attempts.
- **Mock** starts a timed or untimed rehearsal. Pick a skill, question
  set or target process. A session records the attempted prompt versions,
  responses, notes and optional timing. Offer Pause and Finish throughout.
- **History** lists sessions, including work logged from external tools.
  Open a session to resume it or inspect its Assessment. Keep a self-review
  distinct from agent feedback. Record criterion, evidence, source, date
  and next exercise. Allow saving an attempt without an assessment.
  When logging external practice or editing an attempt, select a goal
  and a skill explicitly. If either is missing, keep the attempt and any
  assessment in History under Unassigned until both are chosen.
- **Readiness** owns the skill breakdown and assessment history. Drill
  into supporting attempts and schedule a follow-up. Show the selected
  goal, skill and date range on both this view and its Today summary.
  Count each assessed attempt once for its confirmed goal and skill.
  Exclude unassigned and unassessed attempts. Never infer attribution
  from question links, company, role or agent feedback. Reassigning an
  attempt moves its contribution between summaries without duplicating it.

### Openings and Applications

- **Pipeline** collects saved postings. Allow a posting without a prior
  target. Link a matching target without changing its priority.
- **Job detail** opens Posting and Fit. Link to the application, interviews
  and offer in Applications.
  Retain the posting snapshot used for fit. Map each requirement to
  selected facts or explicit gaps. Link a tailored resume version from
  Experience. Record approval, export and manual submission separately.
  Only the candidate's confirmation marks an application submitted.
- **Status list** tracks applications across companies through interviews
  and outcome. Open the company record to edit an application or round.
- **Interviews** and **Offers** aggregate the corresponding job records.
  A scheduled round owns its time, time zone, logistics and private
  debrief. Link a rehearsal from Practice. An offer owns terms, deadline
  and decision. Closing a job keeps its history and target intact.

### Experience

- **Profile** owns contact details, work authorization, links and custom
  fields. **Work Experience** owns employers, roles and their stories.
  See [how to reuse shared records](../README.md#shared-profile-and-work-experience).
  Personal agent configuration lives in account settings.
- **Projects** groups contributions. **Facts** stores individual claims
  with provenance and verification state. Link a fact to its project and
  reuse it in multiple **Stories** with situation, action and result.
- **Saved resumes** owns base documents and tailored versions. Show the source
  facts and a change comparison before approval. Editing an approved
  version creates a draft. Preserve the exact version recorded in Applications
  even if the source story changes.

## Shell and wayfinding

**Desktop.** Place the brand, task agent and account control above the
persistent text links. Give the active section a bold label and a
solid 3 px underline on a flat Canvas background. Follow with
local links, then the page heading and primary action. On detail pages
show the parent trail, for example Targets / Northstar / Roles / Staff
Infrastructure. Keep sibling views close to their record.

**Mobile.** Keep the same order and labels beneath a compact header.
Collapse the account control to a labeled icon. When the links no longer
fit in one row, wrap them into a grid.
Keep the local level separate. Replace its row with a named disclosure
such as “Practice views · History” as soon as the row would wrap. Opening
it shows every sibling in desktop order with the current one marked.
Use the same rule for job detail views. Never require a horizontal swipe
to discover a destination.

**Navigation state.** Give each section, local view and record a direct
link. Use links for destinations and buttons for actions. From Today,
opening an interview selects Applications. Back restores the original day, scroll
position and focus. Preserve filters when returning to a list. On a direct
visit without history, offer the canonical parent. If a record becomes
unavailable, show a safe return link without exposing private details.

**Adaptive workspace.** Use a list or pipeline for scanning and an immersive
conversation for a mock. Keep resume source review and draft sections in
one full-width stack on desktop and mobile. Let candidates expand source
text above the editor without losing edits. At 640 px of available width
or less, stack summary cards and turn the board into a stage-filtered list.
Quiet focus hides the surrounding navigation and decorative motion.
Keep the task name, save
state, essential controls and Exit focus visible. Exit restores the
originating view and draft. For a mock launched from an interview,
return to that round with a link to resume the mock.

## Personal agent and settings

The account menu opens Agent, Usage, Privacy and Appearance from every
section. The task action names its purpose, for example “Assess this
attempt” or “Compare with posting.” Keep the result with that task.

1. **Agent** lets the candidate choose their own provider and model or
   work manually. Offer explicit copy and paste for external tools.
2. **Privacy** controls saved history and deletion. For manual transfers,
   show the destination and exact selected excerpts, including any prompt,
   posting or response. Start with no evidence selected. Let the candidate
   remove items, preview and cancel. A record link grants no access to
   related notes. Reconfirm changes to the selection or destination.
   Place the [automatic intake controls](../README.md#resume-studio)
   above the resume input so candidates see the sharing scope before import.
3. **Usage** shows a receipt per request with task, time, provider, model,
   outcome and separate input and output token counts. Display a reported
   zero as 0 and missing counts as “Unreported.” For example, 800 input
   and unknown output yields a partial total of 800 known tokens. Flag
   incomplete totals and keep raw evidence out of receipts. External
   work without metering has no inferred usage.
4. **Appearance** offers Light, Dark and System plus Live and Still.
   Respect reduced motion by default. Keep focus mode independent of theme.

If a request fails, retain the local draft and offer Retry or Continue
manually. Review proposed changes before saving them. Neither a successful
agent run nor resume approval sends an application.

## Prism Refraction

Use the study's base palette consistently across all sections.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| Canvas | `#f4f5ff` | `#0a0b17` | Page background |
| Panel | `#ffffff` | `#121525` | Work surfaces |
| Foreground | `#191d36` | `#f2f2ff` | Primary copy |
| Accent | `#5543bc` | `#c2b1ff` | Primary fill and active marker |
| On accent | `#ffffff` | `#19142d` | Primary action text |
| Secondary | `#56bef5` | `#50d2ff` | Decorative light |

The proposed solid Accent underline measures 6.64:1 against Canvas in
Light and 10.28:1 in Dark. Keep gradients outside the marker area.
Use the static Prism artwork beside the Offerbound wordmark and for the
favicon. Preserve the crossing curves and negative space in both themes.
Use blue, violet and plum on light backgrounds and cyan, lavender and pink
on dark backgrounds.

Use system sans for controls and reading, monospace for short captions and italic
Georgia for occasional headline emphasis. The study uses 16-28 px shell
padding, a 14 px column gap, 17 px card corners and 20 px hero corners.
Keep refraction behind the Today headline and away from dense work.

### Component inventory

| Family | Components and states |
| --- | --- |
| Shell | Header, section links, local disclosure, breadcrumb, focus bar |
| Today | Next-action hero, daily queue, readiness bars with text values |
| Collections | Filters, company, question list, pipeline card, stage list |
| Detail | Record header, related links, evidence picker, source preview |
| Practice | Prompt, response editor, timer, assessment, attempt history |
| Review | Fit gaps, version comparison, approval control, submission log |
| Agent | Task action, conversation, transfer preview, retry, usage receipt |
| Feedback | Empty state, loading status, save error, recovery link |

### Accessibility checks

- Provide a skip link, named navigation landmarks, one page heading and
  a visible current link with `aria-current`. Pair color with text or shape.
  Verify the bold label and underline still identify the current section
  with all gradients disabled and in forced colors.
- Support keyboard operation, visible focus and 44 px touch targets.
  Announce disclosure state. Escape closes and returns focus to the opener.
  On navigation move focus to the new heading. Provide a stage menu for
  every drag action.
- Check both themes for 4.5:1 normal text contrast and 3:1 large text
  and meaningful controls. Test at 320 CSS px and 200% text size. Switch
  to disclosures before labels clip. Use solid surfaces in forced colors.
- Hide decorative art from assistive technology. Stop it in Still or
  reduced motion. Announce saves and assessment completion politely.
  Avoid reading out every timer tick. Allow untimed practice.

## Journey walkthroughs

These synthetic checks describe expected behavior for design review.

1. **Before an opening.** Save Northstar and link a reliability goal to
   it before adding any role. Answer a standalone failover question.
   Add a Staff Infrastructure role and expected design round later.
   Link the question to that round and Lakefield, then unlink Lakefield.
   Check History after each change. The original attempt and response
   remain intact. Schedule the same question for Today. Expect one
   question, one remaining link and an empty Openings pipeline.
2. **External rehearsal.** Practice the question in a separate editor.
   In Practice / History log the attempt without a goal or skill. Select
   one paragraph for assessment. Cancel the transfer and verify the
   attempt remains. Retry with that paragraph only. Find the assessed
   attempt in Unassigned. Select the Northstar reliability goal alone
   and verify readiness is unchanged. Add the failover skill. Trace one
   new assessed attempt from Today through Practice to the session.
   A separate Lakefield goal stays unchanged. Usage distinguishes a
   reported zero output from an unreported input.
3. **Fit and application.** Save a Northstar opening in Openings. Compare
   the posting with two selected facts. Leave an unsupported requirement
   as a gap. Review the tailored draft in Experience, approve and export.
   Expect the job to remain unsubmitted until the candidate applies on
   the employer site and records submission in Openings.
4. **Interview and debrief.** Open tomorrow's round from Today on mobile.
   Start a linked mock, exit focus and return to the round. After the
   interview save a debrief in Applications and choose one follow-up exercise
   for Practice. Expect the private debrief to stay out of agent context
   and the company's expected process to remain unchanged.
