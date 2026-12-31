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
import { ReviewInterview } from "./Feedback";
import { activeDocument, evaluationFile, rewriteFile } from "./documents";
import { checkSelection, planChecks, pinnedRewrites, retryChecks, withPriorFindings } from "./checkSelection";
import {
  findings,
  matchesCheck,
  checkEvent,
  validateChecks,
  type CheckItem,
  type CheckRecord,
  type Cited,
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
  const { task, omitted, missingContributions } = selected;
  const { requests: planned, oversized, limited } = useMemo(
    () =>
      model
        ? planChecks(selected, model)
        : { requests: [], oversized: [], limited: [] },
    [selected, model],
  );
  const {passes: pins, hasStory} = useMemo(() => pinnedRewrites(record.draft, task, activeDocument(workspace.plan.documents, rewriteFile)),
    [record.draft, task, workspace.plan.documents]);
  const snapshot = JSON.stringify(task);
  const saved = record.draft.evaluation;
  const historical = saved && saved.version < task.version
    ? checkSelection(record.draft, saved.summary, saved.document, saved.version).task : undefined;
  const previous =
    !stale &&
    saved &&
    matchesCheck(
      saved,
      historical ?? (saved.summary
        ? task
        : { ...task, items: task.items.filter((i) => i.section !== "summary") }),
    ) &&
    saved.revision < record.draft.revision &&
    record.draft.receipts.some((r) => r.id === saved.requestId)
      ? saved
      : undefined;
  // A new bundled default changes neither the evidence nor the user's rules.
  // Show a saved rewrite result under its own Runbook, but never reuse it.
  const savedDefault = workspace.plan.documents?.[evaluationFile] ? undefined : previous?.document;
  const shownPins = useMemo(() => savedDefault
    ? pinnedRewrites(record.draft, {...task, document: savedDefault}, activeDocument(workspace.plan.documents, rewriteFile)).passes
    : pins, [savedDefault, pins, record.draft, task, workspace.plan.documents]);
  const priorRecords = previous && validateChecks(historical ?? task, { records: previous.records }, false,
    {savedVersion:previous.version})?.records.filter(row =>
    !missingContributions.has(row.itemId) &&
    (!!historical || row.itemId !== previous.validatedRewrite?.itemId || shownPins.has(row.itemId)));
  const records = live?.records ?? priorRecords;
  // A Settings change must not change coverage midway through a run.
  const plannedItems = model ? planned.flatMap(request => request.task.items) : task.items;
  const legacy = !!(historical && previous && previous.version < 4 && !live);
  const items = legacy ? historical.items : live?.items ?? plannedItems;
  const partialEvidence = new Set<string>();
  if (historical && previous && !live) {
    const savedItems = new Map(historical.items.map(item => [item.itemId, item]));
    for (const item of task.items) {
      if (legacy && item.roleId) continue;
      const prior = savedItems.get(item.itemId);
      if (prior && JSON.stringify(prior) !== JSON.stringify(item)) partialEvidence.add(item.itemId);
    }
  }
  // A saved summary gap without a role verdict can be displayed only against
  // its exact historical field. Never promote it to a role check or guide input.
  const savedSummaries = !live && previous?.version === 4 && historical
    ? validateChecks({
        ...historical,
        items: historical.items.filter(i => i.section === "role").map(i => ({
          ...i, section: "roleSummary", fields: i.fields.filter(f => f.fieldId === "roleSummary"),
        })),
      }, { records: previous.records })?.records.filter(r => r.gap?.fieldId === "roleSummary")
    : undefined;
  const retry = previous && priorRecords && priorRecords.length < items.length &&
    previous.version === task.version && JSON.stringify(previous.document) === JSON.stringify(task.document);
  const requests = retry ? retryChecks(planned, priorRecords) : planned;
  const retryItems = retry ? requests.flatMap(r => r.task.items) : [];
  const active = live?.paused ? undefined : live?.active;
  const target = items.find((i) => i.itemId === active);
  const title = target?.section === "role"
    ? "role · " + (target.fields.find(f => f.fieldId === "heading")?.text ?? selected.labels.get(target.itemId) ?? "").slice(0, 80)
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
    const batches: NonNullable<SavedCheck["batches"]> = retry ? [...(previous.batches ?? [])] : [];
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
    let accepted: CheckRecord[] = retry ? priorRecords : [];
    const unchecked: NonNullable<SavedCheck["unchecked"]> = [];
    // A retry covers the same resume text, so an earlier report still applies.
    let report: SavedCheck["report"] = (retry && previous.report) || null;
    let inFlight: CheckItem[] = [];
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
          rewriteDocument: retry ? previous?.rewriteDocument : activeDocument(workspace.plan.documents, rewriteFile),
          guideId: task.guideId,
          version: task.version,
          revision: record.draft.revision,
          snapshot,
          summary: true,
          records: validateChecks(task, { records: accepted })!.records,
          report,
          unchecked: plannedItems.filter(i => !accepted.some(r => r.itemId === i.itemId)).map(i =>
            unchecked.find(u => u.itemId === i.itemId) ?? {
              itemId: i.itemId,
              reason: status === "stopped" ? "stopped" :
                inFlight.some(target => target.itemId === i.itemId) ? "failed" : "pending",
            }),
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
      items: plannedItems,
      records: accepted,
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
      for (const [index, request] of requests.entries()) {
        await guard();
        const { input, limited: partialReport } = withPriorFindings(request, plannedItems, accepted);
        const receipt = newReceipt();
        receipts.push(receipt);
        batches.push({
          requestId: receipt.id,
          itemIds: input.task.items.map((i) => i.itemId),
        });
        const prior = accepted;
        const progress = { items: plannedItems, batch: index + 1, total: requests.length };
        setLive({ ...progress, records: prior, paused: false });
        inFlight = input.task.items;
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
        const final = validateChecks(input.task, end.data.feedback, true);
        if (!final) throw Error();
        for (const item of input.task.items) {
          if (!final.records.some(r => r.itemId === item.itemId))
            unchecked.push({ itemId: item.itemId, reason: final.rejected?.includes(item.itemId) ? "invalid" : "missing" });
        }
        inFlight = [];
        accepted = prior.concat(restorePasses(final.records));
        if (final.report) {
          const incomplete = partialReport || final.records.length < input.task.items.length ||
            !!limited.length || !!oversized.length || !!missingContributions.size;
          const replaced = new Set(final.records.filter(r => r.state === "gap" && pins.has(r.itemId)).map(r => r.itemId));
          const open = ({ evidence }: { evidence: Cited | null }) => !evidence || !replaced.has(evidence.itemId);
          report = {
            ...final.report,
            priorities: final.report.priorities.filter(open),
            questions: final.report.questions.filter(open),
            ...(incomplete && { limited: true }),
          };
        }
        receipt.outcome =
          final.records.length === input.task.items.length
            ? "Completed"
            : "Failed";
        setLive({ ...progress, records: accepted, paused: false });
      }

      finish(
        accepted.length === plannedItems.length && !oversized.length && !missingContributions.size
          ? "complete"
          : accepted.length
            ? "partial"
            : "failed",
      );
    } catch {
      if (!signal.aborted) finish(accepted.length ? "partial" : "failed");
    }
  }
  const fullyChecked = new Set(records?.filter(r => !partialEvidence.has(r.itemId)).map(r => r.itemId));
  const checked = fullyChecked.size;
  const missing = legacy ? 0 : missingContributions.size;
  const count = checked + "/" + (items.length + missing) + (partialEvidence.size ? " fully checked" : " checked");
  const gaps = records?.flatMap(findings).length ?? 0;
  const advice = records?.flatMap(r => r.review?.recommendations ?? []).length ?? 0;
  const roles = items.filter(i => i.section === "role");
  const checkedRoles = roles.filter(i => fullyChecked.has(i.itemId)).length;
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
        ? "Evaluation failed. No verified results."
        : previous?.status === "partial" || checked < items.length + missing
          ? "Partial evaluation"
          : "Evaluation complete";
  const available = requests.length > 0;
  return {
    legacy,
    missingContributions,
    partialEvidence,
    fullyChecked,
    savedSummaries,
    active,
    live,
    records,
    report: live ? undefined : previous?.report,
    // Earlier formats have no report field, so they need no explanation.
    reportNote: live || previous?.report !== null || !priorRecords?.length ? undefined
      : previous.status === "stopped" || previous.unchecked?.some(u => u.reason === "failed" || u.reason === "pending")
        ? "No full report. The evaluation did not finish. Section results so far are below."
        : "The full report could not be verified. Section results are below. Evaluate again for a new report.",
    items,
    guide(roleId:string) {
      const row = priorRecords?.find(r => r.itemId === roleId);
      if (!model || !previous || live || stale || legacy || row?.state !== "gap" || !row.review ||
          !task.items.some(i => i.itemId === roleId && i.section === "role")) return;
      return {
        identity: JSON.stringify([record.id,previous.requestId,roleId,record.draft.template,record.draft.companies,
          modelConsentKey(workspace.plan,model),task.document,activeDocument(workspace.plan.documents,rewriteFile)]),
        props: {session:{...controls,record,workspace,ready,change},task,review:row.review},
      };
    },
    rewrite(itemId: string, storyId?: string) {
      const target = items.find(i => i.itemId === itemId);
      const row = priorRecords?.find(r => r.itemId === itemId);
      const advice = storyId ? row?.review?.recommendations.find(r =>
        r.action === "refine" && r.evidence[0].storyId === storyId) : undefined;
      if (storyId) {
        if (live) return <small className="check-result">Guidance is available when the review finishes.</small>;
        if (!model) return <small className="check-result">Choose a tested model in <Link href="/agents">Settings</Link> to guide this rewrite.</small>;
        // Current rows already passed validateChecks. Older role reviews lack
        // summaryState, so infer that field only for the local anchor check.
        const review = row?.review;
        const grounded = target?.section === "role" && advice && review && (!historical ||
          validateChecks(task, {records:[{...row, review:{
            ...review,
            summaryState: !target.fields.some(f => f.fieldId === "roleSummary") ? null :
              review.recommendations.some(r => r.action === "rework") ? "gap" : "pass",
          }}]})?.records.length);
        if (!grounded || !previous || stale) return <small className="check-result">
          The saved quote no longer matches shareable evidence. <a href={"#story-" + storyId}>Check this story</a> and evaluate again.
        </small>;
      }
      const question = advice ? advice.question ?? "What fact can you confirm to address this recommendation?" : row?.gap?.question;
      if (!previous || !question || live || stale || !model) return null;
      if (!advice && (target?.section !== "summary" || historical)) return null;
      const document = task.document;
      if (!document) return null;
      return <ReviewInterview
        key={JSON.stringify([previous?.requestId, itemId, storyId, modelConsentKey(workspace.plan, model), task.document, activeDocument(workspace.plan.documents, rewriteFile)])}
        session={{...controls, record, workspace, ready, change}}
        task={{...task, document}} itemId={itemId} question={question} advice={advice}
      />;
    },
    incomplete(itemId: string) {
      const reason = previous?.unchecked?.find(u => u.itemId === itemId)?.reason;
      if (reason === "invalid") return "Result couldn’t be verified";
      if (reason === "missing") return "No result returned";
      if (reason === "failed") return "Request failed";
      if (reason === "pending") return "Request didn’t start";
      if (previous?.status === "stopped") return "Evaluation stopped";
      if (previous?.validatedRewrite) return "Evidence changed";
      return "No verified result";
    },
    exclusion(itemId: string) {
      return selected.excluded.has(itemId) || oversized.includes(selected.labels.get(itemId) ?? "");
    },
    stop: () => job.current?.stop(),
    button: (
      <button
        disabled={!available || !ready || stale || !!live}
        onClick={start}
      >
        {previous
          ? retry
            ? "Retry unchecked"
            : "Evaluate again"
          : "Evaluate resume"}
      </button>
    ),
    options: !live && (
      <div className="check-options">
        {model ? (
          <>
            {available && <>
              <small>
                {profileLabel(model.provider, model.profileName)} {retry
                  ? "checks only " + retryItems.length + " unchecked " + (retryItems.length === 1 ? "item" : "items")
                  : "evaluates eligible resume text"}
                {requests.length > 1 && " in " + requests.length + " requests"}. Profile stays local. Other evaluated text may contain personal details.
                {requests.length > 1 && " Earlier results accompany the last request for the full report."}
                {!retry && plannedItems.some(i => i.careerEvidence) && " Earlier role or skills evidence accompanies the overall Summary."}
                {retry && (retryItems.some(i => i.earlierStories || i.careerEvidence)
                  ? " Supporting evidence is resent for summaries."
                  : retryItems.some(i => i.roleId) && " Role context is resent.")}
                {retry && " Verified results are resent for the full report."}
              </small>
              <details>
                <summary>Evaluation details</summary>
                <small>{model.engine} · {task.document.filename} v{task.document.version}. Provider charges may apply.</small>
                <small>Up to 100 items and 14,000 characters of evidence per request. Each field can contain up to 8,000 characters.</small>
                {omitted && <small>Unsupported sections stay local.</small>}
                {!!limited.length && <small>Supporting context is limited for {limited.join(" · ")}.</small>}
                {!!oversized.length && <small>Too long to send · {oversized.join(" · ")}.</small>}
              </details>
            </>}
            {!!missingContributions.size && <small>Incomplete coverage. In Resume tools, fill in Contribution for each listed story to include its role. {Array.from(missingContributions.values()).join(" · ")}.</small>}
            {!!oversized.length && <small>Incomplete coverage. Shorten {oversized.join(" · ")} to include it.</small>}
            {!!pins.size && <small>Keeping {pins.size} validated {hasStory ? "rewrite" : "summary"} {pins.size === 1 ? "result" : "results"}.</small>}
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
        {status} · {count}
        {(roles.length + missing > 0) && " · " + checkedRoles + "/" + (roles.length + missing) + " roles"}
        {!!advice && " · " + advice + (advice === 1 ? " recommendation" : " recommendations")}
        {(!!gaps || legacy) && " · " + gaps + (gaps === 1 ? " gap" : " gaps")}
        {!legacy && !!oversized.length && " · Incomplete coverage"}
        {(!!partialEvidence.size || (!legacy && !!limited.length)) && " · Limited context"}
        {!!live?.buffered && " · " + live.buffered + " received out of order"}
        {previous && !live && legacy && " · Saved story review. Evaluate again for a role assessment."}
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
