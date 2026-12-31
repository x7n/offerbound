# Company logos

Targets rows and the Company header share one lookup in
[CompanyMark](../CompanyMark.tsx):

1. A logo already saved on the company record.
2. A bundled mark whose name exactly matches the full company name, ignoring
   case and extra spaces.
3. Initials. They also replace a logo that fails to load.

The lookup runs in the browser, and marks are served with the app. It adds
nothing to the saved plan or backups and sends no company name to an outside
service. Marks are decorative, so assistive technology reads only the adjacent
company name.

## Source

The 37 files in [public/logos](../public/logos) come from
[Simple Icons](https://github.com/simple-icons/simple-icons/tree/16.42.0)
16.42.0. Each has an exact title match in the Targets company catalog. The
package isn't a dependency. The only edit to each file replaces `role="img"`
with a `fill` set to the brand color recorded by Simple Icons.

These catalog companies have no match in that version and keep initials:
Adobe, Amazon, Block, Cohere, LinkedIn, Microsoft, OpenAI, Oracle, Ramp,
Salesforce, Slack, Snap, Twilio, Walmart Global Tech, Waymo, Wealthsimple and
Workday.

A brand color with less than 3:1 contrast against the Light or Dark tile is
drawn in black or white there. To add or update a mark, copy the file from a
pinned release, set its `fill`, update the list in `CompanyMark.tsx` and this
page, then run `npx playwright test company-logos`.

## Limits

- Simple Icons releases its collection under CC0 1.0, but its
  [disclaimer](https://github.com/simple-icons/simple-icons/blob/16.42.0/DISCLAIMER.md)
  says individual marks may have their own licenses. Trademark rights remain
  with each company. The individual licenses, trademark rules and brand
  guidelines, including rules on recoloring, haven't been reviewed.
- An exact name can't distinguish two companies that share it. A different
  company named Linear or Square would show the bundled mark.
- Wordmarks such as Coinbase and Intuit are small in the 32 px tile, even
  though they fill more of it. The adjacent name carries the meaning.
- The app has no control for saving or replacing a company logo.
