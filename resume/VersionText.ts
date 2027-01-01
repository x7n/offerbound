import { bullet } from "./roles";
import type { ResumeVersion, Story } from "./store";
import { placements } from "./template";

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
  kind: "name" | "section" | "company" | "role" | "story" | "bullet" | "body";
};

const han = /\p{Script=Han}|[，。；：、！？）]/u;

// A file import keeps the page's line breaks inside a bullet for exact source
// checks. Untouched text exports as one passage. Edited line breaks stay.
export function storyText({ wording, excerpt }: Pick<Story, "wording" | "excerpt">) {
  if (!wording?.includes("\n") || excerpt?.replace(bullet, "").trim() !== wording) return wording;
  return joinLines(wording);
}
export function joinLines(value: string) {
  return value.split(/\s*\n\s*/).reduce((text, line) =>
    text + (/[\p{L}\p{N}]-$/u.test(text) && /^[\p{L}\p{N}]/u.test(line) || han.test(text.at(-1) ?? "") && han.test(line[0] ?? "") ? "" : " ") + line);
}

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
  const content = {
    summary: ["Summary", [line(t.summary)]],
    skills: ["Skills", pairs(t.skills)],
    experience: ["Experience", ...companies.map(({ employer, roles }) => [
      line(employer, "company"),
      ...roles.flatMap(r => [
        line(join([r.title, r.team, r.dates, r.location]), "role"),
        line(r.summary),
        line(join(r.skills ?? [], ", ")),
        ...r.stories.flatMap(s => [line(s.title, "story"), line(storyText(s), "bullet")]),
      ]),
    ])],
    education: ["Education", [
      line(t.education),
      ...(t.schools ?? []).map(s => line(join([
        s.school, s.degree, s.subject, s.dates, s.location, s.details,
      ]))),
    ]],
  } satisfies Record<string, [string, ...ResumeLine[][]]>;
  for (const { part, title, index } of placements(t)) {
    if (part !== "sections") {
      const [standard, ...groups] = content[part];
      section(title || standard, ...groups);
      continue;
    }
    const { label, value } = t.sections[index];
    if (label.trim() || value.trim()) sections.push({ title: label, groups: [[line(value)]] });
  }
  return sections;
}

export function versionSections(version: ResumeVersion) {
  return resumeSections(version).map(({ title, groups }) => [
    title,
    groups.map(group => group.map(({ text, kind }) =>
      kind === "bullet" ? "• " + text.replaceAll("\n", "\n  ") : text).join("\n")).join("\n\n"),
  ]);
}

export function versionText(version: ResumeVersion) {
  return versionSections(version)
    .map(([title, body]) => join([title, body], "\n"))
    .join("\n\n");
}
