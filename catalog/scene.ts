import { z } from "zod";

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
export const scene = z.string().transform((raw, ctx) => {
  if (!raw) return "";
  try {
    return JSON.stringify(drawing.parse(JSON.parse(raw)));
  } catch {
    ctx.addIssue({ code: "custom", message: "Unsupported diagram" });
    return z.NEVER;
  }
});
