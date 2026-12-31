import { Temporal } from "@js-temporal/polyfill";
import { categoryLabels, scoringNames } from "./runbook";
import { design, focus, level } from "./design";
import { receipt } from "./agents";
import { judgment } from "./coaching";
import { z } from "zod";
import type { Company, Plan, Role } from "./plan";

import { formats, roundTypes, specialties, minutes } from "./processDraft";
export { roundTypes };
export const statuses = [
  "Applied",
  "Recruiter screen",
  "Interviewing",
  "Offer",
  "Accepted",
  "Closed",
] as const;
const name = z.string().trim().min(1);
const nonblank = z.string().regex(/\S/);
const legacyRound = z.object({
  id: z.uuid(), name, type: z.enum(roundTypes),
  specialty: z.enum(specialties).optional(),
  minutes: minutes.optional(),
});
export const legacyStage = z
  .object({
    id: z.uuid(),
    name,
    order: z.enum(["Single", "Parallel", "Flexible"]),
    interviews: z.array(legacyRound).min(1),
  })
  .refine((s) => s.order !== "Single" || s.interviews.length === 1);
const round = legacyRound.extend({ prep: z.string().optional() });
export const stage = legacyStage.safeExtend({
  interviews: z.array(round).min(1),
});
export const references = ["Culture & values", "Terminology", "Technology"] as const;
export const signal = z.object({
  reference: z.enum(references).optional(),
  id: z.uuid(),
  name,
  example: z.string().optional(),
  source: z.string(),
  notes: z.string(),
});
const category = z.enum(Object.keys(categoryLabels) as (keyof typeof categoryLabels)[]);
export const questionTypes = [...formats, "Recruiter Screen"] as const;
export const legacyPrompt = z.object({
  id: z.uuid(),
  type: z.enum(formats),
  version: z.number().int().positive().optional(),
  focus: z.array(focus).optional(),
  criteria: z.array(z.string()).optional(),
  categoryIds: z.array(category).optional(),
  companies: z.union([z.literal("all"), z.array(z.uuid()).min(1)]).optional(),
  text: nonblank,
  detail: z.string(),
  roles: z.array(z.uuid()),
});
export const prompt = legacyPrompt.extend({
  type: z.enum(questionTypes),
  source: z.string().optional(),
  tags: z.array(z.object({ id: z.uuid(), label: name })).optional(),
  weights: z.partialRecord(level, z.record(z.string(), z.number().positive().max(100))).optional(),
}).refine(q => {
  if (!q.weights) return true;
  const names = scoringNames(q);
  return names.length > 0 && Object.values(q.weights).every(group =>
    Object.keys(group).every(name => names.includes(name)));
});
const finding = z.object({
  name,
  expectation: name,
  signal: signal.optional(),
  feedback: judgment.optional(),
  receipt,
});
const attribution = {
  story: z.string().optional(),
  origin: z
    .object({ resumeId: name, versionId: name, storyId: name, label: name })
    .optional(),
};
export const evaluation = z.object({
  practiceLevel: level.optional(),
  ...attribution,
  id: z.uuid(),
  revision: z.number(),
  answer: nonblank,
  rubric: z.number(),
  runbook: z.number(),
  target: name,
  complete: z.boolean(),
  findings: z.array(finding),
});
export const session = z.object({
  practiceLevel: level.optional(),
  practiceRole: name.optional(),
  submittedTarget: z.object({
    company: name.optional(), role: name.optional(), label: name,
  }).optional(),
  parts: z.tuple([z.string(), z.string(), z.string()]).optional(),
  receipts: z.array(receipt.extend({ rewrite: name.optional(), applied: z.literal(true).optional() })).optional(),
  copiedRewrite: z.literal(true).optional(),
  needsLevel: z.literal(true).optional(),
  id: z.uuid(),
  question: prompt,
  design: design.optional(),
  role: z.uuid().optional(),
  round: z.uuid().optional(),
  label: name,
  answer: z.string(),
  revision: z.number(),
  finished: z.iso.date().optional(),
  evaluated: z.boolean().optional(),
  rewritten: z.boolean().optional(),
  rewriteFields: z.array(z.int().min(0).max(2)).min(1).max(3).optional(),
  ...attribution,
  evaluations: z.array(evaluation),
  changes: z.array(
    z.object({
      evaluation: z.uuid(),
      criterion: name,
      context: name,
      receipt,
      proposal: z.string().optional(),
      applied: z.boolean(),
    }),
  ),
});
export type Session = z.infer<typeof session>;
export type Evaluation = z.infer<typeof evaluation>;
export function evaluationStatus(evaluated?: boolean) {
  return evaluated ? "Evaluated" : "Unassessed";
}
export function practiceAssistance(s: Pick<Session, "evaluated" | "rewritten">) {
  return evaluationStatus(s.evaluated) + (s.rewritten ? " · Agent rewrite applied" : "");
}
export function findingLabel(card: Evaluation["findings"][number], index: number) {
  return `${card.signal ? "Company signal" : "Core"} · ${index + 1} · ${card.name}`;
}
export const opening = z.object({
  id: z.uuid(),
  title: name,
  role: z.uuid(),
  source: name,
  description: name.optional(),
  location: name.optional(),
  date: z.iso.date(),
});
export const interviewZones = ["UTC", ...Intl.supportedValuesOf("timeZone")];
const timing = z.object({
  date: z.iso.date(),
  time: z.iso.time({ precision: -1 }).optional(),
  // ICU releases enumerate different primary names for the same zone.
  timeZone: z.string().refine(timeZone => {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return true;
    } catch {
      return false;
    }
  }).optional(),
});

