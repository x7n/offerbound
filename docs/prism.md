# Prism theme contract

Use the shared properties in [styles.css](../styles.css) for all
destinations and their detail views. The [appearance preference](../README.md#settings)
controls `color-scheme` on the root. Use
`light-dark()` at the token definition so a saved preference wins over the
device setting, including inside forms and Resume Studio.

In Light, use Review Journal linen surfaces, blue-gray text and clay
accents. Settings retains its original Light palette across the entire
page, including the shared header. Dark retains the original Prism colors.

In System Design, apply Prism to the surrounding workspace. The
[Excalidraw canvas and controls](../Drawing.tsx) use the editor's own
Light and Dark themes. Select them with `useEffectiveAppearance` from
[LocalDate.tsx](../LocalDate.tsx), which resolves System from the device
and falls back to Light without a valid preference.

## Surfaces and actions

- Use `--canvas` for the workspace and inset records, `--panel` for raised
  content, and `--line` for dividers. Use `--ink` for content and `--muted`
  for secondary text and default input boundaries. Use `--control-edge`
  for the resume paste field, editable interview process fields and
  enabled Settings selects.
- Use `--accent` for links, keyboard focus and primary fills. Pair it with
  `--on-accent` on solid buttons. Underline the current section in the top
  bar with `currentColor` on a transparent background.
  Keep section order and route matching in [the app header](../pages/_app.tsx).
- In Light, use `--accent` for filled goal meters and `--progress` for
  Interviewing, Scheduled, Rescheduled and Attempted. Use `--caution` for
  Applied and To do, `--closed` for Closed and Cancelled, and `--success` for
  Offer, Accepted and Completed.
- Pair status text with the corresponding `-bg` token on tinted surfaces.
  Always name the state in text. A saved watch without confirmation must
  not read as active.
- Use `--compact` for secondary rows and labels, `--control-padding` and
  `--control-radius` for actions, and `--panel-radius` for sections.
  In Applications keep headers and cells on the same column grid. When
  rows stack, keep both status labels visible.

## Motion and emphasis

Use the system sans-serif font for reading and controls. Keep the original
Prism mark and confine the Orbit mesh to the Today hero. Use
a linen background and copper mesh in Light and the original dark background
and mesh in Dark. Use Georgia for agenda headings and retain
the italic Georgia accent on practice recommendations in both themes.

In [Resume Studio](../resume/studio.css), give the moving border to the
active work section. Keep progress text available with reduced motion and avoid
duplicating the beam on a surrounding summary. Keep work sections as wide
as the workspace allows.
