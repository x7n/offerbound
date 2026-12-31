import { criterion } from "./coaching";
import { documentedSignals, signalExpectation } from "./runbook";
import { useState } from "react";
import { Editor, put, type Context } from "./CompanyEditor";
import { references, type Prompt } from "./interviews";
import type { Workspace } from "./plan";
import styles from "./Company.module.css";

const defaults: Record<Prompt["type"], string> = {
  Behavioral:
    "Describe the situation, your own actions and the impact. Support outcomes with concrete evidence.",
  "System design":
    "Clarify constraints and scale. Trace the data path, compare tradeoffs and explain recovery from failure.",
  Coding:
    "Check correctness, complexity and edge cases. Explain the approach and how it was tested.",
  "Recruiter Screen":
    "Give a concise introduction, explain your motivation and connect relevant experience to the role.",
};

function RubricFields({
  initial,
  baseline,
}: {
  initial: string;
  baseline: string;
}) {
  const [text, setText] = useState(initial);
  return (
    <>
      <p>Changes apply to this question type across all companies.</p>
      <label>
        Answer quality criteria
        <textarea
          name="criteria"
          rows={6}
          required
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button type="button" className="quiet" onClick={() => setText(baseline)}>
        Restore default
      </button>
    </>
  );
}

export function ReferenceSettings({
  company,
  plan,
  update,
  save,
}: Context & Pick<Workspace, "save">) {
  return (
    <>
      <div className={styles.note}>
        <strong>How evaluation works</strong>
        <p>
          Answer quality depends on the question type and seniority
          expectations. Custom rubrics are saved for reference and aren’t used
          by automated scoring yet.
        </p>
        <p>Company references inform fit. Leave unused references empty.</p>
      </div>
      <section className="panel">
        <h2>Company references</h2>
        <small>{company.name} · Shared across all roles</small>
        {references.map((reference) => {
          const signal = company.signals?.find(
            (s) => s.reference === reference,
          );
          return (
            <div key={reference} className={styles.row}>
              <div>
                <h3>{reference}</h3>
                <p className="response">{signal?.notes || "No notes yet."}</p>
                <small>
                  {signal?.source
                    ? "Source · " + signal.source
                    : "No source added"}
                </small>
              </div>
              <Editor
                quiet
                title={"Edit " + reference}
                action="Save reference"
                submit={(get) => {
                  const notes = get("notes").trim(),
                    source = get("source").trim();
                  if (/[\r\n]/.test(source))
                    return "Keep the source on one line.";
                  if (
                    notes === (signal?.notes ?? "") &&
                    source === (signal?.source ?? "")
                  )
                    return true;
                  const entry = {
                    ...signal,
                    id: signal?.id ?? crypto.randomUUID(),
                    reference,
                    name: reference,
                    notes,
                    source,
                  };
                  const [row] = documentedSignals({ signals: [entry] });
                  if (
                    row &&
                    !criterion.shape.expectation.safeParse(
                      signalExpectation(row.expectation),
                    ).success
                  )
                    return "Shorten the reference or source notes to fit the evaluation limit.";
                  return update({
                    ...company,
                    runbookVersion: (company.runbookVersion ?? 1) + 1,
                    signals: put(company.signals, entry),
                  });
                }}
              >
                <label>
                  Reference notes
                  <textarea
                    rows={6}
                    name="notes"
                    defaultValue={signal?.notes}
                  />
                </label>
                <label>
                  Source notes (optional)
                  <textarea name="source" defaultValue={signal?.source} />
                </label>
              </Editor>
            </div>
          );
        })}
      </section>
      <section className="panel">
        <h2>Answer rubrics</h2>
        <small>Shared across companies · One rubric per question type</small>
        {(Object.keys(defaults) as Prompt["type"][]).map((type) => {
          const baseline = defaults[type];
          const text = plan.answerRubrics?.[type] ?? baseline;
          return (
            <div key={type} className={styles.row}>
              <div>
                <h3>{type}</h3>
                <p className="response">{text}</p>
                <small>{text === baseline ? "Default" : "Customized"}</small>
              </div>
              <Editor
                quiet
                title={"Customize " + type + " rubric"}
                action="Save rubric"
                submit={(get) => {
                  const value = get("criteria").trim();
                  if (!value) return "Enter answer quality criteria.";
                  const answerRubrics = { ...plan.answerRubrics };
                  if (value === baseline) delete answerRubrics[type];
                  else answerRubrics[type] = value;
                  return save({ ...plan, answerRubrics });
                }}
              >
                <RubricFields initial={text} baseline={baseline} />
              </Editor>
            </div>
          );
        })}
      </section>
    </>
  );
}
