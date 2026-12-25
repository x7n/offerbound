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
  const metered = {
    usage: { input_tokens: 12, output_tokens: 0, cache_read_input_tokens: -1 },
    total_cost_usd: 0.02,
  };
  const failed = { usage: { input: 12, output: 0, cost: 0.02 } };
  expect(parse({
    ...metered,
    structured_output: { finding: " ", exercise: "Private excerpt." },
  })).toEqual(failed);
  expect(parse({
    ...metered,
    subtype: "error_during_execution",
    is_error: true,
    structured_output: undefined,
    result: "Private error.",
  })).toEqual(failed);
  for (const changes of [
    { modelUsage: { [engine]: {}, other: {} } },
    { model: "other" },
    { subtype: "error_during_execution", is_error: true },
    { type: "other" },
    { subtype: "error" },
    { is_error: undefined },
    { is_error: true },
    { modelUsage: { other: {} } },
  ])
    expect(() => parse({ ...metered, ...changes })).toThrow();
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
  const invalid = {
    type: "item.completed",
    item: { type: "agent_message", text: "Private malformed text." },
  };
  for (const messages of [[], [invalid]]) {
    expect(parse([thread, start, ...messages, end])).toEqual({
      usage: { input: 10, cacheRead: 4, output: 6 },
    });
  }
  expect(parse([thread, start, { ...end, type: "turn.failed" }])).toEqual({
    usage: { input: 10, cacheRead: 4, output: 6 },
  });
  for (const events of [
    [thread, start, message, { ...end, type: "turn.failed" }],
    [thread, start, invalid, { ...end, model: "other" }],
    [thread, start, { ...invalid, usage: end.usage }, end],
    [thread, start, invalid, message, end],
    [thread, start, { type: "item.completed", item: { type: "command_execution" } }, end],
    [thread, start, message, end, start, end],
    [thread, start, { type: "error" }, message, end],
    [thread, start, message, message, end],
    [thread, start, message, { type: "turn.failed" }],
  ])
    expect(() => parse(events)).toThrow();
});
