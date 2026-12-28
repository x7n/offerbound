import { DesignPractice, DesignHistory, type PracticeProps } from "./DesignPractice";
import { StoryPicker } from "./StoryPicker";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { failedResult, profileLabel, usage, type Receipt } from "./agents";
import {
  coaching,
  evidenceLimit,
  judgment,
  rewrite,
  validateCoach,
  type Coach,
} from "./coaching";
import { ReceiptView } from "./AgentControls";
import { put, type Context } from "./CompanyEditor";
import {
  matchesDraft,
  session,
  type Evaluation,
  type Session,
} from "./interviews";
import { useLocalDate } from "./LocalDate";
import {
  evaluationKey,
  modelConsentKey,
  readWorkspace,
  testedModels,
  type Company,
} from "./plan";
import { roleLabel } from "./readiness";
import { anchors, rubricVersion } from "./runbook";

type Card = Evaluation["findings"][number];
type Check = Pick<Card, "name" | "expectation" | "signal">;
type Props = Context & { initial: Session; label: string; close: () => void };

function activeEvaluation(s: Session, company: Company) {
  const matching = s.evaluations.filter(
    (e) =>
      e.revision === s.revision &&
      e.runbook === (company.runbookVersion ?? 1) &&
      e.rubric === rubricVersion,
  );
  return matching.findLast((e) => e.complete) ?? matching.at(-1);
}
function status(evaluated?: boolean) {
  return evaluated ? "Evaluated" : "Unassessed";
}
function target(company: Company, s: Session) {
  return s.role ? roleLabel(company, s.role) : "No role · General baseline";
}
function findingLabel(card: Card, index: number) {
  return `${card.signal ? "Company signal" : "Core"} · ${index + 1} · ${card.name}`;
}
function Evidence({ card, index }: { card: Card; index: number }) {
  const { feedback, receipt } = card;
  return (
    <>
      {feedback && (
        <>
          <strong>{feedback.verdict}</strong>
          <p className="response">
            {feedback.evidence
              ? "“" + feedback.evidence + "”"
              : "No evidence supplied."}
          </p>
          <p>{feedback.reason}</p>
          <p>{feedback.followUp}</p>
        </>
      )}
      <details>
        <summary>Request receipt</summary>
        <ReceiptView entry={receipt} task={findingLabel(card, index)} />
      </details>
    </>
  );
}
function Reports({ session: s }: { session: Session }) {
  return (
    <>
      {s.evaluations.map((e) => (
        <details key={e.id}>
          <summary>
            {e.complete ? "Evaluation" : "Incomplete evaluation"} · Response{" "}
            {e.revision} · Runbook v{e.runbook}
          </summary>
          <p>
            {e.target} · Question v{s.question.version ?? 1} · Rubric v
            {e.rubric}
          </p>
          {e.story && <small>{e.origin?.label ?? "Private story"}</small>}
          <p className="response">{e.answer}</p>
          {e.findings.map((c, i) => (
            <div className="record" key={i}>
              <strong>{findingLabel(c, i)}</strong>
              <p>{c.expectation}</p>
              <Evidence card={c} index={i} />
            </div>
          ))}
          {e.complete && !e.findings.some((c) => c.signal) && (
            <p>No documented company signal.</p>
          )}
          {s.changes
            .filter((c) => c.evaluation === e.id)
            .map((c) => (
              <div key={c.receipt.id}>
                <ReceiptView
                  entry={c.receipt}
                  task={"Rewrite · " + c.criterion}
                />
                <p className="response">Additional evidence · {c.context}</p>
                <p className="response">
                  {c.applied ? "Applied" : "Not applied"} · {c.proposal}
                </p>
              </div>
            ))}
        </details>
      ))}
    </>
  );
}
export function SessionHistory({
  company,
  session: s,
}: {
  company: Company;
  session: Session;
}) {
  return (
    <div className={s.design ? "record design" : "record"}>
      <strong>
        {s.finished} · {s.label} · {status(s.evaluated)}
      </strong>
      <small>
        {s.design?.target ?? target(company, s)} ·{" "}
        {s.design
          ? "System design"
          : (s.origin?.label ??
            (s.story ? "Private story" : "Written response"))}{" "}
        · Question v{s.question.version ?? 1}
      </small>
      <p className="response">{s.question.text}</p>
      <p className="response">{s.question.detail}</p>
      <p className="response">{s.answer}</p>
      <DesignHistory s={s} />
      <Reports session={s} />
    </div>
  );
}

