import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { profileLabel, type Receipt } from "../agents";
import {
  defaultModel,
  modelConsentKey,
  readWorkspace,
  subscribeExternalPlan,
  type Workspace,
} from "../plan";
import { currentRevision, type Change, type Resume } from "./store";
import { SummaryInterview } from "./Feedback";
import { activeDocument, evaluationFile, rewriteFile } from "./documents";
import { checkSelection, planChecks, pinnedSummaries } from "./checkSelection";
import {
  findings,
  matchesCheck,
  checkEvent,
  validateChecks,
  type CheckItem,
  type CheckRecord,
  type SavedCheck,
} from "./checks";
import { postResume, readEvents, terminal } from "./events";
import Link from "next/link";

type Live = {
  items: CheckItem[];
  batch: number;
  total: number;
  records: CheckRecord[];
  active?: string;
  paused: boolean;
  buffered?: number;
};
type Job = {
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
  controls: {commitRewrite: (next: Resume["draft"], signal: AbortSignal) => Promise<boolean>; busy: boolean; setBusy: (value: boolean) => void; activeRef: React.RefObject<AbortController | null>},
) {
  const [live, setLive] = useState<Live>();
  const [error, setError] = useState("");
  const job = useRef<Job | null>(null);
  const model = useMemo(() => defaultModel(workspace.plan), [workspace.plan]);
  const selected = useMemo(
    () =>
      checkSelection(
        record.draft,
        true,
        activeDocument(workspace.plan.documents, evaluationFile),
      ),
    [record.draft, workspace.plan.documents],
  );
  const { task, omitted } = selected;
  const { requests, oversized, limited } = useMemo(
    () =>
      model
        ? planChecks(selected, model)
        : { requests: [], oversized: [], limited: [] },
    [selected, model],
  );
  const pins = useMemo(() => pinnedSummaries(record.draft, task, activeDocument(workspace.plan.documents, rewriteFile)),
    [record.draft, task, workspace.plan.documents]);
  const snapshot = JSON.stringify(task);
  const saved = record.draft.evaluation;
  const previous =
    !stale &&
    saved &&
    matchesCheck(
      saved,
      saved.summary
        ? task
        : { ...task, items: task.items.filter((i) => i.section !== "summary") },
    ) &&
    saved.revision < record.draft.revision &&
    record.draft.receipts.some((r) => r.id === saved.requestId)
      ? saved
      : undefined;
  const records =
    live?.records ??
    (previous && validateChecks(task, { records: previous.records })?.records.filter(row =>
      row.itemId !== previous.validatedRewrite?.itemId || pins.has(row.itemId)));
  // A Settings change must not change coverage midway through a run.
  const items =
    live?.items ??
    (model ? requests.flatMap((request) => request.task.items) : task.items);
  const active = live?.paused ? undefined : live?.active;
  const target = items.find((i) => i.itemId === active);
  const title = target?.roleId
    ? (target.section === "roleSummary"
        ? "role summary"
        : "story " +
          (items.filter((i) => i.roleId === target.roleId).indexOf(target) +
            1)) +
      " · " +
      target.context.split(" · ").slice(0, 2).join(" · ").slice(0, 80)
    : target?.context;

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
      !requests.length ||
      !ready ||
      current() !== record ||
      !workspace.isCurrent() ||
      stale
    )
      return;
    const controller = new AbortController();
    const { signal } = controller;
    const receipts: Receipt[] = [];
    const batches: NonNullable<SavedCheck["batches"]> = [];
    function newReceipt(): Receipt {
      return {
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        provider: requests[0].provider,
        engine: requests[0].engine,
        profileName: model?.profileName,
        profileId: model?.profileId,
        usage: {},
        outcome: "Failed",
      };
    }
    const restorePasses = (rows: CheckRecord[]) => rows.map(row => pins.get(row.itemId) ?? row);
    let accepted: CheckRecord[] = [];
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
      if (!receipts.length) return;
      if (status === "stopped" && receipts.at(-1)?.outcome !== "Completed")
        receipts[receipts.length - 1].outcome = "Canceled";
      void change((d) => {
        receipts.forEach((receipt, index) =>
          d.receipts.push({
            ...receipt,
            task:
              "Resume evaluation · " +
              task.rubric.version +
              " · " +
              task.document.filename +
              " v" +
              task.document.version +
              (requests.length > 1
                ? " · Batch " + (index + 1) + "/" + requests.length
                : ""),
          }),
        );
        if (d.evaluation) (d.earlierEvaluations ??= []).push(d.evaluation);
        d.evaluation = {
          requestId: receipts[0].id,
          batches,
          rubric: task.rubric,
          document: task.document,
          guideId: task.guideId,
          version: task.version,
          revision: record.draft.revision,
          snapshot,
          summary: true,
          records: accepted,
          status,
        };
      });
    }
    job.current = {
      discard,
      stop: () => finish("stopped"),
      pause() {
        if (gate) {
          gate.resolve();
          gate = undefined;
        } else gate = Promise.withResolvers<void>();
        setLive((v) => v && { ...v, paused: !!gate });
      },
    };
    setLive({
      items,
      records: [],
      paused: false,
      batch: 1,
      total: requests.length,
    });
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
      if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
        throw Error();
      for (const [index, input] of requests.entries()) {
        await guard();
        const receipt = newReceipt();
        receipts.push(receipt);
        batches.push({
          requestId: receipt.id,
          itemIds: input.task.items.map((i) => i.itemId),
        });
        const prior = accepted;
        const progress = { items, batch: index + 1, total: requests.length };
        setLive({ ...progress, records: prior, paused: false });
        const response = await postResume(input, signal);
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
          const validated = validateChecks(input.task, {
            records: update.records,
          })!.records;
          accepted = prior.concat(restorePasses(validated));
          // Follow only the next actual provider target. Hold later rows until
          // the gap closes or this batch ends. Stop/failure keeps all valid rows.
          let shown = 0;
          while (
            shown < validated.length &&
            validated[shown].itemId === input.task.items[shown].itemId
          )
            shown++;
          const next = input.task.items[shown];
          const active =
            next &&
            next.itemId === update.active?.itemId &&
            next.roleId === update.active.roleId
              ? next.itemId
              : undefined;
          setLive({
            ...progress,
            records: prior.concat(restorePasses(validated.slice(0, shown))),
            buffered: validated.length - shown,
            active,
            paused: false,
          });
        }
        await guard();
        if (!end) throw Error();
        receipt.usage = end.type === "complete" ? end.data.usage : end.usage;
        if (end.type === "failed") throw Error();
        const final = validateChecks(input.task, end.data.feedback);
        if (!final) throw Error();
        accepted = prior.concat(restorePasses(final.records));
        receipt.outcome =
          final.records.length === input.task.items.length
            ? "Completed"
            : "Failed";
        setLive({ ...progress, records: accepted, paused: false });
      }

      finish(
        accepted.length === items.length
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
  const gaps = records?.flatMap(findings).length ?? 0;
  const status = live
    ? live.paused
      ? "Updates paused. The provider may still be working."
      : active
        ? "Checking " + (title || "story")
        : live.total === 1
          ? "Evaluating in one batch"
          : "Evaluating batch " + live.batch + " of " + live.total
    : previous?.status === "stopped"
      ? "Evaluation stopped"
      : previous?.status === "failed"
        ? "Evaluation failed. Check your connection and retry."
        : previous?.status === "partial" || checked < items.length
          ? "Partial evaluation"
          : "Evaluation complete";
  const available = requests.length > 0;
  return {
    active,
    live,
    records,
    items,
    rewrite(itemId: string) {
      const target = items.find(i => i.itemId === itemId);
      const gap = previous?.records.find(r => r.itemId === itemId)?.gap;
      if (!gap || live || stale || !model || (target?.section !== "roleSummary" && target?.section !== "summary")) return null;
      return <SummaryInterview
        key={JSON.stringify([previous?.requestId, modelConsentKey(workspace.plan, model), task.document, activeDocument(workspace.plan.documents, rewriteFile)])}
        session={{...controls, record, workspace, ready, change}}
        task={task} itemId={itemId} question={gap.question}
      />;
    },
    exclusion(itemId: string) {
      return (
        selected.excluded.get(itemId) ??
        (oversized.includes(selected.labels.get(itemId) ?? "")
          ? "size"
          : undefined)
      );
    },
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
            {available && (
              <small>
                Evaluation sends eligible text
                {items.some((i) => i.section === "roleSummary")
                  ? " and role summaries with their story evidence"
                  : ""}
                {items.some((i) => i.section === "summary")
                  ? ", including Summary,"
                  : ""}{" "}
                and {task.document.filename} v{task.document.version} to{" "}
                {profileLabel(model.provider, model.profileName)} ·{" "}
                {model.engine} in{" "}
                {requests.length === 1
                  ? "one request"
                  : requests.length + " requests"}
                . Profile stays local. Text may contain personal details.
              </small>
            )}
            {!!pins.size && <small>Keeping {pins.size} validated summary {pins.size === 1 ? "result" : "results"} while wording, evidence and runbooks match.</small>}
            {omitted && (
              <small>
                Some text was excluded by privacy or section filters.
              </small>
            )}
            {!!limited.length && (
              <small>
                Some supporting evidence could not fit for {limited.join(" · ")}
                . Shorten long entries to include more context.
              </small>
            )}
            {!!oversized.length && (
              <small>
                Too long to send · {oversized.join(" · ")}. Shorten the listed
                content or role details, then evaluate again.
              </small>
            )}
            {!available && <small>No eligible text to evaluate.</small>}
          </>
        ) : (
          <small>
            Choose a tested default model in{" "}
            <Link href="/agents">Settings</Link> for optional evaluation.
          </small>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    ),
    status: records && (
      <span role="status">
        {status} · {count} · {gaps} {gaps === 1 ? "gap" : "gaps"}
        {!!live?.buffered && " · " + live.buffered + " received out of order"}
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
      </>
    ),
  };
}
export type ReviewChecks = ReturnType<typeof useReviewChecks>;
