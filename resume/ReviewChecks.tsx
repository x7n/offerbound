import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { profileLabel, usage, type Receipt } from "../agents";
import {
  defaultModel,
  readWorkspace,
  subscribeExternalPlan,
  type Workspace,
} from "../plan";
import { currentRevision, type Change, type Resume } from "./store";
import { activeDocument, evaluationFile } from "./documents";
import { checkSelection } from "./checkSelection";
import {
  matchesCheck,
  overrides,
  checkEvent,
  checkRequest,
  validateChecks,
  type CheckRecord,
  type SavedCheck,
} from "./checks";
import { readEvents } from "./events";
import Link from "next/link";

const terminal = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("failed"), usage }),
  z.strictObject({
    type: z.literal("complete"),
    data: z.strictObject({ feedback: z.unknown(), usage }),
  }),
]);
type Live = {
  skip?: boolean;
  records: CheckRecord[];
  active?: string;
  paused: boolean;
};
type Job = {
  skip: () => void;
  stop: () => void;
  pause: () => void;
  discard: () => void;
};

export function useReviewChecks(
  record: Resume,
  workspace: Workspace,
  ready: boolean,
  stale: boolean,
  current: () => Resume,
  change: (edit: Parameters<Change>[0]) => Promise<boolean>,
) {
  const [summary, setSummary] = useState(
    record.draft.evaluation?.summary ?? false,
  );
  const [live, setLive] = useState<Live>();
  const [error, setError] = useState("");
  const job = useRef<Job | null>(null);
  const model = defaultModel(workspace.plan);
  const { task, omitted } = useMemo(
    () =>
      checkSelection(
        record.draft,
        summary,
        activeDocument(workspace.plan.documents, evaluationFile),
      ),
    [record.draft, summary, workspace.plan.documents],
  );
  const snapshot = JSON.stringify(task);
  const saved = record.draft.evaluation;
  const previous =
    !stale &&
    saved &&
    matchesCheck(saved, task) &&
    saved.revision < record.draft.revision &&
    record.draft.receipts.some((r) => r.id === saved.requestId)
      ? saved
      : undefined;
  const records =
    live?.records ??
    (previous && validateChecks(task, { records: previous.records })?.records);
  const skipped = live ? live.skip : previous?.skipped;
  const items = skipped
    ? task.items.filter((i) => i.section !== "summary")
    : task.items;
  const active =
    live && !live.paused && !(skipped && live.active === "summary")
      ? live.active
      : undefined;
  const target = items.find((i) => i.itemId === active);
  const title = target?.roleId
    ? "story " +
      (items.filter((i) => i.roleId === target.roleId).indexOf(target) + 1) +
      " · " +
      target.context.split(" · ").slice(0, 2).join(" · ").slice(0, 80)
    : target?.context;

  const input =
    model &&
    checkRequest.safeParse({
      provider: model.provider,
      engine: model.engine,
      task,
    }).data;
  // A Settings edit affects the next request. Keep an in-flight run pinned.
  const planKey = useMemo(
    () => JSON.stringify({ ...workspace.plan, documents: undefined }),
    [workspace.plan],
  );
  useLayoutEffect(() => () => job.current?.discard(), [record, stale, planKey]);

  async function start() {
    if (
      job.current ||
      !model ||
      !input ||
      !ready ||
      current() !== record ||
      !workspace.isCurrent() ||
      stale
    )
      return;
    const controller = new AbortController();
    const { signal } = controller;
    const receipt: Receipt = {
      id: crypto.randomUUID(),
      date: new Date().toISOString(),
      provider: model.provider,
      engine: model.engine,
      profileName: model.profileName,
      profileId: model.profileId,
      usage: {},
      outcome: "Failed",
    };
    let accepted: CheckRecord[] = [];
    let skip = false;
    const included = (r: CheckRecord) => !skip || r.itemId !== "summary";
    let gate: ReturnType<typeof Promise.withResolvers<void>> | undefined;
    function stillCurrent() {
      if (workspace.isCurrent()) return true;
      const current = readWorkspace();
      return (
        current &&
        JSON.stringify({ ...current.plan, documents: undefined }) === planKey
      );
    }
    const unsubscribe = subscribeExternalPlan(() => {
      if (!stillCurrent()) discard();
    });
    function discard() {
      if (signal.aborted) return;
      controller.abort();
      unsubscribe();
      gate?.resolve();
      gate = undefined;
      job.current = null;
      setLive(undefined);
    }
    function finish(status: SavedCheck["status"]) {
      if (signal.aborted) return;
      discard();
      if (current() !== record || !stillCurrent()) return;
      receipt.outcome =
        status === "complete"
          ? "Completed"
          : status === "stopped"
            ? "Canceled"
            : "Failed";
      void change((d) => {
        d.receipts.push({
          ...receipt,
          task:
            "Resume evaluation · " +
            task.rubric.version +
            " · " +
            task.document.filename +
            " v" +
            task.document.version,
        });
        if (d.evaluation) (d.earlierEvaluations ??= []).push(d.evaluation);
        d.evaluation = {
          requestId: receipt.id,
          rubric: task.rubric,
          document: task.document,
          guideId: task.guideId,
          version: task.version,
          revision: record.draft.revision,
          snapshot,
          skipped: skip,
          summary,
          records: accepted,
          status,
        };
      });
    }
    job.current = {
      discard,
      skip() {
        skip = true;
        accepted = accepted.filter(included);
        setLive((v) => v && { ...v, skip, records: accepted });
      },
      stop: () => finish("stopped"),
      pause() {
        if (gate) {
          gate.resolve();
          gate = undefined;
        } else gate = Promise.withResolvers<void>();
        setLive((v) => v && { ...v, paused: !!gate });
      },
    };
    setLive({ records: [], paused: false });
    setError("");
    async function unpaused() {
      while (gate) await gate.promise;
    }
    async function guard() {
      await unpaused();
      signal.throwIfAborted();
      if (
        !(await currentRevision(record)) ||
        current() !== record ||
        !stillCurrent()
      ) {
        discard();
        setError("Draft or connection changed. Reopen before evaluating.");
        throw Error();
      }
      await unpaused();
      signal.throwIfAborted();
    }
    try {
      await guard();
      if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
        throw Error();
      const response = await fetch("/local-resume", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
        credentials: "omit",
        redirect: "error",
        body: JSON.stringify(input),
        signal,
      });
      if (!response.ok) throw Error();
      let end: z.infer<typeof terminal> | undefined;
      for await (const value of readEvents(response)) {
        if (end) throw Error();
        if (
          z.strictObject({ type: z.literal("started") }).safeParse(value)
            .success
        )
          continue;
        const update = checkEvent.safeParse(value).data;
        if (!update) {
          end = terminal.parse(value);
          continue;
        }
        await guard();
        accepted = validateChecks(task, {
          records: update.records,
        })!.records.filter(included);
        const target = task.items.find(
          (i) =>
            i.itemId === update.active?.itemId &&
            i.roleId === update.active.roleId &&
            !accepted.some((r) => r.itemId === i.itemId),
        );
        setLive({
          skip,
          records: accepted,
          active: target?.itemId,
          paused: false,
        });
      }
      await guard();
      if (!end) throw Error();
      receipt.usage = end.type === "complete" ? end.data.usage : end.usage;
      if (end.type === "failed") throw Error();
      const final = validateChecks(task, end.data.feedback);
      if (!final) throw Error();
      accepted = final.records.filter(included);
      finish(
        accepted.length === task.items.length - Number(skip)
          ? "complete"
          : accepted.length
            ? "partial"
            : "failed",
      );
    } catch {
      if (!signal.aborted) finish(accepted.length ? "partial" : "failed");
    }
  }
  const checked = records?.length ?? 0;
  const count = checked + "/" + items.length + " checked";
  const gaps = records?.filter((r) => r.gap).length ?? 0;
  const status = live
    ? live.paused
      ? "Updates paused. The provider may still be working."
      : active
        ? "Checking " + (title || "story")
        : "Evaluating in one batch"
    : previous?.status === "stopped"
      ? "Evaluation stopped"
      : previous?.status === "failed"
        ? "Evaluation failed. Check your connection and retry."
        : previous?.status === "partial" || checked < items.length
          ? "Partial evaluation"
          : "Evaluation complete";
  const available = !!input && new Blob([JSON.stringify(input)]).size <= 65536;
  return {
    active,
    live,
    records,
    items,
    stop: () => job.current?.stop(),
    button: (
      <button
        disabled={!available || !ready || stale || !!live}
        onClick={start}
      >
        {previous
          ? checked < items.length
            ? "Retry evaluation"
            : "Evaluate again"
          : "Evaluate resume"}
      </button>
    ),
    options: !live && (
      <div className="check-options">
        {model ? (
          <>
            <small>
              Evaluation sends {task.document.filename} v{task.document.version}
              , selected text and role details to{" "}
              {profileLabel(model.provider, model.profileName)} · {model.engine}{" "}
              once. Profile stays local. Text may contain personal details.
            </small>
            {!!record.draft.template.summary.trim() && (
              <label className="choice">
                <input
                  type="checkbox"
                  checked={summary}
                  onChange={(e) => setSummary(e.target.checked)}
                />
                Include Summary in evaluation
              </label>
            )}
            {omitted && (
              <small>
                Unsupported sections or items with possible personal details
                stay local.
              </small>
            )}
            {!available && (
              <small>
                {task.items.length
                  ? "Selection exceeds the evaluation limit of 14,000 characters or 100 items."
                  : "No eligible text selected."}
              </small>
            )}
          </>
        ) : (
          <small>
            Choose a tested default model in{" "}
            <Link href="/agents">Settings</Link> for optional evaluation.
          </small>
        )}
        <details>
          <summary>Evaluation criteria{model && " and selected text"}</summary>
          <strong>
            {task.document.filename} · v{task.document.version}
          </strong>
          <pre className="source">{task.document.markdown}</pre>
          <strong>
            {task.rubric.version}
            {Object.keys(overrides(task.rubric)).length > 0 &&
              " · Resume overrides"}
          </strong>
          {Object.entries(overrides(task.rubric)).map(([key, value]) => (
            <p key={key}>
              <strong>{key}</strong> · {value}
            </p>
          ))}

          {model &&
            task.items.map((i) => (
              <p key={i.itemId}>
                <strong>{i.context}</strong>{" "}
                {i.fields.map((f) => f.text).join(" · ")}
              </p>
            ))}
        </details>
        {previous?.document &&
          previous.document.markdown !== task.document.markdown && (
            <details>
              <summary>
                Rules used for these findings · {previous.document.filename} v
                {previous.document.version}
              </summary>
              <pre className="source">{previous.document.markdown}</pre>
            </details>
          )}
        {error && <p role="alert">{error}</p>}
      </div>
    ),
    status: records && (
      <span role="status">
        {status} · {count} · {gaps} {gaps === 1 ? "gap" : "gaps"}
        {skipped && " · Summary skipped"}
        {previous && !live && " · " + previous.rubric.version}
        {previous?.document &&
          !live &&
          " · " + previous.document.filename + " v" + previous.document.version}
      </span>
    ),
    controls: live && (
      <>
        <button onClick={() => job.current?.pause()}>
          {live.paused ? "Resume updates" : "Pause updates"}
        </button>
        <button onClick={() => job.current?.stop()}>Stop evaluation</button>
        {items.length > 1 &&
          !live.skip &&
          items.some((i) => i.section === "summary") && (
            <button onClick={() => job.current?.skip()}>
              Skip Summary (already sent)
            </button>
          )}
      </>
    ),
  };
}
export type ReviewChecks = ReturnType<typeof useReviewChecks>;
