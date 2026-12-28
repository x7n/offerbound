import { z } from "zod";
import { assessment, receipt } from "../agents";
import { design, designAnswer, evidence, names, report, sections, validateDesign, written } from "../design";
import { evaluation, session } from "../interviews";

// Persisted scenes are JSON strings. Never pass through arbitrary Excalidraw
// appState, embedded files, external links or custom element metadata.
const number = z.number();
const point = z.tuple([number, number]);
const id = z.string().min(1).max(256);
const binding = z.object({
  elementId: id, focus: number.optional(), gap: number.optional(),
  fixedPoint: point.nullish(), mode: z.enum(["inside", "orbit", "skip"]).optional(),
});
const color = z.string().regex(/^(?:#[\da-f]{3,8}|transparent|[a-z]+|rgba?\([\d.,% ]+\))$/i);
const element = z.object({
  id, type: z.enum(["rectangle", "diamond", "ellipse", "line", "arrow", "freedraw", "text", "frame"]),
  x: number, y: number, width: number, height: number, angle: number,
  strokeColor: color, backgroundColor: color, fillStyle: z.enum(["hachure", "cross-hatch", "solid", "zigzag"]),
  strokeWidth: number, strokeStyle: z.enum(["solid", "dashed", "dotted"]), roughness: number,
  opacity: number.min(0).max(100), groupIds: z.array(id), frameId: id.nullish(),
  index: z.string().nullish(), roundness: z.object({ type: number, value: number.optional() }).nullish(),
  seed: number, version: z.int().positive(), versionNonce: number, isDeleted: z.literal(false),
  boundElements: z.array(z.object({ id, type: z.enum(["arrow", "text"]) })).nullish(),
  updated: number, locked: z.boolean(), name: z.string().nullish(),
  text: z.string().optional(), originalText: z.string().optional(), fontSize: number.optional(),
  fontFamily: number.optional(), textAlign: z.enum(["left", "center", "right"]).optional(),
  verticalAlign: z.enum(["top", "middle", "bottom"]).optional(), containerId: id.nullish(),
  autoResize: z.boolean().optional(), lineHeight: number.optional(),
  points: z.array(point).optional(), pressures: z.array(number).optional(), simulatePressure: z.boolean().optional(),
  lastCommittedPoint: point.nullish(), startBinding: binding.nullish(), endBinding: binding.nullish(),
  startArrowhead: z.string().nullish(), endArrowhead: z.string().nullish(), elbowed: z.boolean().optional(),
  fixedSegments: z.array(z.object({ index: z.int(), start: point, end: point })).nullish(),
  startIsSpecial: z.boolean().nullish(), endIsSpecial: z.boolean().nullish(),
}).refine(e => e.type !== "text" || typeof e.text === "string")
  .refine(e => !["line", "arrow", "freedraw"].includes(e.type) || !!e.points?.length);
const drawing = z.object({ elements: z.array(element).max(10000) }).refine(({ elements }) => {
  const ids = new Map(elements.map(e => [e.id, e]));
  const seen = new Set<string>();
  if (ids.size !== elements.length) return false;
  for (const e of elements) {
    if ([e.containerId, e.startBinding?.elementId, e.endBinding?.elementId, ...e.boundElements?.map(b => b.id) ?? []]
      .some(ref => ref && (!ids.has(ref) || ref === e.id))) return false;
    if (e.containerId && (e.type !== "text" ||
        !["rectangle", "ellipse", "diamond", "arrow"].includes(ids.get(e.containerId)!.type))) return false;
    for (const target of [e.startBinding, e.endBinding]) {
      if (target && (e.type !== "arrow" ||
          !["rectangle", "ellipse", "diamond", "text", "frame"].includes(ids.get(target.elementId)!.type))) return false;
    }
    for (const ref of e.boundElements ?? []) {
      const child = ids.get(ref.id)!;
      if (child.type !== ref.type) return false;
      if (ref.type === "text" ? child.containerId !== e.id :
          child.startBinding?.elementId !== e.id && child.endBinding?.elementId !== e.id) return false;
    }
    for (const target of [e.containerId, e.startBinding?.elementId, e.endBinding?.elementId]) {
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
  revision: integer, rubric: integer, runbook: integer, answer: storedAnswer, cards: z.array(card),
});
export const history = {
  evaluated: session.shape.evaluated,
  rewritten: session.shape.rewritten,
  evaluations: z.array(evaluation.extend({
    revision: integer, rubric: integer, runbook: integer,
    findings: z.array(evaluation.shape.findings.element.extend({ receipt: historyReceipt })),
  })).optional(),
  changes: z.array(session.shape.changes.element.extend({ receipt: historyReceipt })).optional(),
  design: design.extend({ answer: storedAnswer, reports: z.array(savedReport) }).optional(),
};
export const assessments = z.array(assessment.omit({ profileId: true, profileName: true, evidence: true })
  .extend({ answer: assessment.shape.evidence.shape.answer })).optional();

export function consistentDesign(s: z.infer<typeof session>) {
  if (!s.design) return true;
  if (s.question.type !== "System design" || written(s.design.answer) !== s.answer) return false;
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
    for (const { task, feedback } of r.cards) {
      const values = inputs.filter(row => task.section === "Company signals" || row.section === task.section)
        .flatMap(row => row.values);
      const context = inputs.filter(row => row.section !== task.section).flatMap(row => row.values);
      if (task.version !== (s.question.version ?? 1) || task.question !== s.question.text ||
          task.constraints !== s.question.detail || task.rubric !== r.rubric || task.runbook !== r.runbook ||
          task.level !== r.answer.level || JSON.stringify(task.evidence) !== JSON.stringify(values) ||
          (task.context && JSON.stringify(task.context) !== JSON.stringify(context)) ||
          (feedback && !validateDesign(task, feedback))) return false;
    }
  }
  return true;
}