type Timing = z.infer<typeof timing>;

// Leave previously saved appointments editable if zone rules change.
function zoned(item: Timing) {
  if (!item.timeZone) return;
  try {
    const instant = item.time
      ? Temporal.PlainDateTime.from(item.date + "T" + item.time)
          .toZonedDateTime(item.timeZone, { disambiguation: "reject" })
      : Temporal.PlainDate.from(item.date).add({ days: 1 })
          .toZonedDateTime(item.timeZone).subtract({ milliseconds: 1 });
    if (instant.toPlainDate().toString() === item.date) return instant;
  } catch {
    // A skipped or repeated local time needs clarification before prioritizing it.
  }
}

export function validTiming(item: Timing) {
  return !item.timeZone || !!zoned(item);
}

const scheduled = z
  .object({
    id: z.uuid(),
    expected: z.uuid().optional(),
    cancelled: z.boolean().optional(),
    completed: z.boolean().optional(),
    debrief: z.string().optional(),
    ...timing.shape,
    previous: z.array(timing).optional(),
    onsite: name.optional(),
    recruiterNotes: z.string().optional(),
    name: name.optional(),
  })
  .refine((s) => !(s.completed && s.cancelled))
  .refine((s) => !!s.expected || !!s.name);
export const application = z.object({
  id: z.uuid(),
  title: name,
  role: z.uuid(),
  opening: z.uuid().optional(),
  status: z.enum(statuses),
  applied: z.iso.date().optional(),
  submitted: z.object({
    resumeId: name,
    versionId: name,
    number: z.int().positive(),
    label: name,
  }).optional(),
  followUp: z.object({ date: z.iso.date(), done: z.boolean() }).optional(),
  next: z.string(),
  notes: z.string(),
  schedule: z.array(scheduled),
});
export const practice = z.object({
  id: z.uuid(),
  role: z.uuid(),
  round: z.uuid(),
  name,
  question: z.uuid().optional(),
  paused: z.boolean().optional(),
  prompt: nonblank,
  kind: z.enum(["New practice", "Previous practice", "External practice"]),
  source: name,
  date: z.iso.date(),
  assistance: z.string(),
  notes: z.string(),
});
export const reuse = z.object({ round: z.uuid(), attempt: z.uuid() });
export type Stage = z.infer<typeof stage>;
export type Round = z.infer<typeof round>;
export type Prompt = z.infer<typeof prompt>;
export type Application = z.infer<typeof application>;
export type Scheduled = z.infer<typeof scheduled>;
export type Practice = z.infer<typeof practice>;

