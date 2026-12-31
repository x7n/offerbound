import { level, type Answer } from "./design";
import type { Company, Plan } from "./plan";
import type { Evaluation, Prompt, Session } from "./interviews";

export type Level = Answer["level"];
export function practiceTarget(plan: Plan, company: Company | undefined, s: Session) {
  const roles = company?.roles ?? [
    ...(plan.standaloneRoles ?? []),
    ...plan.companies.filter(c => !c.archived).flatMap(c => c.roles),
  ];
  const eligible = roles.filter(r => s.role ? r.id === s.role :
    !s.question.roles.length || s.question.roles.includes(r.id));
  const options = level.options.slice().reverse();
  const selected = options.find(l => eligible.some(r => r.level.trim().toLowerCase() === l.toLowerCase()));
  const value = s.needsLevel ? undefined : s.practiceLevel ?? s.design?.answer.level ?? selected;
  const title = eligible.find(r => r.level.trim().toLowerCase() === value?.toLowerCase())?.title;
  return { value, title: s.practiceRole ?? title };
}

export function compose(parts: NonNullable<Session["parts"]>) {
  return parts.filter(p => p.trim()).join("\n\n");
}

export function overall(rows: { name: string; score: number }[], question: Prompt, target?: Level) {
  const weights = target && question.weights?.[target];
  let points = 0;
  let total = 0;
  for (const row of rows) {
    const weight = weights?.[row.name] ?? 1;
    points += row.score * weight;
    total += weight;
  }
  return total ? (points / total).toFixed(1) : "";
}

export function behaviorScores(e: Evaluation) {
  return e.findings.filter(f => !f.signal && f.feedback).map(f => ({
    name: f.name,
    score: f.feedback!.relationship === "demonstrates" ? 3 :
      f.feedback!.relationship === "inconclusive" ? 2 : 1,
  }));
}

export function copyDraft(base: Session, id: string, value: Level, title?: string): Session {
  return {
    ...base, id, practiceLevel: value, practiceRole: title, needsLevel: undefined,
    submittedTarget: undefined, finished: undefined, evaluated: undefined,
    evaluations: [], changes: [], receipts: undefined, revision: base.revision + 1,
    copiedRewrite: base.rewritten || undefined,
    design: base.design && {
      ...base.design, reports: [], answer: { ...base.design.answer, level: value },
    },
  };
}

export function submitted(s: Session): Session {
  const evaluation = s.evaluated && s.evaluations.findLast(e => e.complete && e.revision === s.revision);
  const report = s.evaluated && s.design?.reports.findLast(r => r.complete && !r.check && r.revision === s.revision);
  const changes = s.changes.filter(c => evaluation && c.evaluation === evaluation.id);
  // Keep usage and attribution without carrying old answers into submission history.
  const receipts = [
    ...s.receipts ?? [],
    ...s.evaluations.filter(e => e !== evaluation).flatMap(e => e.findings.map(f => f.receipt)),
    ...s.changes.filter(c => !changes.includes(c)).map(c => c.receipt),
    ...s.design?.reports.filter(r => r !== report).flatMap(r => r.cards.map(c => c.receipt)) ?? [],
  ];
  return {
    ...s, receipts, changes, evaluations: evaluation ? [evaluation] : [],
    design: s.design && { ...s.design, reports: report ? [report] : [] },
  };
}
