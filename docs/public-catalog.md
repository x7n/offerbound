# Public practice catalog

[Issue #121](https://github.com/x7n/offerbound/issues/121) establishes the
versioned JSON catalog in the Offerbound repository. It supersedes the
earlier separate-repository YAML proposal in the product foundation.
The app bundles [version 1](../catalog/bundle.json), validated by the
[TypeScript contract](../catalog/contract.ts).

## Record and dependency versions

- Use stable lowercase IDs and positive integer revisions. References name
  both the ID and version. A question has a stable UUID for practice routing.
- Bundle entities include companies, shared role families, question types,
  formats, questions, rubrics, and role-specific interview processes.
- Each record identifies the source category, a public HTTP or HTTPS reference,
  and attribution. Reference URLs use a public domain name outside the
  [IANA special-use registry](https://www.iana.org/assignments/special-use-domain-names)
  and infrastructure domains. An example answer is optional.
- A company can have aliases. Its optional logo key must name an approved
  bundled mark. The current bundle uses initials, consistent with the
  [company marks policy](company-logos.md).
- Keep published versions immutable. Bump a record's version for changes
  and cite the exact compatible dependencies in its replacement.
  The app chooses the latest bundled question revision for a fresh attempt.

## Practice

Open Question Bank and choose **Forecast demand for a ferry network** under
Public catalog. The fictional Tidepool Transit company, interview process,
question, format and criteria were written for issue #121. Their source fields
link to the issue. Repository-wide catalog content clearance is tracked in
[issue #130](https://github.com/x7n/offerbound/issues/130).

Formats render steps and sections in JSON order. Inputs have stable IDs and
support short text, long text, one or multiple choices, and Excalidraw.
An optional section can be skipped. Once started, its required inputs apply.
Evaluation and submission require all applicable inputs. An unsupported diagram
edit blocks both until the edit is corrected or the saved diagram is restored.
The evaluation request includes labeled responses, choice labels and compact
allowlisted geometry, text, and relationships. The practice view shows when the
mapped
response exceeds the evaluation limit. Editable scenes and editor metadata
stay local.

One rubric applies. Resolve matching scopes in company, question, role-family
and shared-level order, then take the latest matching rubric version.
Company matching comes from the attempt context. A company role process can
map local level labels to a shared family level. The renderer labels an
unscoped rubric **General criteria**.

Existing session storage keeps the prompt, format, selected rubric and
catalog revision together with the response IDs and editable scene. This
snapshot travels with the draft, submission, evaluations and local backup.
Restarting a submission uses its saved version. Existing private practice
and starter links continue to use their own formats.

Publication, refresh, takedown reconciliation, and notifications are covered
by [#122](https://github.com/x7n/offerbound/issues/122),
[#124](https://github.com/x7n/offerbound/issues/124), and
[#125](https://github.com/x7n/offerbound/issues/125).