export function canPractice(question: Prompt) {
  return question.type !== "Coding" && question.type !== "Recruiter Screen";
}

export function startPractice(
  scope: Pick<Session, "question" | "role" | "round" | "label">,
): Session | undefined {
  if (!canPractice(scope.question)) return;
  return {
    ...scope,
    question: scope.question.type === "Behavioral" ? scope.question : { ...scope.question, criteria: undefined },
    id: crypto.randomUUID(),
    answer: "",
    revision: 0,
    evaluations: [],
    changes: [],
  };
}

export function matchesDraft(
  draft: Session,
  scope: Pick<Session, "question" | "role" | "round">,
) {
  return (
    !draft.finished &&
    draft.question.id === scope.question.id &&
    draft.question.type === scope.question.type &&
    draft.role === scope.role &&
    draft.round === scope.round
  );
}

export const applicationFilters = [
  "All statuses",
  "Not scheduled",
  "Scheduled",
  "Rescheduled",
  "Completed",
  "Cancelled",
  "Closed",
];

export function filterHash(filter: string) {
  return filter === applicationFilters[0] ? "" : "#" + encodeURIComponent(filter);
}

export function applicationFilter(path: string) {
  const hash = path.split("#")[1];
  return applicationFilters.find((value) => encodeURIComponent(value) === hash) ?? applicationFilters[0];
}

export function interviewStatus(item: Scheduled) {
  if (item.cancelled) return "Cancelled";
  if (item.completed) return "Completed";
  return item.previous?.length ? "Rescheduled" : "Scheduled";
}

export function compareSlots(a?: Scheduled, b?: Scheduled) {
  if (!a || !b) return Number(!!b) - Number(!!a);
  return (slotInstant(a) ?? Number.MAX_SAFE_INTEGER) - (slotInstant(b) ?? Number.MAX_SAFE_INTEGER);
}

// Floating times stay in the browser zone. Untimed interviews sort last on their day.
function slotInstant(item: Timing) {
  if (item.timeZone) return zoned(item)?.epochMilliseconds;
  return new Date(item.date + "T" + (item.time ?? "23:59:59.999")).getTime();
}

export function localSlotDate(item: Timing) {
  return zoned(item)?.withTimeZone(Temporal.Now.timeZoneId()).toPlainDate().toString() ?? item.date;
}

export function slot(item: Timing) {
  return [item.date, item.time, item.timeZone, !validTiming(item) && "Check time zone"].filter(Boolean).join(" · ");
}

export function activeApplication(app: Application) {
  return app.status !== "Closed" && app.status !== "Accepted";
}

export function activeInterview(app: Application, item: Scheduled, now: number) {
  if (item.completed || item.cancelled || !activeApplication(app)) return false;
  const instant = slotInstant(item);
  return instant !== undefined && instant >= now;
}

function position(role: Role, id: string) {
  for (const [index, stage] of (role.stages ?? []).entries()) {
    const interview = stage.interviews.findIndex((r) => r.id === id);
    if (interview >= 0)
      return `Stage ${index + 1} · ${stage.name} · Interview ${interview + 1}`;
  }
}

export function roundLabel(role: Role, round: Round) {
  const repeated = role.stages?.some((stage) =>
    stage.interviews.some((r) => r.id !== round.id && r.name === round.name),
  );
  return repeated ? round.name + " · " + position(role, round.id) : round.name;
}

