import { z } from "zod";
import { assessment, receipt } from "../agents";
import { anchors, designBrief, designTarget, expectations, rubric, design, designAnswer, evidence, names, report, sections, validateDesign, written } from "../design";
import { evaluation, findingLabel, session } from "../interviews";
import { evidenceLimit, rewrite, validateCoach } from "../coaching";
import { anchors as behavioralChecks, noRoleTarget, documentedSignals, rubricVersion, signalExpectation } from "../runbook";
import type { Company } from "../plan";
import { roleName } from "../readiness";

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
  evaluated: session.shape.evaluated,
  rewritten: session.shape.rewritten,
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

function outcomes(cards: { receipt: { outcome: string }; feedback?: unknown }[], complete: boolean) {
  return cards.every(({ receipt, feedback }, i) =>
    (receipt.outcome === "Completed") === !!feedback && !!feedback === (complete || i < cards.length - 1));
}

const rolePart = String.raw`("(?:[^"\\]|\\.)*"|[^·]+)`;
const roleTarget = new RegExp(`^Role: ${rolePart}(?: · Level: ${rolePart})?(?: · Location: ${rolePart})?$`);

function historicalRole(id: string, target: string) {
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

export function consistentBehavior(s: Session, company: Runbook, question: string) {
  const revisions = new Map<number, string>();
  const evaluations = new Map(s.evaluations.map(e => [e.id, e]));
  const signals = documentedSignals(company);
  for (const { revision, answer, story, origin } of [s, ...s.evaluations]) {
    const value = JSON.stringify([answer, story, origin]);
    if (revision > s.revision || (revisions.has(revision) && revisions.get(revision) !== value)) return false;
    revisions.set(revision, value);
  }
  for (const e of s.evaluations) {
    const role = s.role ? historicalRole(s.role, e.target) : undefined;
    if (s.role ? !role : e.target !== noRoleTarget) return false;
    const core = behavioralChecks(s.question, role);
    const current = company.runbookVersion ?? 1;
    const count = core.length + signals.length;
    if (e.runbook > current || !outcomes(e.findings, e.complete) ||
        (e.complete && e.findings.length < core.length) ||
        (e.runbook === current && (e.findings.length > count || (e.complete && e.findings.length !== count)))) return false;
    const seen = new Set<string>();
    for (const [i, f] of e.findings.entries()) {
      if (i < core.length) {
        if (f.signal || f.name !== core[i].name || f.expectation !== core[i].expectation) return false;
      } else {
        if (!f.signal || f.name !== f.signal.name || seen.has(f.signal.id) ||
            !documentedSignals({ signals: [f.signal] }).some(row => signalExpectation(row.expectation) === f.expectation) ||
            (e.runbook === current && JSON.stringify(f.signal) !== JSON.stringify(signals[i - core.length].signal))) return false;
        seen.add(f.signal.id);
      }
      if (f.feedback && !validateCoach({
        kind: "criterion", question, answer: e.answer, expectation: f.expectation,
      }, f.feedback)) return false;
    }
  }
  const applied = new Set<number>();
  for (const change of s.changes) {
    const e = evaluations.get(change.evaluation);
    const f = e?.findings.find((item, i) => findingLabel(item, i) === change.criterion);
    if (!e || !f?.feedback || change.context.length > evidenceLimit(e.answer)) return false;
    const task = { kind: "rewrite" as const, question, answer: e.answer, expectation: f.expectation,
      followUp: f.feedback.followUp, context: change.context };
    if (change.receipt.outcome === "Completed") {
      if (!change.proposal || ![[0, 1], [1, 0]].some(order => rewrite(task, { order }) === change.proposal)) return false;
    } else if (change.proposal !== undefined || change.applied) return false;
    if (change.applied) {
      if (e.revision >= s.revision || applied.has(e.revision)) return false;
      applied.add(e.revision);
      const next = revisions.get(e.revision + 1);
      if (next && next !== JSON.stringify([change.proposal, e.story, e.origin])) return false;
    }
  }
  return s.rewritten ? applied.size > 0 : !applied.has(s.revision - 1);
}

export function consistentDesign(s: Session, company: Runbook) {
  if (!s.design) return true;
  if (s.question.type !== "System design" || written(s.design.answer) !== s.answer) return false;
  if (!s.design.target.endsWith((s.role ? "" : " · No role") + " · " + s.label)) return false;
  const revisions = new Map<number, string>([[s.revision, JSON.stringify(s.design.answer)]]);
  const scenes = new Map([[s.design.answer.diagramRevision, s.design.answer.scene]]);
  for (const r of s.design.reports) {
    const { diagramRevision, scene } = r.answer;
    if (scenes.has(diagramRevision) && scenes.get(diagramRevision) !== scene) return false;
    scenes.set(diagramRevision, scene);
    const serialized = JSON.stringify(r.answer);
    if (r.revision > s.revision || r.answer.diagramRevision > s.design.answer.diagramRevision ||
        (revisions.has(r.revision) && revisions.get(r.revision) !== serialized)) return false;
    revisions.set(r.revision, serialized);
    const inputs = names.map(section => ({ section, values: evidence(r.answer, section) }));
    const scored = inputs.filter(row => row.values.length && (!r.check || row.section === r.check));
    const current = company.runbookVersion ?? 1;
    const signals = r.check ? [] : documentedSignals(company);
    const count = scored.length + signals.length;
    if (!scored.length || r.runbook > current || !outcomes(r.cards, r.complete) ||
        (r.complete && r.cards.length < scored.length) ||
        ((r.check || r.runbook === current) && (r.cards.length > count || (r.complete && r.cards.length !== count)))) return false;
    const brief = JSON.stringify(designBrief(s.question.focus, r.answer.level));
    const first = r.cards[0].task;
    if (!first.company.trim() || (s.role ? !first.role.trim() : first.role !== "")) return false;
    const prefix = designTarget(first.company, first.role, "", "") + " · ";
    if (!r.target.startsWith(prefix)) return false;
    const suffix = r.target.slice(prefix.length);
    if (s.round ? !suffix.trim() : suffix !== "Standalone" &&
        (!s.role || !/^Role level: .{1,80} · Standalone$/su.test(suffix))) return false;
    for (const [i, { task, feedback }] of r.cards.entries()) {
      if (task.company !== first.company || task.role !== first.role || JSON.stringify(task.brief) !== brief) return false;
      const section = scored[i]?.section ?? "Company signals";
      const mode = r.check ? "Check" : section === "Company signals" ? "Company" : "Score";
      if (task.section !== section || task.mode !== mode || task.anchor !== anchors[r.answer.level] ||
          (section !== "Company signals" ? task.expectation !== expectations[section] :
            r.runbook === current && task.expectation !== signals[i - scored.length].expectation)) return false;
      const values = inputs.filter(row => task.section === "Company signals" || row.section === task.section)
        .flatMap(row => row.values);
      const context = inputs.filter(row => row.section !== task.section).flatMap(row => row.values);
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
  const reports = s.design?.reports.filter(r => !r.check && r.target === s.design?.target) ?? s.evaluations;
  const completed = reports.filter(r => r.complete && r.revision === s.revision);
  if (s.evaluated === undefined)
    return !s.design && !s.evaluations.length && !s.changes.length && s.rewritten === undefined;
  return s.evaluated ? completed.length > 0 :
    !completed.some(r => r.runbook === (company.runbookVersion ?? 1));
}
