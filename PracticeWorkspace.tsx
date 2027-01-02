import { usePracticeContext } from "./floating/context";
import CompanyMark from "./CompanyMark";
import { CatalogFields } from "./CatalogFields";
import { catalogLogo } from "./catalog/contract";
import { mapResponses } from "./catalog/practice";
import styles from "./Answer.module.css";
import { attached, attributedFields, behaviorScores, behaviorSnapshot, compose, copyDraft, evaluationScope, overall, pinDrafts, practiceTarget, restartDraft, rewrittenParts, submitted, type Level } from "./answer";
import { level, type Report } from "./design";
import { PracticePrompt } from "./PracticePrompt";
import { DesignPractice, DesignHistory, type PracticeProps } from "./DesignPractice";
import { StoryPicker } from "./StoryPicker";
import { useEffect, useRef, useState } from "react";
import { DefaultModel } from "./DefaultModel";
import { z } from "zod";
import { failedResult, profileLabel, usage, type Receipt } from "./agents";
import {
  coaching,
  answerLimit,
  evidenceLimit,
  judgment,
  proposal as rewriteOrder,
  rewrite,
  validateCoach,
  type Coach,
} from "./coaching";
import { ReceiptView } from "./AgentControls";
import { put } from "./CompanyEditor";
import {
  findingLabel,
  practiceAssistance,
  evaluationStatus,
  matchesDraft,
  session,
  type Evaluation,
  type Session,
} from "./interviews";
import { useLocalDate } from "./LocalDate";
import {
  modelConsentKey,
  readWorkspace,
  defaultModel,
  type Company,
} from "./plan";
import { roleLabel } from "./readiness";
import { anchors, levels, documentedSignals, noRoleTarget, rubricVersion, signalExpectation } from "./runbook";

type Card = Evaluation["findings"][number];
type Check = Pick<Card, "name" | "expectation" | "signal">;
type Props = {
  plan: PracticeProps["plan"];
  company?: Company;
  persist: (sessions: Session[], practice?: Company["practice"]) => boolean | Promise<boolean>;
  initial: Session;
  onDraftChange?: (id: string) => void;
  label: string;
  close: () => void;
};

