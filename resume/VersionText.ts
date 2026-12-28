import type { ResumeVersion } from "./store";

function join(values: (string | undefined)[], separator = " · ") {
  return values.filter((v) => v?.trim()).join(separator);
}

export function versionSections({ template: t, companies }: ResumeVersion) {
  const pairs = (rows: typeof t.links) =>
    rows.map(({ label, value }) => value.trim() && join([label, value], ": "));
  const sections = [
    [
      "Profile",
      join(
        [
          t.name,
          t.email,
          t.phone,
          t.location,
          t.authorization,
          ...pairs(t.links),
          ...pairs(t.custom),
        ],
        "\n",
      ),
    ],
    ["Summary", t.summary],
    ["Skills", join(pairs(t.skills), "\n")],
    [
      "Experience",
      join(
        companies.map(({ employer, roles }) =>
          join(
            [
              employer,
              ...roles.map((r) =>
                join(
                  [
                    join([r.title, r.team, r.dates, r.location]),
                    ...r.stories.map((s) =>
                      join(
                        [
                          s.title,
                          s.wording.trim()
                            ? s.wording
                            : join([s.context, s.contribution, s.outcome], " "),
                        ],
                        "\n",
                      ),
                    ),
                  ],
                  "\n",
                ),
              ),
            ],
            "\n",
          ),
        ),
        "\n\n",
      ),
    ],
    [
      "Education",
      join(
        [
          t.education,
          ...(t.schools ?? []).map((s) =>
            join([
              s.school,
              s.degree,
              s.subject,
              s.dates,
              s.location,
              s.details,
            ]),
          ),
        ],
        "\n",
      ),
    ],
    ...t.sections.map(({ label, value }) => [label, value]),
  ];
  return sections.filter(([, value]) => value.trim());
}

export function versionText(version: ResumeVersion) {
  return versionSections(version)
    .map(([title, body]) => join([title, body], "\n"))
    .join("\n\n");
}
