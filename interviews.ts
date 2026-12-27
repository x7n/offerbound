import { z } from "zod";
import type { Company, Plan, Role } from "./plan";

export const formats = ["Behavioral", "System design", "Coding"] as const;
export const roundTypes = ["Other", ...formats] as const;
export const statuses = [
  "Applied",
  "Recruiter screen",
  "Interviewing",
  "Offer",
  "Accepted",
  "Closed",
] as const;
const name = z.string().trim().min(1);
const round = z.object({ id: z.uuid(), name, type: z.enum(roundTypes) });
export const stage = z
  .object({
    id: z.uuid(),
    name,
    order: z.enum(["Single", "Parallel", "Flexible"]),
    interviews: z.array(round).min(1),
  })
  .refine((s) => s.order !== "Single" || s.interviews.length === 1);
export const signal = z.object({
  id: z.uuid(),
  name,
  source: z.string(),
  notes: z.string(),
});
export const prompt = z.object({
  id: z.uuid(),
  type: z.enum(formats),
  text: name,
  detail: z.string(),
  roles: z.array(z.uuid()),
});
export const opening = z.object({
  id: z.uuid(),
  title: name,
  role: z.uuid(),
  source: name,
  date: z.iso.date(),
});
const scheduled = z
  .object({
    id: z.uuid(),
    expected: z.uuid().optional(),
    cancelled: z.boolean().optional(),
    name: name.optional(),
    date: z.iso.date(),
  })
  .refine((s) => !!s.expected || !!s.name);
export const application = z.object({
  id: z.uuid(),
  title: name,
  role: z.uuid(),
  opening: z.uuid().optional(),
  status: z.enum(statuses),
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
  prompt: name,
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

export function today() {
  return new Date().toLocaleDateString("sv-SE");
}

export function expected(role: Role) {
  return (role.stages ?? []).flatMap((s) => s.interviews);
}

export function scheduleLabel(item: Scheduled, role?: Role) {
  const linked = role && expected(role).find((r) => r.id === item.expected);
  return item.name ?? linked?.name ?? "Interview unavailable";
}

export function provenance(company: Company, practice: Practice) {
  const details = [practice.kind, practice.source, practice.assistance];
  const role = company.roles.find((r) => r.id === practice.role);
  for (const [index, stage] of (role?.stages ?? []).entries()) {
    const position = stage.interviews.findIndex((r) => r.id === practice.round);
    if (position >= 0) {
      details.push(`Stage ${index + 1} · ${stage.name} · Interview ${position + 1}`);
      return details.join(" · ");
    }
  }
  for (const app of company.applications ?? []) {
    const interview = app.schedule.find((s) => s.id === practice.round);
    if (interview) {
      details.push(app.title, interview.date);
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

export function preparation(company: Company, role: Role, plan: Plan) {
  const records = history(plan);
  const date = today();
  const dates = (company.applications ?? [])
    .filter((a) => a.role === role.id)
    .flatMap((a) =>
      a.schedule.map((s) => ({
        ...s,
        name: scheduleLabel(s, role),
        application: a.title,
        status: a.status,
        past: s.date < date,
        active:
          !s.cancelled &&
          a.status !== "Closed" &&
          a.status !== "Accepted" &&
          s.date >= date,
      })),
    );
  const rounds = [
    ...expected(role),
    ...dates
      .filter(
        (s) =>
          !s.expected ||
          company.practice?.some((p) => p.round === s.id) ||
          company.reuse?.some((l) => l.round === s.id),
      )
      .map((s) => ({ id: s.id, name: s.name, type: "Other" as const })),
  ].map((r) => {
    const links = new Set(
      company.reuse?.filter((l) => l.round === r.id).map((l) => l.attempt),
    );
    const attempts = records.filter(
      (p) =>
        (p.company === company.id && p.role === role.id && p.round === r.id) ||
        links.has(p.id),
    );
    const original = dates.find((s) => s.id === r.id);
    const schedule = dates
      .filter((s) => (s.expected ?? s.id) === r.id && s.active)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    const questions = (company.questions ?? []).filter(
      (q) =>
        (q.type === r.type || r.type === "Other") &&
        (!q.roles.length || q.roles.includes(role.id)),
    );
    const draft = company.practice?.find((p) => p.round === r.id && p.paused);
    return { ...r, attempts, original, schedule, questions, draft };
  });
  const next = rounds
    .filter((r) => r.schedule || !r.original)
    .sort(
      (a, b) =>
        (a.schedule?.date ?? "9999-12-31").localeCompare(
          b.schedule?.date ?? "9999-12-31",
        ) ||
        Number(!!b.draft) - Number(!!a.draft) ||
        a.attempts.length - b.attempts.length,
    )[0];
  return { rounds, next, records };
}
