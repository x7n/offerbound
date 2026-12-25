import { expect, test } from "@playwright/test";
import { adapters } from "../local/runtime";

const feedback = { finding: "Pause.", exercise: "Explain." };
test("Claude requires a successful result for exactly the requested engine", () => {
  const engine = "claude-sonnet-5-6";
  const data = {
    type: "result",
    subtype: "success",
    is_error: false,
    structured_output: feedback,
    modelUsage: { [engine]: {} },
  };
  const parse = (changes: object) =>
    adapters.claude.parse(JSON.stringify({ ...data, ...changes }), engine);
  expect(parse({})).toMatchObject({ feedback });
  for (const changes of [
    { type: "other" },
    { subtype: "error" },
    { is_error: undefined },
    { is_error: true },
    { modelUsage: { other: {} } },
  ])
    expect(() => parse(changes)).toThrow();
});

test("Codex requires one clean turn and retains cache usage", () => {
  const thread = { type: "thread.started", thread_id: "test" };
  const start = { type: "turn.started" };
  const message = {
    type: "item.completed",
    item: { type: "agent_message", text: JSON.stringify(feedback) },
  };
  const end = {
    type: "turn.completed",
    usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 6 },
  };
  const parse = (events: object[]) =>
    adapters.codex.parse(
      events.map((event) => JSON.stringify(event)).join("\n"),
      "gpt-6.2-sol",
    );
  expect(parse([thread, start, message, end])).toMatchObject({
    feedback,
    usage: { input: 10, cacheRead: 4, output: 6 },
  });
  for (const events of [
    [thread, start, message, end, start, end],
    [thread, start, { type: "error" }, message, end],
    [thread, start, message, message, end],
    [thread, start, end],
    [thread, start, message, { type: "turn.failed" }],
  ])
    expect(() => parse(events)).toThrow();
});
