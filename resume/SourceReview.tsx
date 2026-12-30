import { useState } from "react";
import type { SourceRow } from "./recognition";

export function SourceReview({ rows, compact }: { rows: SourceRow[]; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const unassigned = rows.some((row) => row.label === "Unassigned");
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Review source matches and unassigned text
        {!compact && unassigned && (
          <small>Unassigned text found · Check the order and add missing details manually.</small>
        )}
      </summary>
      <p>
        Compare exact lines with this draft. Matches are suggestions. Repeated text and unusual layouts can be
        ambiguous.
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
