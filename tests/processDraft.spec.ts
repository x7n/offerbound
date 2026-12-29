import { test, expect } from "@playwright/test";
import { coaching, validateCoach } from "../coaching";
import { parseRound } from "../processDraft";

test("only complete, ordered source phrases can become a proposal", () => {
  const task = (description: string) =>
    coaching.parse({
      provider: "codex",
      engine: "gpt-6.2-sol",
      coach: { kind: "process", description },
    }).coach;
  const output = (source: string, name = "Coding") => ({
    stages: [{ name, rounds: [{ source, type: "Coding" }] }],
  });
  for (const [description, source] of [
    ["30-45 min Coding", "45 min Coding"],
    ["1.5 hours Coding", "5 hours Coding"],
    ["Coding 1 hour 30 minutes", "Coding 1 hour"],
    ["1 hour and 30 minutes Coding", "30 minutes Coding"],
    ["Coding 1 hour, 30 minutes", "Coding 1 hour"],
    ["Coding 1 hour and a half", "Coding 1 hour"],
    ["Coding", "Coding 60 min"],
    ["Coding", "Cod"],
  ])
    expect(validateCoach(task(description), output(source))).toBeUndefined();
  expect(
    validateCoach(task("Coding then Onsite"), output("Coding", "site")),
  ).toBeUndefined();
  expect(
    validateCoach(task("No onsite, only Coding"), output("Coding", "onsite")),
  ).toBeUndefined();
  expect(validateCoach(task("Coding"), output("Coding"))).toEqual(
    output("Coding"),
  );
  expect(parseRound("Coding 1 hour 30 minutes").minutes).toBeUndefined();
  expect(parseRound("Coding 30-45 min").minutes).toBeUndefined();
  expect(parseRound("Coding (1.5 hours)")).toEqual({
    name: "Coding",
    minutes: 90,
  });
});