export function PracticeWorkspace({
  company,
  plan,
  update,
  initial,
  label,
  close,
}: Props) {
  const [s, setSession] = useState(initial);
  const [unsaved, setUnsaved] = useState(false);
  const [stored, setStored] = useState(
    company.sessions?.find((d) => d.id === initial.id),
  );
  const role = company.roles.find((r) => r.id === s.role);
  const round = role?.stages
    ?.flatMap((stage) => stage.interviews)
    .find((r) => r.id === s.round);
  const conflict =
    (!!s.role && !role) ||
    (!!s.round &&
      (!round || (round.type !== "Other" && round.type !== s.question.type))) ||
    JSON.stringify(stored) !==
      JSON.stringify(company.sessions?.find((d) => d.id === initial.id)) ||
    !!company.sessions?.some((d) => d.id !== s.id && matchesDraft(d, s));
  const q = s.question;
  const question = [q.text, q.detail].filter(Boolean).join("\n");
  const source =
    q.type === "System design"
      ? "System design"
      : (s.origin?.label ?? (s.story ? "Private story" : "Written response"));
  function save(draft: Session) {
    if (conflict) return false;
    const next = { ...draft, label };
    const discard =
      !next.finished &&
      !next.answer.trim() &&
      !next.design?.reports.length &&
      !next.evaluations.length &&
      !next.changes.length;
    const record = {
      ...company,
      sessions: discard
        ? company.sessions?.filter((d) => d.id !== next.id)
        : put(company.sessions, next),
    };
    if (next.finished && next.round && next.role) {
      record.practice = [
        {
          id: next.id,
          role: next.role,
          round: next.round,
          name: next.label,
          question: q.id,
          prompt: question,
          notes: next.answer,
          date: next.finished,
          kind: "New practice",
          source,
          assistance: [
            status(next.evaluated),
            next.rewritten ? "Agent rewrite applied" : "",
          ]
            .filter(Boolean)
            .join(" · "),
        },
        ...(company.practice ?? []),
      ];
    }
    const ok = update(record);
    if (ok) setStored(discard ? undefined : session.parse(next));
    setUnsaved(!ok);
    setSession(
      ok ? next : { ...next, finished: undefined, evaluated: undefined },
    );
    return ok;
  }
  const props = {
    s,
    company,
    plan,
    role,
    label,
    save,
    close,
    conflict,
    unsaved,
    stored: !!stored,
  };
  return q.type === "System design" ? (
    <DesignPractice {...props} />
  ) : (
    <BehavioralPractice {...props} question={question} source={source} />
  );
}

