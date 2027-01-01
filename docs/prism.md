# Classic theme contract

Offerbound uses one Classic desktop shell in Light and Dark. All pages share
the tokens in [styles.css](../styles.css). The
[appearance preference](../README.md#settings) controls `color-scheme` on the
root. Use `light-dark()` at the token definition so a saved preference wins
over the device setting, including inside forms and Resume Studio. System
resolves to one of the same two palettes.

## Shell

- [_app.tsx](../pages/_app.tsx) owns the toolbar, sidebar and section order.
  The toolbar is 49 px with its divider and holds only the sidebar control.
  It shows no mark or wordmark. The favicon keeps the Prism mark.
- The document scrolls. The toolbar and sidebar stay in place with
  `position: sticky`. Offset any other sticky element by `--toolbar-height`,
  which is zero on phones where nothing stays in place.
- Content starts one `--gutter` from the sidebar: 24 px, or 16 px at 550 px and
  below. It stays left aligned and up to 960 px wide so text is easy to read.
  Targets, Applications and the Question Bank list carry `full-width` and use
  the whole pane. `main` ignores the class inside a `hidden` page, so Settings
  keeps its reading width when opened from a list. This replaces the centered
  column from the first release, which left a wide blank gap beside the sidebar
  on large windows.
- `main` is a size container. Respond to its width with `@container` so a page
  adapts when the sidebar hides. CSS modules use unnamed queries.
- At 550 px and below, the toolbar is 46 px high and scrolls with the page.
  The sidebar becomes a two-column grid above the page.
- The sidebar and Openings start open on each load. Neither state is saved.
- Floating Bot uses the approved neutral Prism with the angled speech-bubble
  tail at 32 px inside a 44 px launcher. Anchor it 16 px from the lower-right
  edge, with the chat panel aligned above it. Keep the current page cue directly
  under the chat header. The panel is nonmodal so a pointer action outside it
  can close chat and activate the page control in the same interaction.

## Floating Bot conversations

The active conversation, drafts, explicitly attached excerpts and replies
are stored in the current browser on this workspace origin. History lists
saved chats, including chats with only a draft. **New chat** opens a blank
conversation. Opening a saved conversation makes no model request. Usage
stays in Settings.

Each sent message keeps its original page context. The next message uses
the current page. A résumé attachment stays scoped to the page where it
was attached, and résumé turns are excluded from prior model context.
Browser backups omit Floating Bot conversations.

Closing the panel or navigating within the workspace lets a pending reply
finish. The launcher shows an unread dot and its accessible name announces
the reply. Opening that conversation clears its unread state. If the page
reloads before a reply arrives, use **Restore message** to recover the
question and send it again when ready. For résumé requests, **Restore message
and excerpt** reattaches the original excerpt on its original page. If the
conversation already has a draft or attachment, recovery opens a new chat
and keeps the original draft in History.

Chat storage uses the browser's shared local storage. Simultaneous edits in
separate tabs can overwrite each other. A pending model request runs in the
tab that sent it. Another tab can show the turn as interrupted until the
sending tab saves the reply.

## Surfaces and actions

- Use `--canvas` for the page, `--inset` for quoted or nested records and
  `--raised` for dialogs and menus. Separate sections with a single `--line`
  divider. Avoid boxes around page sections.
- Use `--ink` for content, `--muted` for secondary text and `--control-edge`
  for field and button outlines.
- Use `--accent` with `--on-accent` for links and the main action. Use
  `--selected` with `--on-selected` for the current item and `--hover` for a
  pointer. Hover never looks like selection, except on action buttons inside a
  hovered Targets row, which use `--selected` to stand out from the row. Use
  `--focus` for keyboard focus.
- Use `--accent-bg` and `--accent-edge` for the featured row.
- Status colors stay independent of the accent. Use `--progress` for
  Interviewing, Scheduled, Rescheduled and Attempted, `--caution` for Applied
  and To do, `--closed` for Closed and Cancelled, and `--success` for Offer,
  Accepted, Completed and saved answers. Pair each with its `-bg` token on a
  tinted label and always name the state in text. A saved watch without
  confirmation must not read as active.

## Type

Use the macOS system font. Page titles are 24/34 px, section titles 16/23 px,
featured tasks 15/22 px, body text 14 px, controls and list titles 13 px, and
list details 12/17 px (`--meta`). Practice prompts and answer fields stay
larger for long reading and writing. Sizes use `rem` so browser text settings
still apply.

## Motion and emphasis

Keep the original Prism Orbit mesh and its Pause/Play control in the featured
row on Today, and nowhere else. It uses blue, violet and plum in Light and
cyan, lavender and pink in Dark.

In [Resume Studio](../resume/studio.css), give the moving border to the
active work section. It runs in the page gutter (`--bleed`) so text does not
move when work starts. Keep progress text available with reduced motion and
avoid duplicating the beam on a surrounding summary.

The [Excalidraw canvas and controls](../Drawing.tsx) use the editor's own
Light and Dark themes. Select them with `useEffectiveAppearance` from
[LocalDate.tsx](../LocalDate.tsx).

See the [coverage matrix](appearance-coverage.md) for every checked page.
