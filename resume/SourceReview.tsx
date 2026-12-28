import { useMemo, useState } from "react";
import { heading, profileMatcher } from "./template";
import type { Resume } from "./store";

function parseSource(source: string) {
  const lines = source.split("\n");
  const first = lines.findIndex((line) => line.trim());
  return lines.map((row, index) => {
    const text = row.trim();
    return {
      row, text, matches: profileMatcher(text, index === first),
      title: heading(text, index === first),
      skill: text.replace(/^[^:]{1,60}:\s*/, ""),
    };
  });
}

function sourceRows(lines: ReturnType<typeof parseSource>, draft: Resume["draft"]) {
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
          ...r.stories.map((s) => s.excerpt),
        ]),
      ),
    ],
    [
      "Education",
      [t.education, ...(t.schools ?? []).flatMap((school) => Object.values(school))],
    ],
    ["Summary", [t.summary]],
    ["Custom", t.sections.map((r) => r.value)],
  ] as const;
  const labels = new Map<string, string>();
  for (const [label, values] of sections)
    for (const value of values)
      for (const line of value.split("\n"))
        if (line.trim()) labels.set(line.trim(), label);
  const rows: { label: string; text: string; line: number; end: number }[] = [];
  const profile = new Set(sections[0][1].filter(Boolean));
  const skills = new Set(sections[1][1].filter(Boolean));
  for (const [index, { row, text, matches, title, skill }] of lines.entries()) {
    if (!text) continue;
    const label =
      labels.get(text) ??
      (matches(profile)
        ? "Profile"
        : title
          ? "Heading"
          : skills.has(skill)
            ? "Skills"
            : "Unassigned");
    const end = rows.at(-1);
    if (end?.label === label && end.end === index) {
      end.text += "\n" + row;
      end.end++;
    } else rows.push({ label, text: row, line: index + 1, end: index + 1 });
  }
  return rows;
}

export function SourceReview({ record }: { record: Resume }) {
  const [open, setOpen] = useState(false);
  const lines = useMemo(() => parseSource(record.source.text), [record.source.text]);
  const rows = useMemo(() => sourceRows(lines, record.draft), [lines, record.draft]);
  const unassigned = rows.some((row) => row.label === "Unassigned");
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Review source matches and unassigned text
        {unassigned && (
          <small>
            Unassigned text found · Check the order and add missing details
            manually.
          </small>
        )}
      </summary>
      <p>
        Compare exact lines with this draft. Matches are suggestions. Repeated
        text and unusual layouts can be ambiguous.
      </p>
      {open &&
        rows.map((row) => (
          <article key={row.line}>
            <small>
              {row.label} · Line {row.line}
            </small>
            <p className="response">{row.text}</p>
          </article>
        ))}
    </details>
  );
}
