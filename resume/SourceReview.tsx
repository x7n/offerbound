import { useMemo, useState } from "react";
import { heading } from "./template";
import type { Resume } from "./store";

function sourceRows({ source, draft }: Resume) {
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
    ["Education", [t.education]],
    ["Summary", [t.summary]],
    ["Custom", t.sections.map((r) => r.value)],
  ] as const;
  const labels = new Map<string, string>();
  for (const [label, values] of sections)
    for (const value of values)
      for (const line of value.split("\n"))
        if (line.trim()) labels.set(line.trim(), label);
  const rows: { label: string; text: string; line: number; end: number }[] = [];
  for (const [index, row] of source.text.split("\n").entries()) {
    const text = row.trim();
    if (!text) continue;
    const label =
      labels.get(text) ??
      labels.get(text.replace(/^#{1,6}\s+/, "")) ??
      labels.get(text.replace(/^[^:]{1,48}:\s*/, "")) ??
      (t.email && text.includes(t.email)
        ? "Profile"
        : heading(text)
          ? "Heading"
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
  const rows = useMemo(() => sourceRows(record), [record]);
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
