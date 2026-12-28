import type { DesignTask } from "../design.ts";
import {
  fieldProjection,
  type ScanRequest,
  type ScanTask,
} from "../resume/scan.ts";
import { fitProjection, type FitTask } from "../resume/fit.ts";
import { parse, Allow } from "partial-json";
import { progress, type StreamEvent } from "../resume/events.ts";
import { section, type ResumeRequest } from "../resume/protocol.ts";

export const scanOutputLimit = 1024 * 1024;

// Expose only public fields projected from structured output. Keep raw provider
// messages, reasoning, tool activity and diagnostics out of the browser.
export type Send = (event: StreamEvent) => void;
export function project(task: ScanTask | FitTask | DesignTask, send: Send) {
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
  };
}
export function observe(
  input:
    | ResumeRequest
    | ScanRequest
    | { provider: string; task: FitTask | DesignTask },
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
    if (
      input.task.kind === "design" ||
      input.task.kind === "scan" ||
      input.task.kind === "fit"
    )
      return;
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
      if (
        event?.type === "content_block_start" &&
        event.content_block?.type === "tool_use" &&
        event.content_block.name === "StructuredOutput" &&
        Number.isInteger(event.index)
      ) {
        block = event.index;
        if (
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
