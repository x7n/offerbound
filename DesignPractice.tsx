import { overall } from "./answer";
import styles from "./Answer.module.css";
import { PracticePrompt } from "./PracticePrompt";
import dynamic from "next/dynamic";
import { DefaultModel } from "./DefaultModel";
import { useEffect, useRef, useState } from "react";
import { ReceiptView } from "./AgentControls";
import { profileLabel, type Receipt } from "./agents";
import { coaching } from "./coaching";
import {
  anchors, competencies, fullReview,
  designBrief,
  designRequestLimit,
  designRequestSize,
  designTarget,
  matchesDesignIdentity,
  evidence,
  expectations,
  names,
  rubric,
  scores,
  sections,
  validateDesign,
  written,
  type Answer,
  type DesignTask,
  type Report,
  type Section,
} from "./design";
import type { Session, Evaluation } from "./interviews";
import { useLocalDate } from "./LocalDate";
import {
  modelConsentKey,
  readWorkspace,
  subscribePlan,
  defaultModel,
  type Company,
  type Plan,
} from "./plan";
import { documentedSignals } from "./runbook";
import { readResult } from "./resume/events";

const Drawing = dynamic(() => import("./Drawing"), {
  ssr: false,
  loading: () => <p role="status">Opening Excalidraw…</p>,
});
type Card = Report["cards"][number];
function category(task: DesignTask, full: boolean) {
  return full && task.mode === "Score"
    ? competencies.find(([section]) => section === task.section)![1]
    : task.section;
}
function Finding({ card, full = false, linked = false }: { card: Card; full?: boolean; linked?: boolean }) {
  const { task, feedback: f, receipt } = card;
  return (
    <div className="record" id={linked ? "finding-" + receipt.id : undefined} tabIndex={linked ? -1 : undefined}>
      <strong>
        {task.mode === "Check" ? "Draft check" : category(task, full)} · {task.level}
        {!!f?.score && " · " + f.score + " " + scores[f.score - 1]}
      </strong>
      <p className="response">{task.expectation}</p>
      {f && (
        <>
          <blockquote className="response">{f.evidence}</blockquote>
          <p>{f.strength}</p>
          <p>
            <b>{f.judgment}</b> · {f.next}
          </p>
        </>
      )}
      <details>
        <summary>Request receipt · {receipt.outcome}</summary>
        <ReceiptView entry={receipt} task={category(task, full)} />
        <pre className="response">{JSON.stringify(task, null, 2)}</pre>
      </details>
    </div>
  );
}
function Scene({ scene }: { scene: string }) {
  const [open, setOpen] = useState(false);
  return scene ? (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Saved architecture diagram</summary>
      {open && (
        <div className="drawing">
          <Drawing scene={scene} locked change={() => {}} />
        </div>
      )}
    </details>
  ) : null;
}
export function DesignHistory({ s }: { s: Session }) {
  return (
    <>
      {s.finished && s.design && (
        <>
          <small>Target level · {s.design.answer.level}</small>
          <Scene scene={s.design.answer.scene} />
        </>
      )}
      {s.design?.reports.map((r, i) => (
        <details key={i}>
          <summary>
            {!r.complete ? "Incomplete · " : ""}
            {r.check ? "Check " + r.check : "Full evaluation"} ·{" "}
            {r.answer.level} · Answer {r.revision} · Diagram{" "}
            {r.answer.diagramRevision}
          </summary>
          <p>
            {r.target} · Question v{s.question.version ?? 1} · Runbook v
            {r.runbook} · Rubric v{r.rubric}
          </p>
          <p className="response">{written(r.answer)}</p>
          <Scene scene={r.answer.scene} />
          {s.finished && r.complete && !r.check && summary(r, s.question)}
          {r.cards.map((c) => (
            <Finding key={c.receipt.id} card={c} full={r.competencies} linked={!!s.finished && !!r.competencies} />
          ))}
        </details>
      ))}
    </>
  );
}
function summary(report: Report, question: Session["question"]) {
  const { cards } = report;
  if (report.competencies) {
    const rows = cards.filter(card => card.task.mode === "Score");
    const mean = overall(rows.map((row, i) => ({
      name: competencies[i][1], score: row.feedback!.score,
    })), question, report.answer.level);
    return <div className="record">
      <strong className={styles.score}>Overall · {mean} / 4</strong>
      {rows.map(({ task, feedback, receipt }, i) => <p key={task.section}>
        <a href={"#finding-" + receipt.id}>
          {competencies[i][1]} · {feedback?.score} {scores[(feedback?.score ?? 1) - 1]}
        </a>
      </p>)}
    </div>;
  }
  const rated = cards
    .filter((c) => c.feedback?.score)
    .sort((a, b) => b.feedback!.score - a.feedback!.score);
  if (!rated.length) return null;
  const strongest = rated[0],
    next = rated.at(-1)!;
  return (
    <>
      <h3>
        {rated.length} of {names.length} sections scored
      </h3>
      <p>
        <b>{strongest.task.section}</b> · {strongest.feedback!.strength}
      </p>
      <p>
        Next · {next.task.section} · {next.feedback!.next}
      </p>
      <div className="actions">
        {names.map((n) => {
          const score = rated.find((c) => c.task.section === n)?.feedback
            ?.score;
          const label =
            n +
            " · " +
            (score
              ? score + " " + scores[score - 1]
              : optional(n)
                ? "Skipped"
                : "Unscored");
          return <small key={n}>{label}</small>;
        })}
      </div>
    </>
  );
}
function optional(n: Section) {
  return n === "Capacity" || n === "Data flow";
}
const groups: { title: string; members: Section[]; guidance: string }[] = [
  {
    title: "Requirements & scale", members: ["Requirements", "Capacity"],
    guidance: "State who the system serves, what they need and what a successful response looks like.",
  },
  {
    title: "Entities & interfaces", members: ["Core entities", "API"],
    guidance: "Show where each record is created and which interfaces can change it.",
  },
  {
    title: "High-level architecture", members: ["Architecture", "Data flow"],
    guidance: "Trace a request through the diagram. Mark where it can fail and what the caller sees.",
  },
  {
    title: "Deep dives", members: ["Deep dives"],
    guidance: "Pick a constraint that could break the design. Explain your choice and how you would test it.",
  },
];
function slug(n: Section) {
  return "design-" + n.replaceAll(" ", "-");
}
export type PracticeProps = {
  role?: Company["roles"][number];
  s: Session;
  company?: Company;
  plan: Plan;
  label: string;
  save: (s: Session, result?: Report | Evaluation) => Promise<boolean>;
  retry: () => void;
  close: () => void;
  conflict: boolean;
  unsaved: boolean;
  stored: boolean;
  tabs: (busy: boolean) => React.ReactNode;
  picker: (busy: boolean) => React.ReactNode;
  history?: (busy: boolean) => React.ReactNode;
};
// Before structured target snapshots, the full display label was persisted.
// Only recover identity from that label, never from a renamed live role.
function legacyIdentity(s: Session, independent: boolean) {
  if (!s.finished || s.submittedTarget) return;
  if (!s.design) return null;
  if (independent) return s.design.target === designTarget("Independent practice", "", "", s.label)
    ? { company: "", role: "" } : null;
  const reports = s.design.reports.filter(r => r.target === s.design?.target);
  const previous = reports[0]?.cards[0]?.task;
  if (previous) {
    if (!reports.every(r => matchesDesignIdentity(r, previous))) return null;
    const answer = JSON.stringify(s.design.answer);
    if (reports.some(r => r.revision === s.revision && JSON.stringify(r.answer) === answer))
      return { company: previous.company, role: previous.role };
  }
  const label = s.design.target.slice(0, -(" · " + s.label).length);
  if (!s.role) return { company: label.slice(0, -" · No role".length), role: "" };
  const [company, role, level, extra] = label.split(" · ");
  if (!company?.trim() || !role?.trim() || extra !== undefined ||
      (level !== undefined && !/^Role level: .{1,80}$/su.test(level))) return null;
  return { company, role };
}

