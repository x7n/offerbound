import { roleName } from "./readiness";
import { noRoleTarget, scoringNames } from "./runbook";
import { level, type Answer, type Report } from "./design";
import type { Company, Plan } from "./plan";
import { matchesDraft, type Evaluation, type Prompt, type Session } from "./interviews";

export type Level = Answer["level"];
const rolePart = String.raw`("(?:[^"\\]|\\.)*"|[^·]+)`;
const roleTarget = new RegExp(`^Role: ${rolePart}(?: · Level: ${rolePart})?(?: · Location: ${rolePart})?$`);

export function historicalRole(id: string, target: string) {
  const match = roleTarget.exec(target);
  if (!match) return;
  try {
    const [title, level, location] = match.slice(1).map((part = ""): string =>
      part.startsWith('"') ? JSON.parse(part) : part);
    const role = { id, title, level, location };
    if (title.trim() && title.length <= 100 && level.length <= 80 && location.length <= 80 &&
        roleName(role) === target) return role;
  } catch {
    return;
  }
}

export function behaviorSnapshot(s: Session, company?: Company): Session {
  if (!s.finished || s.question.type !== "Behavioral" || s.submittedTarget) return s;
  const runbook = s.evaluations.at(-1)?.runbook;
  const previous = s.evaluations.findLast(e => e.revision === s.revision && e.answer === s.answer &&
    (!s.evaluated || (e.complete && e.runbook === runbook)));
  const role = s.role && previous ? historicalRole(s.role, previous.target) : undefined;
  if ((s.role && !role) || (!previous && !s.practiceLevel)) return s;
  const practiceLevel = s.practiceLevel ?? previous?.practiceLevel ??
    level.options.find(l => l.toLowerCase() === role?.level.trim().toLowerCase()) ?? "General";
  return {
    ...s, practiceLevel,
    submittedTarget: { company: company?.name, role: role?.title, label: role ? roleName(role) : noRoleTarget },
  };
}

export function practiceTarget(
  plan: { companies: Pick<Company, "roles" | "archived">[]; standaloneRoles?: Plan["standaloneRoles"] },
  company: Pick<Company, "roles"> | undefined,
  s: Pick<Session, "role" | "question" | "practiceLevel" | "practiceRole" | "needsLevel" | "design">,
) {
  const roles = company?.roles ?? [
    ...(plan.standaloneRoles ?? []),
    ...plan.companies.filter(c => !c.archived).flatMap(c => c.roles),
  ];
  const eligible = roles.filter(r => s.role ? r.id === s.role :
    !s.question.roles.length || s.question.roles.includes(r.id));
  const options = level.options.slice().reverse();
  const selected = options.find(l => eligible.some(r => r.level.trim().toLowerCase() === l.toLowerCase()));
  const value = s.needsLevel ? undefined : s.practiceLevel ?? s.design?.answer.level ?? selected;
  if (s.role) return { value, title: eligible[0]?.title };
  const title = eligible.find(r => r.level.trim().toLowerCase() === value?.toLowerCase())?.title;
  return { value, title: s.practiceRole ?? title };
}

export function pinnedTarget({ value, title }: ReturnType<typeof practiceTarget>) {
  return { practiceLevel: value, practiceRole: title, needsLevel: value ? undefined : true as const };
}

// Freeze the inferred target (including an unresolved choice) before a
// sibling draft is created. A later role edit must not merge their scopes.
export function pinDrafts(plan: Plan, company: Company | undefined, current: Session) {
  return ((company ?? plan).sessions ?? []).map(d => {
    if (!matchesDraft(d, current) || d.practiceLevel || d.needsLevel) return d;
    return { ...d, ...pinnedTarget(practiceTarget(plan, company, d.id === current.id ? current : d)) };
  });
}

export function compose(parts: readonly string[]) {
  return parts.filter(p => p.trim()).join("\n\n");
}

export function attributedFields(s: Session) {
  if (!s.rewritten) return [];
  return s.rewriteFields ?? (s.parts ?? [s.answer]).flatMap((text, i) => text.trim() ? [i] : []);
}

export function rewrittenParts(s: Session, context: string, prepend: boolean) {
  const parts = s.parts ?? [s.answer, "", ""] as const;
  const next: NonNullable<Session["parts"]> = [...parts];
  const first = next.findIndex(p => p.trim());
  const last = next.findLastIndex(p => p.trim());
  next[first] = next[first].trimStart();
  next[last] = next[last].trimEnd();
  if (prepend) next[first] = compose([context.trim(), next[first]]);
  else next[last] = compose([next[last], context.trim()]);
  return {
    parts: s.parts && next,
    rewriteFields: [...new Set([...attributedFields(s), prepend ? first : last])],
  };
}

