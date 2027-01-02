# Offerbound

Practice for a company before it has an opening. This first personal-use
slice runs locally with Next.js and TypeScript.

Offerbound application source is licensed under [Apache-2.0](LICENSE).
See the [license scope and third-party terms](docs/licensing.md) for separate
assets, catalog content and user data.

## Run locally

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev` and open
[Offerbound](http://127.0.0.1:3000). No credentials are required.

- **Today** offers **Start practice** on your first visit, which opens a
  sample question. Independent practice shows coverage after your first saved answer.
  You can pause or resume the orbit. With reduced motion enabled, the orbit
  stays still and the playback control is hidden.
- **Targets** lists companies alphabetically within each priority group,
  from High to Low, with Unset last. Search by company name, role title or
  level and combine the search with a status filter. Each row shows up to
  two roles. Search includes all roles, even those behind **+N more**.
  Rows and company pages show a [bundled logo](docs/company-logos.md) when
  the full company name matches one, or initials otherwise.
  Select a company or **+N more** to open its overview, or select a listed
  role to open its **Interview Process**. **All targets** returns to the
  filtered list.
  **Active** and **Archived** keep separate searches and status filters
  until reload. If nothing matches, choose **Clear filters** to reset the
  current view. Saving a target switches to **Active** and clears its filters.
  **Add target** requires only a company name. Optionally enter a role,
  level and priority. Use arrow keys and Enter to choose a local suggestion,
  or type a private name. Capitalization and extra spaces don't make a
  company name unique. A matching suggestion supplies the saved spelling.
  **Save target** opens the company. Choose **Save a role only** before
  entering a company to keep a separate role without a company. These roles
  appear only in **Active** with **All statuses** selected.
  Offer takes precedence over Interviewing, which takes precedence over
  Applied. Recruiter screens count as Interviewing. Accepted and Closed
  are inactive. With no active applications, a company shows Researching
  unless a rejection was recorded. Closing an application alone does not
  count as a rejection.
  A recorded cooldown shows its scope and reapply date, or **Cooldown
  unconfirmed** and the scope if the date is missing.
  Use **Practice** for company questions or **Independent practice** for
  practice outside all targets. Each company and its roles start with no
  goal and unassessed proficiency. Open the workspace to see practice
  coverage. Choose **Add role** to
  type a title or select a suggestion. Your saved titles at this company
  appear first. General suggestions are examples only. Level and location
  are optional and independent of the title.
  Choose **Set a goal** for a company or role
  to set a date, weekly hours or both. Editing either value keeps the same
  goal and its coverage.
  **Edit role** is available until you link a question, opening,
  application or practice work (including a draft) to the role.
  If editing is unavailable, add a separate role to preserve history.
  For the suggested starter area, choose **Start practice**. With a role
  process or schedule in place, the link reads **Starter practice**.
  The readiness link below [Today’s agenda](#applications-and-today)
  returns to the selected focus.
- **Question Bank** lists each private question once, eight per page.
  Search the prompt, details, source, companies, categories and tags, or
  filter by type, company or behavioral category. On narrow screens choose
  **Filters** first. Select a question to see its details, history and
  **Edit question**. Choose **Practice** or **Resume** to open the same
  answer workspace as a company’s **Questions**. The line above the list
  shows where answers are saved. Practice is independent until you choose
  a company. Role-specific questions ask you to choose a role first.
  **Back to questions** restores the search, filters and page.
  **Add question** defaults to all current and future companies here and
  the current company in **Targets**. Clear **All companies** to select
  individual companies. Edits apply wherever that question appears. If the
  current results hide a saved question, choose **View question**, then
  **Restore previous results** to return to them.
  Look below the list for **Other drafts**, **Past questions** and
  **Starter history**. The three infrastructure starter questions open from
  **Today** and a company’s readiness instead of this list. Existing links
  and open answers keep their scope when you switch targets in another tab.
- **Resume** opens the [resume studio](#resume-studio) to manage resume
  versions, reuse profile details and work stories, and export approved wording.

For the starter set, whole-company, role and independent practice have separate
histories. Coverage counts each attempted area once for the current focus
and goal. Viewing a question gives no credit. Attempts saved before setting
a goal stay under **Attempts** on Today, marked **Before goal**. Expand an
attempt and choose **Review assessment requests** to see earlier feedback.
These attempts give no coverage or proficiency credit toward the new goal.
For each area, readiness shows the latest finding from a completed review
that matches the current goal, exact saved response, prompt and current
rubric version. Reviewing the same response again still counts as one
assessed attempt. Reviews of edited excerpts stay in assessment history.
Feedback alone cannot establish independent proficiency.
Retention remains unknown.

## Capture a posting

To see saved postings across companies, choose **Openings** under
**Targets** in the sidebar (**All openings** when
viewing a company). Direct links to `/openings` still work.
Paste a public job URL there, on empty **Today** or in a company's
**Openings** tab.
Pasting a supported link starts reading immediately. A typed URL stays
in the current tab until you press Enter or choose **Save link**.
If another tab selects a target, **Today** keeps the field and any
submission result visible until you leave or reload the page.
Use **Set a target** on your first visit to Today to start without a posting.

Capture supports HTTPS Greenhouse hosted links of the form
`job-boards.greenhouse.io/{board}/jobs/{id}` or the older
`boards.greenhouse.io` host. The browser requests that public job directly
from `boards-api.greenhouse.io`, without credentials, referrer, tracking
parameters, redirects or a model. The board and numeric posting ID form
the canonical source URL. Pasting it again shows the existing record
without another request, even if you saved it manually.
The response ID and hosted URL must agree with the link. Custom career
sites and embedded boards are outside this scope.

A complete posting saves its company, title, plain-text description and
available location. Capture can create a role, so the normalized title
must fit the 100-character role limit. Board listings and **Read job
description** accept titles up to 500 characters. Reading a description
keeps the saved title and role.

The posting determines the company even when you
paste from another company's tab. **Continue company setup** opens the
role’s **Interview Process**.
Company and title matching ignores case and extra spaces. Posting details
stay separate from role preferences, interview stages and runbook entries.

Only enter public links without secrets. Unsupported links stay in this
browser without a network request. If a link is unsupported or the posting
is incomplete, the browser keeps the URL for **Retry** or **Remove link**.
Saving a posting manually clears its retry entry only for a recognized
Greenhouse link. The browser stops reading after ten seconds or 512 KiB.
Capture does not monitor boards or submit applications.

### Check resume fit and tailor a copy

In the [local workspace](#optional-local-agents), choose **Check resume fit**
on a saved opening with a job description. The check uses the saved text
without fetching the posting again. Select a specific saved version and
check the tested default shown from **Settings**.
If the version has no verified stories, confirm the
evidence, approve wording in **Resume** and
[save a new version](#save-and-reopen-a-resume).

Open **Preview exact evidence** before choosing **Approve and send**.
One call shares the job description and every verified story's approved
wording, context, contribution and outcome. Profile and working edits stay
local. Check the shared text for personal details and any rewrite answers
included in the wording before sending.
**Cancel check** stops the review. After cancellation or failure, check the
preview before choosing **Retry**, which sends a new request. Switching
versions clears feedback and unsaved wording edits. A changed or retested
default clears feedback but keeps wording edits until the next successful
check for that version. Fit receipts remain visible
across checks until you close the panel or delete the resume.

Feedback can arrive in stages. Once validated, each quoted requirement earns
1 point for **Supported**, ½ for **Partial evidence** or 0 for **Evidence
missing**. Coverage is the percentage of possible points across up to 12
extracted requirements. Only **Resume** wording counts. **Work Experience**
can show confirmed facts that the wording leaves out.

**Suggested wording** offers one edit per distinct story selected from
the citations, starting with its confirmed contribution and outcome.
The wording must differ from the current text and use only numbers from
the story's verified facts. Review or edit the text and check
**I verified this change. Include it.** for each change you want.
Editing clears that confirmation. When an unchanged story needs evidence to
support a number, review its wording and agree to keep the listed confirmed
answers or restored metrics in the private tailored copy. See
[what backups retain](docs/backup.md#version-2-and-compatibility).
**Save tailored version** creates a
separate resume in **Resume** linked to the opening and base version.
The base and its working draft stay unchanged. The copy retains available
source text for evidence checks, even if you delete the base. Restored
resumes keep saved source blocks and cited lines. The uploaded file stays out.
If you stay in the same review while saving, the copy is selected.
Otherwise, select it under **Saved resume version**. For each version, review the
exact evidence and select **Approve and send** to recheck it.

## Company workspace

**Overview** shows the next scheduled interview above active applications
and roles. Choose **Open round** to see the appointment. When no applications
are active, the roles you’re researching appear before any accepted offers.
Use the priority menu beside the company name to change its ranking in Targets.

**Get started** appears only when the company has no saved roles. You can
save a question there or choose **Add a role**. Saving your first role opens
**Interview Process**. When you return to **Overview**, the role appears
under **Roles** even if you haven't added any stages.

Select a role to open **Interview Process**. Choose **Edit process** to
change a saved process. For a new process, choose
**Build manually** or type a description and choose **Draft with AI**.
Drafting requires a tested default model in
[local agent settings](#optional-local-agents). Check the displayed agent and model
before clicking. **Draft with AI** sends the description and active
interview runbook immediately.
Edit the [interview drafting runbook](runbooks/interview-process.md) under
**Settings > Runbooks**. Saved changes apply to future drafts.
The editor shows verified rounds as they arrive. Some agents return everything
at once. Choose **Following draft** to pause automatic scrolling and
**Follow draft** to resume. **Stop** returns to the description but cannot
recall sent text. When **Use local draft** appears, choose it to stop
the request and edit the rounds recognized locally.

When drafting finishes, check for missing rounds, conflicting counts and
estimated minutes. If the agent cannot finish, the editor can recover a clearly
listed onsite and screening from your description locally. You can type the
list one interview per line under a heading such as “virtual on-site 6 rounds
each 60 mins”. Bracketed focus notes stay with their rounds. If no draft can be
verified, the editor keeps your description and shows the reason. See
[interview drafting](docs/interview-drafting.md) for the rules and limits.
Choose **Add duration**
for missing or unclear times. Only **Save process** updates the role.
Use **Back to description** to revise the text or retry.
**Build manually** reopens manual edits. **Resume AI draft** keeps your
edited AI draft if you go back without editing a new result.

Use **Copy from role** to append another role’s stages and prep notes
from the same company. Review the copy before saving. The two processes
stay independent, and the copy excludes appointments and practice history.

Name each stage and add rounds individually or choose **Paste rounds**
to enter one name per line. Pasted times stay in the name. To add an
optional duration, pick a preset or enter custom minutes.
Expand **Prep notes** on a round to record what to review.
For multiple rounds in a stage, choose **Parallel** or **Flexible**.
Set each round’s type.
Recruiter, Hiring manager, Technical and Cross-functional rounds use
**Other** for practice.

Drag a grip to reorder stages or move rounds within or between stages.
You can also tap the grip or use the keyboard to open its move options.
**Undo** restores the last removal in the draft.
Scheduled rounds and rounds with linked work keep their names and types
and cannot be removed. Choose **Save process** to apply your changes.

Selecting a role narrows preparation. Other company views
include all roles unless you filter questions or browse from a round.
Use **Runbook** to edit company references and their sources for all roles,
alongside signals, examples and private notes. When you approve company
checks for behavioral or system design feedback, the model can receive
these references, sources, notes and examples.

Under **Answer rubrics**,
customize the criteria for each question type across all companies.
To undo a customization, choose **Restore default** and **Save rubric**.
Custom rubrics are for reference only. Automated evaluation does not yet
use them.

In **Questions**, choose **Add question** to save a Behavioral, System
design, Coding or Recruiter Screen prompt. Optionally add a source.
Under **Roles at** the original company, select roles to limit the prompt
there. Remove all role chips to make it company-wide. Other selected
companies see it company-wide.

When adding or editing a question in **Question Bank** or a company’s
**Questions**, use the optional **Categories** picker to search for or
create shared tags. You can select several and remove any with ×.
Only Behavioral questions also offer scoring categories. If a tag has
the same name as a scoring category, choose the entry marked **Shared tag**
to tag the question without changing its scoring.

Combine **Type** and **Role** with a category under **More filters**.
Search by tag or behavioral category. Type a full tag name and press Enter
to select it ahead of partial matches. If a submission matches the
filters but the current question no longer does, look under **Past questions**.
Selecting a role includes company-wide prompts. Choose **Company-wide only**
to exclude role-specific prompts.
**Practice question** opens a behavioral response or a
[system design](docs/system-design-practice.md). Coding and Recruiter
Screen questions can be saved and edited without an answer workspace.

For optional system design feedback, [set a tested default
model](#optional-local-agents). Check one section for coaching or choose
**Evaluate full design** for scores. Review what each request shares
before choosing **Approve and send**.

For round credit, start from **Browse questions** on an expected interview
in **Interview Process**. Your response and diagram save locally as you work.
Return through the same round or standalone role selection and choose
**Resume practice** to continue with the original prompt. If the question's
type or role links changed, look for **Resume** followed by the original
prompt above a company’s questions or under **Other drafts** in Question
Bank. **Submit answer** saves the attempt in **Practice history** under the
question. Standalone attempts stay there
even when you select a role. Changing the target level resumes that level’s
draft or copies your current answer into a separate draft.

To score an unassessed answer later, choose **View submission** in
**Practice history** or **View answer** in the editor’s **History** tab.
Choose **Score this submission** and review the request before approving.
If an older submission has no usable target, choose **Restart from this
version** in **Practice history** to work on a copy. Check the target level
and question versions before confirming a draft replacement. The original
submission and its feedback stay intact.

For behavioral questions, write your answer or choose **Start from a
private story** and confirm the text to copy. For optional feedback,
[set a tested default model](#optional-local-agents). Check the model,
request count and charge notice above **Evaluate answer**, and open
**Preview exact text** to see everything that will be sent. Choosing
**Evaluate answer** starts the requests right away. Choose
**Improve with agent** on a finding to add evidence.
Unsent evidence stays in the editor. Copy it before leaving or returning
to evaluation. Choose **Propose rewrite** to review a separate request.
**Apply rewrite** replaces your answer.
See [Behavioral practice](docs/behavioral-practice.md) for scoring and
history details.

To log practice directly, choose **Practice round** before applying.
Choose **Save draft** to pause
without gaining coverage, then **Resume practice** to continue later.
**Log practice** records an attempt.
Previous and external practice require a source and date and can omit
the response. To reuse a saved attempt, choose it explicitly. Only the
linked round gains coverage. Prompt edits preserve logged work and
starter assessments stay with their original goal.

### Applications and Today

Choose **Find openings** and enter a hosted Greenhouse board URL.
**Search openings** fetches the public board once. Filter by title or
location in your browser. This does not start a
[watch](#local-opening-watches). For other sites, choose **Open careers
site** and add a posting manually. When saving an opening or logging an
application, select a role or create one in the same form.

From the cross-company list, choose **View application options** to open
the saved posting in the company’s **Openings** tab. For a Greenhouse
listing saved without a description, choose **Read job description** to
enable resume fit checks.

Choose **Continue company setup** on a posting to work on its role.
During setup and round practice, **Return to opening** takes you back to
that exact posting, even after a reload. Switching to another role or
starting practice without a role clears the link.

Apply on the employer’s site. Offerbound submits nothing. After applying,
choose **Log application** or use **Record application** on a saved opening
to fill in the title, role and posting. Confirm **I applied externally**.
**Date applied** defaults to today and can be cleared. Record each new
attempt separately, even for the same opening. In **Applications**, each
attempt has its own status, next step and interview schedule. Link a
scheduled interview to an expected round or add a different interview.
If you later link a different interview to an expected round, earlier work
stays with the original interview.

In **Schedule interview**, give interviews in the same application the
same **Onsite group** name to group them. Each interview keeps its own
optional **Recruiter notes**. Expand **Private recruiter notes** in the
application to read them.

Leave **Time zone** on **Browser default** to keep the entered time local
wherever you open the schedule. Choose a zone to keep the interview tied
to that zone. **Next** and **Today** compare appointments chronologically
across zones. Leave the time blank for a date-only interview. It stays
upcoming through the end of that day in the applicable zone.

Open **Applications** in the main navigation to compare companies. The
interview filter matches any round, including earlier rounds. **Not scheduled**
means no interview has been recorded. **Closed** filters application status.
Choose a dated interview to open its application with that round first. Use
**Reschedule** to change its date, time or zone, edit notes, mark it
completed or cancel it. Earlier slots retain their original zones.
A past date alone does not confirm
completion. **Next** marks the earliest upcoming interview, skipping
completed and cancelled rounds and applications marked **Closed** or
**Accepted**. If you see **Check time zone**, the interview stays out of
upcoming recommendations until you resolve its timing. For a skipped or
repeated hour, enter the exact time in UTC or choose another time.
Expand **Other interviews** to see additional rounds.
In the application, **Practice and history** opens the round’s practice
record. If you linked a different round after practicing it, use
**Original interview history** to find the earlier work.

Choose **Add debrief** on the interview to note what came up and what to
practice next. **Save debrief** keeps the note locally with that interview,
even when you reschedule. Each parallel interview has its own note.
Expand **Private debrief** in the application or in **Practice and history**
to read it. Choose **Edit debrief** in the application to revise it.
While an interview is cancelled, its saved note is read-only.
Debriefs stay separate from practice and are never sent to agents.

Check **Mark interview complete** before saving to remove an upcoming
interview from Today’s priorities. Choose **See what’s next on Today**
to find your next action. To reopen the interview, clear **Mark interview
complete** and save the debrief again.

**Back to applications** restores the filter.

When recording or editing an application, optionally choose the saved
resume version you sent, including a [tailored copy](#check-resume-fit-and-tailor-a-copy).
Once saved, the link cannot be changed. Open it from the list or details
to review the exact read-only version in Resume. Closing the preview
restores the list and its filters or the application and selected interview.
Archive a submitted resume to keep its versions accessible. A linked resume
cannot be deleted, even after the application closes.

Add a follow-up date and describe the action in **Next step**. Use
**Mark follow-up done** after completing it.

Today checks all companies using the [device clock](#settings). It skips
interviews and follow-ups for **Closed** or **Accepted** applications.

- **Needs your attention** lists overdue follow-ups and those due today,
  oldest first. Each shows the due date, application status and next step.
  Choose **Review offer** or **Open application** to act on it.
  **You’re caught up** means no follow-up is due, even if you have an
  interview today.
- **Coming up** shows the next interview, even if it’s more than a week
  away, plus other interviews from today through the next six days
  on your device’s calendar. Times show the selected zone or the
  browser’s local zone. Timed interviews
  drop out once their time passes. Tied slots favor drafts, then fewer
  attempts, then saved order. **Open interview** shows the appointment.
  **Open preparation** and **Prepare** go to the round in
  **Interview Process**.
  Completing, cancelling or moving an interview keeps practice history.
- **Pick up where you left off** appears when you have resumable work.
  **Resume draft** opens one of up to two saved practice sessions or
  paused rounds. For a manual entry, choose **Resume practice** on the
  round to continue.

These application handoffs (#37) are part of the workflow in #15.

## Local opening watches

Run `npm run build` and `npm run local` on Node 24. Use the same
[local origin](http://127.0.0.1:3921) and private browser profile each time.
No agent or credentials are needed. In **Targets**, open a company's
**Openings** tab. Select roles, paste its official hosted Greenhouse board
URL (for example `https://job-boards.greenhouse.io/harbor`), choose a
frequency for all selected roles and select **Start watch**. Existing
checkboxes alone never opt in. See the [browser requirements](#storage-limits)
before starting your first watch.
Keep using manual capture for other sources.

Wait for **Watch active** beside **Pause watch** before closing the browser.
Leave `npm run local` running to keep checking while the browser is closed.
The first check is due at activation.
Each successful check schedules the next one from completion
after six hours, one day or one week. A failed or interrupted read
keeps prior matches and schedules a retry after 15 minutes. The service owns
one timer and processes one board at a time. Opening Today does not run a
check. Sleep and service downtime suspend work. On wake or restart each
overdue watch runs once. **Pause watch** or deselect all roles to suspend
checks. To restart, select at least one role and choose **Resume watch**
if you paused manually. Resuming or changing an active watch's frequency
starts a fresh interval.

Each check reads one public list from the fixed Greenhouse API without
credentials or redirects (10 seconds, 8 MiB). Only hosted links for that board
are supported. All words of a followed title must occur in the posting title,
ignoring case and word order. Level and location fields do not filter results.
**Openings** shows the last attempt, last success, next due time and
matches. Already saved postings are excluded. If several roles
match, choose one under **Save under**. **Save match** reads the job details
using the capture limits above and saves the title and link even if details
are unavailable. **Dismiss** hides that posting across future scans.
Watches never send notifications or apply for jobs.

A successful scan refreshes titles and removes postings no longer listed.
If watch settings and exclusions exceed the local 64 KiB request limit,
the browser tries to sync only pauses and deletions. Check whether the
service confirmed them. Other active schedules can keep running, but
results are hidden until the full settings sync. Remove watches or
deselect roles to bring the request under the limit.
Saved openings and dismissals stay in the browser.

If tabs make conflicting edits, review the current browser settings before
choosing **Use this browser’s watch settings** to replace the service settings.
For oversized updates, **Retry pauses and deletions** applies only those
withdrawals. Edits and reloads leave the conflict in place until you confirm
the full settings. The previous schedule can run until the service confirms
the change.

Browser storage keeps the random watch key separate from the plan. If the
key is missing or mismatched, sync stops. Check the profile and site storage
before reloading. Updates must follow the last service revision the browser
acknowledged. If the browser cannot save a confirmation, the service
has still accepted the update. The open tab remembers that confirmation
for the unchanged request. Check available browser storage before leaving.
Only the key, revisions, company ID, board, schedule, followed role IDs and
titles, and excluded posting IDs for those boards go to the loopback service.
It stores these, check times, outcomes and matching public titles, URLs and
role IDs under `~/.offerbound/<port>/watches.sqlite`. Anyone with access to
these local files can read them. No resume, answers or credentials are needed.
If offline, keep the same profile open or reopen it with the service running
to retry. The last synced schedule can continue until changes are confirmed.
Use **Delete watch** for each company and wait for **No watches scheduled**
in the company's **Openings** tab before clearing site data.
Clearing the browser alone loses access and does not stop local checks.
To remove all profiles' watches on a port, stop the service and remove that
port's watch database. Existing browser preferences can sync again on return.

## Settings

Open **Settings** at `/agents`. Preferences are saved in this browser
at this origin. Appearance starts in Light. Choose Dark for a dark theme
or System to follow your device. Resume Studio, the featured row on Today
and the architecture diagram editor follow this choice. Light uses
the Classic Light palette on every page. See the [Classic theme contract](docs/prism.md).
The device clock sets today for goal dates, new round practice entries
and manual openings. For interview timing and priority, see
[Applications and Today](#applications-and-today).
URL imports use the device date when the
posting arrives. Saved calendar dates stay fixed. You can edit weekly hours
without changing a saved goal date even if it is now in the past.
Activity timestamps and the browser tab icon follow device settings.
New company watches start with Daily unless you change the default frequency
in Settings. Existing watches keep their own frequency.
Use **Backup and restore** for a
[partial local export, preview and confirmed restore](docs/backup.md).
General defaults are optional on both download and restore. Start restored
watches separately and authorize agents on the receiving device.
For the separate **Mac target migration test** in gated builds, see the
[synthetic archive guide](docs/mac-target-migration.md).

In **AI usage**, choose a date range to see calls, tokens and estimated
spend for evaluations and Floating Bot chats. See the
[AI usage guide](docs/agent-usage.md) for chat breakdowns, what gets
recorded and how estimates work.

## Optional local agents

Use Node 24 on macOS. Run `npm run build`, then `npm run local` and open
[the local workspace](http://127.0.0.1:3921). For agent help, save practice
attempts and import resumes there. Work saved on port 3000 stays on that
separate origin. Only `npm run local` loads the local runtime.

### Floating Bot

Open Floating Bot from the lower-right Prism launcher. Chat uses the tested
default model in Settings. The cue below the chat header shows which company,
opening or practice question will accompany the next message. You can close
chat with Escape, Close chat or by selecting a control outside the panel.

In Resume Studio, select text and choose **Attach selection**, or paste text
under **Attach excerpt**. Only the excerpt attached to that message goes with
it. **Copy** puts the suggested wording on the clipboard.

Set `BRAVE_SEARCH_API_KEY` in the local server environment to enable automatic
web research on company and opening questions. Web queries use the company
and opening or role labels with a research topic inferred from the message.
The chat shows links to sources the model cites. Résumé chat skips web search.
Keep it on a trusted
personal machine, never behind a proxy, tunnel or port forward. Anyone
with access to this local service could consume CLI usage.

Install the CLIs you want at `~/.local/bin/codex` or `~/.local/bin/claude`.
Sign in outside Offerbound with `codex login` or `claude auth login`.
The connection is to that CLI's current login, so check the active account
before sending. No credentials go into Offerbound. Verified interfaces are
[Codex exec](https://developers.openai.com/codex/noninteractive) 0.167.2
and [Claude Code print mode](https://code.claude.com/docs/en/headless)
2.1.358. Access to individual models varies by account.

A successful test counts only while its connection remains saved.
A failed or canceled retest blocks that model across shortcuts for the
same provider until it passes again, even if you remove the shortcut
that failed. A failed addition does not count as a retest.

1. In **Settings**, choose **Connect Codex** or **Connect Claude Code**.
   Connecting or testing sends a fixed synthetic rollout question, answer
   and rubric through your CLI login and may use your allowance.
   In **Default**, choose a model under a connected provider.
   An untested choice requires **Test and set default**. Use **Setup and
   connection settings** to name, test or remove shortcuts. **Add another**
   creates a separate shortcut to the same CLI login. Account switching
   happens outside Offerbound. Assessments, practice feedback, fit checks,
   scans, manual resume requests and rewrites use this tested default.
   After a change or retest, review sharing again before sending.
   Remove clears that connection and its default, keeping the CLI signed
   in and history intact. Removing the last shortcut disconnects the provider.
   **Settings** opens in the same tab. Use Back to return to your draft.
   If the default is missing or unavailable, choose a tested default in
   Settings. Offerbound does not switch to another model on its own.
2. Save “Pause the rollout.” on A stalled rollout. Expand the saved
   attempt on Today and choose **Assess this attempt**. Edit the copy
   if needed. Check the displayed default.
   Review the question, answer and rubric.
   The assistance label stays local. Choose
   **Cancel sharing** or **Approve and send**. Editing the answer or
   changing the default closes the review. Review sharing again before sending.
3. To reassess, open **Review assessment requests** on Today. Expand
   **Submitted work** and choose **Reuse answer** to start from a previous
   submission. You can edit the copy without changing the saved attempt.
   Compare findings and next exercises across runs. Each run keeps its
   own receipt and any feedback. See [Run locally](#run-locally) for
   how reviews affect readiness.

Cancel stops local processing but cannot recall a sent request. A failed
run leaves the draft editable. Return to Today for manual practice.
If an assessment is unsaved, check browser storage
and choose **Retry saving** before closing or reloading the tab. This saves
the result without sending another request.

Approved text goes to the selected provider over the network, with
task-specific instructions and the CLI's own system context. Provider data
policies and usage limits apply. The local server accepts one call at a time
for up to 90 seconds per call. It uses an empty temporary directory with an output
schema, restricted tool settings and no saved CLI session. See
[the runtime](local/runtime.ts) and [Codex streaming requests](local/codexScan.ts)
for exact flags. Reported cost is a CLI estimate. **Unreported** means
Offerbound received no usable value for that field. Remaining allowance is
unavailable. Receipts show the requested engine. Named connections keep
their names and IDs on local receipts. Offerbound sends neither field to
the provider. Claude model usage must match the requested engine.
Codex does not report the served model in its exec JSON events.

Offerbound uses the
[Codex app server](https://developers.openai.com/codex/app-server/)
for resume scans, fit checks, interview process drafting and system design
feedback. It verifies the provider and model at thread startup and uses a
structured output schema and final-answer deltas. This requires a
compatible CLI and the default file login. The CLI gets a temporary
configuration directory linked to its usual login file. Offerbound never
reads login tokens. Other login stores or managed policies can prevent
these requests.

## Storage limits

Use a private browser profile and synthetic data. Offerbound stores your
company shortlist, role titles, levels, locations, goal dates, weekly hours
and selected focus in localStorage. It also stores prompts, responses,
timestamps, connection choices, assessment copies and receipts there.
The same plan holds company references, other signals, custom rubrics,
question links, interview processes, practice drafts and history (including
diagrams), watch preferences, openings, pending URLs, applications and
schedules.
See [Resume studio](#resume-studio) for resume storage. Anyone with
access to the profile can read this data. Clearing site data erases browser
records. First follow the [watch removal steps](#local-opening-watches)
if you enabled monitoring.
Changing host, port, device or profile opens separate storage.
There is no login or cloud sync. Use one editing tab at a time.
Saving the plan or General preferences and accessing the resume library
require a browser with Web Locks to coordinate tabs during restore.
Close older versions before upgrading. Writing from an older tab can erase
named connections and defaults and make removed engines available for
resume scans again. If you have a v1 plan and no v2
plan, Offerbound reads the v1 plan and writes v2 on the first successful
save, preserving IDs and agent preferences. The v1 copy stays untouched.
Later changes in an older version do not sync into v2.

If another tab changes a role's title, level, location or goal while
you're editing the role or goal, Targets keeps your entries and disables
saving. The same applies when two tabs set or edit the same whole-company
goal.
Copy your entries before choosing **Cancel**, then reopen the dialog
to review the latest values and reapply your changes.

Starter drafts last only while the editor is open. Choose **Save attempt** and
wait for “Attempt saved.” before leaving or reloading. If another tab
changes the role title, level or location, or sets the first goal for your
focus, the editor keeps your response but blocks saving it under the new
role details or goal. Whenever the original focus
becomes unavailable, choose **Move draft to independent practice** and
then **Save attempt** to keep the answer in your independent history.

## Verify the journey

Run `npm run lint`, `npm run typecheck`, `npm run build`,
`npx playwright install chromium` and `npm test`. Playwright starts the
production build on port 3920 in fresh desktop and mobile contexts.
Set `OFFERBOUND_TEST_PORT` to use a different free port.
Find empty and reloaded screenshots under `test-results/`.
See [Application CI](docs/application-ci.md) for hosted checks and diagnostics.
CI simulates provider replies, cancellation timing and failure. With the
local server running and both CLIs signed in, run
`OFFERBOUND_LIVE=1 npx playwright test tests/agents.spec.ts --workers=1`
for real synthetic requests in fresh browser profiles. If you started
the local server with a custom `PORT`, set `OFFERBOUND_TEST_PORT` to that
same port for the live run. The final error response is simulated even
in this mode.

1. Start with an empty profile. Expect **Start practice** without coverage
   or a task list. Open a starter question and return without saving.
   Reload Today and expect the same invitation.
2. Add Cedar Harbor. Expect “No goal yet” and “Proficiency unassessed.”
   Choose **Start practice** for A stalled rollout. Return to Today without
   saving. Expect 0 of 3 for the selected company starter set.
3. Open Incident leadership, enter “Pause rollout.” and save. Reload Today.
   Expect 1 of 3, two uncovered areas and the response under Attempts.
4. Retry with a different response. Expect two attempts and 1 of 3.
5. Save a Capacity planning response and reload Today. Expect three attempts,
   2 of 3 areas attempted and only Data recovery marked “To do.”
6. Add Lakefield and check Today for 0 of 3.
7. The suite also simulates a failed storage write. The draft should remain
   editable and coverage should stay unchanged.
8. Add two roles at Cedar Harbor and give each a different preparation
   goal. Open the first role, start practice and reload. Confirm the role
   and goal are still selected, then enter and save a response.
   Check that only this role gains coverage. Without a matching review,
   proficiency stays unassessed. Switch to the other role to verify zero
   coverage, then return to Whole company to find the earlier attempts.

See the [product foundation](docs/product-foundation.md),
[information architecture](docs/information-architecture.md) and
[PR quality policy](CONTRIBUTING.md).

## Resume studio

Open **Resume** at `/experience`. If your library is empty, the import screen
opens directly. Choose **Start a blank resume** there or **Start blank**
from **Saved resumes**. The blank resume stays in memory until you save it.
If you haven't made changes, **Back** returns to the screen you came from.
You can also navigate away without a prompt or a new library entry.

After editing, **Back** or in-app navigation lets you choose **Keep editing**,
**Leave without saving** to discard the edits, or **Save draft** to keep
them and leave. Save or cancel any unfinished story or skill before saving
the resume. Choosing **Save draft** at the top of the editor keeps it open
and turns on autosave.

To import from **Saved resumes**, choose **Import resume**.
From an imported draft, open **Resume tools** and choose **Import another resume**.
Drop or choose a text PDF (up to 50 pages), Word DOCX,
UTF-8 Markdown (.md or .markdown) or TXT file. To paste instead, choose
**Paste text** if the text field is hidden.
Check the agent, model and sharing notice **before** choosing a file,
dropping it or choosing **Scan text** after pasting. Each action saves a
local original for a separate resume. Edit recognized fields in **Structured**.
Use **Original** to read the source text or choose **Download original**.
Without a [tested default](#scan-a-resume-with-a-connected-agent)
or with **Keep everything local** checked, the import stays private.
Otherwise, the same action authorizes an immediate scan if the recognized
text fits the scan limits.
Files are limited to 5 MB and text to 100,000 characters. Paste text for
legacy .doc files. A local worker reads files. If extraction fails, paste
readable text to keep with the attachment or choose **Remove attachment**.
Profile links can come from labeled fields, visible URLs and Markdown
link targets. Hidden hyperlink destinations in PDF and DOCX files are
not imported.
English and Chinese resumes are recognized. Sections, roles and bullets
stay in their original order. A job heading that cannot be recognized stays
in **Needs review**. See [resume structure](docs/resume-structure.md) for
supported headings and limits.
Images, columns, headers and custom formatting may be missing or
out of order. Paste text for scans, protected or unsupported files.
Saved files stay available byte for byte. Pasted text is saved with
line endings normalized to LF. IndexedDB stores imports and saved drafts
on this origin. Site data includes unencrypted originals, drafts, versions,
shared records, review snapshots, receipts and approved text history.
Use a private profile, one editing tab and synthetic material.
Wait for **Saved in this browser**.
If saving fails, check storage and other tabs, then choose **Retry save**.

In **Structured**, select a section heading to collapse or reopen it.
Longer stories in **Work Experience** start with a preview of up to two lines.
Expand each story separately to read or edit it. With a section or story
heading focused, press Enter or Space to toggle it. Section links and
links in findings open their destinations automatically.

During import and evaluation, **Follow on** opens the section or story
being processed. Scroll or focus a section or story heading to
pause following. Choose **Follow off** to resume.

Use **Archive** to move a resume to **Archived resumes**. Choose
**Restore resume** to return it to the active list. For a resume without
an [application link](#applications-and-today), **Delete resume** asks
for confirmation in place and cancels the active request.
It removes only this resume, its original, draft, versions, receipts, findings and
local export history. Shared records stay intact. Other open tabs discard
this resume and any unsaved edits to it. Delete
[tailored copies](#check-resume-fit-and-tailor-a-copy) separately to remove
their data. Story copies you already confirmed in question practice stay
with that work. Before deleting a source resume, check the
[backup requirements for linked records](docs/backup.md#version-1-contract).
Downloads, clipboard contents and requests already sent are outside the
browser library.

### Save and reopen a resume

Choose **Saved resumes** in Resume to see drafts and saved resumes.
Resume opens this list if you have a saved version, a completed
automatic review or an archived resume, unless a draft has pending edits.
Choose **Continue review** for an unversioned import or **Open resume**
for a versioned one. Reopening saved findings makes no agent call.
On first save, **Save resume** creates version 1 and returns you to the
list with one entry for that resume. For a blank draft, add
content and choose **Save version** to create the first version. Saving
does not approve wording or change shared Profile or Work Experience.

Choose **Open and edit** for a blank resume.
Open **Resume tools** on an import for the version history and advanced editor.
Edits save locally
as you go. **Save version** captures a dated, read-only copy when the
resume name, target company, target role or content differs from the
latest version.
Expand a version under **Version history** to read it without changing
the working draft. Approved text history is separate. If a version save
fails, check storage and retry. After a conflicting write, copy any local
edits before reloading to inspect the other tab's changes.

To read an exact saved version, use
`readVersion(resumeId, versionId)` in [resume/store.ts](resume/store.ts).
Both IDs are stable within the browser library. Use the resume's `id` and
the chosen entry's `versionId` from `draft.versions`. The lookup returns
a detached copy with name, save time, optional target company and role,
template (including private Profile) and companies with roles and stories,
plus the base version and opening references for tailored copies.
A missing pair returns `undefined`.
Never fall back to the latest draft. Storage errors reject the read.
Treat all fields as private, including source excerpts and proposals.
Reading a version grants no permission to share it or evaluate Profile.
For submitted versions, see [Applications and Today](#applications-and-today).
For backup coverage and limits, see [local backup and restore](docs/backup.md).

Open a saved version or follow a submitted resume link. Choose
**Download full resume (.txt)**, **Download PDF** or **Download Word (.docx)**.
If the version contains only private story facts, the only download
available is an empty TXT file.

All three downloads use the selected version, including private Profile
fields and any unverified wording. Check the file before sharing it.
**Story details** are separate from downloaded wording. Downloading does
not approve stories or change the draft, original or submission.

The browser generates PDF and Word files locally without an agent.
Both use a single-column Offerbound template and a generic versioned
filename. PDF embeds subsets of locally packaged Noto Sans and Noto Sans SC
(SIL Open Font License). If a character is unavailable, use Word or TXT.
Word paragraphs are editable and use fonts available on the reader’s
device. Line and page breaks can vary.
Downloads keep the section order and headings of the imported resume.
Neither format reproduces its visual layout.

**Compare versions** shows resume text and story facts side by side
when versions differ. **Restore as draft** replaces the
working draft after confirmation and leaves every saved version intact.
**Duplicate for a role** copies the selected version and original to a
new draft with its own name, optional company and role. The duplicate
keeps the wording but omits separate rewrite answers and restored metrics.
If a number depends on that evidence, the copied story needs supporting
facts and new approval. Delete duplicates separately.

### Shared Profile and Work Experience

This browser stores one shared profile and a collection of roles.
Updating shared records leaves saved resumes, versions and submissions
intact.

Imported resumes have no shared copy or update actions.
In a blank resume, **Use current shared profile** lets you review and
replace the draft profile, including links and custom fields. **Copy from
Work Experience** adds a role and its stories. To copy in the other direction,
choose **Update shared profile** or **Save role to Work Experience**.
You can confirm either change locally before saving a blank resume.
The shared records remain even if you leave without saving the resume.
For a saved draft, wait for **Saved in this browser**. If another tab has
changed the draft, copy any unsaved edits and reopen it before sharing.

Role copies start without approvals. Check the wording before sharing a role.
It can include answers you supplied during a rewrite. Source excerpts and
separate confirmations stay with the original resume.

For a new story choose **Write it yourself** or **Guide me**. Guided wording
combines your situation and action with any result you supply. Edit it
before choosing **Save story**. Leaving the form discards unsaved wording.

### Scan a resume with a connected agent

Scans show the [tested Settings default](#optional-local-agents).
Check the model and scope under **Scan options and limits** before choosing
a file, dropping it or selecting **Scan text**. Import uses one extraction
request. Profile stays local. After extraction, open **Evaluation details**
in **Structured** to check the model, runbook version and limits. Review the
text and request count before choosing **Evaluate resume** to send it.
Evaluation excludes Profile but sends eligible text from other sections as
written, including email, phone or social details repeated there. Text with a
[recognized Chinese contact or identity label](docs/resume-structure.md#recognized-forms)
stays local. The agent is instructed to ignore contact details and evaluate
resume substance.
The result opens with an **Overall assessment**, up to three **Fix first**
priorities and passages **Worth keeping**. Section findings follow, then
**Facts to confirm**. See [Resume evaluation](docs/resume-evaluation.md) for
the format and its limits.
**Retry unchecked** requests missing results and a new full report. It may
resend supporting context and verified results.
For role feedback, choose **Guide me through this role**.
Review the sharing notice, confirm or skip questions, then choose
**Check selected changes**. The check also covers the resume Summary and
sends other roles and skills as its evidence. Review the result before
choosing **Apply selected changes** to update the working draft. If Summary
has a gap or was not rechecked, the button reads **Apply anyway**.

In **Settings > Runbooks**, edit **Resume evaluation** or **Story rewrite**
in Markdown. Keep personal details out of the rules sent to the agent.
**Save changes** creates a version for future requests. Earlier findings
keep their original rules.

#### Scan a saved original in Resume tools

If the default changes, is retested or becomes unavailable while the
form is open, sharing turns off and **Include Profile** resets. Review the
new destination before clearing **Keep everything local**.
To scan a saved original from **Resume tools**,
open **Scan saved original** or **Connect or resume scan**. Test a
connection in Settings if needed, set the default and return with Back.
Clear **Keep everything local** if checked, review the scope and choose
**Start scan**.

This saved-original scan can use up to two calls against your allowance, one for
extraction and one for review. Scanning sends recognized skills,
experience, education, summary, projects,
awards, certifications and languages. Personal details embedded in those
sections may travel too. Profile stays local unless you check **Include
Profile** before this scan. This shares recognized name, email, phone,
location, explicit work authorization and links for extraction only.
Without a clear Experience heading, the scanner can mistake a personal
headline for a role or skip a real job. It can also split a wrapped bullet
or join separate statements, especially near abbreviations. Use local mode
and manual excerpts for finer control.

The editor shows unverified values inside each selected card. Claude Code
streams structured tool input. For Codex login requirements, see
[Optional local agents](#optional-local-agents). Providers can batch
fields or return only a final answer.

The editor follows the active card and then the evaluation. Scroll or
focus a field to pause, then choose **Follow scan** to resume. A local baseline
checks the first complete, source-validated story that cannot be a
prefix of another submitted contribution during streaming.
After extraction, the same agent can receive one Overall review request
using the resume’s current saved runbook, initially **Resume review v1**.
Only validated experience goes into the review. Profile stays out.
The review requires at least one story, a complete match for the sent
stories and at most 14,000 characters of evidence. **Partial review**
means some experience may have stayed local. Check the validated story
count against your original, since the scanner can miss jobs.
Batched output may leave no time for a preliminary check.
Only a completed, validated automatic review persists with the draft.
Editing during evaluation stops the review. Later edits keep the original
finding and runbook version for reference. Use the manual runbook below
to review edits.

Only a validated final extraction updates the draft. Check names, dates,
grouping and every claim. **Stop scan**, connection changes and invalid
output discard provisional fields. Saved results and edits remain.
Retry through **Scan saved original** or **Connect or resume scan**.
Extraction uses the original resume excerpts. Before **Start scan**, check
the runbook version and criteria shown for review. If you saved new rules,
the review sends those rules with the validated experience. Unsaved rule
edits stay local. A completed new evaluation keeps the previous baseline
under **Earlier scan**.
After editing resume content, use the manual tools below or import the
original as a new draft to scan again.

Use clear role blocks with complete contributions, up to 80 stories.
Extraction can send dated project headings and tool lists along with
the role they describe. They provide context and do not count as stories.
Check the original for context before using a nested bullet on its own.
Oversized fields stay local. If the layout is unclear, check unassigned
text and correct it locally.

### Edit and evaluate

For an import, open **Resume tools** for the manual workflows below.

Edit links and custom fields under Profile, or update Summary, Skills,
Education and custom sections locally. In **Skills**, select a tag to edit
it or choose **Add skill**, enter an optional category and choose **Save skill**.
Use **Add education** for each school. Existing education text stays editable.
Open **Review source matches and unassigned text** to compare suggestions
with the imported text, including lines left unassigned. Headings, roles,
promotions, dates and columns are best-effort matches. If a saved draft
has no companies and matches are available, choose **Find roles in saved
text** to add them without replacing your profile. Reimport the original file to
retry PDF column extraction. Correct mistakes and add missing details. Only
explicit work authorization wording is copied. Profile fields stay outside
evaluation. Existing free-form contact notes appear under custom fields.
Add role locations and dates or mark a role **Present**. Use **Add role
or team** within a company and **Add story** for more contributions.
**Export TXT** under Approved wording includes only approved stories.

**Extract stories** and **Evaluate with runbook** use the tested Settings
default. Before each call, Offerbound checks that the draft is saved and
current. If another tab changes it, reopen the draft and preview the
remaining requests again. If the default changes or is retested, choose
**Preview requests** again before sending.

1. Choose **Keep everything local** and paste “EXPERIENCE”,
   “Northwind | Engineer” and “Built tests.” on separate lines.
   Check the detected company, role and story. Use **Add company** for
   missing employers. Edit the contribution and wording as needed.
   Detected stories still need a matching source excerpt after edits.
   Keep each number with its sign, unit and qualifiers in the excerpt.
   Unknown outcomes can stay empty. Confirm the evidence and
   approve the wording. Export TXT or copy it into the original layout.
   Editing the role or story reopens approval and keeps prior exports.
2. For an imported resume, choose **Extract stories** on the local server.
   No excerpts are preselected. Suggestions use recognizable English or
   Chinese headings or job titles and evidence. Choose or paste an exact role
   excerpt with dates or location as applicable, followed by narrative or
   bulleted work.
   Keep wrapped bullets and their quantities together. Leave contact
   details and URLs outside the excerpt. If the layout prevents
   selection, use **Add company** to enter stories manually.
   Choose **Preview requests** and check the model and every call before
   **Approve and send**. Selected text goes to the provider, including
   any contact details the filters miss. Review costs and provider terms first.
3. Each excerpt makes one call. Claude Code may preview unverified fields
   as they arrive. Codex exec signals when a turn starts and shows text
   only when the call completes. Temporary fields disappear on failure or
   cancellation.
   Only completed, validated responses become proposals or findings.
   Open a company while another call runs and edit a story.
   Cancel or trigger an invalid result. Earlier cards and edits remain.
   Check the excerpt and wording yourself. Keep imported proposals tied to
   their original company, role, team, dates and source block. Add a new
   story for a different claim. Numbers in extracted wording need support
   from the context, contribution or outcome. These checks cannot establish
   that every claim is true.
4. Choose **Evaluate with runbook**, set role and level, and select stories.
   Switching modes, canceling sharing or sending clears the selection.
   Check the preview for role details (including location) and draft wording.
   Stories with a contribution can be evaluated before export approval.
   Each review makes three calls over the same selection for scope, impact and
   overall structure. Findings retain the reviewed snapshot. Each request
   has its own receipt. Summary generation, skills generation and
   rewriting the original document are outside this workflow. For a specific
   opening, [check resume fit](#check-resume-fit-and-tailor-a-copy).

### Review a story and revise its wording

In the advanced editor, open **Resume evaluation runbook** to edit Scope,
Impact and Overall for this draft. **Save new version** keeps the earlier
rules and findings.
**Rerun evaluation** prepares a general review when there is no target.
Each rerun starts with no stories selected. Select the stories to share,
check the default and the exact prompts before sending.
Edits during review stop outdated results. Earlier completed checks remain.
If you scroll away during a manual review or rewrite, choose **Follow review**
or **Follow rewrite** to resume following progress.

Open a company to see feedback beside its story. If a quote cannot identify
one story, it stays in the review summary. If you change the runbook or
any reviewed story, rerun evaluation for fresh feedback.
**Help me rewrite** asks about the missing evidence. Write one complete
sentence and check the displayed default before approving the rewrite.
Check **Review exact request** for personal details. One call shares the
story facts and current wording, quote, answer, role, level and versioned
criteria. Profile fields and other stories stay local.

Before rewriting an imported story, use **Show original resume**
to review the full import locally if available. Correct missing qualifications
and confirm that the facts stand on their own. For a rewrite,
the facts must match complete, consecutive passages from the cited role.
Keep context, contribution and outcome in source order. If you correct a
fragment, rerun evaluation. Include any additional qualifications in your
answer.

Backups omit the full original. After restore, check your own document for
missing qualifications before approving an imported story.
Approve it again for approved text
and save a new version for fit and tailoring. To rewrite it, add a new story
with complete facts you can verify.

When **Current wording** appears, include any qualifications that still
apply in your answer and confirm you reviewed the text. This matters after
a restore or duplication. The new wording replaces the old text, and
restored metrics never count as earlier answers.

When earlier confirmed answers are available, review them before sending
them with your new answer. Confirm the facts and choose **Approve and draft
rewrite**. The proposal keeps context, contribution and outcome
together, followed by earlier answers and then your new answer. The agent
checks the wording against all three criteria. **Dismiss proposal**
leaves the draft alone. Until you apply a proposal, your answer stays
in the current editor session. **Apply to working draft** saves the wording
and confirmed evidence locally and reopens approval. Verify the claims
yourself before approving. Saved versions, application submissions and
shared records remain unchanged.

Check ambiguous numbers before approving. In `20+ $1M deals`, the plus
qualifies the deal count, just as in `20+ 5-star reviews`. Offerbound reads
`20+$1M` and `$20K+ $5K` as addition. It uses spacing and currency symbols
to make this distinction. Write out the meaning if the notation is unclear.

Open **Confirmed evidence** to see the answers supporting the wording,
including any new numbers. After restore, this shows only supporting metrics
when available. Editing the context, contribution, outcome,
source excerpt or wording clears that evidence from the draft.
