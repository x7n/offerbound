import { z } from "zod";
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
export const update = z.union([
  progress,
  z.strictObject({ type: z.literal("complete"), data: response }),
  z.strictObject({ type: z.literal("failed"), usage }),
]);

export async function readResult(
  res: Response,
  show: (event: Progress) => void,
) {
  const type = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/x-ndjson") throw Error();
  const stream = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let result: z.infer<typeof response> | undefined;
  try {
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      buffer += value;
      if (buffer.length > 1024 * 1024) throw Error();
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (result) throw Error();
        const event = update.parse(JSON.parse(line));
        if (event.type === "failed")
          return { usage: event.usage, feedback: undefined };
        if (event.type === "complete") result = event.data;
        else show(event);
      }
    }
    if (!result || buffer) throw Error();
    return result;
  } finally {
    await stream.cancel().catch(() => undefined);
  }
}
