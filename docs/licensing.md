# Licensing

Copyright 2026 Xin Zhang. Offerbound application source that the project has
the right to license is available under the [Apache License, Version 2.0](../LICENSE).

## Source provenance

The owner approved Apache-2.0 in [issue #128](https://github.com/x7n/offerbound/issues/128)
for its explicit patent and contribution terms. The review covered the
[default-branch history through `b670e21`](https://github.com/x7n/offerbound/commits/b670e21770e80089634dda6675a2c1bdd36df674/),
including first additions of application source, commit authors and
co-author trailers, merged PR authors, and tracked source attribution.
The commits and merged PRs trace the application to the repository owner.
The review identified no separately authored application code needing a
license grant. Third-party software is consumed as dependencies. Identified
imports of artwork and fonts are outside the application source grant.

## Separate terms and notices

- **Third-party software.** Dependencies and any third-party source retain
  their own licenses and notices. See the versions and license metadata in
  [package-lock.json](../package-lock.json) and the license and notice files
  supplied by the corresponding packages. Preserve those files when
  redistributing the packages or their code. Excalidraw's MIT notice is in
  its [upstream license](https://github.com/excalidraw/excalidraw/blob/v0.18.1/LICENSE).
- **Fonts and artwork.** Bundled or exported fonts, provider and company
  logos, Prism artwork and brand marks are outside the application source
  grant. Noto Sans and Noto Sans SC are under the SIL Open Font License 1.1.
  The [résumé font copy script](../resume/fonts.mjs) preserves both font license
  files in `public/resume-fonts`. The build copies Excalidraw fonts from its
  installed package, whose font directory contains no separate notice
  files. The [company logo inventory](company-logos.md#source) records the
  source and trademark considerations.
  [Issue #129](https://github.com/x7n/offerbound/issues/129) tracks the remaining
  asset-specific terms, notices and redistribution review.
- **Catalog and examples.** Seed catalog records, question-bank content,
  example and fixture material, runbook and prompt text, and pricing
  references are outside the application source grant, including content
  embedded in source files. [Issue #130](https://github.com/x7n/offerbound/issues/130)
  tracks their provenance and redistribution terms.
- **User data.** User résumés, attachments, answers, notes, backups and
  other user-provided data are outside the application source grant.
  [Issue #131](https://github.com/x7n/offerbound/issues/131) tracks the
  separate privacy and repository history review.
