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
  scanStoryCount,
  evidence,
  resolveScan,
  type FieldEvent,
  type Part,
  type ScanTask,
} from "./scan";
import { labels, type Entry } from "./Sharing";
import {
  appendSection,
  uniqueBlock,
  type Change,
  type Company,
  type Draft,
  type Resume,
} from "./store";

export type Preview = {
  task: ScanTask;
  fields: FieldEvent[];
  started: boolean;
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
          {part === "experience" && (
            <strong>Story {fields[0].index + 1}</strong>
          )}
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

// Only an untouched upload can replace a local suggestion. Keep edits made
// during the request, including removals, and preserve all omitted sections.
export function applyScan(
  d: Draft,
  initial: Draft,
  task: ScanTask,
  { data: result, stories }: NonNullable<ReturnType<typeof resolveScan>>,
  source: string,
) {
  const t = d.template;
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    if (result.profile[key] && !initial.template[key] && !t[key])
      t[key] = result.profile[key];
  }
  for (const key of ["summary", "education"] as const) {
    if (result[key] && t[key] === initial.template[key]) t[key] = result[key];
  }
  for (const key of ["links", "custom"] as const) {
    for (const row of result[key]) {
      if (
        task.profile.some(
          (p) => p.field === "unassigned" && p.value === row.value,
        ) &&
        !initial.template[key].some((r) => r.value.includes(row.value)) &&
        !t[key].some((r) => r.value === row.value)
      )
        t[key].push(row);
    }
  }
  const accepted: ((typeof stories)[number] & { bind?: Company })[] = [];
  for (const story of stories) {
    const { block, item } = story;
    if (!item.employer && !uniqueBlock(source, block)) continue;
    const matches = initial.companies.flatMap((company) =>
      company.roles
        .filter((role) => role.sourceBlock === block)
        .map((role) => ({ company, role })),
    );
    if (!matches.length) {
      accepted.push(story);
      continue;
    }
    if (matches.length !== 1) continue;
    const { company, role } = matches[0];
    const current = d.companies.find((c) => c.id === company.id);
    const job = current?.roles.find((r) => r.id === role.id);
    if (!job || current?.employer !== company.employer) continue;
    if (item.employer && !company.employer) {
      if (
        company.roles.length === 1 &&
        job.title === item.title &&
        !job.stories.some((s) => s.approved) &&
        JSON.stringify(current) === JSON.stringify(company)
      )
        accepted.push({ ...story, bind: current });
      continue;
    }
    const { stories: before, ...originalRole } = role;
    const { stories: after, ...currentRole } = job;
    if (JSON.stringify(originalRole) !== JSON.stringify(currentRole)) continue;
    const prior = before.find((s) => s.contribution === item.contribution);
    if (
      prior &&
      JSON.stringify(prior) ===
        JSON.stringify(after.find((s) => s.id === prior.id))
    )
      accepted.push(story);
  }
  for (const { item, block, bind } of accepted) {
    if (bind) {
      bind.employer = item.employer;
      bind.roles[0].sourceEmployer = item.employer;
    }
    appendSection(d, { stories: [item] }, block, source);
  }
}

export type Review = {
  preliminary?: string;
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
  const outcome =
    /\b(reduced|increased|saved|improved|grew|cut|lowered|avoided)\b/i.test(
      row.contribution,
    );
  return (
    "Story " +
    (index + 1) +
    " · " +
    (/\d/.test(row.contribution)
      ? "Check what the quantity measures. "
      : "Clarify the scale of this work. ") +
    (outcome
      ? "Explain how you measured the outcome."
      : "What changed as a result of your contribution?")
  );
}

