# Interview drafting

How a described process becomes editable rounds, and what the checks reject.
The code is in [processDraft.ts](../processDraft.ts), and the agent follows the
[drafting runbook](../runbooks/interview-process.md).

## Checks

The agent returns stage names and verbatim quotes. The local server and the
editor both run the same validator on them. Counts and minutes come from the
description, never from agent-supplied numbers. **Save process** remains a
separate step.

If the draft is rejected or the request fails, the editor tries to recover the
list from the description alone. Recovery is narrower than agent drafting. For
a typed list, each line must be a recognized interview and the rounds must
add up to the count in the heading.

## Typed lists

A heading line can give an onsite's round count and per-round time without a
colon, for example “virtual on-site 6 rounds each 60 mins” or “onsite 3 rounds
(60 mins each)”. The lines below it are its rounds. Stray leading
spaces on unmarked lines do not start a new list. A round's own time takes
precedence. Ranges and alternatives leave the duration open for review.

Bracketed notes stay with every copy of a counted round. “2 behavioral
interviews (people management strategy)” becomes two rounds with the same note,
without invented themes. A note containing a number, such as “(one coding, one
design)”, keeps the phrase in one row.

Under a heading with a round count, notes without a number are descriptive.
Wording such as “(PM or design)”, “(first principles)” or “(no coding)” is kept
verbatim and is not read as an alternative, an order or an excluded round. A
note that excludes the round itself, such as “(cancelled)” or “(not required)”,
still rejects the draft. Text outside the notes and notes containing a number,
such as “(no coding, 2 problems)”, are still checked. The exclusion check
recognizes only common wording at the start of a note, and the note always
stays in the round name for review.

New onsite groups default to **Parallel**, which does not claim a sequence.

## Failure reasons

The server sends a fixed code with a rejected draft, never the agent's text.
The editor turns the code into a reason and keeps the description. A failed
request has no code and points to the local agent instead.

| Code | Meaning |
| --- | --- |
| `format` | The draft was empty or did not match the expected shape. |
| `quote` | A quote is missing from the description or out of order. |
| `group` | The description does not show the returned grouping. |
| `choice` | The description has alternatives or excluded rounds. |
| `order` | The description mentions an order that the draft does not show. |
| `timing` | A time in the description could not be matched to a round. |

## Issue 85 findings

The grounding validator caused the reported rejection. It accepted a multiline
group only after a colon or an introduction such as “with” or “including”, so
it rejected the heading “virtual on-site 6 rounds each 60 mins”. It also did
not expand counts followed by bracketed notes, and it treated a leading space
as a different list. Local recovery accepted only single-line descriptions,
so it could not help.

Before the fix, three of four direct Claude samples (two Sonnet 5.6, one Haiku
5.5) returned the correct structure, and the validator rejected all three.
The fourth, from Haiku 5.5, returned no structured output.
After the fix, two live Sonnet 5.6 runs through the local server and editor,
one on desktop and one at 320px, each produced all seven rounds with no
recovery.

The original Codex response was not saved and could not be reproduced because
Codex was out of usage. Tests cover the likely forms of that response with
controlled data. They do not establish what Codex returned.
