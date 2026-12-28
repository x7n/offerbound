import type { ResumeVersion } from "./store";

function join(values: (string | undefined)[], separator = " · ") {
  return values.filter((v) => v?.trim()).join(separator);
}

export function targetText({
  targetCompany,
  targetRole,
}: Pick<ResumeVersion, "targetCompany" | "targetRole">) {
  return join([
    targetCompany && "Target company: " + targetCompany,
    targetRole && "Target role: " + targetRole,
  ]);
}

export function versionSections({ template: t, companies }: ResumeVersion) {
  const pairs = (rows: typeof t.links) =>
    rows.map(({ label, value }) => join([label, value], ": "));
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
  ].filter(([, value]) => value.trim());
  return sections.concat(
    t.sections
      .filter(({ label, value }) => label.trim() || value.trim())
      .map(({ label, value }) => [label, value]),
  );
}

export function versionText(version: ResumeVersion) {
  return versionSections(version)
    .map(([title, body]) => join([title, body], "\n"))
    .join("\n\n");
}
