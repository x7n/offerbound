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

export type ResumeLine = {
  text: string;
  kind: "name" | "section" | "company" | "role" | "story" | "body";
};

export function resumeSections({ template: t, companies }: ResumeVersion) {
  const line = (text = "", kind: ResumeLine["kind"] = "body") => ({ text, kind });
  const pairs = (rows: typeof t.links) =>
    rows.map(({ label, value }) => line(join([label, value], ": ")));
  const sections: { title: string; groups: ResumeLine[][] }[] = [];
  function section(title: string, ...groups: ResumeLine[][]) {
    const filled = groups
      .map(group => group.filter(({ text }) => text.trim()))
      .filter(group => group.length);
    if (filled.length) sections.push({ title, groups: filled });
  }
  section("Profile", [
    line(t.name, "name"), line(t.email), line(t.phone), line(t.location),
    line(t.authorization), ...pairs(t.links), ...pairs(t.custom),
  ]);
  section("Summary", [line(t.summary)]);
  section("Skills", pairs(t.skills));
  section("Experience", ...companies.map(({ employer, roles }) => [
    line(employer, "company"),
    ...roles.flatMap(r => [
      line(join([r.title, r.team, r.dates, r.location]), "role"),
      line(r.summary),
      line(join(r.skills ?? [], ", ")),
      ...r.stories.flatMap(s => [line(s.title, "story"), line(s.wording)]),
    ]),
  ]));
  section("Education", [
    line(t.education),
    ...(t.schools ?? []).map(s => line(join([
      s.school, s.degree, s.subject, s.dates, s.location, s.details,
    ]))),
  ]);
  for (const { label, value } of t.sections) {
    if (label.trim() || value.trim()) sections.push({ title: label, groups: [[line(value)]] });
  }
  return sections;
}

export function versionSections(version: ResumeVersion) {
  return resumeSections(version).map(({ title, groups }) => [
    title,
    groups.map(group => group.map(({ text }) => text).join("\n")).join("\n\n"),
  ]);
}

export function versionText(version: ResumeVersion) {
  return versionSections(version)
    .map(([title, body]) => join([title, body], "\n"))
    .join("\n\n");
}
