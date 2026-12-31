import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { profileLabel } from "../agents";
import { defaultModel } from "../plan";
import { carryReport, checkRequest, type CheckRecord, type CheckTask } from "./checks";
import { activeDocument, rewriteFile, shareableRunbook } from "./documents";
import { RelatedSummary, runRewrite, type RewriteSession } from "./Feedback";
import { relatedRecheck, relatedResult, type RelatedResult } from "./checkSelection";
import { changesFor, materialize, type Change } from "./roleChanges";
import { readGuide, type GuideResult, type GuideTask, type Turn } from "./guideProtocol";
import { boundary, maskContacts } from "./rolePrivacy";
import { currentBullet, rewriteMessage, rewriteRequest } from "./rewrite";
import { privatePatterns, sharingFilter, workLine } from "./sharingFilter";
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
  assessment: ReactNode;
  onPreview: (active: boolean) => void;
  children: (diff: Diff) => ReactNode;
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

export function RoleGuide({ session, task, role, review, assessment, onPreview, children }: Props) {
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
  const previewing = steps.length > 0;
  useLayoutEffect(() => {
    if (!previewing) return;
    onPreview(true);
    return () => onPreview(false);
  }, [previewing, onPreview]);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Turn["choice"] | "check" | "start">();
  const [calls, setCalls] = useState(0);
  const [selected, setSelected] = useState<Change[]>([]);
  const [feedback, setFeedback] = useState("");
  const [verified, setVerified] = useState<{
    snapshot: string;
    row: CheckRecord;
    related: RelatedResult;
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
  const profile = privatePatterns(record.draft.template);
  const safe = (value: string) =>
    !value.includes(boundary) && maskContacts(value, profile) === value;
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
    setRetry(undefined);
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
      verdict: review.verdict,
      recommendations: review.recommendations,
      history,
      validationFeedback: feedback || null,
      pending: next && choice ? { ...next, choice, answer: choice === "answer" ? answer.trim() : "" } : null,
    };
  }
  // The evaluator already prioritized and grounded these recommendations.
  // Never replay a question against different evidence or changed instructions.
  const saved = record.draft.evaluation;
  const rules =
    saved?.rewriteDocument ?? saved?.validatedRewrite?.document ?? activeDocument(undefined, rewriteFile);
  const currentRules =
    saved?.version === task.version &&
    JSON.stringify(saved.document) === JSON.stringify(task.document) &&
    JSON.stringify(rules) === JSON.stringify(document);
  function openingStep(): Step | undefined {
    if (!currentRules) return;
    const recommendations = review.recommendations;
    for (const [index, r] of recommendations.entries()) {
      if (r.action === "keep" || (!r.question && r.action !== "omit")) continue;
      if (
        r.action === "rework" &&
        role.summary &&
        role.summary !== item.fields.find((f) => f.fieldId === "roleSummary")?.text
      )
        continue;
      const operation = r.action === "rework" ? "summary" : r.action === "omit" ? "remove" : r.action;
      const question = r.question ?? r.reason;
      return {
        history: [],
        result: {
          roleId,
          status: "question",
          message: r.reason,
          next: { index, operation, question },
          edits: [],
        },
      };
    }
    if (recommendations.every((r) => r.action === "combine" || r.action === "keep")) {
      const edits: GuideResult["edits"] = recommendations.flatMap((r, index) =>
        r.action === "combine" ? [{ operation: "combine", index, includeOriginal: true, support: null }] : [],
      );
      try {
        const changes = changesFor(record, inputFor(), edits, []);
        return {
          history: [],
          changes,
          result: { roleId, status: "proposal", message: review.verdict, next: null, edits },
        };
      } catch {
        // Protected or incomplete passages cannot be combined locally.
        return;
      }
    }
  }
  const opening = !steps.length && !busy && !retry ? openingStep() : undefined;
  function begin() {
    if (!opening) return send();
    setSteps([opening]);
    setSelected(opening.changes ?? []);
  }
  async function send(choice?: Turn["choice"] | "check") {
    if (disabled || activeRef.current || request.current || (choice === "answer" && !valid)) return;
    const controller = new AbortController();
    request.current = controller;
    const starting = !steps.length;
    const timer = starting
      ? window.setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), 30000)
      : undefined;
    setBusy(
      choice === "check"
        ? "Checking the selected role"
        : choice === "answer"
          ? "Checking your answer"
          : starting
            ? "Preparing a question from this role and the current rules"
            : "Reviewing this role",
    );
    setRetry(undefined);
    setError("");
    try {
      if (![document, task.document].every(doc => shareableRunbook(doc, safe))) {
        setError("Remove private details from the runbooks in Settings before sharing.");
        return;
      }
      const engine = { provider: model.provider, engine: model.engine };
      if (choice === "check") {
        const { next: revised, excluded, missingContributions, check: edited } = materialize(record, task, roleId, selected);
        const envelope = (task: CheckTask) => ({ ...engine, task });
        const changed = new Set(selected.flatMap((c) => c.ids));
        const storyIds = edited.items[0].stories!.map((s) => s.storyId).filter((id) => changed.has(id));
        const related = relatedRecheck({ task: revised, excluded, missingContributions }, edited, storyIds, envelope);
        const input = checkRequest.parse(envelope(related.check));
        if (new Blob([JSON.stringify(input)]).size > 65536) throw Error();
        setCalls((n) => n + 1);
        const { proposal: [row, summary], requestId } = await runRewrite(
          session,
          input,
          label,
          controller,
          () => {},
          (value) => value as CheckRecord[],
        );
        const summaryOnly = selected.length === 1 && selected[0].operation === "summary";
        if (row.state === "pass" || (summaryOnly && row.review?.summaryState === "pass")) {
          setVerified({
            row,
            related: relatedResult(related, summary),
            requestId,
            snapshot: JSON.stringify(edited),
            revision: record.draft.revision + 1,
          });
          setFeedback("");
        } else {
          const gap = row.review?.recommendations.find((r) =>
            summaryOnly ? r.action === "rework" : r.action !== "keep",
          );
          setFeedback(gap?.question ?? gap?.reason ?? row.review!.verdict);
        }
      } else {
        const guide = inputFor(choice);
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
            const target = step.result.next;
            if (
              step.result.status === "question" &&
              target?.operation === "summary" &&
              !guide.validationFeedback &&
              !step.history.some((t) => t.operation === "summary") &&
              guide.pending?.operation !== "summary" &&
              currentRules
            ) {
              target.question = guide.recommendations[target.index].question ?? target.question;
            }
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
        const current = steps.at(-1);
        setSteps(
          current
            ? [...steps.slice(0, -1), { ...current, answer: choice === "answer" ? answer : "" }, proposal]
            : [proposal],
        );
      }
    } catch {
      setError(
        controller.signal.reason?.name === "TimeoutError"
          ? "The agent did not respond within 30 seconds. Retry or cancel the guide."
          : controller.signal.aborted
            ? "Stopped. Sent text cannot be recalled."
            : "Could not verify this step. Check the evidence and connection or retry.",
      );
      setRetry(choice ?? "start");
    } finally {
      window.clearTimeout(timer);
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
      const { draft, next, missingContributions, check } = materialize(record, task, roleId, selected);
      if (JSON.stringify(check) !== checked.snapshot) throw Error();
      const prior = draft.evaluation!;
      (draft.earlierEvaluations ??= []).push(prior);
      const sameRules =
        JSON.stringify(prior.document) === JSON.stringify(task.document) && prior.version === task.version;
      const records =
        sameRules
          ? prior.records.filter((r) => r.itemId !== roleId && r.roleId !== roleId && r.itemId !== "summary")
          : [];
      const { summary, unchecked } = checked.related;
      records.push(checked.row, ...(summary ? [summary] : []));
      draft.evaluation = {
        requestId: checked.requestId,
        revision: draft.revision,
        snapshot: JSON.stringify(next),
        rewriteDocument: document,
        validatedRewrite: checked.row.state === "pass" ? { itemId: roleId, document } : undefined,
        records,
        report: sameRules ? carryReport(prior.report, task, next) : undefined,
        summary: true,
        guideId: next.guideId,
        version: next.version,
        rubric: next.rubric,
        document: next.document,
        status: !missingContributions.size && !unchecked && records.length === next.items.length ? "complete" : "partial",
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
                setRetry(undefined);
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
  const metadata = (
    <details>
      <summary>Details</summary>
      <small>
        {model.engine} · {label} · {remaining} calls left
      </small>
      {!changes && (!result || next) && (
        <pre className="source" tabIndex={0}>
          {rewriteMessage(inputFor(next && next.operation !== "remove" && valid ? "answer" : undefined))}
        </pre>
      )}
    </details>
  );
  const retryAction = retry && (next?.operation !== "remove" || retry === "skip") && (
    <button
      className="main"
      disabled={disabled || (retry === "answer" && !valid)}
      onClick={() => send(retry === "start" ? undefined : retry)}
    >
      Retry
    </button>
  );
  const plan = review.recommendations
    .filter((r) => r.action !== "keep")
    .map((r) => {
      const positions = r.evidence.flatMap((ref) =>
        ref.storyId ? [role.stories.findIndex((s) => s.id === ref.storyId) + 1] : [],
      );
      const action = [actionNames[r.action], positions.join(" + ")].filter(Boolean).join(" ");
      return r.action === "combine" ? action + " · " + r.reason : action;
    });
  const disclosure = (
    <small>
      Send this role, recommendations, rules and confirmed answers to{" "}
      {profileLabel(model.provider, model.profileName)}. The check before applying also sends Summary with other roles and skills when the resume has one. Profile stays local. Other evaluated text may contain personal details. Charges may apply.
    </small>
  );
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
        {busy ? (
          <div className="actions">
            <p role="status">{busy}…</p>
            {busy !== "Saving role" && <button onClick={() => request.current?.abort()}>Stop</button>}
          </div>
        ) : !steps.length ? (
          <>
            {assessment}
            {!currentRules && (
              <small>Rules changed. The agent will use the current rules to prepare a question.</small>
            )}
            {!opening && disclosure}
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              {retryAction ?? (
                <button className="main" disabled={disabled} onClick={begin}>
                  Guide me through this role
                </button>
              )}
              {retry && cancel}
              {metadata}
            </div>
          </>
        ) : (
          <>
            <strong tabIndex={-1}>
              {next ? names[next.operation] : changes ? "Review changes in place" : "No changes proposed"}
            </strong>
            {next && plan.length > 1 && <small>{plan.join(" · ")}</small>}
            {result && <p role="status">{result.message}</p>}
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
                    {next.question !== result?.message && <p>{next.question}</p>}
                    {!calls && disclosure}
                    <div className="actions">
                      <button disabled={disabled} onClick={() => send("remove")}>
                        {retry === "remove" ? "Retry: Agree to remove" : "Agree to remove"}
                      </button>
                      <button disabled={disabled} onClick={() => send("strengthen")}>
                        {retry === "strengthen" ? "Retry: Add missing evidence" : "Add missing evidence"}
                      </button>
                      <button disabled={disabled} onClick={() => send("keep")}>
                        {retry === "keep" ? "Retry: Keep unchanged" : "Keep unchanged"}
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
                        onChange={(e) => {
                          setAnswer(e.target.value);
                          setError("");
                          setRetry(undefined);
                        }}
                      />
                    </label>
                    <small>Use a complete, verifiable sentence with any qualifications.</small>
                    {answer.trim() && !valid && <p role="alert">Remove private details before sharing.</p>}
                  </>
                )}
              </>
            )}
            {!calls && next?.operation !== "remove" && disclosure}
            {metadata}
            {changes && (
              <p>
                {checked
                  ? checked.row.state === "pass"
                    ? "Selected role checked. Apply only the changes you approve."
                    : "Summary checked. Separate story findings remain."
                  : "Uncheck changes to keep the original wording. Check the selected role before applying."}
              </p>
            )}
            {checked && <RelatedSummary {...checked.related} />}
            {!remaining && !checked && (
              <p role="status">Call limit reached. Cancel to return to the original role.</p>
            )}
            {feedback && <p role="status">{feedback}</p>}
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              {retryAction}
              {retry !== "answer" && next && next.operation !== "remove" && (
                <button className="main" disabled={disabled || !valid} onClick={() => send("answer")}>
                  Confirm and continue
                </button>
              )}
              {next && retry !== "skip" && (
                <button disabled={disabled} onClick={() => send("skip")}>
                  Skip
                </button>
              )}
              {changes &&
                retry !== "check" &&
                (checked ? (
                  <button className="main" disabled={!ready} onClick={apply}>
                    {checked.related.unchecked || checked.related.summary?.gap ? "Apply anyway" : "Apply selected changes"}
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
              {feedback && retry !== "start" && (
                <button disabled={disabled} onClick={() => send()}>
                  Follow up
                </button>
              )}
              {steps.length > 1 && <button onClick={back}>Back</button>}
              {cancel}
            </div>
          </>
        )}
      </aside>
      {previewing && children(diff)}
    </>
  );
}