export function DesignPractice({
  s,
  company,
  plan,
  label,
  save,
  retry,
  close,
  conflict,
  unsaved,
  stored,
  role, tabs, picker, history,
}: PracticeProps) {
  const q = s.question;
  const target = (s.finished && s.design?.target) || designTarget(company?.name ?? "Independent practice", role?.title ?? "", role?.level ?? "", label);
  const answer: Answer = s.design?.answer ?? {
    fields: { "Design notes": s.answer },
    scene: "",
    diagramRevision: 0,
    level: s.practiceLevel ?? "General",
  };
  const weights = q.weights?.[answer.level];
  const reports = s.design?.reports ?? [],
    runbook = company?.runbookVersion ?? 1;
  const date = useLocalDate();
  const agent = defaultModel(plan);
  const [review, setReview] = useState<{ check?: Section; key: string }>();
  const [running, setRunning] = useState<DesignTask>();
  const [partial, setPartial] = useState("");
  const [cards, setCards] = useState<Card[]>([]);
  const [message, setMessage] = useState("");
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);
  const locked = !!running || conflict;
  const disabled = locked || unsaved;
  const brief = designBrief(q.focus, answer.level);
  const savedIdentity = s.submittedTarget ?? legacyIdentity(s, !company);
  const shared = {
    kind: "design" as const,
    question: q.text,
    constraints: q.detail,
    version: q.version ?? 1,
    rubric,
    runbook,
    company: savedIdentity?.company ?? company?.name ?? "",
    role: savedIdentity?.role ?? role?.title ?? "",
    level: answer.level,
    anchor: anchors[answer.level],
    brief,
  };
  const inputs = names.map((section) => ({
    section,
    values: evidence(answer, section),
  }));
  const documented = company ? documentedSignals(company) : [];
  function tasks(check?: Section): DesignTask[] {
    const result: DesignTask[] = [];
    if (savedIdentity === null) return result;
    if (check) {
      const values = evidence(answer, check);
      if (values.length) result.push({ ...shared, section: check, mode: "Check",
        expectation: expectations[check], evidence: values });
    } else {
      for (const row of fullReview(answer)) result.push({ ...shared, ...row, mode: "Score" });
    }
    if (!check && result.length) {
      const values = result[0].evidence;
      for (const { expectation } of documented) {
        result.push({
          ...shared,
          section: "Company signals",
          mode: "Company",
          expectation,
          evidence: values,
        });
      }
    }
    return result;
  }
  function key(check?: Section) {
    return JSON.stringify([
      modelConsentKey(plan, agent),
      s.revision,
      target,
      tasks(check),
    ]);
  }
  const pending =
    review && agent && review.key === key(review.check)
      ? tasks(review.check)
      : undefined;
  if (review && !pending) setReview(undefined);
  const current = (r: Report) =>
    r.complete &&
    r.rubric === rubric &&
    r.runbook === runbook &&
    r.target === target &&
    matchesDesignIdentity(r, shared) &&
    r.answer.level === answer.level &&
    (r.check
      ? (r.check !== "Architecture" ||
          r.answer.diagramRevision === answer.diagramRevision) &&
        JSON.stringify(evidence(r.answer, r.check)) ===
          JSON.stringify(evidence(answer, r.check))
      : r.revision === s.revision);
  const full = reports.findLast(r => r.competencies && !r.check && current(r));
  function edit(next: Answer) {
    if (locked || control.current) return;
    setReview(undefined);
    setMessage("");
    save({
      ...s,
      answer: written(next),
      revision: s.revision + 1,
      design: { target, answer: next, reports },
    });
  }
  async function send() {
    if (!pending || !review || !agent || disabled || control.current) return;
    setReview(undefined);
    setMessage("");
    setCards([]);
    const workspace = readWorkspace();
    if (!workspace || JSON.stringify(plan) !== JSON.stringify(workspace.plan)) {
      setMessage("Plan changed. Review again.");
      return;
    }
    const { provider, engine, profileId, profileName } = agent;
    const controller = new AbortController();
    control.current = controller;
    let stale = false;
    const unsubscribe = subscribePlan(() => {
      if (workspace.isCurrent()) return;
      stale = true;
      controller.abort();
      setRunning(undefined);
    });
    const requireCurrent = () => {
      if (controller.signal.aborted || !workspace.isCurrent()) throw Error();
    };
    const report: Report = {
      target,
      answer,
      revision: s.revision,
      rubric,
      runbook,
      check: review.check,
      competencies: review.check ? undefined : true,
      cards: [],
      complete: false,
    };
    try {
      for (const task of pending) {
        requireCurrent();
        if (
          location.hostname !== "127.0.0.1" ||
          location.protocol !== "http:"
        )
          throw Error();
        setRunning(task);
        setPartial("");
        const receipt: Receipt = {
          id: crypto.randomUUID(),
          provider,
          engine,
          profileId,
          profileName,
          date: new Date().toISOString(),
          outcome: "Failed",
          usage: {},
        };
        const card: Card = { task, receipt };
        report.cards.push(card);
        const res = await fetch("/local-assessment", {
          method: "POST",
          signal: controller.signal,
          credentials: "omit",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/x-ndjson",
          },
          body: JSON.stringify({ provider, engine, coach: task }),
        });
        if (!res.ok) throw Error();
        const result = await readResult(res, (event) => {
          requireCurrent();
          if (event.type === "finding" && event.fields.finding)
            setPartial(event.fields.finding);
        });
        requireCurrent();
        receipt.usage = result.usage;
        card.feedback = validateDesign(task, result.feedback);
        if (!card.feedback) throw Error();
        receipt.outcome = "Completed";
        setCards([...report.cards]);
      }
      report.complete = true;
    } catch {
      if (controller.signal.aborted && report.cards.length)
        report.cards.at(-1)!.receipt.outcome = "Canceled";
      setMessage(
        controller.signal.aborted
          ? "Canceled. Sent text cannot be recalled."
          : "Request failed. Check the connection and retry.",
      );
    } finally {
      unsubscribe();
      if (stale || !workspace.isCurrent())
        setMessage("Plan changed. Result discarded. Review again.");
      else if (report.cards.length)
        await save({
          ...s,
          design: { target, answer, reports: [...reports, report] },
        });
      control.current = null;
      setRunning(undefined);
      setPartial("");
      setCards([]);
    }
  }
  function action(check?: Section) {
    const requests = tasks(check);
    const valid =
      agent &&
      requests.every((coach) => {
        const body = { provider: agent.provider, engine: agent.engine, coach };
        return (
          coaching.safeParse(body).success &&
          designRequestSize(agent, coach) <= designRequestLimit
        );
      });
    const active = pending && review?.check === check;
    return (
      <>
        <button
          className={check ? "" : "main"}
          disabled={disabled || !valid || !requests.length || (!s.practiceLevel && !history)}
          onClick={() => setReview({ check, key: key(check) })}
        >
          {check
            ? "Check " + (check === "API" ? check : check.toLowerCase())
            : history ? "Score this submission" : "Evaluate full design"}
        </button>
        {agent && !!requests.length && !valid && (
          <p>
            Shorten the prompt, criteria or evidence to fit the assessment
            request.
          </p>
        )}
        {active && agent && (
          <div className="record">
            <h3>Review before sharing</h3>
            <p>
              {profileLabel(agent.provider, agent.profileName)} · {agent.engine}{" "}
              · {pending.length} request(s). Provider charges may apply. Only
              the following data is shared.
            </p>
            {pending.map((t, i) => (
              <pre key={i} className="response">
                {JSON.stringify(t, null, 2)}
              </pre>
            ))}
            <div className="actions">
              <button className="main" disabled={disabled} onClick={send}>
                Approve and send
              </button>
              <button onClick={() => setReview(undefined)}>
                Cancel sharing
              </button>
            </div>
          </div>
        )}
      </>
    );
  }
  const shown =
    running && running.mode !== "Check" ? cards : (full?.cards ?? []);
  const prompt = <PracticePrompt question={q} busy={!!running} unsaved={unsaved} close={close}>{tabs(!!running)}</PracticePrompt>;
  const cancelRequest = running && <button onClick={() => control.current?.abort()}>Cancel request</button>;
  if (history) return <section className={"studio design " + styles.workspace}>
    {prompt}
    {history(!!running)}
    {!s.evaluated && <>
      <DefaultModel model={agent} />
      {savedIdentity === null ? <p>Saved company and role are ambiguous. Restart this version to score a new draft.</p> : action()}
      {cancelRequest}
      <p role="status">{running ? "Evaluating " + category(running, true) : message}</p>
    </>}
  </section>;
  return (
    <section className={"studio practice-session design " + styles.workspace}>
      {prompt}
      <div className={styles.line}>
      <small>
        {target} ·{" "}
        {unsaved
          ? "Unsaved"
          : stored
            ? "Draft saved locally"
            : "Saved locally as you type"}
      </small>
      {picker(locked)}
      </div>
      <details>
        <summary>Evaluation rubric · Four competencies</summary>
        <p>{answer.level} · {shared.anchor}</p>
        {competencies.map(([id, name, text]) => <p key={id}><b>{name}</b> · {text}{weights && " Weight · " + (weights[name] ?? 1)}</p>)}
        <small>Overall is the {weights ? "weighted " : ""}mean of four scores from 1 to 4. Section checks are unscored.</small>
        {brief.map(f => <p key={f.topic}>{f.priority} · {f.topic} · {f.check} · {f.anchor}</p>)}
      </details>
      {conflict && (
        <p role="alert">
          Draft changed elsewhere. Copy your edits before reopening.
        </p>
      )}
      {unsaved && !conflict && (
        <button onClick={retry}>Retry saving</button>
      )}
      <nav className={styles.jumps} aria-label="Design steps">
        {groups.map(({ title, members }, index) => (
          <a key={title} href={"#" + slug(members[0])}>
            <span aria-hidden>
              {inputs.some(input => members.includes(input.section) && input.values.length) ? "✓" : index + 1}
            </span>
            {title}
          </a>
        ))}
      </nav>
      {cancelRequest}
      <p role="status">{message}</p>
      {full && !running && summary(full, q)}
      {!full && reports.some((r) => !r.check && r.complete) && (
        <p>Evaluation is out of date. Evaluate again.</p>
      )}
      <div className={styles.sheet}>
      {groups.map(({ title, members, guidance }, index) => <article key={title} id={slug(members[0])} tabIndex={-1}>
        <h3><span>0{index + 1} </span>{title}</h3>
        <small>{guidance}</small>
        {members.map(n => {
        const check = reports.findLast((r) => r.check === n && r.complete);
        const active = running?.mode === "Check" && running.section === n;
        return (
          <div className={active ? "running" : undefined} key={n} id={members[0] === n ? undefined : slug(n)}>
            {n === "Deep dives" && answer.fields["Non-functional requirements"]?.trim() && (
              <aside>
                <strong>Non-functional requirements</strong>
                <p className="response">{answer.fields["Non-functional requirements"]}</p>
              </aside>
            )}
            {n === "Architecture" && (
              <div className="drawing">
                <Drawing
                  scene={answer.scene}
                  locked={locked}
                  change={(scene) =>
                    edit({
                      ...answer,
                      scene,
                      diagramRevision: answer.diagramRevision + 1,
                    })
                  }
                />
              </div>
            )}
            {sections[n].map((field) => {
              const props = {
                disabled: locked,
                value: answer.fields[field] ?? "",
                onChange: (
                  e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
                ) =>
                  edit({
                    ...answer,
                    fields: { ...answer.fields, [field]: e.target.value },
                  }),
              };
              return (
                <label key={field}>
                  {field}
                  {n === "Capacity" && field !== "Assumptions" ? (
                    <input {...props} />
                  ) : (
                    <textarea rows={3} {...props} />
                  )}
                </label>
              );
            })}
            {action(n)}
            {active && (
              <p role="status">
                Checking {n} ·{" "}
                {partial}
              </p>
            )}
            {check &&
              (current(check) ? (
                <Finding card={check.cards[0]} />
              ) : (
                <p>Check out of date. Check again.</p>
              ))}
          </div>
        );
      })}
      <div className={styles.line}>
        {index > 0 && <a href={"#" + slug(groups[index - 1].members[0])}>Previous · {groups[index - 1].title}</a>}
        {groups[index + 1] && <a href={"#" + slug(groups[index + 1].members[0])}>Next · {groups[index + 1].title}</a>}
      </div>
      </article>)}
      </div>
      <div
        className={"section" + (running && running.mode !== "Check" ? " running" : "")}
      >
        <h3>Full evaluation</h3>
        <DefaultModel model={agent} />
        <small>Rubric v{rubric} · Runbook v{runbook} · {shared.anchor}</small>
        <p>Section checks offer coaching only. Full scoring considers the diagram and notes together.</p>
        {action()}
        {running && running.mode !== "Check" && (
          <p role="status">
            <span className="orb3" />
            {running.mode === "Company" ? "Checking company signals" : "Evaluating " + category(running, true)} · {partial}
          </p>
        )}
        {shown.map((c) => (
          <Finding key={c.receipt.id} card={c} full linked />
        ))}
        {company && full && !documented.length && <p>No documented company signal.</p>}
        <div className="actions">
          <button
            disabled={disabled || !s.practiceLevel || !inputs.some((row) => row.values.length)}
            onClick={async () => {
              if (
                await save({
                  ...s,
                  finished: date,
                  design: { target, answer, reports },
                }, full)
              )
                close();
            }}
          >
            Submit answer
          </button>
          <small>
            {full ? "Evaluated" : "Unassessed"} ·{" "}
            {s.round ? "Counts toward this round only." : "No round coverage."}{" "}
            No proficiency assigned.
          </small>
        </div>
      </div>
      <DesignHistory s={s} />
    </section>
  );
}
