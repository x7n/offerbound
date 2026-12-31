import { z } from "zod";
import { providers, usage, type Receipt } from "./agents";
import type { Plan } from "./plan";
import { estimate, rates, reported, tokens } from "./prices";

// Unknown names from a newer log still get a row under their stored name.
export const features: Record<string, string> = {
  resume: "Resume evaluation",
  behavioral: "Behavioral answer evaluation",
  design: "System design evaluation",
};

const entry = z.object({
  time: z.number(),
  feature: z.string(),
  provider: z.string(),
  model: z.string(),
  usage,
  cost: z.number().nonnegative().optional(),
  rate: z.string().optional(),
});
export const usageLog = z.object({ since: z.number(), requests: z.array(entry) });
export type UsageLog = z.infer<typeof usageLog>;
type Entry = z.infer<typeof entry>;

export type SavedReceipt = Receipt & { task: string };

function resumeEvaluation(task: string) {
  return task.startsWith("Resume evaluation · ") ||
    (task.endsWith(" review") && !task.startsWith("Resume rewrite · "));
}

// Receipts saved with evaluations cover the time before the log existed.
export function savedUsage(plan: Plan, resumes: SavedReceipt[]) {
  const saved = new Map<string, Entry>();
  function add(feature: string, { id, date, provider, engine, usage }: Receipt) {
    const time = Date.parse(date);
    saved.set(id, {
      time, feature, provider, model: engine, usage, ...estimate(provider, engine, usage, time),
    });
  }
  for (const receipt of resumes) if (resumeEvaluation(receipt.task)) add("resume", receipt);
  for (const { sessions = [] } of [plan, ...plan.companies]) {
    for (const s of sessions) {
      const feature = s.question.type === "System design" ? "design" : "behavioral";
      for (const receipt of s.receipts ?? []) if (!receipt.rewrite) add(feature, receipt);
      for (const e of s.evaluations) for (const f of e.findings) add("behavioral", f.receipt);
      for (const r of s.design?.reports ?? []) for (const c of r.cards) add("design", c.receipt);
    }
  }
  return [...saved.values()];
}

// The log owns everything after it started, so no request is counted twice.
export function combine(saved: Entry[], log?: UsageLog) {
  return log ? [...saved.filter(e => e.time < log.since), ...log.requests] : saved;
}

export type Unit = "tokens" | "usd";
export const groupings = {
  feature: (e: Entry) => features[e.feature] ?? e.feature,
  agent: (e: Entry) => Object.entries(providers).find(([id]) => id === e.provider)?.[1].name ?? e.provider,
  model: (e: Entry) => e.model,
};
export type Grouping = keyof typeof groupings;

export function localDay(time: number) {
  return new Date(time).toLocaleDateString("sv-SE");
}

export function shiftDay(day: string, days: number) {
  const date = new Date(day + "T12:00");
  date.setDate(date.getDate() + days);
  return date.toLocaleDateString("sv-SE");
}

export function summarize(entries: Entry[], unit: Unit) {
  let total = 0, included = 0, unpriced = 0, unreported = 0;
  for (const e of entries) {
    const count = tokens(e.provider, e.usage);
    const value = unit === "usd" ? e.cost : count;
    if (value !== undefined) {
      total += value;
      included++;
    }
    if (count === undefined) {
      if (value === undefined) unreported++;
    } else if (e.cost === undefined) unpriced++;
  }
  return {
    // No requests is a real zero. Requests without a value are unknown.
    total: entries.length && !included ? undefined : total,
    count: entries.length, included, unpriced, unreported,
  };
}
export type Summary = ReturnType<typeof summarize>;

export function report(entries: Entry[], first: string, last: string, unit: Unit, grouping: Grouping) {
  const days = new Map<string, Entry[]>();
  for (let day = first; day <= last; day = shiftDay(day, 1)) days.set(day, []);
  const selected = [];
  for (const e of entries) {
    const day = days.get(localDay(e.time));
    if (!day) continue;
    day.push(e);
    selected.push(e);
  }
  return {
    ...summarize(selected, unit),
    days: [...days].map(([day, rows]) => ({ day, ...summarize(rows, unit) })),
    groups: [...Map.groupBy(selected, groupings[grouping])]
      .map(([name, rows]) => ({ name, ...summarize(rows, unit) }))
      .sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || a.name.localeCompare(b.name)),
    sources: [...Map.groupBy(selected.filter(e => e.cost !== undefined), priceSource)]
      .map(([name, rows]) => ({ name, count: rows.length })),
  };
}

function priceSource(e: Entry) {
  if (e.rate === reported) return groupings.agent(e) + "’s own estimate";
  const row = rates.find(r => r.version === e.rate);
  return row ? `${row.publisher} prices checked ${row.checked}` : `price version ${e.rate}`;
}