export function useUploadScan(
  record: Resume,
  entry: Entry | undefined,
  change: Change,
  requestRef: RefObject<AbortController | null>,
) {
  const [initial] = useState(record);
  const [job, setJob] = useState(entry?.approval);
  const [view, setView] = useState<Preview>();
  const [status, setStatus] = useState(entry?.message ?? "");
  const [retry, setRetry] = useState(!!entry && !entry.approval);
  const [review, setReview] = useState<Review>();
  const [run, setRun] = useState(0);
  // Every edit and every receipt advances the revision once. A reload after
  // receipts alone is safe to retry. Never review original text as an edited draft.
  const edited = useRef(
    initial.draft.revision !==
      initial.draft.receipts.filter(
        (r) => r.task === "Resume scan" || r.task === "Baseline review",
      ).length,
  );
  const evaluating = useRef(false);
  const commit = useEffectEvent((edit: Parameters<Change>[0]) => change(edit));
  useEffect(() => {
    if (!job) return;
    const { input, current } = job,
      { provider, engine, task } = input;
    const controller = new AbortController(),
      signal = controller.signal;
    let mounted = true;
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
      onEvent: (e: StreamEvent) => void,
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
      const data = await readResult(response, (event) => {
        check();
        onEvent(event);
      });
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
        setView({ task, fields: [], started: false });
        setReview({});
        let authorize = authorizer(task);
        const fields = new Map<string, FieldEvent>();
        let checked = false;
        const raw = await call(
          input,
          (event) => {
            if (event.type === "started") {
              fields.clear();
              authorize = authorizer(task);
              checked = false;
              setReview({});
            } else if (
              event.type === "field" &&
              authorize(event, fields.values())
            ) {
              fields.set(
                [event.part, event.index, event.field].join("/"),
                event,
              );
              if (!checked && !edited.current && event.part === "experience") {
                const note = preliminary(task, fields.values(), event.index);
                if (note) {
                  checked = true;
                  setReview({ preliminary: note });
                }
              }
            } else throw Error();
            setView({
              task,
              fields: [...fields.values()],
              started: true,
              part: event.type === "field" ? event.part : undefined,
            });
          },
          running,
        );
        check();
        const result = resolveScan(task, raw);
        if (!result) throw Error();
        commit((d) => {
          // Only a fresh original may replace local suggestions. A retry on an
          // already saved or edited draft must not restore removed or approved rows.
          if (
            initial.draft.revision ===
              initial.draft.receipts.filter(
                (r) => r.task === "Resume scan" && r.outcome !== "Completed",
              ).length &&
            !d.receipts.some(
              (r) => r.task === "Resume scan" && r.outcome === "Completed",
            )
          )
            applyScan(d, initial.draft, task, result, initial.source.text);
          d.receipts.push({
            ...running,
            outcome: "Completed",
            task: "Resume scan",
          });
        });
        extracted = true;
        setView(undefined);
        const completed =
          "Scan complete · " +
          (fields.size ? "" : "Final answer only. ") +
          (job?.omitted ? "Some fields stayed local. " : "");
        const evidence = result.stories
          .map(({ item }) =>
            [
              item.employer,
              item.title,
              item.team,
              item.dates,
              item.contribution,
            ]
              .filter(Boolean)
              .join(" · "),
          )
          .join("\n");
        const evaluation = resumeRequest.safeParse({
          provider,
          engine,
          task: {
            kind: "review",
            role: "General resume",
            level: "Unspecified",
            criterion: "Overall",
            version: runbook.version,
            text: evidence,
          },
        }).data;
        if (
          edited.current ||
          !result.stories.length ||
          !evaluation ||
          result.stories.length !== scanStoryCount(task.experience)
        ) {
          setStatus(completed + "Review your draft below.");
          setReview({
            note: edited.current
              ? "Draft changed. Use the runbook below for a new review."
              : "Not enough complete experience for an overall review, or the selection exceeds the review limit.",
          });
          return;
        }
        evaluating.current = true;
        running = receipt();
        setStatus(label + " · Finishing evaluation");
        setReview((previous) => ({ ...previous, pending: true }));
        const answer = await call(
          evaluation,
          (event) => {
            if (event.type !== "started" && event.type !== "finding")
              throw Error();
          },
          running,
        );
        check();
        const final = validateOutput(evaluation.task, answer);
        if (edited.current || !final || !("finding" in final)) throw Error();
        commit((d) =>
          d.receipts.push({
            ...running,
            outcome: "Completed",
            task: "Baseline review",
          }),
        );
        setReview((previous) => ({
          ...previous,
          pending: false,
          finding: final.finding,
          excerpt: final.excerpt,
        }));
        setStatus(completed + "Evaluation complete.");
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
  }, [job, requestRef, initial]);
  return {
    view,
    status,
    retry,
    review,
    running: !!job,
    run,
    edit: (edit: Parameters<Change>[0]) => {
      edited.current = true;
      if (evaluating.current) requestRef.current?.abort();
      if (review) {
        if (!job) {
          setStatus("Draft changed. Use the runbook below for a new review.");
          setReview(undefined);
        } else
          setReview({
            note: "Draft changed. Use the runbook below for a new review.",
          });
      }
      change(edit);
    },
    start: (entry: Entry) => {
      setRun((r) => r + 1);
      setStatus(entry.message);
      setRetry(!entry.approval);
      setReview(undefined);
      setJob(entry.approval);
    },
  };
}
