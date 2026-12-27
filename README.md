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
- **Targets** lets you save a company by name or switch plans.
  Choose **Save and practice** to select the company and open its question
  list. Each new company starts at 0 of 3 areas attempted. Selecting a saved
  company restores its own coverage and attempts. If you stay on Targets
  after saving, the confirmation remains visible until you edit or resubmit
  the name. A duplicate name or a failed
  save or plan switch shows only the new error. If a switch fails while
  Practice is opening, the error stays visible there. Check the company
  above the question list before answering.
- **Practice** offers three original infrastructure questions. Each covers
  one area of the same starter plan for every company. These are practice
  suggestions, not claims about a company's interviews.

A saved response counts once per area for the selected company. Repeating
a question keeps both attempts. Viewing a question gives no credit.
Independent practice has its own history. Proficiency stays unassessed
and retention unknown. Applications, feeds and agent features are deferred.

## Storage limits

Use a private browser profile and synthetic data. Names, prompts, responses,
timestamps and the selected plan live in localStorage on this browser origin
only. Anyone with access to the profile can read them. Clearing site data
erases them. Changing host, port, device or profile opens separate storage.
There is no login, cloud sync or backup. Use one editing tab at a time.

Drafts last only while the editor is open. Choose **Save attempt** and
wait for “Attempt saved.” before leaving or reloading. If the company
disappears while you write, choose **Move draft to independent practice**
and then **Save attempt** to keep the answer in your independent history.

## Verify the journey

Run `npm run lint`, `npm run typecheck`, `npm run build`,
`npx playwright install chromium` and `npm test`. Playwright starts the
production build on port 3920 in fresh desktop and mobile contexts.
Find empty and reloaded screenshots under `test-results/`.

1. Start with an empty profile. Expect **Start practice** without coverage
   or a task list. Open a starter question and return without saving.
   Reload Today and expect the same invitation.
2. Add Cedar Harbor and open A stalled rollout. Return to Today without
   saving. Expect 0 of 3 for the selected company starter set.
3. Open Incident leadership, enter “Pause rollout.” and save. Reload Today.
   Expect 1 of 3, two uncovered areas and the response under Attempts.
4. Retry with a different response. Expect two attempts and 1 of 3.
5. Save a Capacity planning response and reload Today. Expect three attempts,
   2 of 3 areas attempted and only Data recovery marked “To do.”
6. Add Lakefield and check Today for 0 of 3.
7. The suite also simulates a failed storage write. The draft should remain
   editable and coverage should stay unchanged.

See the [product foundation](docs/product-foundation.md),
[information architecture](docs/information-architecture.md) and
[PR quality policy](CONTRIBUTING.md).