export function applicationLabel(company: Company, app: Application) {
  const applications = company.applications ?? [];
  const repeated = applications.some(
    (a) => a.id !== app.id && a.role === app.role && a.title === app.title,
  );
  if (!repeated) return app.title;
  const index = applications.findIndex((a) => a.id === app.id);
  return `${app.title} · Application ${index + 1}`;
}

export function hasRoundHistory(company: Company, id: string) {
  return (
    company.practice?.some((p) => p.round === id) ||
    company.sessions?.some((s) => s.round === id) ||
    company.reuse?.some((l) => l.round === id)
  );
}

export function scheduleLabels(
  company: Company,
  app: Application,
  item: Scheduled,
) {
  const role = company.roles.find((r) => r.id === app.role);
  const rounds = role?.stages?.flatMap((stage) => stage.interviews);
  function link(s: Scheduled) {
    if (!role || !s.expected) return;
    const round = rounds?.find((r) => r.id === s.expected);
    return round && roundLabel(role, round);
  }
  const linked = link(item);
  const name = item.name ?? linked ?? "Interview unavailable";
  const repeated =
    (linked === name && hasRoundHistory(company, item.id)) ||
    rounds?.some((r) => r.id !== item.expected && r.name === name) ||
    company.applications?.some(
      (a) =>
        a.role === app.role &&
        a.schedule.some(
          (s) => s.id !== item.id && (s.name ?? link(s)) === name,
        ),
    );
  const application = applicationLabel(company, app);
  const index = app.schedule.findIndex((s) => s.id === item.id);
  const context = repeated
    ? `${application} · Interview ${index + 1}`
    : application;
  const label = repeated ? name + " · " + context : name;
  return { name, linked, application, context, label };
}

export function provenance(company: Company, practice: Practice) {
  const details = [practice.kind, practice.source, practice.assistance];
  if (company.sessions?.some((s) => s.id === practice.id))
    return details.join(" · ");
  const role = company.roles.find((r) => r.id === practice.role);
  const location = role && position(role, practice.round);
  if (location) return [...details, location].join(" · ");
  for (const app of company.applications ?? []) {
    const interview = app.schedule.find((s) => s.id === practice.round);
    if (interview) {
      const { context } = scheduleLabels(company, app, interview);
      details.push(context, interview.date);
      break;
    }
  }
  return details.join(" · ");
}

function history(plan: Plan) {
  const saved = plan.companies.flatMap((c) =>
    (c.practice ?? [])
      .filter((p) => !p.paused)
      .map((p) => ({ ...p, company: c.id, provenance: provenance(c, p) })),
  );
  const starter = plan.attempts
    .filter((a) => a.response.trim())
    .map((a) => ({
      id: a.id,
      company: a.company,
      role: a.role,
      round: undefined,
      name: "Starter practice",
      date: new Date(a.date).toLocaleDateString("sv-SE"),
      prompt: a.prompt,
      notes: a.response,
      provenance: "Starter practice · Practice · See original attempt",
      question: undefined,
    }));
  return [...saved, ...starter];
}

type PreparationCandidate = {
  schedule?: Scheduled;
  round?: { draftPrompt?: string; attempts: readonly unknown[] };
  order: number;
};

export function comparePreparation(a: PreparationCandidate, b: PreparationCandidate) {
  return (
    compareSlots(a.schedule, b.schedule) ||
    Number(!!b.round?.draftPrompt) - Number(!!a.round?.draftPrompt) ||
    (a.round?.attempts.length ?? 0) - (b.round?.attempts.length ?? 0) ||
    a.order - b.order
  );
}

