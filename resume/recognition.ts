import { heading, profileMatcher, skillPair, segmentExperience } from "./template";
import { newStory, recognize, type Original, type Recognition } from "./store";

function parseSource(source: string) {
  const lines = source.split("\n");
  const first = lines.findIndex((line) => line.trim());
  return lines.map((row, index) => {
    const text = row.trim();
    return {
      row,
      text,
      matches: profileMatcher(text, index === first),
      title: heading(text, index === first),
      skill: skillPair(text).value,
    };
  });
}

function sourceRows(lines: ReturnType<typeof parseSource>, draft: Recognition) {
  const t = draft.template;
  const sections = [
    [
      "Profile",
      [
        t.name,
        t.email,
        t.phone,
        t.location,
        t.authorization,
        ...t.links.map((r) => r.value),
        ...t.custom.map((r) => r.value),
      ],
    ],
    ["Skills", t.skills.map((r) => r.value)],
    [
      "Experience",
      draft.companies.flatMap((c) =>
        c.roles.flatMap((r) => [
          r.sourceBlock ?? "",
          ...r.stories.filter((s) => !s.sourceLine).map((s) => s.excerpt),
        ]),
      ),
    ],
    ["Education", [t.education, ...(t.schools ?? []).flatMap((school) => Object.values(school))]],
    ["Summary", [t.summary]],
    ["Custom", t.sections.map((r) => r.value)],
  ] as const;
  const tableLines = new Map<number, string>();
  if (lines.some(line => /[|\t]/.test(line.row) && /\b(company|employer)\b/i.test(line.row))) {
    for (const { start, first, end } of segmentExperience(lines.map(line => line.row).join("\n")).tables)
      for (let i = start; i < end; i++) tableLines.set(i, i < first ? "Heading" : "Unassigned");
  }
  const labels = new Map<string, string>();
  for (const [label, values] of sections)
    for (const value of values)
      for (const line of value.split("\n")) if (line.trim()) labels.set(line.trim(), label);
  const rows: { label: string; text: string; line: number; end: number }[] = [];
  const profile = new Set(sections[0][1].filter(Boolean));
  const skills = new Set(sections[1][1].filter(Boolean));
  for (const [index, { row, text, matches, title, skill }] of lines.entries()) {
    if (!text) continue;
    const label =
      tableLines.get(index) ?? labels.get(text) ??
      (matches(profile) ? "Profile" : title ? "Heading" : skills.has(skill) ? "Skills" : "Unassigned");
    const end = rows.at(-1);
    if (label !== "Unassigned" && end?.label === label && end.end === index) {
      end.text += "\n" + row;
      end.end++;
    } else rows.push({ label, text: row, line: index + 1, end: index + 1 });
  }
  return rows;
}

// Freeze the original classification once, without copying text into the
// draft. A corrected name or skill must not become a new unassigned story.
export function normalizeImport(text: string, fields = recognize(text)) {
  const matches = sourceRows(parseSource(text), fields).map(({ line, end, label }) => ({ line, end, label }));
  return { fields, matches };
}

export function reviewDocument(
  source: Pick<Original, "text" | "matches">,
  { template, companies }: Recognition,
) {
  const lines = source.text.split("\n");
  // Older drafts have no line index. Match against their saved fields only.
  const rows =
    source.matches?.map((row) => ({
      ...row,
      text: lines.slice(row.line - 1, row.end).join("\n"),
    })) ?? sourceRows(parseSource(source.text), { template, companies });
  const placed = new Set<number>();
  for (const { roles } of companies)
    for (const { stories } of roles)
      for (const { sourceLine, excerpt } of stories)
        if (sourceLine && lines[sourceLine - 1] === excerpt) placed.add(sourceLine);
  for (const row of rows) if (row.label === "Unassigned" && placed.has(row.line)) row.label = "Experience";
  return { template, companies, rows };
}

export type ReviewDocument = ReturnType<typeof reviewDocument>;
export type SourceRow = ReviewDocument["rows"][number];

export function placeStory(draft: Recognition, row: SourceRow, roleId: string) {
  const role = draft.companies.flatMap((company) => company.roles).find((role) => role.id === roleId);
  if (!role || row.label !== "Unassigned") return;
  role.stories.push({
    ...newStory(),
    excerpt: row.text,
    contribution: row.text.trim(),
    wording: row.text.trim(),
    sourceLine: row.line,
  });
}

export function skillTokens(value: string) {
  return Array.from(value.matchAll(/[^,;，\n]+/g))
    .filter(([part]) => part.trim())
    .map(({ 0: part, index }) => ({
      start: index + part.length - part.trimStart().length,
      end: index + part.trimEnd().length,
      value: part.trim(),
    }));
}
