import { useRouter } from "next/router";
import { useLocalDate, useLocalTime } from "./LocalDate";
import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Editor, put, type Context } from "./CompanyEditor";
import {
  hasRoundHistory,
  interviewStatus,
  scheduleLabels,
  slot,
  roundTypes,
  preparation,
  recommendation,
  provenance,
  type Stage,
  type Round,
  type Practice,
} from "./interviews";
import type { Role } from "./plan";
import { roleName, targetUrl } from "./readiness";

type Props = Context & { role: Role };
type Prep = ReturnType<typeof preparation>;
type Interview = Prep["rounds"][number];

function blank(): Round {
  return { id: crypto.randomUUID(), type: "Other", name: "" };
}
function Move({
  index,
  size,
  name,
  move,
}: {
  index: number;
  size: number;
  name: string;
  move: (delta: number) => void;
}) {
  return (
    <div className="actions">
      <button
        type="button"
        className="quiet"
        aria-label={"Move " + name + " up"}
        disabled={!index}
        onClick={() => move(-1)}
      >
        <ArrowUp />
      </button>
      <button
        type="button"
        className="quiet"
        aria-label={"Move " + name + " down"}
        disabled={index === size - 1}
        onClick={() => move(1)}
      >
        <ArrowDown />
      </button>
    </div>
  );
}
function moved<T>(items: T[], i: number, delta: number) {
  const result = items.slice();
  result.splice(i + delta, 0, ...result.splice(i, 1));
  return result;
}
function ProcessForm({ role, company }: Props) {
  const [stages, setStages] = useState(role.stages ?? []);
  const locked = (id: string) =>
    hasRoundHistory(company, id) ||
    company.applications?.some((a) =>
      a.schedule.some((s) => s.expected === id),
    );
  function add(order: Stage["order"]) {
    setStages([
      ...stages,
      {
        id: crypto.randomUUID(),
        order,
        name: "",
        interviews: order === "Single" ? [blank()] : [blank(), blank()],
      },
    ]);
  }
  return (
    <>
      <input type="hidden" name="stages" value={JSON.stringify(stages)} />
      <p>
        {roleName(role)} · Stages run in order. Interviews inside a group can
        run in parallel or in any order. Linked interviews keep their name and
        format. Add a new round for a different exercise.
      </p>
      {stages.map((stage, i) => {
        const group = stage.order !== "Single";
        function change(patch: Partial<Stage>) {
          setStages(put(stages, { ...stage, ...patch }));
        }
        return (
          <div className="record" key={stage.id}>
            <div className="actions spread">
              <strong>Stage {i + 1}</strong>
              <Move
                index={i}
                size={stages.length}
                name={"stage " + (i + 1)}
                move={(d) => setStages(moved(stages, i, d))}
              />
            </div>
            {group && (
              <>
                <label>
                  Group name
                  <input
                    required
                    value={stage.name}
                    onChange={(e) => change({ name: e.target.value })}
                  />
                </label>
                <label>
                  Group order
                  <select
                    value={stage.order}
                    onChange={(e) =>
                      change({ order: e.target.value as Stage["order"] })
                    }
                  >
                    <option>Parallel</option>
                    <option>Flexible</option>
                  </select>
                </label>
              </>
            )}
            {stage.interviews.map((r, j) => {
              function edit(patch: Partial<Round>) {
                change({
                  interviews: put(stage.interviews, { ...r, ...patch }),
                });
              }
              return (
                <div key={r.id} className={group ? "share" : ""}>
                  {group && (
                    <Move
                      index={j}
                      size={stage.interviews.length}
                      name={"interview " + (j + 1)}
                      move={(d) =>
                        change({ interviews: moved(stage.interviews, j, d) })
                      }
                    />
                  )}
                  <label>
                    Interview name
                    <input
                      required
                      readOnly={locked(r.id)}
                      value={r.name}
                      onChange={(e) => edit({ name: e.target.value })}
                    />
                  </label>
                  <label>
                    Interview format
                    <select
                      disabled={locked(r.id)}
                      value={r.type}
                      onChange={(e) =>
                        edit({ type: e.target.value as Round["type"] })
                      }
                    >
                      {roundTypes.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  {group && stage.interviews.length > 1 && !locked(r.id) && (
                    <button
                      className="quiet"
                      type="button"
                      onClick={() =>
                        change({
                          interviews: stage.interviews.filter(
                            (x) => x.id !== r.id,
                          ),
                        })
                      }
                    >
                      Remove interview
                    </button>
                  )}
                </div>
              );
            })}
            <div className="actions">
              {group && (
                <button
                  className="quiet"
                  type="button"
                  onClick={() =>
                    change({ interviews: [...stage.interviews, blank()] })
                  }
                >
                  Add interview
                </button>
              )}
              {!stage.interviews.some((r) => locked(r.id)) && (
                <button
                  className="quiet"
                  type="button"
                  onClick={() =>
                    setStages(stages.filter((s) => s.id !== stage.id))
                  }
                >
                  Remove stage
                </button>
              )}
            </div>
          </div>
        );
      })}
      <div className="actions">
        <button type="button" className="quiet" onClick={() => add("Single")}>
          Add round
        </button>
        <button type="button" className="quiet" onClick={() => add("Parallel")}>
          Add group
        </button>
      </div>
    </>
  );
}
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
  props: Props & { goalPanel: React.ReactNode },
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
    return targetUrl(company, role) + "&view=Questions&round=" + r.id;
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
  function interview(r: Interview) {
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
              {r.type} · {r.attempts.length ? "Practiced" : "No attempts"}
            </small>
          </div>
          <div className="actions">
            {!r.original && (
              <Link href={questionsUrl(r)}>Browse questions</Link>
            )}
            {practice(r)}
          </div>
        </div>
        {linked && <small>Historical round · Linked to {linked}</small>}
        {focused && selected && application ? (
          <p>
            {slot(selected)} · {focused.context} · {focused.name} ·{" "}
            {interviewStatus(selected)} · {application.status}
          </p>
        ) : schedule && (
          <p>
            {schedule.cancelled && "Cancelled · "}
            {schedule.completed && "Completed · "}
            {schedule.past && "Past · "}
            {schedule.date} · {r.original ? schedule.application : schedule.context} ·{" "}
            {schedule.name} ·{" "}
            {schedule.status}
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
                href={targetUrl(company, role) + "&view=" + view}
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
      <section className="panel">
        <div className="actions spread">
          <h2>Expected interview process</h2>
          <Editor
            title="Edit process"
            quiet={!!expectedCount}
            action="Save process"
            submit={(get) => {
              const stages = (JSON.parse(get("stages")) as Stage[]).map(
                (s) => ({
                  ...s,
                  name: s.order === "Single" ? s.interviews[0].name : s.name,
                }),
              );
              if (
                stages.some(
                  (s) =>
                    !s.name.trim() || s.interviews.some((r) => !r.name.trim()),
                )
              )
                return "Name each stage and interview.";
              return update({
                ...company,
                roles: put(company.roles, { ...role, stages }),
              });
            }}
          >
            <ProcessForm {...props} />
          </Editor>
        </div>
        {planned.length ? (
          <p>
            {planned.filter((r) => r.attempts.length).length} of{" "}
            {planned.length} expected interviews practiced · Proficiency
            unassessed · Retention unknown
          </p>
        ) : (
          <p>
            Add expected rounds for this role. You can practice before an
            opening or application.
          </p>
        )}
        {role.stages?.map((s, i) => (
          <div className="stage" key={s.id}>
            <span className="caption">
              Stage {i + 1}
              {s.order !== "Single" && " · " + s.order}
            </span>
            {s.order !== "Single" && <h3>{s.name}</h3>}
            {s.interviews.map((r) =>
              interview(rounds.find((x) => x.id === r.id)!),
            )}
          </div>
        ))}
        {rounds.length > expectedCount && (
          <>
            <h3>Different application rounds</h3>
            {rounds.slice(expectedCount).map(interview)}
          </>
        )}
      </section>
    </div>
  );
}
