import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { DefaultModel } from "../DefaultModel";
import { defaultModel } from "../plan";
import { checkRequest, type CheckRecord, type CheckTask } from "./checks";
import { activeDocument, rewriteFile } from "./documents";
import { runRewrite, type RewriteSession } from "./Feedback";
import { changesFor, materialize, type Change } from "./roleChanges";
import { readGuide, type GuideResult, type GuideTask, type Turn } from "./guideProtocol";
import { boundary, maskContacts } from "./rolePrivacy";
import { currentBullet, rewriteMessage, rewriteRequest } from "./rewrite";
import { sharingFilter, workLine } from "./sharingFilter";
import { currentRevision, type Resume, type Role } from "./store";

type Step = {
  history: Turn[];
  result?: GuideResult;
  changes?: Change[];
  answer?: string;
};
type Props = {
  session: RewriteSession & {
    commitRewrite: (draft: Resume["draft"], signal: AbortSignal) => Promise<boolean>;
  };
  task: CheckTask;
  role: Role;
  review: NonNullable<CheckRecord["review"]>;
  acceptsResult: (value: string) => boolean;
  details: ReactNode;
  children: (diff?: Diff) => ReactNode;
};
export type Diff = (id: string | undefined, original: ReactNode) => ReactNode;
const limit = 16;
const actionNames = {
  rework: "Clarify remit",
  refine: "Strengthen story",
  combine: "Combine stories",
  omit: "Review removing story",
  keep: "Keep",
};
const names = {
  refine: "Strengthen story",
  combine: "Combine stories",
  remove: "Remove from this draft",
  summary: "Update role summary",
  add: "Add story",
};

