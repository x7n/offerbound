import { applyScan, acceptedReview } from "./applyScan";
export { applyScan } from "./applyScan";
import { linkFinding, reviewStories } from "./evaluation";
import {
  useRef,
  useEffect,
  useEffectEvent,
  useState,
  type RefObject,
} from "react";
import { providers, type Receipt } from "../agents";
import { subscribeExternalPlan } from "../plan";
import {
  resumeRequest,
  runbook,
  validateOutput,
  type ResumeRequest,
} from "./protocol";
import { readResult, type StreamEvent } from "./events";
import {
  authorizer,
  contributionsFor,
  scanStoryCount,
  evidence,
  resolveScan,
  type Accepted,
  type FieldEvent,
  type Part,
  type ScanTask,
} from "./scan";
import { labels, type Entry } from "./Sharing";
import {
  currentRevision,
  sourceChecks,
  type Change,
  type Draft,
  type Resume,
} from "./store";

export type Preview = {
  task: ScanTask;
  fields: FieldEvent[];
  progress?: ReturnType<typeof acceptedReview>;
  part?: Part;
};
export function currentPart(view?: Preview) {
  if (!view) return;
  if (view.part)
    return view.part === "links" || view.part === "custom"
      ? "profile"
      : view.part;
  return (
    [
      "profile",
      "skills",
      "experience",
      "education",
      "summary",
      "sections",
    ] as const
  ).find((p) => included(view, p));
}
export function active(view: Preview | undefined, part: Part) {
  return currentPart(view) === part;
}
export function included(view: Preview | undefined, part: Part) {
  return !!view && evidence(view.task, part).length > 0;
}
const names = {
  ...labels,
  employer: "Company",
  title: "Role",
  team: "Team",
  dates: "Dates",
  contribution: "Contribution",
  label: "Label",
  value: "Value",
};
export function PartialCard({ view, part }: { view?: Preview; part: Part }) {
  if (!view || !included(view, part)) return null;
  const rows = new Map<string, FieldEvent[]>();
  for (const field of view.fields) {
    if (
      field.part !== part &&
      !(
        part === "profile" &&
        (field.part === "links" || field.part === "custom")
      )
    )
      continue;
    const id = field.part + field.index;
    if (!rows.has(id)) rows.set(id, []);
    rows.get(id)!.push(field);
  }
  return (
    <div data-preview={part}>
      <small>
        {active(view, part) && (
          <span className="orb3 mini" aria-hidden="true" />
        )}
        {rows.size ? "Unverified draft" : "Waiting for fields"} · Not saved
      </small>
      {[...rows].map(([id, fields]) => (
        <article key={id} className={part === "experience" ? "card" : ""}>
          <dl>
            {fields.map(({ field, value }) => (
              <div key={field}>
                <dt>
                  {field === "value" && fields.length === 1
                    ? part === "profile"
                      ? "Contact"
                      : "Text"
                    : names[field]}
                </dt>
                <dd data-field={field}>{value}</dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </div>
  );
}

export type Review = {
  version?: string;
  preliminary?: string;
  storyIds?: string[];
  preview?: string;
  count?: number;
  partial?: boolean;
  pending?: boolean;
  finding?: string;
  excerpt?: string;
  note?: string;
};
function preliminary(
  task: ScanTask,
  fields: Iterable<FieldEvent>,
  index: number,
) {
  const row = {
    employer: "",
    title: "",
    team: "",
    dates: "",
    contribution: "",
  };
  for (const e of fields)
    if (
      e.part === "experience" &&
      e.index === index &&
      Object.hasOwn(row, e.field)
    )
      row[e.field as keyof typeof row] = e.value;
  if (!row.contribution) return;
  // Never evaluate a prefix. Reuse the final resolver to demand an exact
  // complete contribution with its own heading before applying local rules.
  const resolved = resolveScan(task, {
    profile: {
      name: "",
      email: "",
      phone: "",
      location: "",
      authorization: "",
    },
    links: [],
    custom: [],
    skills: [],
    experience: [row],
    education: "",
    summary: "",
    sections: [],
  });
  if (!resolved) return;
  if (
    task.experience.some((block) =>
      contributionsFor(block).some(
        (text) => text !== row.contribution && text.startsWith(row.contribution),
      ),
    )
  )
    return;
  const excerpt = row.contribution.length > 80
    ? row.contribution.slice(0, 80) + "…"
    : row.contribution;
  const outcome =
    /\b(reduced|increased|saved|improved|grew|cut|lowered|avoided)\b/i.test(
      row.contribution,
    );
  return {
    index,
    row,
    note:
      `“${excerpt}” · ` +
      (/\d/.test(row.contribution)
        ? "Check what the quantity measures. "
        : "Clarify the scale of this work. ") +
      (outcome
        ? "Explain how you measured the outcome."
        : "What changed as a result of your contribution?"),
  };
}

export function isScanReceipt(receipt: Draft["receipts"][number]) {
  return receipt.task === "Resume scan" || receipt.task === "Baseline review";
}

export function canScanOriginal(draft: Draft) {
  return (
    draft.revision - (draft.metadataWrites ?? 0) ===
    draft.receipts.filter(isScanReceipt).length
  );
}

export function useUploadScan(
  record: Resume,
  entry: Entry | undefined,
  change: (edit: Parameters<Change>[0]) => Promise<boolean>,
  requestRef: RefObject<AbortController | null>,
) {
  const snapshot = useEffectEvent(() => record);
  const [job, setJob] = useState(entry?.approval);
  const [view, setView] = useState<Preview>();
  const [status, setStatus] = useState(entry?.message ?? "");
  const [completion, setCompletion] = useState<"local" | "complete" | "partial" | undefined>(
    entry && !entry.warning && !entry.approval ? "local" : undefined,
  );
  const [retry, setRetry] = useState(!!entry && !entry.approval);
  const [display, setReview] = useState<Review | "baseline" | undefined>("baseline");
  const review: Review | undefined = display === "baseline" ? record.draft.baseline : display;
  const [stale, setStale] = useState(false);
  const [run, setRun] = useState(entry?.approval ? 1 : 0);
  const [paused, setPaused] = useState(false);
  const pause = useRef<ReturnType<typeof Promise.withResolvers<void>> | undefined>(undefined);
  function resume() {
    pause.current?.resolve();
    pause.current = undefined;
    setPaused(false);
  }
  const edited = useRef(false);
  const evaluating = useRef(false);
  const commit = useEffectEvent((edit: Parameters<Change>[0]) => change(edit));
  useEffect(() => {
    if (!job) return;
    const { input, current, localBlocks } = job,
      { provider, engine, task } = input;
    const controller = new AbortController(),
      signal = controller.signal;
    let mounted = true;
    signal.addEventListener("abort", () => pause.current?.resolve(), { once: true });
    requestRef.current = controller;
    const unsubscribe = subscribeExternalPlan(() => {
      if (!current()) controller.abort();
    });
    function check() {
      signal.throwIfAborted();
      if (!mounted || !current()) throw Error();
    }
    async function call(
      body: typeof input | ResumeRequest,
      onEvent: (e: StreamEvent) => void | Promise<void>,
      receipt: Receipt,
    ) {
      check();
      const response = await fetch("/local-resume", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
        body: JSON.stringify(body),
        signal,
        credentials: "omit",
        redirect: "error",
      });
      if (!response.ok) throw Error();
      const data = await readResult(response, async (event) => {
        if (pause.current) await pause.current.promise;
        check();
        await onEvent(event);
      });
      if (pause.current) await pause.current.promise;
      check();
      receipt.usage = data.usage;
      return data.feedback;
    }
    function receipt(): Receipt {
      return {
        provider,
        engine,
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        outcome: "Failed",
        usage: {},
      };
    }
    async function send() {
      let running = receipt();
      const label = providers[provider].name + " · " + engine;
      let extracted = false;
      try {
        if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
          throw Error();
        check();
        setStatus(label);
        const initial = snapshot();
        const local = job?.extractOnly ? acceptedReview(initial.draft, task, localBlocks, []) : undefined;
        setView({ task, fields: [], progress: local });
        setReview({});
        let authorize = authorizer(task);
        const fields = new Map<string, FieldEvent>();
        const accepted = new Map<string, Accepted>();
        let progress = local;
        let checkedLocalWork = false;
        // A local-only assignment has no provider row. Check its citations
        // against the same saved revision before releasing the work section.
        async function checkWork() {
          if (progress?.part !== "experience" || task.experience.length || checkedLocalWork) return;
          const fresh = await currentRevision(initial);
          check();
          if (!fresh || edited.current) throw Error();
          const checks = sourceChecks(initial.source);
          for (const { employer, roles } of initial.draft.companies)
            for (const role of roles)
              for (const story of role.stories)
                if (story.sourceLine && !checks.supports(story, { employer, ...role })) return;
          if (pause.current) await pause.current.promise;
          check();
          checkedLocalWork = true;
          progress = acceptedReview(initial.draft, task, localBlocks, [...accepted.values()], true);
          setView({ task, fields: [...fields.values()], progress });
        }
        let checked: ReturnType<typeof preliminary>;
        let checkedOnce = false;
        const rubric = initial.draft.runbooks?.at(-1);
        const version = (rubric ?? runbook).version;
        const before = initial.draft.revision;
        const savedRevision = await currentRevision(initial).catch(() => false);
        if (!mounted) return;
        if (!savedRevision) {
          setStatus("Draft changed in another tab. Reload before scanning.");
          setReview(undefined);
          return;
        }
        if (edited.current || snapshot().draft.revision !== before) {
          setStatus("Draft changed. Scan skipped.");
          setReview(undefined);
          return;
        }
        await checkWork();
        const raw = await call(
          input,
          (event) => {
            if (event.type === "started") {
              fields.clear();
              accepted.clear();
              progress = checkedLocalWork ? acceptedReview(initial.draft, task, localBlocks, [], true) : local;
              authorize = authorizer(task);
              checked = undefined;
              if (!edited.current) setReview({});
            } else if (event.type === "accepted") {
              if (!job?.extractOnly) return;
              accepted.set(JSON.stringify(event), event);
              progress = acceptedReview(initial.draft, task, localBlocks, [...accepted.values()], checkedLocalWork);
            } else if (
              event.type === "field" &&
              authorize(event, fields.values())
            ) {
              fields.set(
                [event.part, event.index, event.field].join("/"),
                event,
              );
              if (!job?.extractOnly && !edited.current && event.part === "experience") {
                if (!checkedOnce) {
                  checked = preliminary(task, fields.values(), event.index);
                  if (checked) {
                    checkedOnce = true;
                    setReview({ preliminary: checked.note });
                  }
                } else if (
                  checked?.index === event.index &&
                  checked.row[event.field as keyof typeof checked.row] !== event.value
                ) {
                  checked = undefined;
                  setReview({});
                }
              }
            } else throw Error();
            setView({
              task,
              fields: [...fields.values()],
              progress,
              part: event.type === "started" ? undefined : event.part,
            });
            return checkWork();
          },
          running,
        );
        check();
        const result = resolveScan(task, raw);
        if (!result) throw Error();
        if (
          checked &&
          JSON.stringify(checked.row) !==
            JSON.stringify(result.data.experience[checked.index])
        ) {
          checked = undefined;
          if (!edited.current) setReview({});
        }
        let reviewed: ReturnType<typeof reviewStories> = [];
        const saved = await commit((d) => {
          if (canScanOriginal(initial.draft)) {
            const stories = result.stories.map(({ block, item, index }) => ({
              block: localBlocks.get(block) ?? block,
              item, index,
            }));
            const mapped = applyScan(
              d,
              initial.draft,
              task,
              { ...result, stories },
              initial.source.text,
            );
            if (mapped.size === stories.length)
              reviewed = reviewStories(d.companies).filter(row => mapped.has(row.story));
          }
          d.receipts.push({
            ...running,
            outcome: "Completed",
            task: "Resume scan",
          });
        });
        if (!mounted) return;
        extracted = true;
        if (job?.extractOnly) {
          setReview(undefined);
          if (saved && !edited.current && !signal.aborted) {
            const incomplete = job.omitted || job.partial ||
              result.stories.length < scanStoryCount(task.experience) ||
              result.data.skills.length < task.skills.length || result.data.sections.length < task.sections.length ||
              (!!task.summary && !result.data.summary) || (!!task.education && !result.data.education);
            setCompletion(incomplete ? "partial" : "complete");
          }
          setStatus(job.omitted ? "Scan complete. Some details stayed local." : "Scan complete.");
          return;
        }
        const unchanged =
          saved &&
          !edited.current &&
          (await currentRevision(initial, before + 1).catch(() => false));
        if (!unchanged || edited.current || signal.aborted || !current()) {
          if (!mounted) return;
          setStatus(
            edited.current
              ? "Scan complete · Automatic review skipped. Draft changed. Use the runbook below for a new review."
              : "Scan complete · Automatic review skipped. Check saved changes and connection.",
          );
          setReview(undefined);
          return;
        }
        if (!mounted) return;
        setView(undefined);
        const completed =
          "Scan complete · " +
          (fields.size ? "" : "Final answer only. ") +
          (job?.omitted ? "Some information may have stayed local. " : "");
        const metadata = result.stories.map(({ item }) =>
          [item.employer, item.title, item.team, item.dates].filter(Boolean),
        );
        const lines = result.stories.map(({ item }, i) =>
          [...metadata[i], item.contribution].join(" · "),
        );
        const evidence = lines.join("\n\n");
        const evaluation = resumeRequest.safeParse({
          provider,
          engine,
          task: {
            kind: "review",
            role: "General resume",
            level: "Unspecified",
            criterion: "Overall",
            version,
            rubric,
            text: evidence,
          },
        }).data;
        if (
          !result.stories.length ||
          !evaluation ||
          result.stories.length !== scanStoryCount(task.experience)
        ) {
          setStatus(completed + "Review your draft below.");
          setReview({
            note: "Not enough complete experience for an overall review, or the selection exceeds the review limit.",
          });
          return;
        }
        evaluating.current = true;
        running = receipt();
        setStatus(label + " · Finishing evaluation");
        const pending = {
          version,
          preliminary: checked?.note,
          storyIds: reviewed.map(row => row.id),
          pending: true,
          count: result.stories.length,
          partial: job?.partial,
        };
        setReview(pending);
        const answer = await call(
          evaluation,
          (event) => {
            if (event.type === "started") setReview(pending);
            else if (event.type === "finding" && provider === "claude" &&
                (event.fields.finding?.length ?? 0) <= 3000)
              setReview({ ...pending, preview: event.fields.finding });
            else throw Error();
          },
          running,
        );
        check();
        const final = validateOutput(evaluation.task, answer);
        if (evaluation.task.kind !== "review" || !final || !("finding" in final) ||
            !await currentRevision(initial, before + 1) || edited.current) throw Error();
        check();
        const baseline = {
          requestId: running.id,
          selection: evidence,
          link: linkFinding(evaluation.task, reviewed, final.excerpt, before + 1, metadata.flat()),
          version,
          finding: final.finding,
          excerpt: final.excerpt,
          count: result.stories.length,
          partial: !!job?.partial,
          preliminary: checked?.note,
        };
        // Validation is the acceptance boundary. End the cancellable operation
        // before queuing the result through normal draft save and retry.
        evaluating.current = false;
        setJob(undefined);
        setReview("baseline");
        const saving = completed + "Saving evaluation…";
        setStatus(saving);
        const persisted = await commit((d) => {
          if (d.baseline) (d.previousBaselines ??= []).push(d.baseline);
          d.baseline = baseline;
          d.receipts.push({
            ...running,
            outcome: "Completed",
            task: "Baseline review",
          });
        });
        // The Studio save alert owns failure and clears after a successful retry.
        setStatus(previous => previous !== saving ? previous : completed +
          (persisted ? "Evaluation complete." : ""));
      } catch {
        if (!mounted) return;
        if (signal.aborted) running.outcome = "Canceled";
        commit((d) =>
          d.receipts.push({
            ...running,
            task: extracted ? "Baseline review" : "Resume scan",
          }),
        );
        setStatus(
          (extracted ? "Scan complete · Evaluation " : "Scan ") +
            (signal.aborted
              ? "canceled. Sent text cannot be recalled."
              : "failed. Check the connection, model and source text.") +
            " Saved results and edits remain.",
        );
        setReview(
          extracted
            ? {
                note: edited.current
                  ? "Draft changed. Use the runbook below for a new review."
                  : "Review stopped. Retry with the saved original or use the runbook below.",
              }
            : undefined,
        );
        setRetry(!edited.current);
      } finally {
        if (mounted) {
          resume();
          evaluating.current = false;
          setView(undefined);
          setJob(undefined);
          requestRef.current = null;
        }
      }
    }
    queueMicrotask(() => {
      if (mounted) void send();
    });
    return () => {
      mounted = false;
      unsubscribe();
      controller.abort();
      if (requestRef.current === controller) requestRef.current = null;
    };
  }, [job, requestRef]);
  function invalidate(external = true) {
    edited.current = true;
    if (evaluating.current) requestRef.current?.abort();
    if (external) setStale(true);
    const notice = external
      ? "Draft changed in another tab. Reopen before reviewing."
      : "Draft changed. Use the runbook below for a new review.";
    if (job && review) setReview({ note: notice });
    else if (external || review) {
      setStatus(notice);
      if (external || !review?.finding) setReview(undefined);
    }
  }
  return {
    view,
    completion,
    progress: view?.progress,
    status,
    retry,
    stale,
    review,
    version: (record.draft.runbooks?.at(-1) ?? runbook).version,
    changed: record.draft.baseline?.changed,
    running: !!job,
    paused,
    togglePause() {
      if (pause.current) return resume();
      pause.current = Promise.withResolvers<void>();
      setPaused(true);
    },
    run,
    invalidate,
    start: (entry: Entry) => {
      edited.current = false;
      setCompletion(undefined);
      setRun((r) => r + 1);
      setStatus(entry.message);
      setRetry(!entry.approval);
      setReview(undefined);
      setJob(entry.approval);
    },
  };
}
