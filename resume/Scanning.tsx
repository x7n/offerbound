import { useEffect, useEffectEvent, useState, type RefObject } from "react";
import { providers, type Receipt } from "../agents";
import { subscribeExternalPlan } from "../plan";
import { matchingBlock } from "./protocol";
import { readResult } from "./events";
import {
  asStory,
  authorized,
  evidence,
  validateScan,
  type FieldEvent,
  type Part,
  type ScanOutput,
  type ScanTask,
} from "./scan";
import { labels, type Approval } from "./Sharing";
import { appendSection, type Change, type Draft, type Resume } from "./store";

export type Preview = {
  task: ScanTask;
  fields: FieldEvent[];
  started: boolean;
};
export function active(view: Preview | undefined, part: Part) {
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
  if (!view || !active(view, part)) return null;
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
        <span className="orb3 mini" aria-hidden="true" />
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
function applyScan(
  d: Draft,
  initial: Draft,
  task: ScanTask,
  result: ScanOutput,
  source: string,
) {
  const t = d.template;
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    if (
      result.profile[key] &&
      t[key] === initial.template[key] &&
      (!t[key] ||
        task.profile.some((row) => row.field === key && row.value === t[key]))
    )
      t[key] = result.profile[key];
  }
  for (const key of ["summary", "education"] as const) {
    if (result[key] && t[key] === initial.template[key]) t[key] = result[key];
  }
  for (const key of ["links", "custom", "skills", "sections"] as const) {
    for (const row of result[key]) {
      const prior = t[key].find((r) => r.value === row.value);
      const original = initial.template[key].find((r) => r.value === row.value);
      if (
        !prior &&
        !original &&
        !initial.template[key].some(
          (r) =>
            r.value.includes(row.value) &&
            !t[key].some((s) => s.value === r.value),
        )
      )
        t[key].push(row);
      else if (prior && original && !prior.label && !original.label)
        prior.label = row.label;
    }
  }
  const selection = task.experience.join("\n\n");
  const stories = result.experience.map(asStory).filter((item) => {
    const block = matchingBlock(selection, item, item);
    for (const company of initial.companies) {
      const role = company.roles.find((r) => r.sourceBlock === block);
      if (!role) continue;
      const current = d.companies.find((c) => c.id === company.id);
      const job = current?.roles.find((r) => r.id === role.id);
      if (!job || current?.employer !== company.employer) return false;
      const { stories: before, ...originalRole } = role;
      const { stories: after, ...currentRole } = job;
      if (JSON.stringify(originalRole) !== JSON.stringify(currentRole))
        return false;
      const prior = before.find((s) => s.contribution === item.contribution);
      return (
        !!prior &&
        JSON.stringify(prior) ===
          JSON.stringify(after.find((s) => s.id === prior.id))
      );
    }
    return true;
  });
  // An explicit numeric company name can be absent from the conservative
  // local match. Bind only a single untouched, ungrouped role to that name.
  for (const item of stories) {
    if (!item.employer) continue;
    const block = matchingBlock(selection, item, item);
    const matches = d.companies.filter(
      (c) =>
        !c.employer && c.roles.length === 1 && c.roles[0].sourceBlock === block,
    );
    if (matches.length === 1 && matches[0].roles[0].title === item.title) {
      matches[0].employer = item.employer;
      matches[0].roles[0].sourceEmployer = item.employer;
    }
  }
  appendSection(d, { stories }, selection, source);
}

export function useUploadScan(
  record: Resume,
  approval: Approval | undefined,
  change: Change,
  requestRef: RefObject<AbortController | null>,
) {
  const [initial] = useState(record);
  const [job, setJob] = useState(approval);
  const [view, setView] = useState<Preview>();
  const [status, setStatus] = useState("");
  const [retry, setRetry] = useState(false);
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
    async function send() {
      const receipt: Receipt = {
        provider,
        engine,
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        outcome: "Failed",
        usage: {},
      };
      try {
        if (
          !current() ||
          location.hostname !== "127.0.0.1" ||
          location.protocol !== "http:"
        )
          throw Error();
        setStatus(providers[provider].name + " · " + engine);
        setView({ task, fields: [], started: false });
        const response = await fetch("/local-resume", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/x-ndjson",
          },
          body: JSON.stringify(input),
          signal,
          credentials: "omit",
          redirect: "error",
        });
        if (!response.ok) throw Error();
        const fields = new Map<string, FieldEvent>();
        const data = await readResult(response, (event) => {
          signal.throwIfAborted();
          if (!current()) throw Error();
          if (event.type === "started") fields.clear();
          else if (
            event.type === "field" &&
            authorized(task, event, fields.values())
          )
            fields.set([event.part, event.index, event.field].join("/"), event);
          else throw Error();
          setView({ task, fields: [...fields.values()], started: true });
        });
        signal.throwIfAborted();
        receipt.usage = data.usage;
        const result = validateScan(task, data.feedback);
        if (!result || !current()) throw Error();
        commit((d) => {
          applyScan(d, initial.draft, task, result, initial.source.text);
          d.receipts.push({
            ...receipt,
            outcome: "Completed",
            task: "Resume scan",
          });
        });
        setStatus(
          "Scan complete · " +
            (!fields.size
              ? "The provider returned only a final result. "
              : "") +
            "Review the results below. Local edits and unmatched suggestions are preserved.",
        );
      } catch {
        if (!mounted) return;
        if (signal.aborted) receipt.outcome = "Canceled";
        commit((d) => d.receipts.push({ ...receipt, task: "Resume scan" }));
        setStatus(
          (signal.aborted
            ? "Scan canceled. Sent text cannot be recalled."
            : "Scan failed. Check the connection, model and exact source text.") +
            " Local results and edits remain. Review sharing to retry.",
        );
        setRetry(true);
      } finally {
        if (mounted) {
          setView(undefined);
          setJob(undefined);
          requestRef.current = null;
        }
      }
    }
    // The mount can be retired by Strict Mode or a deletion before dispatch.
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
    originalTemplate: initial.draft.template,
    status,
    retry,
    running: !!job,
    start: (approval: Approval) => {
      setRetry(false);
      setJob(approval);
    },
  };
}
