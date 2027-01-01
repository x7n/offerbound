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
- **Fonts and artwork.** See the [asset inventory](asset-licenses.md) for
  asset-specific terms and build notices. Third-party fonts retain their
  original licenses. The Apache license grants no trademark rights beyond
  the customary use described in its section 6.
- **Catalog and examples.** See [Bundled content](#bundled-content) for the
  inventory and redistribution terms.
- **User data.** User résumés, attachments, answers, notes, backups and
  other user-provided data are outside the application source grant.
  [Issue #131](https://github.com/x7n/offerbound/issues/131) tracks the
  separate privacy and repository history review.

## Bundled content

[Issue #130](https://github.com/x7n/offerbound/issues/130) inventories content
in the current tree, including content embedded in source and tests. The
application source grant above excludes this material. The owner separately
approved [Apache-2.0](../LICENSE) for Offerbound-authored catalog wording,
runbooks, prompt and rubric text, examples, and confirmed synthetic fixtures.

| Material | Source and status |
| --- | --- |
| Starter practice | Three fictional infrastructure scenarios in [plan.ts](../plan.ts), introduced in `bec6dab`. Original Offerbound prompts, previews and rubrics. The shared Question Bank starts with user-entered material, which is outside the grant. |
| Lookup data | Company, role and agent names in [Targets](../pages/targets.tsx), [CompanyPage.tsx](../CompanyPage.tsx), [AgentCatalog.tsx](../AgentCatalog.tsx) and [agents.ts](../agents.ts). Names identify companies, roles or products. Brand rights remain with their holders. |
| Design practice | Original focus presets in [DesignFocus.tsx](../DesignFocus.tsx) and scoring guidance in [design.ts](../design.ts), introduced in `6228e78`. Replaced inherited timing guidance with original section instructions in [DesignPractice.tsx](../DesignPractice.tsx). |
| Runbooks and prompts | Original interview drafting and coaching instructions in [runbooks](../runbooks), [runbook.ts](../runbook.ts), [coaching.ts](../coaching.ts) and [local](../local), plus résumé defaults, rubrics and model instructions in [resume](../resume). Examples describe synthetic inputs and expected behavior. |
| Documentation and test examples | Original project documentation and synthetic product flows under [docs](.), [README.md](../README.md) and [tests](../tests). Test doubles supply example responses, including simulated provider and job-board payloads. |
| Résumé fixtures | The owner confirmed the tracked résumé fixtures at audit baseline `0940790b` were created as synthetic data independently of real résumés. This covers files under [tests/fixtures](../tests/fixtures), shared builders in [tests/profiles.ts](../tests/profiles.ts), and inline and generated résumé uploads used by tests. |
| Pricing references | [prices.ts](../prices.ts) stores selected numerical rates and context limits from the [OpenAI pricing reference](https://developers.openai.com/api/docs/pricing.md), with publisher, date and source. The module contains factual values in Offerbound's schema. The grant does not extend to the publisher's wording or table. |

Assets and fonts remain covered by the separate review in #129. This inventory
covers distributed content in the checked-out tree. The privacy and history
review is tracked in #131.