function activeEvaluation(s: Session, scope: string) {
  const matching = s.evaluations.filter(e => evaluationScope(e) === scope);
  return matching.findLast((e) => e.complete) ?? matching.at(-1);
}
function target(company: Company | undefined, s: Session) {
  return s.submittedTarget?.label ?? (company && s.role ? roleLabel(company, s.role) : noRoleTarget);
}
function displayTarget(identity: string, level?: Level, title?: string) {
  if (!level) return identity;
  return identity === noRoleTarget
    ? ["No role", title, level].filter(Boolean).join(" · ")
    : [identity, level].join(" · ");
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
          <p className="response">{feedback.reason}</p>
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
function Scores({ result, question }: { result: Evaluation; question: Session["question"] }) {
  if (!result.complete || !result.practiceLevel) return null;
  const rows = behaviorScores(result);
  if (!rows.length) return null;
  const mean = overall(rows, question, result.practiceLevel);
  return <div className="record">
    <strong className={styles.score}>Overall · {mean} / 3</strong>
    {rows.map(row => <p key={row.name}>{row.name} · {row.score} / 3</p>)}
  </div>;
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
            {displayTarget(e.target, e.practiceLevel)} · Question v{s.question.version ?? 1} · Rubric v
            {e.rubric}
          </p>
          <Scores result={e} question={s.question} />
          {e.story && <small>{e.origin?.label ?? "Private story"}</small>}
          <p className="response">{e.answer}</p>
          {e.findings.map((c, i) => (
            <div className="record" key={i}>
              <strong>{findingLabel(c, i)}</strong>
              <p>{c.expectation}</p>
              <Evidence card={c} index={i} />
            </div>
          ))}
          {!s.question.catalog && e.complete && !e.findings.some((c) => c.signal) && (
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
  session: saved,
  view,
  restart,
}: {
  company?: Company;
  session: Session;
  view?: (s: Session) => void;
  restart?: (s: Session) => boolean | Promise<boolean>;
}) {
  const [copied, setCopied] = useState(false);
  const s = behaviorSnapshot(saved, company);
  return (
    <div className={s.design ? "record design" : "record"}>
      <strong>
        {s.finished} · {s.label} · {evaluationStatus(s.evaluated)}
      </strong>
      <small>
        {s.design?.target ?? (s.submittedTarget
          ? displayTarget(s.submittedTarget.label, s.practiceLevel, s.practiceRole)
          : "Target not recorded")} ·{" "}
        {s.question.type === "System design"
          ? "System design"
          : (s.origin?.label ??
            (s.story ? "Private story" : "Written response"))}{" "}
        · Question v{s.question.version ?? 1}
      </small>
      <p className="response">{s.question.text}</p>
      <p className="response">{s.question.detail}</p>
      {s.question.catalog ? <CatalogFields catalog={s.question.catalog} responses={s.catalogResponses ?? {}}
        locked update={() => {}} /> : s.parts ? s.parts.map((part, i) => <div key={i}>
        <strong>{["Situation", "Behavior", "Impact"][i]}</strong>
        <p className="response">{part}</p>
      </div>) : <p className="response">{s.answer}</p>}
      <DesignHistory s={s} />
      <Reports session={s} />
      {view && !s.evaluated && s.question.type !== "Coding" &&
        <button onClick={() => view(saved)}>View submission</button>}
      {restart && <button onClick={() => {
        const result = restart(s);
        if (typeof result === "boolean") setCopied(result);
        else void result.then(setCopied);
      }}>Restart from this version</button>}
      {copied && <p role="status">Draft saved. Resume it from {s.round ? s.label : "the question list"}.</p>}
      {!!s.receipts?.length && <details>
        <summary>Earlier request receipts</summary>
        {s.receipts.map(r => <ReceiptView key={r.id} entry={r} task={r.rewrite ? "Rewrite · " + r.rewrite : "Practice"} />)}
      </details>}
    </div>
  );
}

export function PracticeWorkspace({
  company,
  plan,
  persist,
  initial,
  onDraftChange,
  label,
  close,
}: Props) {
  const direct = !!initial.finished;
  const [s, setSession] = useState<Session>(() => {
    if (direct) return initial;
    const { value, title } = practiceTarget(plan, company, initial);
    return { ...initial, practiceLevel: value, practiceRole: title, needsLevel: value ? undefined : true };
  });
  const [history, setHistory] = useState(direct);
  const [selected, select] = useState<Session | undefined>(direct ? initial : undefined);
  const [draftUnsaved, setDraftUnsaved] = useState(false);
  const [pendingResult, setPendingResult] = useState<Session>();
  const unsaved = draftUnsaved || !!pendingResult;
  const sessions = (company ?? plan).sessions ?? [];
  const [stored, setStored] = useState(
    sessions.find((d) => d.id === initial.id),
  );
  const role = company?.roles.find((r) => r.id === s.role);
  const practiceRole = s.role ? role?.title : s.practiceRole;
  const round = role?.stages
    ?.flatMap((stage) => stage.interviews)
    .find((r) => r.id === s.round);
  const sameScope = (d: Session) => matchesDraft({ ...d, finished: undefined }, s);
  const previous = sessions.filter(d => d.finished && sameScope(d)).reverse();
  const drafts = pinDrafts(plan, company, s);
  const draftFor = (value?: Level) => drafts.find(d => matchesDraft(d, s) && d.practiceLevel === value);
  const unassigned = draftFor();
  const submissionChanged = selected && JSON.stringify(selected) !==
    JSON.stringify(sessions.find(d => d.id === selected.id));
  const draftChanged = !direct && (
    JSON.stringify(stored) !== JSON.stringify(sessions.find(d => d.id === s.id)) ||
    sessions.some(d => d.id !== s.id && matchesDraft(d, s) &&
      practiceTarget(plan, company, d).value === s.practiceLevel)
  );
  const conflict =
    draftChanged ||
    !!submissionChanged ||
    (!!s.role && !role) ||
    (!!s.round &&
      (!round || (round.type !== "Other" && round.type !== s.question.type)));
  const saveSequence = useRef(0);
  async function save(next: Session, selectedResult?: Report | Evaluation) {
    if (conflict) return false;
    next = { ...next, practiceRole };
    const pending = next;
    const sequence = ++saveSequence.current;
    if (next.finished) next = submitted({
      ...next,
      submittedTarget: { company: company?.name, role: role?.title, label: target(company, next) },
    }, selectedResult);
    const discard =
      !next.finished &&
      !next.answer.trim() &&
      !next.design?.answer.scene &&
      !next.design?.reports.length &&
      !next.evaluations.length &&
      !next.changes.length;
    const updated = discard || next.finished
      ? sessions.filter(d => d.id !== next.id)
      : put(sessions, next);
    if (next.finished) updated.push(next);
    let practice = company?.practice;
    if (company && next.finished && next.round && next.role) {
      const { question, source } = practiceText(next);
      practice = [
        {
          id: next.id,
          role: next.role,
          round: next.round,
          name: next.label,
          question: next.question.id,
          prompt: question,
          notes: next.answer,
          date: next.finished,
          kind: "New practice",
          source,
          assistance: practiceAssistance(next),
        },
        ...(company.practice ?? []),
      ];
    }
    const saved = persist(updated, practice);
    if (typeof saved !== "boolean" && !next.finished) setSession(next);
    const ok = typeof saved === "boolean" ? saved : await saved;
    if (ok) {
      if (!stored && !discard && !next.finished) onDraftChange?.(next.id);
      setStored(discard ? undefined : session.parse(next));
    }
    if (sequence === saveSequence.current) {
      setDraftUnsaved(!ok);
      setSession(ok ? next : { ...pending, finished: undefined, evaluated: undefined });
    }
    return ok;
  }
  function switchDraft(value?: Level) {
    if (conflict || unsaved) return;
    const existing = draftFor(value);
    if (existing) return openDraft(existing);
    if (!value) return;
    const id = !stored || !s.practiceLevel ? s.id : crypto.randomUUID();
    const title = practiceTarget(plan, company, {
      ...s, practiceRole: undefined, needsLevel: undefined, practiceLevel: value,
    }).title;
    const next = !s.practiceLevel ? {
      ...s, practiceLevel: value, practiceRole: title, needsLevel: undefined,
      revision: s.design && s.design.answer.level !== value ? s.revision + 1 : s.revision,
      design: s.design && { ...s.design, answer: { ...s.design.answer, level: value } },
    } : copyDraft(s, id, value, title);
    openDraft(next);
  }
  async function openDraft(next: Session) {
    // An explicit target selection is itself resumable, even if the
    // previous level only retains request history after the text was cleared.
    const saved = persist(put(drafts, next), company?.practice);
    if (!(typeof saved === "boolean" ? saved : await saved)) {
      window.alert("Could not save this draft. Your previous draft is unchanged.");
      return;
    }
    setStored(session.parse(next));
    setSession(next);
    select(undefined);
    setHistory(false);

    onDraftChange?.(next.id);
  }
  async function attach(result: Session) {
    if (!selected || selected.evaluated || !selected.finished || submissionChanged) return false;
    const next = attached(selected, result);
    const practice = company?.practice?.map(p => p.id === next.id ? { ...p, assistance: practiceAssistance(next) } : p);
    const saved = persist(put(sessions, next), practice);
    if (!(typeof saved === "boolean" ? saved : await saved)) {
      setPendingResult(next);
      return false;
    }
    setPendingResult(undefined);
    select(session.parse(next));
    return true;
  }
  const tabs = (busy: boolean) => !direct && <nav aria-label="Answer" className={styles.tabs}>
    <button disabled={busy || !!pendingResult} aria-current={!history ? "page" : undefined}
      onClick={() => { setHistory(false); select(undefined); }}>Draft</button>
    <button disabled={busy || unsaved || conflict} aria-current={history ? "page" : undefined}
      onClick={() => { setHistory(true); select(undefined); }}>History ({previous.length})</button>
  </nav>;
  const entry = selected ? behaviorSnapshot(selected, company) : s;
  const active = pendingResult ?? entry;
  usePracticeContext(company?.id, active.role, active.question);
  if (history && !selected) return <section className={"studio " + styles.workspace}>
    <PracticePrompt question={s.question} busy={false} unsaved={false} close={close}>{tabs(false)}</PracticePrompt>
    <div className={styles.sheet}>
      <h3>Submission history</h3>
      {!previous.length && <p>Submitted answers and their evaluations will appear here.</p>}
      {previous.map((entry, i) => <div key={entry.id} className="record">
        <strong>Version {previous.length - i} · {behaviorSnapshot(entry, company).practiceLevel ?? entry.design?.answer.level ?? entry.label}</strong>
        <small>{entry.finished} · {evaluationStatus(entry.evaluated)}</small>
        <button onClick={() => select(entry)}>View answer</button>
      </div>)}
    </div>
  </section>;
  // Older imports can have a custom standalone label. Keep the draft and
  // its serialized design target consistent without relabeling history.
  const draftLabel = !s.round && s.question.type === "System design" ? "Standalone" : label;
  const props: PracticeProps = {
    s: active, company, plan, role, label: selected?.label ?? draftLabel,
    save: selected ? attach : (draft, result) => save({ ...draft, label: draftLabel }, result),
    retry: () => save(s), close, conflict, unsaved, stored: !!stored, tabs,
    history: selected && (busy => <>
      {submissionChanged && <p role="alert">This submission changed elsewhere. Reopen the submission to see the saved result.</p>}
      {pendingResult && <div role="alert">
        This assessment is unsaved. Leaving will discard the local result.
        {!submissionChanged && <button onClick={() => attach(pendingResult)}>Retry saving</button>}
      </div>}
      <SessionHistory session={active} company={company} />
      {!direct && <button disabled={busy || conflict || unsaved} onClick={() => {
        const draft = restartDraft(plan, company, entry, drafts);
        if (draft) openDraft(draft);
      }}>
        Restart from this version
      </button>}
    </>),
    picker: busy => s.question.catalog ? null : <label>Target level
      <select disabled={busy || unsaved || conflict} value={s.practiceLevel ?? ""}
        onChange={e => switchDraft(e.target.value ? level.parse(e.target.value) : undefined)}>
        <option disabled={!unassigned} value="">{unassigned ? "Unassigned draft" : "Choose"}</option>
        {level.options.map(l => <option key={l}>{l}</option>)}
      </select>
      {practiceRole && <small>{practiceRole}</small>}
    </label>,
  };
  return <PracticeAnswer key={entry.id} {...props} />;
}

function practiceText(s: Session) {
  const q = s.question;
  const question = [q.text, q.detail].filter(Boolean).join("\n");
  const source =
    q.type === "System design"
      ? "System design"
      : (q.catalog?.type.name ?? s.origin?.label ?? (s.story ? "Private story" : "Written response"));
  return { question, source };
}

// The originating list owns persistence and return navigation. Only the
// attempt context supplies a company, never the prompt’s catalog owner.
export function PracticeAnswer(props: PracticeProps) {
  const { s } = props;
  if (s.question.type === "Coding")
    return <button onClick={props.close}>Back to questions</button>;
  return s.question.type === "System design" ? (
    <DesignPractice {...props} />
  ) : (
    <BehavioralPractice {...props} {...practiceText(s)} />
  );
}

function AnswerField({ name, index, value, s, busy, conflict, update }: {
  name: string;
  index: number;
  value: string;
  s: Session;
  busy: boolean;
  conflict: boolean;
  update: (value: string, patch?: Partial<Session>) => void;
}) {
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
    source: Pick<Session, "story" | "origin" | "rewritten" | "copiedRewrite">;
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

  const fields = attributedFields(s);
  const rewritten = fields.includes(index);
  const story = index === 0 ? s.story : undefined;
  function change(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const answer = e.target.value;
    const { inputType } = e.nativeEvent as InputEvent;
    const previous = removed.current;
    const undo = inputType === "historyUndo";
    const redo = inputType === "historyRedo";
    const empty = !answer.trim();
    const group = deletion.current?.type === inputType ? deletion.current : null;
    deletion.current = empty || !group ? null : { ...group, caret: e.target.selectionStart };
    const replace = redo ? previous?.replacedAnswer === value : replacing.current && !undo;
    replacing.current = false;
    const restored = previous?.replacedAnswer === answer || (!value.trim() &&
      (previous?.beforeDeletion === answer || previous?.original === answer));
    if (undo && previous && restored) {
      const source = previous.source;
      update(answer, {
        ...(source.story && { story: source.story, origin: source.origin }),
        ...(source.rewritten && {
          rewritten: true, copiedRewrite: source.copiedRewrite,
          rewriteFields: [...new Set([...fields, index])],
        }),
      });
    } else if ((empty || replace) && (story || rewritten)) {
      removed.current = {
        replacedAnswer: value,
        beforeDeletion: group?.start,
        original: story ?? (!s.parts ? s.changes.findLast(c => c.applied)?.proposal : undefined),
        source: { story, origin: s.origin, rewritten, copiedRewrite: s.copiedRewrite },
      };
      const remaining = fields.filter(i => i !== index);
      update(answer, {
        ...(story && { story: undefined, origin: undefined }),
        ...(rewritten && (remaining.length ? { rewriteFields: remaining } :
          { rewritten: undefined, rewriteFields: undefined, copiedRewrite: undefined })),
      });
    } else {
      if (!undo && !redo && (story || rewritten)) removed.current = null;
      update(answer);
    }
  }
  return <label>{name}
    <textarea ref={response} rows={3} disabled={busy} readOnly={conflict} value={value}
      aria-label={index === 0 ? "Situation · Your response" : undefined}
      placeholder={[
        "What was at stake, and who was affected?",
        "What did you do personally? Explain how you made your choice.",
        "What changed for customers or the team? Include evidence.",
      ][index]}
      onChange={change} />
  </label>;
}

function BehavioralPractice({
  s,
  company,
  plan,
  role,
  label,
  save,
  retry,
  close,
  conflict,
  unsaved,
  stored,
  question,
  source,
  tabs, picker, history,
}: PracticeProps & { question: string; source: string }) {
  const q = s.question;
  const date = useLocalDate();
  const agent = defaultModel(plan);
  const [review, setReview] = useState<string>();
  const [active, setActive] = useState<{ index: number; scope: string }>();
  const [stream, setStream] = useState<Card[]>([]);
  const [message, setMessage] = useState("");
  const [index, setIndex] = useState<number>();
  const [context, setContext] = useState("");
  const [proposal, setProposal] = useState<Session["changes"][number] & Pick<Session, "parts" | "rewriteFields">>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const busy = active !== undefined;
  const catalog = q.catalog;
  const mapped = catalog && mapResponses(catalog, s.catalogResponses ?? {});
  const incomplete = !!mapped?.missing.length;
  const tooLong = !!catalog && s.answer.length > answerLimit;
  const [rejectedDiagrams, setRejectedDiagrams] = useState<ReadonlySet<string>>(() => new Set());
  const diagramRejected = rejectedDiagrams.size > 0;
  const selectedRubric = catalog?.rubric.version ?? rubricVersion;
  const checks: Check[] = catalog ? [...catalog.rubric.criteria] : anchors(q, role, s.practiceLevel);
  const coreCount = checks.length;
  for (const { signal, expectation } of company && !catalog ? documentedSignals(company) : []) {
    checks.push({
      signal,
      name: signal.name,
      expectation: signalExpectation(expectation),
    });
  }
  const runbook = catalog ? 1 : company?.runbookVersion ?? 1;
  const identity = {
    target: target(company, s), practiceLevel: s.practiceLevel,
    revision: s.revision, runbook, rubric: selectedRubric,
  };
  const scope = evaluationScope(identity);
  const current = activeEvaluation(s, scope);
  const stale = active && active.scope !== scope;
  const cards = stale
    ? []
    : busy && index === undefined
      ? stream
      : (current?.findings ?? []);
  const chosen = index === undefined || (proposal && proposal.evaluation !== current?.id) ? undefined : cards[index];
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
    scope,
  });
  if (review && review !== consent) setReview(undefined);
  function reset() {
    setReview(undefined);
    setIndex(undefined);
    setContext("");
    setProposal(undefined);
    setMessage("");
  }
  function edit(answer: string, patch: Partial<Session> = {}) {
    if (context && !proposal) {
      setReview(undefined);
      setMessage("");
    } else {
      reset();
    }
    save({
      ...s,
      parts: undefined,
      rewriteFields: s.rewritten ? attributedFields(s) : undefined,
      ...patch,
      answer,
      revision: s.revision + 1,
    });
  }
  async function send(approved = review) {
    if (
      !agent ||
      controller.current ||
      consent !== approved ||
      conflict ||
      unsaved || incomplete || diagramRejected
    )
      return;
    const workspace = readWorkspace();
    if (!workspace || JSON.stringify(workspace.plan) !== JSON.stringify(plan)) {
      setMessage("Plan changed. Nothing was sent. Review the details and try again.");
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
      ...identity,
      story: s.story,
      origin: s.origin,
      complete: false,
      findings,
    };
    try {
      for (const [i, coach] of tasks.entries()) {
        if (!workspace.isCurrent() || control.signal.aborted) throw Error();
        setActive({ index: index ?? i, scope });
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
          await save({ ...s, changes: [...s.changes, change] });
          if (change.proposal) setProposal({
            ...change, ...rewrittenParts(s, context, rewriteOrder.parse(feedback).order[0] === 1),
          });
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
        await save({ ...s, evaluations: [...s.evaluations, evaluation] });
      controller.current = null;
      setActive(undefined);
    }
  }
  const limit = evidenceLimit(s.answer);
  const disabled = busy || unsaved || conflict || diagramRejected;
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
        <button className="main" disabled={disabled} onClick={() => send()}>
          Approve and send
        </button>
        <button onClick={() => setReview(undefined)}>Cancel sharing</button>
      </div>
    </section>
  );
  const cancelRequest = busy && <button onClick={() => controller.current?.abort()}>Cancel request</button>;
  const evaluating = index === undefined;
  const status = <p aria-live="polite">{message}</p>;
  const parts = s.parts ?? [s.answer, "", ""];
  const weights = s.practiceLevel && q.weights?.[s.practiceLevel];
  const hint = s.practiceLevel && s.practiceLevel !== "General" ?
    levels[s.practiceLevel.toLowerCase() as keyof typeof levels] : s.practiceLevel ? "Explain your contribution and its effect." : "Choose a target level for tailored guidance.";
  const prompt = <PracticePrompt question={q} busy={busy} unsaved={unsaved || diagramRejected}
    close={close}>{tabs(busy || diagramRejected)}</PracticePrompt>;
  if (history) return <section className={"studio " + styles.workspace}>
    {prompt}
    {history(busy)}
    {!s.evaluated && (!s.submittedTarget
      ? <p>Target not recorded. Restart this version to score a new draft.</p>
      : <>
      <small>Scoring level · {s.practiceLevel}</small>
      <DefaultModel model={agent} />
      <button disabled={disabled || !canSend} onClick={() => setReview(consent)}>Score this submission</button>
      {approve}
      {cancelRequest}
      <p role="status">{message}</p>
    </>)}
  </section>;
  return (
    <section className={"studio practice-session " + styles.workspace}>
      {prompt}
      <small>
        {[label, s.role ? target(company, s) : undefined, company?.name].filter(Boolean).join(" · ")}
      </small>
      <div className={styles.work}>
      <div className={styles.sheet}>
        <h3>Your answer</h3>
        {catalog ? <CatalogFields catalog={catalog} responses={s.catalogResponses ?? {}} locked={busy || conflict}
          rejected={rejectedDiagrams} reject={(id, rejected) => setRejectedDiagrams(previous => {
            if (previous.has(id) === rejected) return previous;
            const next = new Set(previous);
            if (rejected) next.add(id);
            else next.delete(id);
            return next;
          })}
          update={responses => edit(mapResponses(catalog, responses).answer, { catalogResponses: responses })} /> :
          (["Situation", "Behavior", "Impact"] as const).map((name, i) => (
          <AnswerField key={name} name={name} index={i} value={parts[i]} s={s}
            busy={busy} conflict={conflict} update={(value, patch) => {
              const next: NonNullable<Session["parts"]> = [...parts];
              next[i] = value;
              if (!next[1] && !next[2]) edit(next[0], patch);
              else edit(compose(next), { ...patch, parts: next });
            }} />
        ))}
        {!catalog && q.type === "Behavioral" && !s.answer.trim() && !disabled && (
          <StoryPicker
            onConfirm={(story, origin) => edit(story, { story, origin })}
          />
        )}
        <small>
          {source} ·{" "}
          {unsaved
            ? "Unsaved"
            : stored
              ? "Draft saved locally"
              : "Saved locally as you type"}{" "}
          · {evaluationStatus(current?.complete)}
        </small>
        {conflict && (
          <p role="alert">
            This draft changed elsewhere. Copy any text you want to keep before
            returning to questions to reopen the saved draft.
          </p>
        )}
        {unsaved && !conflict && (
          <button onClick={retry}>Retry saving</button>
        )}
        <DefaultModel model={agent} />
        {evaluating && agent && <div className={styles.disclosure}>
          <p id="evaluation-disclosure">
            Evaluate answer sends {tasks.length} {tasks.length === 1 ? "request" : "requests"} to{" "}
            {profileLabel(agent.provider, agent.profileName)} · {agent.engine}. Each shares this question, your
            answer and one {coreCount < checks.length ? "rubric or company signal" : "rubric"} expectation.
            Your provider may charge for each request.
          </p>
          <details>
            <summary>Preview exact text</summary>
            <p className="response">{question}</p>
            <p className="response">{s.answer}</p>
            {tasks.map((t, i) => <p className="response" key={i}>{t.expectation}</p>)}
          </details>
        </div>}
        {tooLong && <p role="status">The mapped response has {s.answer.length.toLocaleString()} characters. Shorten your answers or simplify the diagram to fit the {answerLimit.toLocaleString()}-character evaluation limit.</p>}
        {incomplete && <p>Complete required inputs: {mapped?.missing.join(", ")}.</p>}
        <div className="actions">
          {/* The first click authorizes one run. Ignore the rest of a double click,
              even if the request fails before the second click arrives. */}
          {evaluating && <button className="main" aria-describedby={agent && "evaluation-disclosure"}
            disabled={disabled || incomplete || !canSend || !s.practiceLevel}
            onClick={e => { if (e.detail < 2) void send(consent); }}>Evaluate answer</button>}
          <button
            disabled={disabled || incomplete || !s.answer.trim() || !s.practiceLevel}
            onClick={async () => {
              if (
                !diagramRejected && await save({ ...s, finished: date }, current)
              )
                close();
            }}
          >
            Submit answer
          </button>
        </div>
        {evaluating && <>
          {active && <div className="actions">
            <p role="status">Evaluation in progress{!stale && ` · ${active.index + 1} of ${checks.length}`}</p>
            {cancelRequest}
          </div>}
          {status}
        </>}
        <small>
          {s.round ? "Counts toward this round only." : "No round coverage."}{" "}
          No proficiency assigned.
        </small>
      </div>
      <aside className={styles.guide}>
        {catalog ? <div>
          {catalog.company && <p className="actions"><CompanyMark company={{ id: catalog.company.id, name: catalog.company.name,
            roles: [], logo: catalogLogo(catalog.company.logo) }} />{catalog.company.name}</p>}
          <h3>{catalog.general ? "General criteria" : "Catalog criteria"}</h3>
          <p>Catalog v{catalog.catalogVersion} · Format v{catalog.format.version} · Rubric v{selectedRubric}</p>
          <a href={catalog.question.source.url}>Question source and provenance</a>
        </div> : <div><h3>Practice target</h3>{picker(busy)}<small>{hint}</small></div>}
        <div><h3>Mapped categories</h3>
          {checks.slice(0, coreCount).map(check => <details key={check.name}>
            <summary>{check.name}</summary><p>{check.expectation}</p>
            {weights && <small>Weight · {weights[check.name] ?? 1}</small>}
          </details>)}
          <details><summary>Scoring rubric</summary>
            <p>1 · Below bar<br/>2 · Insufficient evidence<br/>3 · Meets bar</p>
            <small>Overall is the {weights ? "weighted " : ""}mean of category scores.{!catalog && " Company signals are reviewed separately."}</small>
          </details>
        </div>
      </aside>
      </div>
      {q.type === "Behavioral" && (
        <>
          <h2>{catalog ? "Design evaluation" : "Behavioral evaluation"}</h2>
          <small>
            Core rubric v{selectedRubric} · Runbook v{runbook} · Response{" "}
            {s.revision}
          </small>
          {stale && (
            <p role="status">Target or runbook changed. Feedback is out of date.</p>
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
          {current && !busy && <Scores result={current} question={q} />}
          {agent && !canSend && !tooLong && s.answer.trim() && !chosen && (
            <p>
              Use up to 8,000 response characters, 6,000 prompt and detail
              characters and 3,000 per expectation.
            </p>
          )}
          {!evaluating && <>{cancelRequest}{status}</>}
          {(busy || cards.length ? checks : []).map((check, i) => {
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
                    <p role={chosen && "status"}>
                      {chosen
                        ? "Preparing rewrite"
                        : "Evaluating " + (i + 1) + " of " + checks.length}
                    </p>
                  )}
                  <p className="response">{check.expectation}</p>
                  {card && <Evidence card={card} index={i} />}
                  {!catalog && card?.feedback && !busy && index === undefined && (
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
                                parts: proposal.parts,
                                rewriteFields: proposal.rewriteFields,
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
          {company && coreCount === checks.length && (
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
