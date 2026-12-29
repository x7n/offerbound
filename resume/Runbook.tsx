import { useState } from "react";
import { criteria, nextRevision, runbook, type Rubric } from "./rubric";

export function Runbook({
  history,
  save,
  rerun,
  disabled,
}: {
  history: Rubric[];
  save: (revision: Rubric) => void;
  rerun: () => void;
  disabled: boolean;
}) {
  const current = history.at(-1) ?? runbook;
  const [values, setValues] = useState(current.criteria);
  const next = nextRevision(history, values);
  const dirty = criteria.options.some(
    (key) => values[key] !== current.criteria[key],
  );
  return (
    <details className="section">
      <summary>Resume evaluation runbook · {current.version}</summary>
      <p>
        Changes apply to this resume. Saving a version keeps earlier findings
        and sends nothing.
      </p>
      {criteria.options.map((key) => (
        <label key={key}>
          {key}
          <textarea
            rows={3}
            maxLength={1000}
            value={values[key]}
            onChange={(event) =>
              setValues({ ...values, [key]: event.target.value })
            }
          />
        </label>
      ))}
      {dirty && !next && <p role="alert">Enter a criterion in each field.</p>}
      <div className="actions">
        <button disabled={disabled || !next} onClick={() => next && save(next)}>
          Save new version
        </button>
        {dirty && (
          <button onClick={() => setValues(current.criteria)}>
            Discard changes
          </button>
        )}
        <button disabled={disabled || dirty} onClick={rerun}>
          Rerun evaluation
        </button>
      </div>
      {[runbook, ...history]
        .slice(0, -1)
        .reverse()
        .map((book) => (
          <details key={book.version}>
            <summary>{book.version}</summary>
            {criteria.options.map((key) => (
              <p key={key}>
                <strong>{key}</strong> · {book.criteria[key]}
              </p>
            ))}
          </details>
        ))}
    </details>
  );
}
