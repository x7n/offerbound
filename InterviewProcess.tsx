import { useRouter } from "next/router";
import { useLocalDate, useLocalTime } from "./LocalDate";
import { useState } from "react";
import Link from "next/link";
import { ProcessEditor, type ProcessRequest } from "./ProcessEditor";
import { Editor, type Context } from "./CompanyEditor";
import {
  interviewStatus,
  scheduleLabels,
  slot,
  preparation,
  recommendation,
  provenance,
  type Round,
  type Practice,
} from "./interviews";
import type { Role } from "./plan";
import { roleName, setupOrigin, setupUrl } from "./readiness";

type Props = Context & { role: Role };
type Prep = ReturnType<typeof preparation>;
type Interview = Prep["rounds"][number];

function origin(plan: Context["plan"], record: Prep["records"][number]) {
  const company = plan.companies.find((c) => c.id === record.company);
  const role = company?.roles.find((r) => r.id === record.role);
  return company
    ? company.name + " · " + (role ? roleName(role) : "Whole company")
    : "Independent practice";
}
function PracticeFields({
  round,
  records,
  plan,
}: Props & { round: Interview; records: Prep["records"] }) {
  const today = useLocalDate();
  const [openedOn] = useState(today);
  const [kind, setKind] = useState("New practice");
  const draft = kind === "New practice" ? round.draft : undefined;
  const [questions, setQuestions] = useState<Record<string, string>>({
    "New practice": round.questions[0]?.id ?? "",
  });
  const question = questions[kind] ?? "";
  const exercise = kind + ":" + question;
  const [edits, setEdits] = useState<Record<string, Record<string, string>>>({});
  function field(name: string, initial = "") {
    return {
      name,
      value: edits[exercise]?.[name] ?? initial,
      onChange: (
        e: React.ChangeEvent<
          HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
        >,
      ) => {
        const value = e.target.value;
        setEdits((prev) => ({
          ...prev,
          [exercise]: { ...prev[exercise], [name]: value },
        }));
      },
    };
  }
  const date = field("date", draft?.date ?? openedOn);
  const q = round.questions.find((q) => q.id === question);
  const available = records.filter(
    (a) => !round.attempts.some((p) => p.id === a.id),
  );
  const [attempt, setAttempt] = useState("");
  const prior = available.find((a) => a.id === attempt);
  return (
    <>
      <label>
        Activity
        <select
          name="kind"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option>New practice</option>
          <option>Previous practice</option>
          <option>External practice</option>
          {!!available.length && <option>Reuse saved attempt</option>}
        </select>
      </label>
      {kind === "Reuse saved attempt" ? (
        <>
          <label>
            Saved attempt
            <select
              name="attempt"
              required
              value={attempt}
              onChange={(e) => setAttempt(e.target.value)}
            >
              <option value="">Choose prior work</option>
              {available.map((a) => (
                <option key={a.id} value={a.id}>
                  {origin(plan, a)} · {a.date} · {a.name} · {a.provenance} ·{" "}
                  {a.prompt}
                </option>
              ))}
            </select>
          </label>
          {prior && (
            <>
              <strong>
                {origin(plan, prior)} · {prior.date} · {prior.name}
              </strong>
              <small>{prior.provenance}</small>
              <p className="response">{prior.prompt}</p>
              <p className="response">{prior.notes}</p>
            </>
          )}
          <small>
            Link this work to the round without transferring assessment credit.
          </small>
        </>
      ) : (
        <div>
          {!draft && !!round.questions.length && (
            <label>
              Practice question
              <select
                name="question"
                value={question}
                onChange={(e) =>
                  setQuestions({ ...questions, [kind]: e.target.value })
                }
              >
                {round.questions.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.text}
                  </option>
                ))}
                <option value="">Own exercise</option>
              </select>
            </label>
          )}
          {draft ? (
            <p className="response">{draft.prompt}</p>
          ) : q ? (
            <p className="response">
              {q.text}
              {"\n"}
              {q.detail}
            </p>
          ) : (
            <label>
              Exercise
              <input {...field("prompt", round.name)} required />
            </label>
          )}
          {kind !== "New practice" && (
            <label>
              Source
              <input {...field("source")} required />
            </label>
          )}
          <label>
            Practice date
            <input
              type="date"
              {...date}
              max={draft && date.value === draft.date && draft.date > today ? draft.date : today}
              required
            />
          </label>
          <label>
            Assistance
            <select {...field("assistance", draft?.assistance ?? "Unspecified")}>
              <option>Unspecified</option>
              <option>Unaided</option>
              <option>With assistance</option>
            </select>
          </label>
          <label>
            Response, notes or link to work
            <textarea
              rows={5}
              {...field("notes", draft?.notes)}
              required={kind === "New practice"}
            />
          </label>
          {kind === "New practice" && (
            <button className="quiet" name="pause" value="yes">
              Save draft
            </button>
          )}
          <small>
            Logged attempts count toward interview coverage only. Proficiency
            stays unassessed.
          </small>
        </div>
      )}
    </>
  );
}
export default function InterviewProcess(
  props: Props & { goalPanel: React.ReactNode; processDraft: React.RefObject<ProcessRequest | null> },
) {
  const { role, company, plan, update } = props;
  const today = useLocalDate();
  const { query } = useRouter();
  const application = company.applications?.find(
    (a) => a.role === role.id && a.id === query.application,
  );
  const selected = application?.schedule.find((s) => s.id === query.interview);
  const { rounds, next, records } = preparation(company, role, plan, today, useLocalTime());
  const expectedCount =
    role.stages?.reduce((n, s) => n + s.interviews.length, 0) ?? 0;
  const planned = rounds.slice(0, expectedCount);
  function questionsUrl(r: Interview) {
    return setupUrl(company, role, setupOrigin(company, query), "Questions") + "&round=" + r.id;
  }
  function practice(r: Interview, primary = false) {
    if (primary && r.draftPrompt && !r.draft)
      return <Link href={questionsUrl(r)}>Resume question practice</Link>;
    return (
      <Editor
        title={"Practice · " + r.label}
        label={
          r.draft
            ? "Resume practice"
            : primary
              ? "Start practice"
              : "Practice round"
        }
        quiet={!primary}
        action="Log practice"
        submit={(get) => {
          if (get("attempt"))
            return update({
              ...company,
              reuse: [
                ...(company.reuse ?? []),
                { attempt: get("attempt"), round: r.id },
              ],
            });
          const draft = get("kind") === "New practice" ? r.draft : undefined;
          const q = r.questions.find((q) => q.id === get("question"));
          const prompt =
            draft?.prompt ??
            (q ? [q.text, q.detail].filter(Boolean).join("\n") : get("prompt"));
          if (
            !prompt.trim() ||
            (get("kind") === "New practice" && !get("notes").trim()) ||
            (get("kind") !== "New practice" && !get("source"))
          )
            return "Complete the required fields.";
          const entry: Practice = {
            id: draft?.id ?? crypto.randomUUID(),
            paused: !!get("pause"),
            round: r.id,
            role: role.id,
            name: r.name,
            question: draft ? draft.question : q?.id,
            prompt,
            kind: get("kind") as Practice["kind"],
            source: get("source") || "Offerbound",
            date: get("date"),
            assistance: get("assistance"),
            notes: get("notes"),
          };
          return update({
            ...company,
            practice: [
              entry,
              ...(company.practice ?? []).filter((p) => p.id !== entry.id),
            ],
          });
        }}
      >
        <PracticeFields {...props} records={records} round={r} />
      </Editor>
    );
  }
  function interview(r: Interview, template?: Round) {
    const focused =
      application && selected &&
      (selected.expected === r.id || selected.id === r.id)
        ? scheduleLabels(company, application, selected)
        : undefined;
    const schedule = r.original ?? r.schedule;
    const linked = r.original?.linked;
    return (
      <article className="record" key={r.id} id={"round-" + r.id} tabIndex={-1}>
        <div className="actions spread">
          <div>
            <strong>{r.label}</strong>
            <small>
              {template?.specialty ?? r.type}{template?.minutes && " · " + template.minutes + " min"} · {r.attempts.length ? "Practiced" : "No attempts"}
            </small>
          </div>
          <div className="actions">
            {!r.original && (
              <Link href={questionsUrl(r)}>Browse questions</Link>
            )}
            {practice(r)}
          </div>
        </div>
        {template?.prep && <p className="response">{template.prep}</p>}
        {linked && <small>Historical round · Linked to {linked}</small>}
        {focused && selected && application ? (
          <p>
            {slot(selected)} · {focused.context} · {focused.name} ·{" "}
            <span data-outcome={interviewStatus(selected)}>{interviewStatus(selected)}</span> ·{" "}
            <span data-outcome={application.status}>{application.status}</span>
          </p>
        ) : schedule && (
          <p>
            {schedule.cancelled && <><span data-outcome="Cancelled">Cancelled</span> · </>}
            {schedule.completed && <><span data-outcome="Completed">Completed</span> · </>}
            {schedule.past && "Past · "}
            {slot(schedule)} · {r.original ? schedule.application : schedule.context} ·{" "}
            {schedule.name} ·{" "}
            <span data-outcome={schedule.status}>{schedule.status}</span>
          </p>
        )}
        {focused && selected?.debrief && (
          <details>
            <summary>Private debrief</summary>
            <p className="response">{selected.debrief}</p>
          </details>
        )}
        {!!r.attempts.length && (
          <details>
            <summary>Practice history ({r.attempts.length})</summary>
            {r.attempts.map((a) => (
              <div className="record" key={a.id}>
                <strong>
                  {a.date} · {a.name}
                </strong>
                <small>{a.provenance}</small>
                {a.round !== r.id && (
                  <small>Reused from {origin(plan, a)}</small>
                )}
                <p className="response">{a.prompt}</p>
                <p className="response">{a.notes}</p>
                {!a.round && (
                  <Link href={"/assess?id=" + a.id}>Original attempt</Link>
                )}
              </div>
            ))}
          </details>
        )}
      </article>
    );
  }
  return (
    <div className="stack process">
      <section className="panel">
        <ProcessEditor {...props}>
          {planned.length > 0 && (
            <p>
              {planned.filter((r) => r.attempts.length).length} of{" "}
              {planned.length} expected interviews practiced · Proficiency
              unassessed · Retention unknown
            </p>
          )}
          {role.stages?.map((s, i) => (
            <details open className="stage" key={s.id}>
              <summary>
                <span className="caption">
                  Stage {i + 1}
                  {s.order !== "Single" && " · " + s.order}
                </span>
                <strong> · {s.name}</strong>
                {s.interviews.length > 1 && " · " + s.interviews.length + " interviews"}
              </summary>
              {s.interviews.map((r) =>
                interview(rounds.find((x) => x.id === r.id)!, r),
              )}
            </details>
          ))}
        </ProcessEditor>
        {rounds.length > expectedCount && (
          <>
            <h3>Different application rounds</h3>
            {rounds.slice(expectedCount).map(r => interview(r))}
          </>
        )}
      </section>
      {(expectedCount > 0 || rounds.length > 0) && (
        <div className="grid shortlist">
          <section className="panel">
            <h2>Preparation plan</h2>
            {props.goalPanel}
            {next && (
              <div className="next-up share">
                <span className="caption">Next practice</span>
                <h2>{next.label}</h2>
                <p>{recommendation(next)}</p>
                {next.draftPrompt ? (
                  <p>Draft · {next.draftPrompt}</p>
                ) : (
                  next.questions[0] && <p>{next.questions[0].text}</p>
                )}
                {practice(next, true)}
              </div>
            )}
          </section>
          <section className="panel">
            <h2>Role activity</h2>
            <p>
              {company.practice?.some((p) => p.role === role.id)
                ? company.practice
                    .filter((p) => p.role === role.id)
                    .slice(0, 3)
                    .map((p) => (
                      <small key={p.id}>
                        {p.paused ? "Draft" : p.date} · {p.name} ·{" "}
                        {provenance(company, p)}
                      </small>
                    ))
                : rounds.some((r) => r.attempts.length)
                  ? "Prior work linked to this role"
                  : "No interview practice logged yet"}
            </p>
            {["Openings", "Applications"].map((view, i) => (
              <Link
                key={view}
                className="record"
                href={setupUrl(company, role, setupOrigin(company, query), view)}
              >
                {view} ·{" "}
                {(i ? company.applications : company.openings)?.filter(
                  (x) => x.role === role.id,
                ).length ?? 0}
              </Link>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}
