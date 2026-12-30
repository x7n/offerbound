import { validateChecks, type CheckTask, type checkEvent } from "../resume/checks.ts";
import type { z } from "zod";
import { resolveProcess, type ProcessTask, type ProcessOutput } from "../processDraft.ts";
import type { DesignTask } from "../design.ts";
import type { RewriteTask } from "../resume/rewrite.ts";
import { acceptedRows, fieldProjection, type ScanTask } from "../resume/scan.ts";
import { fitProjection, type FitTask } from "../resume/fit.ts";
import { parse, Allow } from "partial-json";
import { progress, type StreamEvent } from "../resume/events.ts";
import { section, type Task } from "../resume/protocol.ts";

export const scanOutputLimit = 1024 * 1024;

function processPrefix(fragment: string) {
  let quoted = false;
  let depth = 0;
  let end = 0;
  let open = 0;
  for (let i = 0; i < fragment.length; i++) {
    const char = fragment[i];
    if (quoted && char === "\\") i++;
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === "{") depth++;
    else if (!quoted && char === "}") {
      depth--;
      end = i + 1;
      open = depth;
    }
  }
  if (!end || open < 0 || open > 2) return;
  const value = JSON.parse(fragment.slice(0, end) + "]}".repeat(open));
  const stages = value?.stages;
  if (open === 2 && Array.isArray(stages) && stages.at(-1)?.name === undefined)
    stages.pop();
  return value;
}

// Snapshot only closed top-level values and closed array objects. Complete
// the enclosing containers, never a string or a row, before strict validation.
function closedScan(send: Send, task: ScanTask) {
  const sent = new Set<string>();
  let previous = 0;
  return (fragment: string) => {
    let quoted = false, depth = 0, end = 0, suffix = "";
    for (let i = 0; i < fragment.length; i++) {
      const c = fragment[i];
      if (quoted && c === "\\") { i++; continue; }
      if (c === '"') { quoted = !quoted; continue; }
      if (quoted) continue;
      if (c === "{" || c === "[") depth++;
      if (c === "}" || c === "]") {
        depth--;
        if (depth <= 2) {
          end = i + 1;
          suffix = depth === 2 ? "]}" : depth === 1 ? "}" : "";
        }
      } else if (c === "," && depth === 1) {
        end = i;
        suffix = "}";
      }
    }
    if (end <= previous) return;
    previous = end;
    let value;
    try { value = JSON.parse(fragment.slice(0, end) + suffix); } catch { return; }
    for (const row of acceptedRows(task, value)) {
      const key = JSON.stringify(row);
      if (sent.has(key)) continue;
      sent.add(key);
      send(row);
    }
  };
}

