import { guideOutput } from "./guideProtocol.ts";
import { designFinding } from "../design.ts";
import { refineOutput, rewriteOutput, summaryOutput } from "./rewrite.ts";
import { z } from "zod";
import { fitEvent, fitOutput } from "./fit.ts";
import { acceptedEvent, fieldEvent, scanOutput } from "./scan.ts";
import { usage } from "../agents.ts";
import { finding, response, section } from "./protocol.ts";

export const progress = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("started") }),
  z.strictObject({
    type: z.literal("story"),
    index: z.number().int().min(0).max(39),
    fields: section.shape.stories.element.partial(),
  }),
  z.strictObject({ type: z.literal("finding"), fields: finding.partial() }),
]);
export type Progress = z.infer<typeof progress>;
export type StreamEvent =
  Progress | z.infer<typeof acceptedEvent> | z.infer<typeof fieldEvent> | z.infer<typeof fitEvent>;
export const update = z.union([
  progress,
  fieldEvent,
  acceptedEvent,
  fitEvent,
  z.strictObject({
    type: z.literal("complete"),
    data: response.or(
      z.strictObject({
        feedback: scanOutput.or(fitOutput).or(designFinding).or(rewriteOutput).or(summaryOutput).or(refineOutput).or(guideOutput),
        usage,
      }),
    ),
  }),
  z.strictObject({ type: z.literal("failed"), usage }),
]);

export async function readResult(
  res: Response,
  show: (event: StreamEvent) => unknown,
) {
  let result:
    Extract<z.infer<typeof update>, { type: "complete" }>["data"] | undefined;
  for await (const value of readEvents(res)) {
    if (result) throw Error();
    const event = update.parse(value);
    if (event.type === "failed")
      return { usage: event.usage, feedback: undefined };
    if (event.type === "complete") result = event.data;
    else await show(event);
  }
  if (!result) throw Error();
  return result;
}

export async function* readEvents(res: Response): AsyncGenerator<unknown> {
  const type = res.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (type !== "application/x-ndjson") throw Error();
  const stream = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      buffer += value;
      if (buffer.length > 1024 * 1024) throw Error();
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) yield JSON.parse(line);
    }
    if (buffer) throw Error();
  } finally {
    await stream.cancel().catch(() => undefined);
  }
}

export async function postResume(input: unknown, signal: AbortSignal) {
  if (location.hostname !== "127.0.0.1" || location.protocol !== "http:")
    throw Error();
  const response = await fetch("/local-resume", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    credentials: "omit",
    redirect: "error",
    body: JSON.stringify(input),
    signal,
  });
  if (!response.ok) throw Error();
  return response;
}

export const terminal = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("failed"), usage }),
  z.strictObject({
    type: z.literal("complete"),
    data: z.strictObject({ feedback: z.unknown(), usage }),
  }),
]);
