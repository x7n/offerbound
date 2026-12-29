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
    ["Coding: 30 min preparation, interview duration TBD", "Coding: 30 min"],
    ["Coding 45 min maximum", "Coding 45 min"],
    ["Coding 30 min, possibly 45 min", "Coding 30 min"],
    ["30 min Coding, possibly 45 min", "30 min Coding"],
    ["Probably 30 min Coding", "30 min Coding"],
    ["Coding is not part of the process. Only System design", "Coding"],
    ["Coding was excluded", "Coding"],
    ["At most 45 min Coding", "45 min Coding"],
    ["No Coding, only System design", "Coding"],
    ["Skip 30 min Coding", "30 min Coding"],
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
  for (const source of ["Coding 45 min", "45 min Coding"]) {
    expect(validateCoach(task(source), output(source, source))).toBeUndefined();
    expect(validateCoach(task(source), output(source))).toEqual(output(source));
  }
  const first = output("Coding").stages[0];
  const second = {
    name: "System design",
    rounds: [{ source: "System design", type: "System design" }],
  };
  const grouped = {
    stages: [{ name: "Coding", rounds: [...first.rounds, ...second.rounds] }],
  };
  const separate = { stages: [first, second] };
  for (const separator of [" then ", ", followed by ", " → "]) {
    const sequence = task("Coding" + separator + "System design");
    expect(validateCoach(sequence, grouped)).toBeUndefined();
    expect(validateCoach(sequence, separate)).toEqual(separate);
    expect(
      validateCoach(task("Onsite: Intro" + separator + "Coding"), output("Coding", "Onsite")),
    ).toBeUndefined();
  }
  expect(
    validateCoach(task("Coding, System design is not included"), grouped),
  ).toBeUndefined();
  expect(
    validateCoach(task("Onsite: Coding is excluded"), output("Coding", "Onsite")),
  ).toBeUndefined();
  const coding = { source: "Coding 30 min", type: "Coding" };
  const design = { source: "45 min Design", type: "System design" };
  const adjacent = task("Coding 30 min, 45 min Design");
  for (const stages of [
    [{ name: "Coding", rounds: [coding, design] }],
    [
      { name: "Coding", rounds: [coding] },
      { name: "Design", rounds: [design] },
    ],
  ]) {
    expect(validateCoach(adjacent, { stages })).toEqual({ stages });
    expect(
      validateCoach(task("Coding 30 min, skip 45 min Design"), { stages }),
    ).toBeUndefined();
  }
  expect(parseRound(coding.source)).toEqual({ name: "Coding", minutes: 30 });
  expect(parseRound(design.source)).toEqual({ name: "Design", minutes: 45 });
  for (const name of [
    "Coding probably 45 min",
    "Coding at most 45 min",
    "Coding at least 45 min",
    "30 min Coding preparation",
    "Coding: 30 min preparation, interview duration TBD",
  ])
    expect(parseRound(name)).toEqual({ name });
  expect(parseRound("Coding 1 hour 30 minutes").minutes).toBeUndefined();
  expect(parseRound("Coding 30-45 min").minutes).toBeUndefined();
  expect(parseRound("Coding (1.5 hours)")).toEqual({
    name: "Coding",
    minutes: 90,
  });
});