// Keep the source record for edits. Only its original company owns role IDs.
export function questionBank(plan: Plan, company?: Company) {
  const records = new Map<string, { owner?: Company; original: Prompt; question: Prompt }>();
  function collect(questions?: Prompt[], owner?: Company) {
    for (const original of questions ?? []) {
      const scope = original.companies ?? (owner ? [owner.id] : "all");
      if (company && scope !== "all" && !scope.includes(company.id)) continue;
      if (records.has(original.id)) continue;
      const restricted = company ? owner?.id === company.id
        : scope !== "all" && scope.every(id => id === owner?.id);
      const question = restricted ? original : { ...original, roles: [] };
      records.set(original.id, { owner, original, question });
    }
  }
  collect(plan.questions);
  for (const owner of plan.companies) collect(owner.questions, owner);
  return [...records.values()];
}

function roundPractice(company: Company, roleId: string, roundId: string, records: ReturnType<typeof history>) {
  const links = new Set(
    company.reuse?.filter((l) => l.round === roundId).map((l) => l.attempt),
  );
  const attempts = records.filter(
    (p) =>
      (p.company === company.id && p.role === roleId && p.round === roundId) ||
      links.has(p.id),
  );
  const draft = company.practice?.find((p) => p.round === roundId && p.paused);
  const draftPrompt =
    draft?.prompt ??
    company.sessions?.find(
      (s) => !s.finished && s.round === roundId && s.role === roleId,
    )?.question.text;
  return { attempts, draft, draftPrompt };
}

export function nextAppointment(company: Company, plan: Plan, now: number) {
  const tied: { app: Application; schedule: Scheduled }[] = [];
  for (const app of company.applications ?? []) {
    for (const schedule of app.schedule) {
      if (!activeInterview(app, schedule, now)) continue;
      const order = compareSlots(schedule, tied[0]?.schedule);
      if (order < 0) tied.length = 0;
      if (order <= 0) tied.push({ app, schedule });
    }
  }
  if (tied.length < 2) return tied[0];
  const records = history(plan);
  return tied.map(({ app, schedule }, order) => ({
    app, schedule, order,
    round: roundPractice(company, app.role, schedule.expected ?? schedule.id, records),
  })).sort(comparePreparation)[0];
}

export function preparation(
  company: Company,
  role: Role,
  plan: Plan,
  date: string,
  now: number,
) {
  const records = history(plan);
  const library = questionBank(plan, company).map(entry => entry.question);
  const dates = (company.applications ?? [])
    .filter((a) => a.role === role.id)
    .flatMap((a) =>
      a.schedule.map((s) => ({
        ...s,
        ...scheduleLabels(company, a, s),
        status: a.status,
        past: localSlotDate(s) < date,
        active: activeInterview(a, s, now),
      })),
    );
  const rounds = [
    ...(role.stages ?? []).flatMap((stage) =>
      stage.interviews.map((r) => ({ ...r, label: roundLabel(role, r) })),
    ),
    ...dates
      .filter((s) => !s.expected || hasRoundHistory(company, s.id))
      .map((s) => ({
        id: s.id,
        name: s.name,
        label: s.label,
        type: "Other" as const,
      })),
  ].map((r) => {
    const original = dates.find((s) => s.id === r.id);
    const schedule = dates
      .filter((s) => (s.expected ?? s.id) === r.id && s.active)
      .sort(compareSlots)[0];
    const questions = library.filter(
      (q) =>
        (q.type === r.type || r.type === "Other") &&
        (!q.roles.length || q.roles.includes(role.id)),
    );
    return { ...r, original, schedule, questions, ...roundPractice(company, role.id, r.id, records) };
  });
  const next = rounds
    .filter((r) => r.schedule || !r.original)
    .map((round) => ({
      round,
      schedule: round.schedule,
      order: dates.indexOf(round.schedule),
    }))
    .sort(comparePreparation)[0]?.round;
  return { rounds, next, records };
}

export function recommendation(
  round: ReturnType<typeof preparation>["rounds"][number],
) {
  if (round.schedule)
    return `Upcoming interview · ${round.schedule.date} · ${round.schedule.context}`;
  if (round.draftPrompt) return "Resume your saved draft.";
  return round.attempts.length
    ? "Revisit this round."
    : "No attempts yet for this round.";
}
