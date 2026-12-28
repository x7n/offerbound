# Offerbound

Practice for a company before it has an opening. This first personal-use
slice runs locally with Next.js and TypeScript.

## Run locally

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev` and open
[Offerbound](http://127.0.0.1:3000). No credentials are required.

- **Today** offers **Start practice** on your first visit. Browse questions
  freely. Independent practice shows coverage after your first saved answer.
  You can pause or resume the orbit. With reduced motion enabled, the orbit
  stays still and the playback control is hidden.
- **Targets** lets you search by company name or role title. The filter
  stays in memory as you navigate and clears on reload or when you save
  a role-only target. Choose **Add target** and use arrow
  keys and Enter to choose a local suggestion, or type a private name.
  Capitalization and extra spaces don't make a company name unique.
  New company names matching a suggestion use its spelling when saved.
  **Save target** opens the company with an optional role. Leave the
  company blank to keep a role-only entry on the shortlist. It stays
  separate even if you later add the same title to a company. Cancelling
  **Add target** returns you to the shortlist. To attach a role later,
  choose **Add role** on a saved company in the shortlist. Cancelling
  **Add role** leaves the company overview open.
  Use **View company** to reopen the overview or **Practice** to
  browse questions for the whole company. Choose **Independent practice**
  to practice outside all targets. Each company and its roles start with
  no goal and unassessed proficiency. Starter coverage appears in Targets
  when you set a goal or save a starter answer. Choose **Add role** to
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
  The link above Today's practice card returns to the selected focus.
- **Practice** offers three original infrastructure questions. Each covers
  one area of the same starter plan for every company. These are practice
  suggestions, not claims about a company's interviews. Today and the
  question list opened from the Practice tab follow your current selection.
  Links for a specific focus and drafts already open keep their original
  focus even if you switch targets in another tab. If a switch fails while
  Practice is opening, check the focus above the questions before answering.
- **Experience** opens the [resume studio](#resume-studio) to organize
  work stories and export approved wording.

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

Open **Openings** to see saved postings across companies. Paste a public
job URL there, on empty **Today** or in a company's **Openings** tab.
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
available location. The posting determines the company even when you
paste from another company's tab. **Continue company setup** opens the
company overview with the role selected.
Company and title matching ignores case and extra spaces. Posting details
stay separate from role preferences, interview stages and runbook entries.

Only enter public links without secrets. Unsupported links stay in this
browser without a network request. If a link is unsupported or the posting
is incomplete, the browser keeps the URL for **Retry** or **Remove link**.
Saving a posting manually clears its retry entry only for a recognized
Greenhouse link. The browser stops reading after ten seconds or 512 KiB.
Capture does not monitor boards, assess fit, tailor resumes or submit
applications.

## Company workspace

In **Overview**, choose a role and **Edit process**. Add ordered rounds
or a parallel or flexible group. Use the arrow buttons to reorder stages
and interviews. A round with linked work or a schedule stays in the process.
Use **Runbook** for company-wide signals, sources and private notes.
In **Questions**, link a behavioral, system design or coding prompt to
several roles or leave it available to all. The Overview selection only
narrows preparation. The other four views include every role.

Choose **Practice round** before applying. Choose **Save draft** to pause
without gaining coverage, then **Resume practice** to continue later.
**Log practice** records an attempt.
Previous and external practice require a source and date and can omit
the response. To reuse a saved attempt, choose it explicitly. Only the
linked round gains coverage. Prompt edits preserve logged work and
starter assessments stay with their original goal.

The company’s **Openings** tab also saves manual postings and watch
preferences. Automatic monitoring and notifications are unavailable. After applying
externally, confirm submission in **Record application**. Nothing is
submitted by Offerbound. In **Applications**, update the status and next
step or schedule a linked or different interview. If you later link a
different interview to an expected round, earlier work stays with the
original interview.

On Today, choose **Open preparation** to return to the recommended
round in Overview. Both views prioritize the selected role's earliest
interview scheduled for today or later. Cancelled interviews and
applications marked **Closed** or **Accepted** keep their history but
no longer affect scheduling priority. For tied dates or unscheduled
expected rounds, saved drafts come first, then rounds with fewer attempts.

## Settings

Open **Agents** to reach Settings at `/agents`. General saves preferences
in this browser at this origin. Appearance follows the system unless you
choose Light or Dark. The Resume Studio and Today hero keep their dark
canvases. The workspace time zone defaults to the device time zone. It
sets today for interview priority, new round practice entries and manual
openings. URL imports use the workspace date when the posting arrives.
Saved calendar dates stay fixed. Activity timestamps and the browser tab
icon follow device settings.
There is no automatic watch schedule, global cadence, backup or restore yet.

## Optional local agents

Use Node 24 on macOS. Run `npm run build`, then `npm run local` and open
[the local workspace](http://127.0.0.1:3921). For agent help, save practice
attempts and import resumes there. Work saved on port 3000 stays on that
separate origin. Only `npm run local` loads the local runtime.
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

1. In **Agents**, name a connection and choose a model. Connect and Test
   send a fixed synthetic rollout example and may use your allowance.
   A successful connection saves the requested engine. **Add another**
   creates a separate named shortcut to the same CLI login. Account switching
   happens outside Offerbound. **Set as default** preselects a connection
   and engine for newly opened practice assessments. See
   [resume scan selection](#scan-a-resume-with-a-connected-agent) for
   separate sharing controls.
   Remove clears that connection and its default, keeping the CLI signed
   in and history intact. Removing the last shortcut disconnects the provider.
   **Agents** opens in a new tab from an editor or while you have an
   unsaved posting URL on **Today** or **Openings**.
2. Save “Pause the rollout.” on A stalled rollout. Expand the saved
   attempt on Today and choose **Assess this attempt**. Edit the copy
   if needed. You can override the connection and engine for this assessment
   without changing the default. Review the question, answer and rubric.
   The assistance label stays local. Choose
   **Cancel sharing** or **Approve and send**. Editing the answer or
   changing engines closes the review. If the plan changes in another tab,
   select the destination and review again.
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
[the runtime](local/runtime.ts) and [Codex upload scans](local/codexScan.ts)
for exact flags. Reported cost is a CLI estimate. **Unreported** means
Offerbound received no usable value for that field. Remaining allowance is
unavailable. Receipts show the requested engine. Claude model usage must
match it. Codex does not report the served model in its exec JSON events.
Codex upload scans verify the requested provider and model at thread startup.

## Storage limits

Use a private browser profile and synthetic data. Offerbound stores your
company shortlist, role titles, levels, locations, goal dates, weekly hours
and selected focus in localStorage. It also stores prompts, responses,
timestamps, connection choices, assessment copies and receipts there.
The same plan holds signals, question links, interview processes, practice
drafts and history, watch preferences, openings, pending URLs, applications
and schedules.
See [Resume studio](#resume-studio) for Experience storage. Anyone with
access to the profile can read this data. Clearing site data erases it.
Changing host, port, device or profile opens separate storage.
There is no login, cloud sync or backup. Use one editing tab at a time.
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

Open **Experience**. If you see the saved list, choose **Upload or paste
resume**. From an open draft, choose **Import another resume**.
Drop or choose a text PDF (up to 50 pages), Word DOCX,
UTF-8 Markdown (.md or .markdown) or TXT file. You can also paste text.
Check the agent, model and sharing notice **before** choosing a file,
dropping it or pasting into the empty resume field. Each action saves a
local original and starts a scan immediately if a tested model is
selected and the recognized text fits the scan limits. For a private
draft choose **Keep everything local** first, or **Start a blank resume**.
Files are limited to 5 MB and text to 100,000 characters. Paste text for
legacy .doc files. A local worker reads files. Use **Show original resume**
to inspect reading order. If extraction fails, paste readable text to
keep alongside the attachment or choose **Remove attachment**.
Profile links can come from labeled fields, visible URLs and Markdown
link targets. Hidden hyperlink destinations in PDF and DOCX files are
not imported.
Images, columns, headers and custom formatting may be missing or
out of order. Paste text for scans, protected or unsupported files.
Saved files stay available byte for byte. Pasted text is saved with
line endings normalized to LF. IndexedDB stores each import or blank draft
on this origin. Site data includes unencrypted originals, drafts, versions,
review snapshots, receipts and exported text history. Use a private profile,
one editing tab and synthetic material. Wait for **Saved in this browser**.
If saving fails, check storage and other tabs, then choose **Retry save**.
**Delete resume** asks for confirmation and cancels the active request.
It removes only this resume, its original, draft, versions, receipts, findings and
local export history. Other open tabs discard this resume too. Downloads,
clipboard contents and requests already sent are outside the browser library.

### Save and reopen a resume

Choose **Saved resumes** in Experience to see drafts and saved resumes.
Once a version or completed automatic review is saved, Experience opens
this list unless a draft has pending edits. Choose **Continue review**
to reopen an import and any saved findings without another agent call.
From the scan screen, **Save as a resume** creates version 1 and returns
you to the list with one entry for that resume. For a blank draft, add
content and choose **Save version** to create the first version. Saving
does not approve wording or change shared Profile or Work Experience.

Choose **Open and edit** and update the working draft. Edits save locally
as you go. **Save version** captures a dated, read-only copy when the
resume name or content differs from the latest version.
Expand a version under **Version history** to read it without changing
the working draft. Approved text history is separate. If a version save
fails, check storage and retry. After a conflicting write, copy any local
edits before reloading to inspect the other tab's changes.

For future application, fit and backup work, use
`readVersion(resumeId, versionId)` in [resume/store.ts](resume/store.ts).
Both IDs are stable within the browser library. Use the resume's `id` and
the chosen entry's `versionId` from `draft.versions`. The lookup returns
a detached copy with name, save time, template (including private Profile)
and companies with roles and stories, or `undefined` for a missing pair.
Never fall back to the latest draft. Storage errors reject the read.
Treat all fields as private, including source excerpts and proposals.
Reading a version grants no permission to share it or evaluate Profile.
Deleting the resume removes these copies. Application retention and
backup restore are separate future work.

### Scan a resume with a connected agent

Scans initially select the most recently tested eligible provider and
model. A successful test counts only while its connection remains saved.
A failed or canceled retest blocks that model across shortcuts for the
same provider until it passes again, even if you remove the shortcut
that failed. A failed addition does not count as a retest.

If no model qualifies or another tab invalidates your selection, the
scan stays local and **Include Profile** resets. To scan a saved original,
open **Scan saved original** or **Connect or resume scan**. Test a
connection in Agents if needed, then select the model and choose
**Start scan**.

Each scan can use up to two calls against your allowance, one for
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
streams structured tool input. Codex scans use the
[Codex app server](https://developers.openai.com/codex/app-server/)
with a structured output schema and final-answer deltas. This requires a
compatible CLI and the default file login. The CLI gets a temporary
configuration directory linked to its usual login file. Offerbound never
reads login tokens. Other login stores or managed policies can prevent
scanning. Providers can batch fields or return only a final answer.

The editor follows the active card and then the evaluation. Scroll or
focus a field to pause, then choose **Follow scan** to resume. A local baseline
checks the first complete, source-validated story that cannot be a
prefix of another submitted contribution during streaming.
After extraction, the same agent can receive one **Resume review v1**
Overall request with validated experience only, excluding Profile.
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
Retry sends original excerpts, never editor changes. A completed new
evaluation replaces the draft's baseline. After editing resume content,
use the manual tools below or import the original as a new draft to scan again.

Use clear role blocks with complete contributions, up to 40 stories.
Oversized fields stay local. If the layout is unclear, check unassigned
text and correct it locally.

### Edit and evaluate

Edit links and custom fields under Profile, or update Summary, Skills,
Education and custom sections locally.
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
Export includes only approved story wording.

1. Choose **Keep everything local** and paste “EXPERIENCE”,
   “Northwind | Engineer” and “Built tests.” on separate lines.
   Check the detected company, role and story. Use **Add company** for
   missing employers. Edit the contribution and wording as needed.
   Unknown outcomes can stay empty. Confirm the evidence and
   approve the wording. Export TXT or copy it into the original layout.
   Editing the role or story reopens approval and keeps prior exports.
2. For an imported resume, choose **Extract stories** and a connected
   agent on the local server.
   No excerpts are preselected. Suggestions use recognizable English headings
   or job titles and evidence. Choose or paste an exact role excerpt with
   dates or location as applicable, followed by narrative or bulleted work.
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
   story for a different claim. Numbers in the wording need support from
   the context, contribution or outcome. These checks cannot establish
   that every claim is true.
4. Choose **Evaluate with runbook**, set role and level, and select stories.
   Check the preview for role details (including location) and draft wording.
   Stories with a contribution can be evaluated before export approval.
   Review v1 makes three calls over the same selection for scope, impact and
   overall structure. Findings retain the reviewed snapshot. Each request
   has its own receipt. Summary generation, skills generation, job tailoring
   and rewriting the original document are outside this workflow.