export function overall(rows: { name: string; score: number }[], question: Prompt, target?: Level) {
  const weights = target && question.weights?.[target];
  const names = weights && scoringNames(question);
  let points = 0;
  let total = 0;
  for (const row of rows) {
    const weight = names?.includes(row.name) ? weights?.[row.name] ?? 1 : 1;
    points += row.score * weight;
    total += weight;
  }
  return total ? (points / total).toFixed(1) : "";
}

export function evaluationScope(e: Pick<Evaluation, "revision" | "practiceLevel" | "target" | "runbook" | "rubric">) {
  return JSON.stringify([e.revision, e.practiceLevel, e.target, e.runbook, e.rubric]);
}

export function behaviorScores(e: Evaluation) {
  return e.findings.filter(f => !f.signal && f.feedback).map(f => ({
    name: f.name,
    score: f.feedback!.relationship === "demonstrates" ? 3 :
      f.feedback!.relationship === "inconclusive" ? 2 : 1,
  }));
}

export function copyDraft(base: Session, id: string, value?: Level, title?: string): Session {
  return {
    ...base, id, ...pinnedTarget({ value, title }),
    submittedTarget: undefined, finished: undefined, evaluated: undefined,
    evaluations: [], changes: [], receipts: undefined, revision: base.revision + 1,
    copiedRewrite: base.rewritten || undefined,
    design: base.design && {
      ...base.design, reports: [], answer: { ...base.design.answer, level: value ?? base.design.answer.level },
    },
  };
}

export function restartDraft(plan: Plan, company: Company | undefined, source: Session, current = source) {
  const sessions = pinDrafts(plan, company, current);
  const { value, title } = practiceTarget(plan, company, source);
  const existing = sessions.find(d => matchesDraft(d, source) && d.practiceLevel === value);
  if (existing && !window.confirm(
    `Replace the ${existing.practiceLevel ?? "unassigned"} draft for question v${existing.question.version ?? 1} ` +
    `with this submission from question v${source.question.version ?? 1}? Saved submissions will stay unchanged.`,
  )) return;
  const draft = copyDraft(source, existing?.id ?? crypto.randomUUID(), value, title);
  return [draft, ...sessions.filter(d => d.id !== draft.id)];
}

function assessmentHistory(s: Session, exact: Report | Evaluation | undefined, attaching: boolean) {
  const evaluation = exact && "findings" in exact ? exact : undefined;
  const evaluations = s.evaluations.filter(e => e === evaluation ||
    (!e.practiceLevel && (attaching || (e.complete && e.revision === s.revision && e.answer === s.answer))));
  const score = exact && "cards" in exact && exact.competencies && !exact.check ? exact : undefined;
  const reports = s.design?.reports.filter(r => r === score ||
    (!r.competencies && (attaching || (!r.check && r.complete && r.revision === s.revision &&
      JSON.stringify(r.answer) === JSON.stringify(s.design?.answer))))) ?? [];
  // Keep usage and attribution without carrying old answers into submission history.
  const receipts = [
    ...s.receipts ?? [],
    ...s.evaluations.filter(e => !evaluations.includes(e)).flatMap(e => e.findings.map(f => f.receipt)),
    ...s.design?.reports.filter(r => !reports.includes(r)).flatMap(r => r.cards.map(c => c.receipt)) ?? [],
  ];
  return {
    ...s, evaluated: !!(exact?.complete && (evaluation?.practiceLevel || score)), receipts, evaluations,
    design: s.design && { ...s.design, reports },
  };
}

export function attached(selected: Session, result: Session): Session {
  const latest = result.design ? result.design.reports.at(-1) : result.evaluations.at(-1);
  return assessmentHistory({
    ...selected, practiceLevel: selected.practiceLevel ?? result.practiceLevel,
    submittedTarget: selected.submittedTarget ?? result.submittedTarget,
    evaluations: result.evaluations, receipts: result.receipts,
    design: selected.design && result.design
      ? { ...selected.design, reports: result.design.reports }
      : result.design,
  }, latest, true);
}

export function submitted(s: Session, selected?: Report | Evaluation): Session {
  // The editor resolves the active target, rubric and runbook. A revision
  // alone cannot distinguish two evaluations after a company rename.
  const exact = selected?.complete && selected.revision === s.revision ? selected : undefined;
  const history = assessmentHistory(s, exact, false);
  return {
    ...history, changes: [],
    receipts: [
      ...history.receipts,
      ...s.changes.map(c => ({ ...c.receipt, rewrite: c.criterion, applied: c.applied ? true as const : undefined })),
    ],
  };
}