function BehavioralPractice({
  s,
  company,
  plan,
  role,
  label,
  save,
  close,
  conflict,
  unsaved,
  stored,
  question,
  source,
}: PracticeProps & { question: string; source: string }) {
  const q = s.question;
  const date = useLocalDate();
  const response = useRef<HTMLTextAreaElement>(null);
  const replacing = useRef(false);
  const deletion = useRef<{
    type: string;
    start: string;
    caret: number;
  } | null>(null);
  const removed = useRef<{
    replacedAnswer: string;
    beforeDeletion?: string;
    original?: string;
    source: Pick<Session, "story" | "origin" | "rewritten">;
  } | null>(null);
  useEffect(() => {
    if (!response.current) return;
    const field = response.current;
    function beforeInput({ inputType }: InputEvent) {
      replacing.current =
        field.selectionStart === 0 && field.selectionEnd === field.value.length;
      if (
        field.selectionStart !== field.selectionEnd ||
        (inputType !== "deleteContentBackward" &&
          inputType !== "deleteContentForward")
      ) {
        deletion.current = null;
      } else if (
        deletion.current?.type !== inputType ||
        deletion.current.caret !== field.selectionStart
      ) {
        deletion.current = {
          type: inputType,
          start: field.value,
          caret: field.selectionStart,
        };
      }
    }
    field.addEventListener("beforeinput", beforeInput);
    return () => field.removeEventListener("beforeinput", beforeInput);
  }, []);

  const verified = testedModels(plan);
  const [selection, select] = useState(evaluationKey(verified[0]));
  const agent = verified.find((t) => evaluationKey(t) === selection);
  const [review, setReview] = useState<string>();
  if (selection && !agent) {
    select("");
    setReview(undefined);
  }
  const [active, setActive] = useState<{ index: number; runbook: number }>();
  const [stream, setStream] = useState<Card[]>([]);
  const [message, setMessage] = useState("");
  const [index, setIndex] = useState<number>();
  const [context, setContext] = useState("");
  const [proposal, setProposal] = useState<Session["changes"][number]>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const busy = active !== undefined;
  const checks: Check[] = anchors(q, role);
  const coreCount = checks.length;
  for (const signal of company.signals ?? []) {
    if (!signal.notes.trim() && !signal.source.trim()) continue;
    checks.push({
      signal,
      name: signal.name,
      expectation: [
        "Company signal: " + signal.name,
        "Source: " + (signal.source || "Candidate"),
        "Candidate notes: " + signal.notes,
        "Example in action: " + (signal.example || "None recorded"),
        "Connect only observed behavior to this signal. Missing evidence is insufficient.",
      ].join("\n"),
    });
  }
  const runbook = company.runbookVersion ?? 1;
  const current = activeEvaluation(s, company);
  const stale = active && active.runbook !== runbook;
  const cards = stale
    ? []
    : busy && index === undefined
      ? stream
      : (current?.findings ?? []);
  const chosen = index === undefined ? undefined : cards[index];
  const tasks: Coach[] = chosen?.feedback
    ? [
        {
          kind: "rewrite",
          question,
          answer: s.answer,
          expectation: chosen.expectation,
          followUp: chosen.feedback.followUp,
          context,
        },
      ]
    : checks.map((c) => ({
        kind: "criterion",
        question,
        answer: s.answer,
        expectation: c.expectation,
      }));
  const consent = JSON.stringify({
    test: modelConsentKey(plan, agent),
    tasks,
    runbook,
    revision: s.revision,
  });
  function reset() {
    setReview(undefined);
    setIndex(undefined);
    setContext("");
    setProposal(undefined);
    setMessage("");
  }
  function edit(answer: string, patch: Partial<Session> = {}) {
    if (patch.story || patch.rewritten) deletion.current = null;
    if (context && !proposal) {
      setReview(undefined);
      setMessage("");
    } else {
      reset();
    }
    save({
      ...s,
      ...patch,
      answer,
      revision: s.revision + 1,
    });
  }
  async function send() {
    if (
      !agent ||
      controller.current ||
      consent !== review ||
      conflict ||
      unsaved
    )
      return;
    const workspace = readWorkspace();
    if (!workspace || JSON.stringify(workspace.plan) !== JSON.stringify(plan)) {
      setMessage("Plan changed. Review again.");
      setReview(undefined);
      return;
    }
    const { provider, engine } = agent;
    const control = new AbortController();
    controller.current = control;
    setReview(undefined);
    setStream([]);
    setMessage("");
    const findings: Card[] = [];
    const evaluation: Evaluation = {
      id: crypto.randomUUID(),
      answer: s.answer,
      revision: s.revision,
      story: s.story,
      origin: s.origin,
      runbook,
      target: target(company, s),
      rubric: rubricVersion,
      complete: false,
      findings,
    };
    try {
      for (const [i, coach] of tasks.entries()) {
        if (!workspace.isCurrent() || control.signal.aborted) throw Error();
        setActive({ index: index ?? i, runbook });
        const receipt: Receipt = {
          id: crypto.randomUUID(),
          provider,
          engine,
          profileId: agent.profileId,
          profileName: agent.profileName,
          date: new Date().toISOString(),
          usage: {},
          outcome: "Failed",
        };
        let feedback;
        try {
          if (
            location.hostname !== "127.0.0.1" ||
            location.protocol !== "http:"
          )
            throw Error();
          const response = await fetch("/local-assessment", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: control.signal,
            credentials: "omit",
            redirect: "error",
            body: JSON.stringify(coaching.parse({ coach, provider, engine })),
          });
          if (response.status === 502) {
            receipt.usage = failedResult.parse(await response.json()).usage;
          } else if (response.ok) {
            const data = z
              .object({ feedback: z.unknown(), usage })
              .parse(await response.json());
            receipt.usage = data.usage;
            feedback = validateCoach(coach, data.feedback);
            if (feedback) receipt.outcome = "Completed";
          }
        } catch {
          if (control.signal.aborted) receipt.outcome = "Canceled";
        }
        if (coach.kind === "rewrite" && current && index !== undefined) {
          const change = {
            evaluation: current.id,
            criterion: findingLabel(current.findings[index], index),
            context,
            proposal: rewrite(coach, feedback),
            receipt,
            applied: false,
          };
          save({ ...s, changes: [...s.changes, change] });
          if (change.proposal) setProposal(change);
        } else {
          findings.push({
            ...checks[i],
            receipt,
            feedback: judgment.safeParse(feedback).data,
          });
          setStream([...findings]);
        }
        if (!feedback) throw Error();
      }
      evaluation.complete = true;
    } catch {
      setMessage(
        control.signal.aborted
          ? "Canceled. Sent text cannot be recalled."
          : "Request failed. Check the connection and input lengths, then retry. Your response is unchanged.",
      );
    } finally {
      if (findings.length)
        save({ ...s, evaluations: [...s.evaluations, evaluation] });
      controller.current = null;
      setActive(undefined);
    }
  }
  const limit = evidenceLimit(s.answer);
  const disabled = busy || unsaved || conflict;
  const canSend =
    agent &&
    tasks.every(
      (coach) =>
        coaching.safeParse({
          provider: agent.provider,
          engine: agent.engine,
          coach,
        }).success,
    );
  const approve = review === consent && agent && (
    <section className="section">
      <h3>Review before sharing</h3>
      <p>
        {tasks.length} request(s) to{" "}
        {profileLabel(agent.provider, agent.profileName)} · {agent.engine}. Your
        provider may charge for each. Only the following text is shared.
      </p>
      <p className="response">{question}</p>
      <p className="response">{s.answer}</p>
      {tasks.map((t, i) => (
        <p className="response" key={i}>
          {t.expectation}
          {t.kind === "rewrite" && "\n" + t.followUp + "\n" + t.context}
        </p>
      ))}
      <div className="actions">
        <button className="main" disabled={disabled} onClick={send}>
          Approve and send
        </button>
        <button onClick={() => setReview(undefined)}>Cancel sharing</button>
      </div>
    </section>
  );
  return (
    <section className="studio practice-session">
      <div className="actions spread">
        <span className="cap">
          {q.type} · Question v{q.version ?? 1}
        </span>
        <button onClick={close} disabled={busy}>
          {unsaved
            ? "Discard local copy and return to questions"
            : "Back to questions"}
        </button>
      </div>
      <h2 className="response">{q.text}</h2>
      <p className="response">{q.detail}</p>
      <small>
        {label} · {target(company, s)}
      </small>
      <div className="section">
        {q.type === "Behavioral" && !s.answer.trim() && !disabled && (
          <StoryPicker
            onConfirm={(story, origin) => edit(story, { story, origin })}
          />
        )}
        <label>
          {q.type === "Behavioral" ? "Your response" : "Design notes"}
          <textarea
            ref={response}
            rows={8}
            disabled={busy}
            readOnly={conflict}
            value={s.answer}
            onChange={(e) => {
              const answer = e.target.value;
              const { inputType } = e.nativeEvent as InputEvent;
              const previous = removed.current;
              const undo = inputType === "historyUndo";
              const redo = inputType === "historyRedo";
              const empty = !answer.trim();
              const group =
                deletion.current?.type === inputType ? deletion.current : null;
              if (empty || !group) deletion.current = null;
              else
                deletion.current = { ...group, caret: e.target.selectionStart };
              const replace = redo
                ? previous?.replacedAnswer === s.answer
                : replacing.current && !undo;
              replacing.current = false;
              const restored =
                previous?.replacedAnswer === answer ||
                (!s.answer.trim() &&
                  (previous?.beforeDeletion === answer ||
                    previous?.original === answer));
              if (undo && previous && restored) {
                edit(answer, previous.source);
              } else if (empty || replace) {
                const { story, origin, rewritten } = s;
                if (story || rewritten)
                  removed.current = {
                    replacedAnswer: s.answer,
                    beforeDeletion: group?.start,
                    original: rewritten
                      ? s.changes.findLast((change) => change.applied)?.proposal
                      : story,
                    source: { story, origin, rewritten },
                  };
                edit(answer, {
                  story: undefined,
                  origin: undefined,
                  rewritten: undefined,
                });
              } else {
                if (!undo && !redo && (s.story || s.rewritten))
                  removed.current = null;
                edit(answer);
              }
            }}
          />
        </label>
        <small>
          {source} ·{" "}
          {unsaved
            ? "Unsaved"
            : stored
              ? "Draft saved locally"
              : "Saved locally as you type"}{" "}
          · {status(current?.complete)}
        </small>
        {conflict && (
          <p role="alert">
            This draft changed elsewhere. Copy any text you want to keep before
            returning to questions to reopen the saved draft.
          </p>
        )}
        {unsaved && !conflict && (
          <button onClick={() => save(s)}>Retry saving</button>
        )}
        <div className="actions">
          <button
            disabled={disabled || !s.answer.trim()}
            onClick={() => {
              if (
                save({ ...s, finished: date, evaluated: !!current?.complete })
              )
                close();
            }}
          >
            Finish practice
          </button>
          <small>
            {s.round ? "Counts toward this round only." : "No round coverage."}{" "}
            No proficiency assigned.
          </small>
        </div>
      </div>
      {q.type === "Behavioral" && (
        <>
          <h2>Behavioral evaluation</h2>
          <small>
            Core rubric v{rubricVersion} · Runbook v{runbook} · Response{" "}
            {s.revision}
          </small>
          {!verified.length ? (
            <Link href="/agents" target="_blank" rel="noopener">
              Connect and test a personal agent
            </Link>
          ) : (
            <label>
              Agent and model
              <select
                value={selection}
                disabled={busy}
                onChange={(e) => {
                  select(e.target.value);
                  setReview(undefined);
                }}
              >
                <option value="">Choose a tested model</option>
                {verified.map((t) => (
                  <option key={t.id} value={evaluationKey(t)}>
                    {profileLabel(t.provider, t.profileName)} · {t.engine}
                  </option>
                ))}
              </select>
            </label>
          )}
          {stale && (
            <p role="status">Runbook changed. Feedback is out of date.</p>
          )}
          {!stale && !!s.evaluations.length && !current && (
            <p>Feedback is out of date. Evaluate again.</p>
          )}
          {!busy && index !== undefined && !chosen && (
            <>
              {context && (
                <label>
                  Additional evidence for the previous finding
                  <textarea readOnly value={context} />
                  <small>
                    Copy this text before leaving. Evaluate again and select a
                    finding to use it in a new request.
                  </small>
                </label>
              )}
              <button onClick={reset}>Return to evaluation</button>
            </>
          )}
          {index === undefined && !busy && (
            <button
              className="main"
              disabled={disabled || !canSend}
              onClick={() => setReview(consent)}
            >
              Evaluate response
            </button>
          )}
          {agent && !canSend && s.answer.trim() && !chosen && (
            <p>
              Use up to 8,000 response characters, 6,000 prompt and detail
              characters and 3,000 per expectation.
            </p>
          )}
          {index === undefined && approve}
          {busy && (
            <button onClick={() => controller.current?.abort()}>
              Cancel request
            </button>
          )}
          <p aria-live="polite">{message}</p>
          {checks.map((check, i) => {
            const card = cards[i];
            const running = !stale && i === active?.index;
            return (
              <div key={i}>
                {i === coreCount && <h2>Company signals</h2>}
                <article className={"section" + (running ? " running" : "")}>
                  <h3 className="actions">
                    {running && <span className="orb3" aria-hidden="true" />}
                    {check.name}
                  </h3>
                  {running && (
                    <p role="status">
                      {chosen
                        ? "Preparing rewrite"
                        : "Evaluating " + (i + 1) + " of " + checks.length}
                    </p>
                  )}
                  <p className="response">{check.expectation}</p>
                  {card && <Evidence card={card} index={i} />}
                  {card?.feedback && !busy && index === undefined && (
                    <button
                      onClick={() => {
                        reset();
                        setIndex(i);
                      }}
                    >
                      Improve with agent
                    </button>
                  )}
                  {index === i && chosen?.feedback && (
                    <>
                      {proposal ? (
                        <>
                          <h3>Proposed rewrite</h3>
                          <p className="response">{proposal.proposal}</p>
                          <button
                            className="main"
                            disabled={disabled}
                            onClick={() =>
                              edit(proposal.proposal!, {
                                rewritten: true,
                                changes: s.changes.map((c) =>
                                  c.receipt.id === proposal.receipt.id
                                    ? { ...c, applied: true }
                                    : c,
                                ),
                              })
                            }
                          >
                            Apply rewrite
                          </button>
                        </>
                      ) : (
                        <>
                          <label>
                            Additional evidence · {chosen.feedback.followUp}
                            <textarea
                              value={context}
                              disabled={busy}
                              readOnly={unsaved || conflict}
                              onChange={(e) => {
                                setContext(e.target.value);
                                setReview(undefined);
                              }}
                            />
                          </label>
                          <small>
                            {limit === 0
                              ? "Shorten your response to make room for additional evidence."
                              : context.trim().length > limit
                                ? `Remove ${context.trim().length - limit} characters to fit the rewrite.`
                                : `${limit - context.trim().length} characters remaining for additional evidence.`}
                          </small>
                          <button
                            disabled={disabled || !canSend}
                            onClick={() => setReview(consent)}
                          >
                            Propose rewrite
                          </button>
                          {approve}
                        </>
                      )}
                      <button disabled={busy} onClick={reset}>
                        Keep my response
                      </button>
                    </>
                  )}
                </article>
              </div>
            );
          })}
          {coreCount === checks.length && (
            <>
              <h2>Company signals</h2>
              <p>
                No documented company signal. Add a source or candidate note in
                Runbook.
              </p>
            </>
          )}
          <Reports session={s} />
        </>
      )}
    </section>
  );
}
