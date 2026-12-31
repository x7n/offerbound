import { evaluationScope, historicalRole } from "../answer";
import { z } from "zod";
import { assessment, receipt } from "../agents";
import { fullReview, anchors, designBrief, designRequestLimit, designRequestSize, designTarget, matchesDesignIdentity, expectations, rubric, design, designAnswer, evidence, names, report, sections, validateDesign, written } from "../design";
import { evaluation, findingLabel, session } from "../interviews";
import { criterion, evidenceLimit, rewrite, validateCoach } from "../coaching";
import { anchors as behavioralChecks, noRoleTarget, documentedSignals, rubricVersion, signalExpectation } from "../runbook";
import type { Company } from "../plan";

// Persisted scenes are JSON strings. Never pass through arbitrary Excalidraw
// appState, embedded files, external links or custom element metadata.
const number = z.number();
const point = z.tuple([number, number]);
const id = z.string().min(1).max(256);
const binding = z.object({ elementId: id, focus: number, gap: number.nonnegative() });
const fixedBinding = binding.extend({ fixedPoint: point });
const arrowhead = z.enum([
  "arrow", "bar", "dot", "circle", "circle_outline", "triangle", "triangle_outline",
  "diamond", "diamond_outline", "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many",
]).nullable();
const color = z.string().regex(/^(?:#[\da-f]{3,8}|transparent|[a-z]+|rgba?\([\d.,% ]+\))$/i);
const base = z.object({
  id, type: z.string(),
  x: number, y: number, width: number, height: number, angle: number,
  strokeColor: color, backgroundColor: color, fillStyle: z.enum(["hachure", "cross-hatch", "solid", "zigzag"]),
  strokeWidth: number, strokeStyle: z.enum(["solid", "dashed", "dotted"]), roughness: number,
  opacity: number.min(0).max(100), groupIds: z.array(id), frameId: id.nullish(),
  index: z.string().nullish(), roundness: z.object({ type: number, value: number.optional() }).nullish(),
  seed: number, version: z.int().positive(), versionNonce: number, isDeleted: z.literal(false),
  boundElements: z.array(z.object({ id, type: z.enum(["arrow", "text"]) })).nullish(),
  updated: number, locked: z.boolean(),
});
const points = z.array(point).min(2);
const linear = base.extend({
  points, lastCommittedPoint: point.nullable(),
  startBinding: binding.nullable(), endBinding: binding.nullable(),
  startArrowhead: arrowhead, endArrowhead: arrowhead,
});
const arrow = z.discriminatedUnion("elbowed", [
  linear.extend({ type: z.literal("arrow"), elbowed: z.literal(false) }),
  linear.extend({
    type: z.literal("arrow"), elbowed: z.literal(true),
    startBinding: fixedBinding.nullable(), endBinding: fixedBinding.nullable(),
    fixedSegments: z.array(z.object({ index: z.int().positive(), start: point, end: point })).nullable(),
    startIsSpecial: z.boolean().nullable(), endIsSpecial: z.boolean().nullable(),
  }).refine(({ points, fixedSegments }) => !fixedSegments || fixedSegments.every(({ index }, i) =>
    index < points.length && (!i || fixedSegments[i - 1].index < index))),
]);
const element = z.discriminatedUnion("type", [
  base.extend({ type: z.enum(["rectangle", "diamond", "ellipse"]) }),
  base.extend({ type: z.literal("frame"), name: z.string().nullable() }),
  base.extend({
    type: z.literal("text"), text: z.string().min(1), originalText: z.string().min(1), fontSize: number.positive(),
    fontFamily: z.literal([1, 2, 3, 5, 6, 7, 8, 9]), textAlign: z.enum(["left", "center", "right"]),
    verticalAlign: z.enum(["top", "middle", "bottom"]), containerId: id.nullable(),
    autoResize: z.boolean(), lineHeight: number.positive(),
  }),
  base.extend({
    type: z.literal("freedraw"), points, pressures: z.array(number.min(0).max(1)),
    simulatePressure: z.boolean(), lastCommittedPoint: point.nullable(),
  }).refine(e => e.pressures.length === (e.simulatePressure ? 0 : e.points.length)),
  linear.extend({ type: z.literal("line"), startBinding: z.null(), endBinding: z.null() }),
  arrow,
]).refine(e => "points" in e || e.width !== 0 || e.height !== 0);
const drawing = z.object({ elements: z.array(element).max(10000) }).refine(({ elements }) => {
  const ids = new Map(elements.map(e => [e.id, e]));
  const seen = new Set<string>();
  if (ids.size !== elements.length) return false;
  for (const e of elements) {
    const container = e.type === "text" ? e.containerId : null;
    const bindings = e.type === "arrow" ? [e.startBinding, e.endBinding] : [];
    if (container && !["rectangle", "ellipse", "diamond", "arrow"].includes(ids.get(container)?.type ?? "")) return false;
    for (const target of bindings) {
      if (target && !["rectangle", "ellipse", "diamond", "text", "frame"].includes(ids.get(target.elementId)?.type ?? ""))
        return false;
    }
    for (const ref of e.boundElements ?? []) {
      const child = ids.get(ref.id);
      if (ref.type === "text") {
        if (child?.type !== "text" || child.containerId !== e.id) return false;
      } else if (child?.type !== "arrow" ||
          (child.startBinding?.elementId !== e.id && child.endBinding?.elementId !== e.id)) return false;
    }
    for (const target of [container, ...bindings.map(binding => binding?.elementId)]) {
      if (target && !ids.get(target)?.boundElements?.some(ref => ref.id === e.id)) return false;
    }
    let parent = e.frameId;
    const path = new Set<string>();
    while (parent && !seen.has(parent)) {
      if (path.has(parent) || ids.get(parent)?.type !== "frame") return false;
      path.add(parent);
      parent = ids.get(parent)?.frameId;
    }
    for (const id of path) seen.add(id);
  }
  return true;
});
const scene = z.string().transform((raw, ctx) => {
  if (!raw) return "";
  try {
    return JSON.stringify(drawing.parse(JSON.parse(raw)));
  } catch {
    ctx.addIssue({ code: "custom", message: "Unsupported diagram" });
    return z.NEVER;
  }
});
const storedAnswer = designAnswer.extend({
  fields: z.record(z.string().refine(
    key => Object.values(sections).flat().some(field => field === key)), z.string()),
  scene, diagramRevision: z.int().nonnegative(),
});
const historyReceipt = receipt.omit({ profileId: true, profileName: true });
const card = report.shape.cards.element.extend({ receipt: historyReceipt });
const integer = z.int().nonnegative();
const savedReport = report.extend({
  revision: integer, rubric: z.literal(rubric), runbook: z.int().positive(), answer: storedAnswer, cards: z.array(card).min(1),
});
export const history = {
  receipts: z.array(session.shape.receipts.unwrap().element.omit({ profileId: true, profileName: true })).optional(),
  copiedRewrite: session.shape.copiedRewrite,
  needsLevel: session.shape.needsLevel,
  submittedTarget: session.shape.submittedTarget,
  evaluated: session.shape.evaluated,
  rewritten: session.shape.rewritten,
  rewriteFields: session.shape.rewriteFields,
  evaluations: z.array(evaluation.extend({
    revision: integer, rubric: z.literal(rubricVersion), runbook: z.int().positive(),
    findings: z.array(evaluation.shape.findings.element.extend({ receipt: historyReceipt })).min(1),
  })).optional(),
  changes: z.array(session.shape.changes.element.extend({ receipt: historyReceipt })).optional(),
  design: design.extend({ answer: storedAnswer, reports: z.array(savedReport) }).optional(),
};
export const assessments = z.array(assessment.omit({ profileId: true, profileName: true, evidence: true })
  .extend({ answer: assessment.shape.evidence.shape.answer })).optional();

type Session = z.infer<typeof session>;
type Runbook = Pick<Company, "signals" | "runbookVersion">;

function outcomes(cards: { receipt: { outcome: string; provider: string; engine: string }; feedback?: unknown }[], endsInSuccess: boolean) {
  return cards.every(({ receipt, feedback }, i) =>
    receipt.provider === cards[0].receipt.provider && receipt.engine === cards[0].receipt.engine &&
    (receipt.outcome === "Completed") === !!feedback && !!feedback === (endsInSuccess || i < cards.length - 1));
}

export function consistentTarget(s: Session, independent: boolean) {
  const target = s.submittedTarget;
  if (!target) return true;
  if (!s.finished || !s.practiceLevel || !!target.company === independent || !!target.role !== !!s.role) return false;
  const role = s.role ? historicalRole(s.role, target.label) : undefined;
  if (s.role ? role?.title !== target.role : target.label !== noRoleTarget) return false;
  if (s.question.type === "System design") {
    if (!s.round && s.label !== "Standalone") return false;
    return s.design?.target === designTarget(target.company ?? "Independent practice", target.role ?? "", role?.level ?? "", s.label) &&
      s.design.reports.every(r => !r.competencies || matchesDesignIdentity(r, target));
  }
  return s.evaluations.every(e => !e.practiceLevel || (e.target === target.label && e.practiceLevel === s.practiceLevel));
}

type SignalEvidence = { expectation: string; signal?: NonNullable<Company["signals"]>[number] };

export function runbookHistory(company: Runbook) {
  const current = company.runbookVersion ?? 1;
  type Revision = { rows: SignalEvidence[]; complete: boolean; minimum: number; behavioral?: boolean; companyBytes?: number };
  const revisions = new Map<number, Revision>();
  const signals = documentedSignals(company);
  revisions.set(current, { rows: signals, complete: true, minimum: signals.length });
  function check(revision: number, rows: SignalEvidence[], complete: boolean,
    { moreSignals, companyBytes }: { moreSignals?: boolean; companyBytes?: number } = {}) {
    if (revision > current) return false;
    const known: Revision = revisions.get(revision) ?? { rows: [], complete: false, minimum: 0 };
    if (moreSignals !== undefined) known.behavioral = true;
    if (companyBytes) known.companyBytes = Math.max(known.companyBytes ?? 0, companyBytes);
    known.minimum = Math.max(known.minimum, rows.length + (moreSignals ? 1 : 0));
    if ((known.complete && known.minimum > known.rows.length) ||
        (complete && rows.length < known.minimum)) return false;
    for (const [i, row] of rows.entries()) {
      const prior = known.rows[i];
      if (prior && (prior.expectation !== row.expectation ||
          (prior.signal && row.signal && JSON.stringify(prior.signal) !== JSON.stringify(row.signal)))) return false;
      if (!prior || row.signal) known.rows[i] = row;
    }
    known.complete ||= complete;
    revisions.set(revision, known);
    return true;
  }
  function requestsFit() {
    for (const { rows, behavioral, companyBytes } of revisions.values()) {
      for (const { expectation } of rows) {
        if (behavioral && !criterion.shape.expectation.safeParse(signalExpectation(expectation)).success) return false;
        if (companyBytes) {
          const content = JSON.stringify(expectation).slice(1, -1);
          if (companyBytes + new TextEncoder().encode(content).length > designRequestLimit) return false;
        }
      }
    }
    return true;
  }
  return { check, requestsFit };
}

type CheckSignals = ReturnType<typeof runbookHistory>["check"];

function ordered(history: { revision: number; runbook: number }[]) {
  return history.every((entry, i) => !i || (entry.revision >= history[i - 1].revision &&
    entry.runbook >= history[i - 1].runbook));
}

export function consistentBehavior(s: Session, checkSignals: CheckSignals, question: string) {
  if (!ordered(s.evaluations)) return false;
  const revisions = new Map<number, string>();
  for (const { revision, answer, story, origin } of [s, ...s.evaluations]) {
    const value = JSON.stringify([answer, story, origin]);
    if (revision > s.revision || (revisions.has(revision) && revisions.get(revision) !== value)) return false;
    revisions.set(revision, value);
  }
  const rewriteSources = new Map<string, number>();
  const activeByScope = new Map<string, Session["evaluations"][number]>();
  const latestRunbook = new Map<number, number>();
  for (const [index, e] of s.evaluations.entries()) {
    const scope = evaluationScope(e);
    latestRunbook.set(e.revision, e.runbook);
    if (e.complete || !activeByScope.get(scope)?.complete) {
      rewriteSources.set(e.id, index);
      activeByScope.set(scope, e);
    }
    const role = s.role ? historicalRole(s.role, e.target) : undefined;
    if (s.role ? !role : e.target !== noRoleTarget) return false;
    const core = behavioralChecks(s.question, role, e.practiceLevel);
    const betweenRequests = !e.complete && !!e.findings.at(-1)?.feedback;
    if (!outcomes(e.findings, e.complete || betweenRequests) || (e.complete && e.findings.length < core.length)) return false;
    const signals: SignalEvidence[] = [];
    const seen = new Set<string>();
    for (const [i, f] of e.findings.entries()) {
      if (i < core.length) {
        if (f.signal || f.name !== core[i].name || f.expectation !== core[i].expectation) return false;
      } else {
        if (!f.signal || f.name !== f.signal.name || seen.has(f.signal.id)) return false;
        const [row] = documentedSignals({ signals: [f.signal] });
        if (!row || signalExpectation(row.expectation) !== f.expectation) return false;
        signals.push(row);
        seen.add(f.signal.id);
      }
      const task = criterion.safeParse({
        kind: "criterion", question, answer: e.answer, expectation: f.expectation,
      }).data;
      if (!task || (f.feedback && !validateCoach(task, f.feedback))) return false;
    }
    if (!checkSignals(e.runbook, signals, e.complete, { moreSignals: betweenRequests && e.findings.length >= core.length })) return false;
  }
  const applied = new Set<number>();
  const previousByScope = new Map<string, number>();
  let previous: Session["evaluations"][number] | undefined;
  for (const change of s.changes) {
    const index = rewriteSources.get(change.evaluation);
    if (index === undefined) return false;
    const e = s.evaluations[index];
    const scope = evaluationScope(e);
    if (previous && (e.revision < previous.revision || e.runbook < previous.runbook)) return false;
    if (index < (previousByScope.get(scope) ?? 0) || applied.has(e.revision)) return false;
    previous = e;
    previousByScope.set(scope, index);
    const f = e.findings.find((item, i) => findingLabel(item, i) === change.criterion);
    if (!f?.feedback || change.context.length > evidenceLimit(e.answer)) return false;
    const task = { kind: "rewrite" as const, question, answer: e.answer, expectation: f.expectation,
      followUp: f.feedback.followUp, context: change.context };
    if (change.receipt.outcome === "Completed") {
      if (!change.proposal || ![[0, 1], [1, 0]].some(order => rewrite(task, { order }) === change.proposal)) return false;
    } else if (change.proposal !== undefined || change.applied) return false;
    if (change.applied) {
      if (e.revision >= s.revision || latestRunbook.get(e.revision) !== e.runbook ||
          activeByScope.get(scope) !== e) return false;
      applied.add(e.revision);
      const next = revisions.get(e.revision + 1);
      if (next && next !== JSON.stringify([change.proposal, e.story, e.origin])) return false;
    }
  }
  return s.rewritten ? applied.size > 0 || !!s.copiedRewrite || (!!s.finished && !!s.receipts?.some(r => r.rewrite && r.applied && r.outcome === "Completed")) : !applied.has(s.revision - 1);
}

const signalText = /^Company signal: [^\n]+\nSource: [^\n]+\nCandidate notes: .*\nExample in action: [^\n]+$/s;

export function consistentDesign(s: Session, checkSignals: CheckSignals, independent = false) {
  if (!s.design) return true;
  if (s.question.type !== "System design" || written(s.design.answer) !== s.answer) return false;
  // Historical names may have changed and can themselves contain separators.
  const suffix = (s.role ? "" : " · No role") + " · " + s.label;
  if (!s.design.target.endsWith(suffix)) return false;
  const namesAtSave = s.design.target.slice(0, -suffix.length).trim();
  if (!namesAtSave || (s.role && !namesAtSave.includes(" · "))) return false;
  if (!ordered(s.design.reports)) return false;
  let previous: { revision: number; answer: typeof s.design.answer } | undefined;
  for (const snapshot of [...s.design.reports, { revision: s.revision, answer: s.design.answer }]) {
    const { revision, answer } = snapshot;
    const prior = previous?.answer;
    const diagrams = answer.diagramRevision - (prior?.diagramRevision ?? 0);
    const edits = revision - (previous?.revision ?? 0);
    if (diagrams < 0 || diagrams > edits || (!diagrams && answer.scene !== (prior?.scene ?? ""))) return false;
    const fields = new Set([...Object.keys(prior?.fields ?? {}), ...Object.keys(answer.fields)]);
    if (!prior) fields.delete("Design notes");
    const changed = [...fields].filter(key => prior?.fields[key] !== answer.fields[key]).length;
    const previousLevel = prior?.level ?? (s.role || s.practiceLevel ? answer.level : "General");
    const levelChanged = previousLevel !== answer.level ? 1 : 0;
    if (diagrams + changed + levelChanged > edits) return false;
    previous = snapshot;
  }
  for (const r of s.design.reports) {
    const inputs = names.map(section => ({ section, values: evidence(r.answer, section) }));
    if (r.competencies && r.check) return false;
    const review = r.competencies ? fullReview(r.answer) : undefined;
    const scored = review?.map(row => ({ section: row.section, values: row.evidence })) ?? inputs.filter(row => row.values.length && (!r.check || row.section === r.check));
    if (!scored.length || !outcomes(r.cards, r.complete) ||
        (r.complete && r.cards.length < scored.length)) return false;
    const signals = r.cards.slice(scored.length).map(({ task }) => ({ expectation: task.expectation }));
    if (r.check && signals.length) return false;
    const brief = JSON.stringify(designBrief(s.question.focus, r.answer.level));
    const { task: first, receipt } = r.cards[0];
    const companyRequest = !r.check && !r.complete ? { companyBytes: designRequestSize(receipt, {
      ...first, section: "Company signals", mode: "Company", context: undefined,
      expectation: "", evidence: review?.[0]?.evidence ?? scored.flatMap(row => row.values),
    }) } : undefined;
    if (!checkSignals(r.runbook, signals, !r.check && r.complete, companyRequest)) return false;
    if (independent ? first.company !== "" : !first.company.trim()) return false;
    if (s.role ? !first.role.trim() : first.role !== "") return false;
    const prefix = designTarget(first.company || "Independent practice", first.role, "", "") + " · ";
    if (!r.target.startsWith(prefix)) return false;
    const suffix = r.target.slice(prefix.length);
    // A deferred assessment must keep the original legacy submission label.
    const label = s.finished && !s.submittedTarget && r.competencies && r.target === s.design.target
      ? s.label : "Standalone";
    if (s.round ? !suffix.trim() : suffix !== label &&
        (!s.role || !suffix.endsWith(" · " + label) ||
          !/^Role level: .{1,80}$/su.test(suffix.slice(0, -(" · " + label).length)))) return false;
    for (const { section, values } of scored.slice(r.cards.length)) {
      if (designRequestSize(receipt, {
        ...first, section, expectation: review?.find(row => row.section === section)?.expectation ?? expectations[section], evidence: values,
        context: review ? [] : scored.filter(row => row.section !== section).flatMap(row => row.values),
      }) > designRequestLimit) return false;
    }
    for (const [i, { task, feedback, receipt }] of r.cards.entries()) {
      if (designRequestSize(receipt, task) > designRequestLimit) return false;
      if (task.company !== first.company || task.role !== first.role || JSON.stringify(task.brief) !== brief) return false;
      const section = i < scored.length ? scored[i].section : "Company signals";
      const mode = r.check ? "Check" : section === "Company signals" ? "Company" : "Score";
      if (task.section !== section || task.mode !== mode || task.anchor !== anchors[r.answer.level] ||
          (section === "Company signals" ? !signalText.test(task.expectation) :
            task.expectation !== (review?.[i]?.expectation ?? expectations[section]))) return false;
      const values = review?.[0]?.evidence ?? inputs.filter(row => task.section === "Company signals" || row.section === task.section)
        .flatMap(row => row.values);
      const context = review ? [] : inputs.filter(row => row.section !== task.section).flatMap(row => row.values);
      if (task.version !== (s.question.version ?? 1) || task.question !== s.question.text ||
          task.constraints !== s.question.detail || task.rubric !== r.rubric || task.runbook !== r.runbook ||
          task.level !== r.answer.level || JSON.stringify(task.evidence) !== JSON.stringify(values) ||
          JSON.stringify(task.context) !== JSON.stringify(mode === "Score" ? context : undefined) ||
          (feedback && !validateDesign(task, feedback))) return false;
    }
  }
  return true;
}

export function consistentStatus(s: Session, company: Runbook) {
  if (!s.finished) return s.evaluated === undefined;
  if (s.evaluated === undefined)
    return !s.design && !s.evaluations.length && !s.changes.length && s.rewritten === undefined;
  const history = s.design?.reports ?? s.evaluations;
  const runbook = s.evaluated ? history.at(-1)?.runbook : (company.runbookVersion ?? 1);
  const reports = s.design?.reports.filter(r => !r.check && r.target === s.design?.target &&
    (!s.submittedTarget || r.competencies)) ??
    s.evaluations.filter(e => !s.submittedTarget || (e.practiceLevel && e.practiceLevel === s.practiceLevel &&
      e.target === s.submittedTarget.label));
  return s.evaluated === reports.some(r => r.complete && r.revision === s.revision && r.runbook === runbook);
}