// Expose only public fields projected from structured output. Keep raw provider
// messages, reasoning, tool activity and diagnostics out of the browser.
export type Send = (event: StreamEvent | z.infer<typeof checkEvent> | { type: "process"; draft: ProcessOutput }) => void;
export function project(task: CheckTask | ScanTask | FitTask | ProcessTask | DesignTask, send: Send) {
  if (task.kind === "evaluate") return projectChecks(task, send);
  if (task.kind === "process") {
    let previous = "";
    return (fragment: string) => {
      if (fragment.length > scanOutputLimit) throw Error();
      // Never project a partial string (including a prefix of a longer quote).
      let value;
      try {
        value = processPrefix(fragment);
      } catch {
        return;
      }
      const draft = resolveProcess(task.description, value, true)?.draft;
      if (!draft) return;
      const next = JSON.stringify(draft);
      if (next === previous) return;
      previous = next;
      send({ type: "process", draft });
    };
  }
  if (task.kind === "design") {
    let previous = "";
    return (fragment: string) => {
      if (fragment.length > scanOutputLimit) throw Error();
      try {
        const value = parse(fragment, Allow.STR | Allow.OBJ);
        const finding = value?.strength;
        if (
          typeof finding === "string" &&
          finding &&
          finding.length <= 3000 &&
          finding !== previous
        ) {
          previous = finding;
          send({ type: "finding", fields: { finding } });
        }
      } catch {
        return;
      }
    };
  }
  const closed = task.kind === "scan" ? closedScan(send, task) : undefined;
  const fields =
    task.kind === "fit" ? fitProjection(task) : fieldProjection(task);
  return (fragment: string) => {
    if (fragment.length > scanOutputLimit) throw Error();
    let value;
    try {
      value = parse(fragment, Allow.STR | Allow.ARR | Allow.OBJ);
    } catch {
      return;
    }
    for (const event of fields(value)) send(event);
    closed?.(fragment);
  };
}
export function observe(
  input: {
    provider: string;
    task: Task | CheckTask | ScanTask | FitTask | ProcessTask | DesignTask | RewriteTask;
  },
  send: Send,
) {
  let projectScan: ReturnType<typeof project> | undefined;
  let buffer = "",
    fragment = "";
  const last: string[] = [];
  let block: number | undefined;
  const story = section.shape.stories.element.partial();
  function present(value: unknown) {
    if (input.task.kind === "review") {
      const event = progress.safeParse({ type: "finding", fields: value }).data;
      if (
        event?.type === "finding" &&
        event.fields.finding &&
        event.fields.finding.length <= 3000 &&
        event.fields.finding !== last[0]
      ) {
        last[0] = event.fields.finding;
        send({ type: "finding", fields: { finding: event.fields.finding } });
      }
      return;
    }
    if (input.task.kind !== "import") return;
    const rows = (value as { stories?: unknown })?.stories;
    if (!Array.isArray(rows) || rows.length > 40) return;
    for (const [index, row] of rows.entries()) {
      const fields = story.safeParse(row).data;
      if (!fields) continue;
      for (const [key, text] of Object.entries(fields)) {
        if (
          !text ||
          text.length > 1500 ||
          (key !== "wording" && !input.task.text.includes(text))
        )
          delete fields[key as keyof typeof fields];
      }
      const next = JSON.stringify(fields);
      if (next !== last[index] && Object.keys(fields).length) {
        last[index] = next;
        send({ type: "story", index, fields });
      }
    }
  }
  return (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      const data = JSON.parse(line);
      if (input.provider === "codex") {
        if (data.type === "turn.started") send({ type: "started" });
        continue;
      }
      if (data.type !== "stream_event") continue;
      const event = data.event;
      if (event?.type === "message_start") {
        block = undefined;
        send({ type: "started" });
      }
      if (input.task.kind === "resumeRewrite") continue;
      if (
        event?.type === "content_block_start" &&
        event.content_block?.type === "tool_use" &&
        event.content_block.name === "StructuredOutput" &&
        Number.isInteger(event.index)
      ) {
        block = event.index;
        if (
          input.task.kind === "evaluate" ||
          input.task.kind === "process" ||
          input.task.kind === "design" ||
          input.task.kind === "scan" ||
          input.task.kind === "fit"
        ) {
          send({ type: "started" });
          projectScan = project(input.task, send);
        }
        fragment = "";
        last.length = 0;
      }
      if (block === undefined || event?.index !== block) continue;
      if (event.type === "content_block_stop") block = undefined;
      if (
        event.type !== "content_block_delta" ||
        event.delta?.type !== "input_json_delta" ||
        typeof event.delta.partial_json !== "string"
      )
        continue;
      fragment += event.delta.partial_json;
      if (projectScan) {
        projectScan(fragment);
        continue;
      }
      if (!fragment || fragment.length > 64000) continue;
      let value;
      try {
        value = parse(fragment, Allow.STR | Allow.ARR | Allow.OBJ);
      } catch {
        continue;
      }
      present(value);
    }
  };
}

// A provider may deliver the entire object at once. Only identify an active
// item when its IDs have arrived and the record is still open.
function projectChecks(task: CheckTask, send: Send) {
  let offset = 0, depth = 0, open = -1, quoted = false, escaped = false;
  let previous = "";
  const rows: unknown[] = [];
  return (fragment: string) => {
    if (fragment.length > scanOutputLimit) throw Error();
    for (; offset < fragment.length; offset++) {
      const c = fragment[offset];
      if (escaped) { escaped = false; continue; }
      if (quoted && c === "\\") { escaped = true; continue; }
      if (c === '"') { quoted = !quoted; continue; }
      if (quoted) continue;
      if (c === "{" || c === "[") {
        if (depth === 2 && c === "{") open = offset;
        depth++;
      } else if (c === "}" || c === "]") {
        if (--depth === 2 && open >= 0) {
          rows.push(JSON.parse(fragment.slice(open, offset + 1)));
          open = -1;
        }
      }
    }
    if (!/^\s*\{\s*"records"\s*:\s*\[/.test(fragment)) return;
    let active = null;
    if (open >= 0) {
      const prefix = fragment.slice(open).match(/^\{\s*"itemId"\s*:\s*"([^"\\]+)"\s*,\s*"roleId"\s*:\s*(null|"([^"\\]+)")\s*,/);
      const item = prefix && task.items.find(i => i.itemId === prefix[1] && i.roleId === (prefix[3] ?? null));
      if (item) active = {itemId:item.itemId,roleId:item.roleId};
    }
    const key = JSON.stringify([rows.length,active]);
    if (key === previous) return;
    previous = key;
    const checked = validateChecks(task,{records:rows});
    if (checked) send({type:"evaluation",records:checked.records,active});
  };
}
