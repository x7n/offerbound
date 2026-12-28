import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ReceiptView } from "./AgentControls";
import { profileLabel, type Receipt } from "./agents";
import { coaching } from "./coaching";
import {
  anchors,
  evidence,
  expectations,
  level,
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
import type { Session } from "./interviews";
import { useLocalDate } from "./LocalDate";
import {
  evaluationKey,
  modelConsentKey,
  readWorkspace,
  subscribePlan,
  testedModels,
  type Company,
  type Plan,
} from "./plan";
import { readResult } from "./resume/events";

const Drawing = dynamic(() => import("./Drawing"), {
  ssr: false,
  loading: () => <p role="status">Opening Excalidraw…</p>,
});
type Card = Report["cards"][number];
function Finding({ card }: { card: Card }) {
  const { task, feedback: f, receipt } = card;
  return (
    <div className="record">
      <strong>
        {task.mode === "Check" ? "Draft check" : task.section} · {task.level}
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
        <ReceiptView entry={receipt} task={task.section} />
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
          {s.finished && r.complete && !r.check && summary(r.cards, true)}
          {r.cards.map((c) => (
            <Finding key={c.receipt.id} card={c} />
          ))}
        </details>
      ))}
    </>
  );
}
function summary(cards: Card[], history = false) {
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
          return history ? (
            <small key={n}>{label}</small>
          ) : (
            <a key={n} href={"#" + slug(n)}>
              {label}
            </a>
          );
        })}
      </div>
    </>
  );
}
function optional(n: Section) {
  return n === "Capacity" || n === "Data flow";
}
function slug(n: Section) {
  return "design-" + n.replaceAll(" ", "-");
}
export type PracticeProps = {
  role?: Company["roles"][number];
  s: Session;
  company: Company;
  plan: Plan;
  label: string;
  save: (s: Session) => boolean;
  close: () => void;
  conflict: boolean;
  unsaved: boolean;
  stored: boolean;
};
export function DesignPractice({
  s,
  company,
  plan,
  label,
  save,
  close,
  conflict,
  unsaved,
  stored,
  role,
}: PracticeProps) {
  const q = s.question;
  const target = [
    company.name,
    role?.title || "No role",
    role?.level && "Role level: " + role.level,
    label,
  ]
    .filter(Boolean)
    .join(" · ");
  const answer: Answer = s.design?.answer ?? {
    fields: { "Design notes": s.answer },
    scene: "",
    diagramRevision: 0,
    level:
      level.options.find(
        (l) => l.toLowerCase() === role?.level.trim().toLowerCase(),
      ) ?? "General",
  };
  const reports = s.design?.reports ?? [],
    runbook = company.runbookVersion ?? 1;
  const date = useLocalDate();
  const models = testedModels(plan);
  const [selection, select] = useState(evaluationKey(models[0]));
  const agent = models.find((m) => evaluationKey(m) === selection);
  const [review, setReview] = useState<{ check?: Section; key: string }>();
  const [running, setRunning] = useState<DesignTask>();
  const [partial, setPartial] = useState("");
  const [cards, setCards] = useState<Card[]>([]);
  const [message, setMessage] = useState("");
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);
  const locked = !!running || conflict;
  const disabled = locked || unsaved;
  const brief = (q.focus ?? []).flatMap((f) =>
    f.priority === "Out of scope"
      ? []
      : [
          {
            topic: f.topic,
            priority: f.priority,
            check: f.check,
            anchor:
              (answer.level !== "General" && f[answer.level].trim()) ||
              anchors[answer.level],
          },
        ],
  );
  const shared = {
    kind: "design" as const,
    question: q.text,
    constraints: q.detail,
    version: q.version ?? 1,
    rubric,
    runbook,
    company: company.name,
    role: role?.title ?? "",
    level: answer.level,
    anchor: anchors[answer.level],
    brief,
  };
  const inputs = names.map((section) => ({
    section,
    values: evidence(answer, section),
  }));
  function tasks(check?: Section): DesignTask[] {
    const result: DesignTask[] = [];
    for (const { section, values } of inputs) {
      if (check && section !== check) continue;
      if (values.length)
        result.push({
          ...shared,
          section,
          mode: check ? "Check" : "Score",
          context: check
            ? undefined
            : inputs
                .filter((row) => row.section !== section)
                .flatMap((row) => row.values),
          expectation: expectations[section],
          evidence: values,
        });
    }
    if (!check && result.length) {
      const values = result.flatMap((t) => t.evidence);
      for (const signal of company.signals ?? []) {
        if (!signal.source.trim() && !signal.notes.trim()) continue;
        result.push({
          ...shared,
          section: "Company signals",
          mode: "Company",
          expectation: [
            "Company signal: " + signal.name,
            "Source: " + (signal.source || "Candidate"),
            "Candidate notes: " + signal.notes,
            "Example in action: " + (signal.example || "None recorded"),
          ]
            .filter(Boolean)
            .join("\n"),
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
  const current = (r: Report) =>
    r.complete &&
    r.rubric === rubric &&
    r.runbook === runbook &&
    r.target === target &&
    r.answer.level === answer.level &&
    (r.check
      ? JSON.stringify(evidence(r.answer, r.check)) ===
        JSON.stringify(evidence(answer, r.check))
      : r.revision === s.revision);
  const full = reports.findLast((r) => !r.check && current(r));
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
        save({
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
          new TextEncoder().encode(JSON.stringify(body)).length <= 65536
        );
      });
    const active = pending && review?.check === check;
    return (
      <>
        <button
          className={check ? "" : "main"}
          disabled={disabled || !valid || !requests.length}
          onClick={() => setReview({ check, key: key(check) })}
        >
          {check
            ? "Check " + (check === "API" ? check : check.toLowerCase())
            : "Evaluate full design"}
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
  const signals = shown.filter((c) => c.task.mode === "Company");
  return (
    <section className="studio practice-session design">
      <div className="actions spread">
        <span className="cap">System design · Question v{q.version ?? 1}</span>
        <button disabled={!!running} onClick={close}>
          {unsaved
            ? "Discard local copy and return to questions"
            : "Back to questions"}
        </button>
      </div>
      <h2 className="response">{q.text}</h2>
      <p className="response">{q.detail}</p>
      <small>
        {target} ·{" "}
        {unsaved
          ? "Unsaved"
          : stored
            ? "Draft saved locally"
            : "Saved locally as you type"}
      </small>
      {conflict && (
        <p role="alert">
          Draft changed elsewhere. Copy your edits before reopening.
        </p>
      )}
      {unsaved && !conflict && (
        <button onClick={() => save(s)}>Retry saving</button>
      )}
      <div className="bank-filters">
        <label>
          Target level
          <select
            disabled={locked}
            value={answer.level}
            onChange={(e) =>
              edit({ ...answer, level: level.parse(e.target.value) })
            }
          >
            {level.options.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          Agent and model
          <select
            disabled={locked}
            value={agent ? selection : ""}
            onChange={(e) => {
              select(e.target.value);
              setReview(undefined);
            }}
          >
            <option value="">Choose a tested model</option>
            {models.map((m) => (
              <option key={m.id} value={evaluationKey(m)}>
                {profileLabel(m.provider, m.profileName)} · {m.engine}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!agent && (
        <Link href="/agents" target="_blank" rel="noopener">
          Connect and test an agent in Settings
        </Link>
      )}
      <small>
        {brief.length ? "Question focus" : "General rubric"} · Rubric v{rubric}{" "}
        · Runbook v{runbook} · {shared.anchor}
      </small>
      {brief.map((f) => (
        <p key={f.topic}>
          {f.priority} · {f.topic} · {f.check} · {f.anchor}
        </p>
      ))}
      <div className="actions">
        {names.map((n) => (
          <a key={n} href={"#" + slug(n)}>
            {n}
          </a>
        ))}
      </div>
      {running && (
        <button onClick={() => control.current?.abort()}>Cancel request</button>
      )}
      <p role="status">{message}</p>
      {full && !running && summary(full.cards)}
      {!full && reports.some((r) => !r.check && r.complete) && (
        <p>Evaluation is out of date. Evaluate again.</p>
      )}
      {names.map((n, i) => {
        const check = reports.findLast((r) => r.check === n && r.complete);
        const active = running?.section === n;
        const card = shown.find((c) => c.task.section === n);
        return (
          <article
            className={"section" + (active ? " running" : "")}
            id={slug(n)}
            key={n}
          >
            <h3 className="actions">
              {active && <span className="orb3" aria-hidden />}
              {i + 1}. {n}
              {optional(n) ? " · Optional" : ""}
            </h3>
            <small>{expectations[n]}</small>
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
                {running.mode === "Check" ? "Checking" : "Evaluating"} {n} ·{" "}
                {partial}
              </p>
            )}
            {check &&
              (current(check) ? (
                <Finding card={check.cards[0]} />
              ) : (
                <p>Check out of date. Check again.</p>
              ))}
            {card && <Finding card={card} />}
          </article>
        );
      })}
      <div
        className={"section" + (running?.mode === "Company" ? " running" : "")}
      >
        <h3>Full evaluation</h3>
        <p>
          Checks offer coaching only. Evaluate to score answered sections at{" "}
          {answer.level} level.
        </p>
        {action()}
        {running?.mode === "Company" && (
          <p role="status">
            <span className="orb3" />
            Checking company signals · {partial}
          </p>
        )}
        {signals.map((c) => (
          <Finding key={c.receipt.id} card={c} />
        ))}
        {full && !signals.length && <p>No documented company signal.</p>}
        <div className="actions">
          <button
            disabled={disabled || !s.answer.trim()}
            onClick={() => {
              if (
                save({
                  ...s,
                  finished: date,
                  evaluated: !!full,
                  design: { target, answer, reports },
                })
              )
                close();
            }}
          >
            Finish practice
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
