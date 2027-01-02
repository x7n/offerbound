import { z } from "zod";
import { providers, usage, type Receipt } from "./agents";
import { chatQuestionType } from "./floating/protocol";
import type { Plan } from "./plan";
import { estimate, inputTokens, tokens } from "./prices";

// Unknown names from a newer log still get a row under their stored name.
export const features: Record<string, string> = {
  resume: "Resume evaluation",
  behavioral: "Behavioral answer evaluation",
  design: "System design evaluation",
  floating: "Floating Bot",
};

const timestamp = z.int().min(0).max(8.64e15);
const entry = z.object({
  time: timestamp,
  feature: z.string(),
  provider: z.string(),
  model: z.string(),
  usage,
  cost: z.number().nonnegative().optional(),
  rate: z.string().optional(),
  companyId: z.uuid().optional(),
  questionType: chatQuestionType.optional(),
});
export const usageLog = z.object({ since: timestamp, requests: z.array(entry) });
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

export const groupings = {
  feature: (e: Entry) => Object.hasOwn(features, e.feature) ? features[e.feature] : e.feature || "Uncategorized",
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

function sumKnown(values: (number | undefined)[]) {
  const known = values.filter(value => value !== undefined);
  return values.length && !known.length ? undefined : known.reduce((sum, value) => sum + value, 0);
}

function totalInput(entries: Entry[]) {
  if (!entries.some(e => e.feature === "floating")) return sumKnown(entries.map(e => e.usage.input));
  let total = 0;
  for (const { provider, usage } of entries) {
    const input = inputTokens(provider, usage);
    if (input === undefined) return;
    total += input;
  }
  return total;
}

function summarize(entries: Entry[]) {
  return {
    spend: sumKnown(entries.map(e => e.cost)),
    tokens: sumKnown(entries.map(e => tokens(e.provider, e.usage))),
    input: totalInput(entries),
    output: sumKnown(entries.map(e => e.usage.output)),
    count: entries.length,
    incomplete: entries.filter(e => e.cost === undefined).length,
  };
}

function chatTotals(entries: Entry[]) {
  return {
    count: entries.length,
    input: totalInput(entries),
    output: sumKnown(entries.map(e => e.usage.output)),
    cached: sumKnown(entries.map(({ provider, usage }) => {
      const input = inputTokens(provider, usage);
      // A missing total cannot invalidate a reported cache read.
      if (input !== undefined && usage.cacheRead !== undefined && usage.cacheRead > input) return;
      return usage.cacheRead;
    })),
  };
}

function chatBreakdown(entries: Entry[], field: "companyId" | "questionType") {
  return [...Map.groupBy(entries, entry => entry[field])]
    .map(([key, rows]) => ({ key, ...chatTotals(rows) }))
    .sort((a, b) => b.count - a.count);
}

export function report(entries: Entry[], first: string, last: string, grouping: Grouping) {
  const days = new Map<string, Entry[]>();
  for (let day = first; day <= last; day = shiftDay(day, 1)) days.set(day, []);
  const selected = [];
  for (const e of entries) {
    const day = days.get(localDay(e.time));
    if (!day) continue;
    day.push(e);
    selected.push(e);
  }
  const chats = selected.filter(entry => entry.feature === "floating");
  return {
    ...summarize(selected),
    days: [...days].map(([day, rows]) => ({ day, ...summarize(rows) })),
    groups: [...Map.groupBy(selected, groupings[grouping])]
      .map(([name, rows]) => ({ name, ...summarize(rows) }))
      .sort((a, b) => (b.spend ?? -1) - (a.spend ?? -1) || a.name.localeCompare(b.name)),
    floating: {
      ...chatTotals(chats),
      companies: chatBreakdown(chats, "companyId"),
      questions: chatBreakdown(chats, "questionType"),
    },
  };
}

export type UsageReport = ReturnType<typeof report>;