export function RoleGuide({ session, task, role, review, acceptsResult, details, children }: Props) {
  const { record, workspace, ready, activeRef, commitRewrite } = session;
  const model = defaultModel(workspace.plan)!;
  const document = activeDocument(workspace.plan.documents, rewriteFile);
  const label =
    document.filename +
    " v" +
    document.version +
    " · " +
    task.document.filename +
    " v" +
    task.document.version;
  const roleId = role.id!;
  const item = task.items.find((i) => i.itemId === roleId)!;
  const [steps, setSteps] = useState<Step[]>([]);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [calls, setCalls] = useState(0);
  const [selected, setSelected] = useState<Change[]>([]);
  const [feedback, setFeedback] = useState("");
  const [verified, setVerified] = useState<{
    snapshot: string;
    row: CheckRecord;
    requestId: string;
    revision: number;
  }>();
  const request = useRef<AbortController | null>(null);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    if (steps.length && !busy) {
      const field = panel.current?.querySelector("textarea");
      (field ?? panel.current?.querySelector<HTMLElement>("strong[tabindex]"))?.focus();
    }
  }, [steps, busy]);
  const { history, result, changes } = steps.at(-1) ?? { history: [] };
  const next = result?.next;
  const advice = next && review.recommendations[next.index];
  const filter = sharingFilter(record.draft.template);
  const safe = (value: string) =>
    !value.includes(boundary) && maskContacts(value) === value && acceptsResult(value);
  const valid = !!answer.trim() && safe(answer.trim()) && filter(answer.trim(), workLine);
  const disabled = !ready || calls >= limit;
  const context =
    advice &&
    advice.evidence.map((ref) => {
      if (!ref.storyId) return item.fields.find((f) => f.fieldId === ref.fieldId)!.text;
      const fields = item.stories!.find((s) => s.storyId === ref.storyId)!.fields;
      const bullet = currentBullet(fields);
      const cited = fields.find((f) => f.fieldId === ref.fieldId)!.text;
      return cited === bullet ? bullet : bullet + "\n" + cited;
    });
  const checked = verified?.revision === record.draft.revision ? verified : undefined;
  function clear() {
    setAnswer("");
    setError("");
    setFeedback("");
    setVerified(undefined);
    setSelected([]);
  }
  function back() {
    clear();
    const prior = steps.at(-2);
    setAnswer(prior?.answer ?? "");
    setSelected(prior?.changes ?? []);
    setSteps(steps.slice(0, -1));
  }
  function inputFor(choice?: Turn["choice"]): GuideTask {
    return {
      kind: "resumeRewrite",
      section: "role",
      evaluation: { ...task, items: [item] },
      document,
      recommendations: review.recommendations,
      history,
      validationFeedback: feedback || null,
      pending: next && choice ? { ...next, choice, answer: choice === "answer" ? answer.trim() : "" } : null,
    };
  }
  async function send(choice?: Turn["choice"] | "check") {
    if (disabled || activeRef.current || request.current || (choice === "answer" && !valid)) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(choice === "check" ? "Checking the selected role" : "Reviewing evidence");
    setError("");
    try {
      const engine = { provider: model.provider, engine: model.engine };
      if (choice === "check") {
        const { check } = materialize(record, task, roleId, selected);
        const input = checkRequest.parse({ ...engine, task: check });
        if (new Blob([JSON.stringify(input)]).size > 65536) throw Error();
        setCalls((n) => n + 1);
        const { proposal: row, requestId } = await runRewrite(
          session,
          input,
          label,
          controller,
          () => {},
          (value) => value as CheckRecord,
        );
        if (row.state === "pass") {
          setVerified({
            row,
            requestId,
            snapshot: JSON.stringify(check),
            revision: record.draft.revision + 1,
          });
          setFeedback("");
        } else {
          const gap = row.review?.recommendations.find((r) => r.action !== "keep");
          setFeedback(gap?.question ?? gap?.reason ?? row.review!.verdict);
        }
      } else {
        const guide = inputFor(choice);
        if (![guide.document.markdown, guide.evaluation.document.markdown].every(safe)) {
          setError("Remove private details from the runbooks in Settings before sharing.");
          return;
        }
        const input = rewriteRequest.parse({ ...engine, task: guide });
        setCalls((n) => n + 1);
        const { proposal } = await runRewrite(
          session,
          input,
          label,
          controller,
          () => {},
          (value) => {
            const step = readGuide(guide, value);
            if (!safe(step.result.message) || (step.result.next && !safe(step.result.next.question)))
              throw Error();
            return {
              ...step,
              changes: step.result.edits.length
                ? changesFor(record, guide, step.result.edits, step.history)
                : undefined,
            };
          },
        );
        clear();
        setSelected(proposal.changes ?? []);
        setSteps([...steps.slice(0, -1), { ...steps.at(-1)!, answer:choice === "answer" ? answer : "" }, proposal]);
      }
    } catch {
      if (!controller.signal.aborted)
        setError("Could not verify this step. Check the evidence and connection, then retry or go back.");
    } finally {
      request.current = null;
      setBusy("");
    }
  }
  async function apply() {
    if (!checked || request.current || !ready || activeRef.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy("Saving role");
    try {
      if (!workspace.isCurrent() || !(await currentRevision(record))) throw Error();
      controller.signal.throwIfAborted();
      const { draft, next, check } = materialize(record, task, roleId, selected);
      if (JSON.stringify(check) !== checked.snapshot) throw Error();
      const prior = draft.evaluation!;
      (draft.earlierEvaluations ??= []).push(prior);
      const records =
        JSON.stringify(prior.document) === JSON.stringify(task.document) && prior.version === task.version
          ? prior.records.filter((r) => r.itemId !== roleId && r.roleId !== roleId && r.itemId !== "summary")
          : [];
      records.push(checked.row);
      draft.evaluation = {
        requestId: checked.requestId,
        revision: draft.revision,
        snapshot: JSON.stringify(next),
        validatedRewrite: { itemId: roleId, document },
        records,
        summary: true,
        guideId: next.guideId,
        version: next.version,
        rubric: next.rubric,
        document: next.document,
        status: records.length === next.items.length ? "complete" : "partial",
      };
      if (draft.baseline) draft.baseline.changed = true;
      if (!(await commitRewrite(draft, controller.signal))) throw Error();
    } catch {
      setVerified(undefined);
      setError("The draft or rules changed. Reopen and check again.");
    } finally {
      request.current = null;
      setBusy("");
    }
  }
  function diff(id: string | undefined, original: ReactNode) {
    const change = changes?.find((c) => (id ? c.ids.includes(id) : c.operation === "add"));
    if (!change) return original;
    const included = selected.includes(change);
    const second = id && change.ids[1] === id;
    if (second && !included) return original;
    return (
      <div className="role-diff">
        {second ? (
          <small>Combined into story {role.stories.findIndex((s) => s.id === change.ids[0]) + 1}</small>
        ) : (
          <label className="choice">
            <input
              type="checkbox"
              checked={included}
              disabled={!!busy}
              onChange={() => {
                setVerified(undefined);
                setFeedback("");
                setError("");
                setSelected(included ? selected.filter((c) => c !== change) : [...selected, change]);
              }}
            />
            {names[change.operation]}
            {id && id !== roleId && " · " + (role.stories.findIndex((s) => s.id === id) + 1)}
          </label>
        )}
        {included ? (
          <>
            {original && <del>{original}</del>}
            {!second && change.wording && <ins>{change.wording}</ins>}
          </>
        ) : (
          original
        )}
      </div>
    );
  }
  const remaining = limit - calls;
  const plan = review.recommendations
    .filter((r) => r.action !== "keep")
    .map((r) => {
      const positions = r.evidence.flatMap((ref) =>
        ref.storyId ? [role.stories.findIndex((s) => s.id === ref.storyId) + 1] : [],
      );
      return [actionNames[r.action], positions.join(" + ")].filter(Boolean).join(" ");
    });
  const cancel = (
    <button
      onClick={() => {
        request.current?.abort();
        clear();
        setSteps([]);
        setCalls(0);
      }}
    >
      Cancel guide
    </button>
  );
  return (
    <>
      <aside className="role-guide summary-rewrite" ref={panel} aria-label="Role refinement">
        {!steps.length ? (
          <>
            <strong>Refinement recommended</strong>
            <p>{review.verdict}</p>
            <small>{plan.join(" · ")}</small>
            <div className="actions">
              <button className="main" disabled={!ready} onClick={() => setSteps([{ history: [] }])}>
                Guide me through this role
              </button>
              <details>
                <summary>See plan</summary>
                {details}
              </details>
            </div>
          </>
        ) : (
          <>
            {busy ? (
              <>
                <p role="status">{busy}</p>
                {busy !== "Saving role" && cancel}
              </>
            ) : (
              <>
                <strong tabIndex={-1}>
                  {next
                    ? names[next.operation]
                    : changes
                      ? "Review changes in place"
                      : result
                        ? "No changes proposed"
                        : "Review what you’ll share"}
                </strong>
                {result && <p role="status">{result.message}</p>}
                {!result && (
                  <>
                    <DefaultModel model={model} />
                    <p>
                      Each step sends this role, its recommendations, confirmed answers and the rules below.
                      Checks send the selected role for evaluation. Profile stays local. Usage may incur
                      charges.
                    </p>
                  </>
                )}
                {next && advice && (
                  <>
                    {context?.map((text, i) => (
                      <blockquote key={i}>{text}</blockquote>
                    ))}
                    {history
                      .filter((t) => t.index === next.index && t.operation === next.operation && t.answer)
                      .map((t, i) => (
                        <blockquote key={i}>Confirmed · {t.answer}</blockquote>
                      ))}
                    {next.operation === "remove" ? (
                      <>
                        <p>{next.question}</p>
                        <div className="actions">
                          <button disabled={disabled} onClick={() => send("remove")}>
                            Agree to remove
                          </button>
                          <button disabled={disabled} onClick={() => send("strengthen")}>
                            Add missing evidence
                          </button>
                          <button disabled={disabled} onClick={() => send("keep")}>
                            Keep unchanged
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <label>
                          {next.question}
                          <textarea
                            rows={3}
                            maxLength={1500}
                            value={answer}
                            onChange={(e) => setAnswer(e.target.value)}
                          />
                        </label>
                        <small>Use a complete, verifiable sentence with any qualifications.</small>
                        {answer.trim() && !valid && (
                          <p role="alert">Remove private details before sharing.</p>
                        )}
                      </>
                    )}
                  </>
                )}
                <small>
                  {label} · {remaining} calls left
                </small>
                {!changes && (!result || next) && (
                  <details>
                    <summary>Review request</summary>
                    <pre className="source">
                      {rewriteMessage(
                        inputFor(next && next.operation !== "remove" && valid ? "answer" : undefined),
                      )}
                    </pre>
                  </details>
                )}
                {changes && (
                  <p>
                    {checked
                      ? "Selected role checked. Apply only the changes you approve."
                      : "Uncheck changes to keep the original wording. Check the selected role before applying."}
                  </p>
                )}
                {!remaining && !checked && (
                  <p role="status">Call limit reached. Cancel to return to the original role.</p>
                )}
                {feedback && <p role="status">{feedback}</p>}
                {error && <p role="alert">{error}</p>}
                <div className="actions">
                  {!result && (
                    <button className="main" disabled={disabled} onClick={() => send()}>
                      Approve and start
                    </button>
                  )}
                  {next && next.operation !== "remove" && (
                    <button className="main" disabled={disabled || !valid} onClick={() => send("answer")}>
                      Confirm and continue
                    </button>
                  )}
                  {next && (
                    <button disabled={disabled} onClick={() => send("skip")}>
                      Skip
                    </button>
                  )}
                  {changes &&
                    (checked ? (
                      <button className="main" disabled={!ready} onClick={apply}>
                        Apply selected changes
                      </button>
                    ) : (
                      <button
                        className="main"
                        disabled={disabled || !selected.length}
                        onClick={() => send("check")}
                      >
                        Check selected changes
                      </button>
                    ))}
                  {feedback && (
                    <button disabled={disabled} onClick={() => send()}>
                      Follow up
                    </button>
                  )}
                  <button onClick={back}>Back</button>
                  {cancel}
                </div>
              </>
            )}
          </>
        )}
      </aside>
      {children(steps.length ? diff : undefined)}
    </>
  );
}
