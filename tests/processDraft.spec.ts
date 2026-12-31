import { dictation, dictatedDraft, listedDraft, unclearDuration, sentenceDraft, sentenceList, typedList, typedDraft, typedRounds } from "./dictation";
import { project } from "../local/progress";
import { test, expect } from "@playwright/test";
import { coaching, validateCoach } from "../coaching";
import { parseRound, resolveProcess, recoverProcess, rejectedProcess } from "../processDraft";

test("standalone timing corrections flag conflicting minutes in drafts", () => {
  const source = "Phone screen";
  const draft = { stages: [{ name: source, rounds: [{ source, type: "Other" }] }] };
  for (const timing of ["which is thirty minutes", "which lasts 30 minutes", "about 30 minutes"]) {
    const description = source + " " + timing + ".";
    for (const partial of [true, false]) {
      expect(resolveProcess(description, draft, partial)?.stages[0].interviews[0].minutes).toBe(30);
      for (const ending of [" Actually, 45 minutes.", " Maybe 45 minutes."]) {
        const result = resolveProcess(description + ending, draft, partial);
        expect(result!.stages[0].interviews[0].minutes).toBeUndefined();
        expect(result!.notes.join(" ")).toContain("unclear about timing");
      }
      for (const ending of [" Maybe 45 on Fridays.", " Maybe 45 if needed.", " Possibly 45 for senior candidates.",
        " Maybe 45.", " Possibly 45.", " Or 45.", " Or 45 for senior candidates.", " Or maybe 45.", " Or possibly 45."]) {
        const unitless = resolveProcess(description + ending, draft, partial);
        expect(unitless?.stages[0].interviews.map(row => row.minutes)).toEqual([undefined]);
        expect(unitless?.notes.join(" ")).toContain("Check the duration");
      }
      for (const suffix of ["", " for senior candidates", " if needed", " depending on availability", " unless cancelled", " when requested",
        " provided there is time", " assuming availability", " as long as needed", " subject to availability"]) {
        const alternative = resolveProcess(description + " Or 45 minutes" + suffix + ".", draft, partial);
        expect(alternative!.stages[0].interviews[0].minutes).toBeUndefined();
        expect(alternative!.notes.join(" ")).toContain("unclear about timing");
      }
      const next = { name: "Coding", rounds: [{ source: "Coding", type: "Coding" }] };
      const stages = [...draft.stages, next];
      const timed = {name:"Coding", rounds:[{source:"Coding 45 minutes", type:"Coding"}]};
      const separate = resolveProcess(description + " Then Coding 45 minutes.", {stages:[...draft.stages, timed]}, partial);
      expect(separate?.stages[0].interviews[0].minutes).toBe(30);
      const followed = resolveProcess(description + " Actually, 45 minutes. Then Coding.", { stages }, partial);
      expect(followed!.stages[0].interviews[0].minutes).toBeUndefined();
    }
  }
});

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
    ["30 to 45 min Coding", "45 min Coding"],
    ["Skip Recruiter, Coding, and System design. Only Behavioral remains", "Coding"],
    ["Recruiter, Coding, and System design are excluded.", "Coding"],
    ["1.5 hours Coding", "5 hours Coding"],
    ["1.30 min Coding", "30 min Coding"],
    ["Duration 1. 30 min Coding", "30 min Coding"],
    ["Start time: 10:30. 1. 45 min Coding", "45 min Coding"],
    ["Start time: 10:30, 30-45 min Coding", "45 min Coding"],
    ["Time ratio: 10:30. 45 min Coding", "45 min Coding"],
    ["Time: 60:40, 45 min Coding", "45 min Coding"],
    ["1. 15-30 min Coding", "30 min Coding"],
    [".5 hours Coding", "5 hours Coding"],
    ["30–45 min Coding", "45 min Coding"],
    ["30\u201445 min Coding", "45 min Coding"],
    ["Approx. 30 min Coding", "30 min Coding"],
    ["Approx. Coding (30 min)", "Coding (30 min)"],
    ["Est. Coding 30 min", "Coding 30 min"],
    ["Coding 1 hour 30 minutes", "Coding 1 hour"],
    ["1 hour and 30 minutes Coding", "30 minutes Coding"],
    ["Coding 1 hour, 30 minutes", "Coding 1 hour"],
    ["Coding 1 hour and a half", "Coding 1 hour"],
    ["Coding: 30 min preparation, interview duration TBD", "Coding: 30 min"],
    ["Coding 45 min maximum", "Coding 45 min"],
    ["Coding 30 min?", "Coding 30 min"],
    ["Coding (30 min)?", "Coding (30 min)"],
    ["30 min Coding?", "30 min Coding"],
    ["Coding 30 min? Then Design", "Coding 30 min"],
    [">30 min Coding", "30 min Coding"],
    ["<30 min Coding", "30 min Coding"],
    ["Max 30 min Coding", "30 min Coding"],
    ["Min 30 min Coding", "30 min Coding"],
    ["Coding max 30 min", "Coding max 30 min"],
    ["Coding 30 min+", "Coding 30 min"],
    ["Coding (30 min)+", "Coding (30 min)"],
    ["30 min Coding max", "30 min Coding"],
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
  for (const newline of ["\n", "\r\n"]) {
    for (const marker of ["", "1. "]) {
      const excluded = task(
        ["Excluded:", "", marker + "Coding", "Required:", "", marker + "System design"].join(newline),
      );
      expect(validateCoach(excluded, separate)).toBeUndefined();
      expect(validateCoach(excluded, { stages: [second] })).toEqual({ stages: [second] });
      const timed = output("Coding 30 min");
      for (const heading of ["Estimated durations:", "Excluded:"]) {
        const list = task([heading, "", marker + "Coding 30 min"].join(newline));
        expect(validateCoach(list, timed)).toBeUndefined();
        const nested = task([heading, "", " Onsite:", "", "  " + marker + "Coding 30 min"].join(newline));
        expect(validateCoach(nested, timed)).toBeUndefined();
      }
      const confirmed = task(
        ["Estimated durations:", "", "Confirmed:", "", marker + "Coding 30 min"].join(newline),
      );
      expect(validateCoach(confirmed, timed)).toEqual(timed);
    }
    const crossed = "30 min" + newline + "Design";
    expect(
      validateCoach(task("Coding " + crossed), {
        stages: [first, { name: "Design", rounds: [{ source: crossed, type: "Other" }] }],
      }),
    ).toBeUndefined();
    for (const source of [
      crossed,
      "Coding" + newline + "30 min",
      "Coding (" + newline + "30 min)",
      "Coding 30" + newline + "min",
      "Coding" + newline + "Design",
    ]) {
      expect(parseRound(source)).toEqual({ name: source });
      expect(validateCoach(task(source), output(source, source))).toBeUndefined();
    }
    const label = "Final" + newline + "Onsite";
    expect(
      validateCoach(task(label + ": Coding"), output("Coding", label)),
    ).toBeUndefined();
    const nested = task(["Excluded:", " Onsite:", " Coding", "Required:", " System design"].join(newline));
    expect(validateCoach(nested, output("Coding"))).toBeUndefined();
    expect(validateCoach(nested, output("Coding", "Onsite"))).toBeUndefined();
    expect(validateCoach(nested, { stages: [second] })).toEqual({ stages: [second] });
    const list = task(["Excluded:", "Coding", "", "Required:", "System design"].join(newline));
    expect(validateCoach(list, separate)).toBeUndefined();
    expect(validateCoach(list, { stages: [second] })).toEqual({ stages: [second] });
    expect(
      validateCoach(task(["Excluded:", "Intro", "Coding"].join(newline)), output("Coding")),
    ).toBeUndefined();
    expect(
      validateCoach(task(["Excluded:", "Onsite: Coding"].join(newline)), output("Coding", "Onsite")),
    ).toBeUndefined();
  }
  for (const description of [
    "Either Coding or System design",
    "Coding or System design",
  ]) {
    expect(validateCoach(task(description), grouped)).toBeUndefined();
    expect(validateCoach(task(description), separate)).toBeUndefined();
  }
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
  for (const description of [
    "Coding and System design in sequence",
    "In sequence: Coding and System design",
    "Coding and System design sequentially",
    "Coding first, System design second",
    "First Coding, second System design",
    "First, Coding. Second, System design.",
    "1st: Coding. 2nd: System design.",
    "Coding 1st, System design 2nd",
    "Coding and System design, in that order",
  ]) {
    expect(validateCoach(task(description), grouped)).toBeUndefined();
    expect(validateCoach(task(description), separate)).toEqual(separate);
  }
  for (const description of [
    "Coding second, System design first",
    "Second Coding, first System design",
    "Second, Coding. First, System design.",
    "2nd: Coding. 1st: System design.",
    "First, Coding. First, System design.",
    "Coding 2nd, System design 1st",
    "Coding last, System design first",
    "Coding after System design",
    "Coding preceded by System design",
    "Before Coding, System design",
  ]) {
    expect(validateCoach(task(description), grouped)).toBeUndefined();
    expect(validateCoach(task(description), separate)).toBeUndefined();
  }
  expect(
    validateCoach(
      task("Estimated durations: Coding 30 min"),
      output("Coding 30 min", "Estimated durations"),
    ),
  ).toBeUndefined();
  expect(
    validateCoach(
      task("Skip Recruiter, onsite: Coding, and System design"),
      output("Coding", "onsite"),
    ),
  ).toBeUndefined();
  const coding = { source: "Coding 30 min", type: "Coding" };
  const design = { source: "45 min Design", type: "System design" };
  const untimed = { source: "Design", type: "System design" };
  for (const stages of [
    [{ name: "Coding", rounds: [coding, untimed] }],
    [
      { name: "Coding", rounds: [coding] },
      { name: "Design", rounds: [untimed] },
    ],
  ])
    expect(
      validateCoach(task("Coding 30 min and Design, all times approximate"), { stages }),
    ).toBeUndefined();
  for (const [a, b] of [
    ["Coding 30 min", "Design 45 min"],
    ["Coding (30 min)", "Design (45 min)"],
    ["30 min Coding", "45 min Design"],
  ]) {
    const stages = [
      { name: "Coding", rounds: [{ ...coding, source: a }] },
      { name: "Design", rounds: [{ ...design, source: b }] },
    ];
    for (const newline of ["\n", "\r\n"]) {
      const numbered = task(["1. " + a, "2. " + b].join(newline));
      expect(validateCoach(numbered, { stages })).toEqual({ stages });
      const nested = task(["Estimated durations:", " Onsite:", " " + a].join(newline));
      expect(validateCoach(nested, { stages: [stages[0]] })).toBeUndefined();
      const estimated = task(["Estimated durations:", a, b].join(newline));
      expect(validateCoach(estimated, { stages })).toBeUndefined();
      const later = task(["Estimated durations:", "Coding", b].join(newline));
      expect(
        validateCoach(later, { stages: [first, stages[1]] }),
      ).toBeUndefined();
      const excluded = task(["Excluded:", a, b].join(newline));
      expect(validateCoach(excluded, { stages })).toBeUndefined();
      const exact = task(["Durations:", a, b].join(newline));
      expect(validateCoach(exact, { stages })).toEqual({ stages });
    }
    expect(
      validateCoach(task(a + " second, " + b + " first"), { stages }),
    ).toBeUndefined();
    for (const separator of ["\n", "\r\n", " first, ", " -> ", " → "]) {
      const description = a + separator + b;
      expect(validateCoach(task(description), { stages })).toEqual({ stages });
      expect(
        validateCoach(task(description), {
          stages: [{ name: "Coding", rounds: stages.flatMap((s) => s.rounds) }],
        }),
      ).toBeUndefined();
    }
  }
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
      validateCoach(task("Either Coding 30 min or 45 min Design"), { stages }),
    ).toBeUndefined();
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

test("a combined time cannot become an individual round duration", () => {
  for (const [description, a, b] of [
    ["60 min Coding & Design", "60 min Coding", "Design"],
    ["60 min Coding + Design", "60 min Coding", "Design"],
    ["60 min Coding / Design", "60 min Coding", "Design"],
    ["60 min Coding, Design", "60 min Coding", "Design"],
    ["Coding and Design (60 min). Time distributed 50/50.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 60:40.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 60%:40%.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 10 % : 30.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 10:30 %.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 10.5:30.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 10:30.5.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 010:30.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 10:3.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 10 % / 30 %.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time ratio: 10:30.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time: 10:90.", "Coding", "Design (60 min)"],
    ["Coding and Design (60 min). Time allocation: 60:40.", "Coding", "Design (60 min)"],
    ["60 min Coding and Design, both rounds together", "60 min Coding", "Design"],
    ["60 min Coding and Design", "60 min Coding", "Design"],
    ["Coding and Design 60 min, distributed evenly", "Coding", "Design 60 min"],
    ["60 min Coding and Design combined", "60 min Coding", "Design"],
    ["Coding and Design 60 min combined", "Coding", "Design 60 min"],
    ["Combined time:\nCoding (60 min)\nDesign", "Coding (60 min)", "Design"],
    ["60 min Coding and Design in total", "60 min Coding", "Design"],
    ["60 min Coding and Design, split evenly", "60 min Coding", "Design"],
    ["60 min Coding and Design. Split evenly.", "60 min Coding", "Design"],
    ["Coding and Design 60 min\nSplit evenly.", "Coding", "Design 60 min"],
    ["Shared budget. Coding (60 min) and Design", "Coding (60 min)", "Design"],
    ["60 min Coding and Design, divided equally", "60 min Coding", "Design"],
    ["Shared time:\nCoding (60 min)\nDesign", "Coding (60 min)", "Design"],
    ["60 min Coding and Design, distributed evenly", "60 min Coding", "Design"],
    ["Across both rounds: Coding (60 min) and Design", "Coding (60 min)", "Design"],
    ["Coding and Design (60 min), jointly", "Coding", "Design (60 min)"],
    ["60 min Coding and Design in all", "60 min Coding", "Design"],
    ["60 min Coding and Design, 30 minutes each", "60 min Coding", "Design"],
    ["60 min Coding and Design. 30 minutes each", "60 min Coding", "Design"],
    ["30 minutes each: Coding and Design 60 min", "Coding", "Design 60 min"],
  ]) {
    const coding = { source: a, type: "Coding" };
    const design = { source: b, type: "System design" };
    for (const stages of [
      [{ name: "Coding", rounds: [coding, design] }],
      [
        { name: "Coding", rounds: [coding] },
        { name: "Design", rounds: [design] },
      ],
    ])
      expect(validateCoach({ kind: "process", description }, { stages })).toBeUndefined();
  }
  const rounds = [
    { source: "Coding", type: "Coding" },
    { source: "Design", type: "System design" },
  ];
  for (const description of [
    "60 min Coding & Design",
    "Coding and Design (60 min). Time: 60%:40%.",
    "Coding and Design (60 min). Time distributed 50/50.",
    "60 min Coding and Design, both rounds together",
    "60 min Coding and Design combined",
    "60 min Coding and Design, split evenly",
    "60 min Coding and Design. Split evenly.",
    "Coding and Design 60 min\nSplit evenly.",
    "60 min Coding and Design, 30 minutes each",
  ]) {
    for (const stages of [
      [{ name: "Coding", rounds }],
      [
        { name: "Coding", rounds: [rounds[0]] },
        { name: "Design", rounds: [rounds[1]] },
      ],
    ]) {
      expect(validateCoach({ kind: "process", description }, { stages })).toEqual({ stages });
    }
  }
});

test("a clock-like prefix cannot hide a multi-round allocation", () => {
  const names = ["Coding", "Design", "Behavioral"];
  for (const time of ["10:20:70", "10:20 / 70", "10:20:30:40"]) {
    const description = "Coding, Design and Behavioral (60 min). Time: " + time + ".";
    for (const timed of [true, false]) {
      const rounds = names.map((name) => ({
        source: timed && name === "Behavioral" ? "Behavioral (60 min)" : name,
        type: "Other",
      }));
      for (const stages of [
        [{ name: "Coding", rounds }],
        names.map((name, i) => ({ name, rounds: [rounds[i]] })),
      ]) {
        const result = validateCoach({ kind: "process", description }, { stages });
        expect(result).toEqual(timed ? undefined : { stages });
      }
    }
  }
});

test("a quoted allocation cannot supply individual minutes", () => {
  for (const source of [
    "60 min Coding Time: 10:20:70",
    "Coding Time: 10:20:70 (60 min)",
    "60 min Coding Time: 60%:40%",
    "Coding Time: 10:30 % (60 min)",
    "Coding Time distributed .6/.4 (60 min)",
  ])
    expect(parseRound(source)).toEqual({ name: source });
});

test("a prefix needs distinct times for coordinated interviews", () => {
  for (const pair of ["Coding and Design", "Coding & Design", "Coding plus Design", "Coding | Design"]) {
    const description = "60 min " + pair;
    for (const name of ["Coding", pair]) {
      const stages = [{ name, rounds: [{ source: "60 min " + name, type: "Coding" }] }];
      expect(validateCoach({ kind: "process", description }, { stages })).toBeUndefined();
    }
  }
  for (const [a, b] of [
    ["60 min Coding", "45 min Design"],
    ["60 min Coding", "Design (45 min)"],
    ["Coding (60 min)", "Design"],
  ]) {
    const stages = [
      { name: "Coding", rounds: [{ source: a, type: "Coding" }] },
      { name: "Design", rounds: [{ source: b, type: "System design" }] },
    ];
    for (const separator of [" and ", " & ", " / "]) {
      const description = a + separator + b;
      expect(validateCoach({ kind: "process", description }, { stages })).toEqual({ stages });
    }
  }
});

test("a clock annotation between interviews leaves each duration independent", () => {
  const coding = { source: "45 min Coding", type: "Coding" };
  for (const source of ["Design", "30 min Design"]) {
    const description = "45 min Coding, start time: 10:30, " + source;
    const design = { source, type: "System design" };
    for (const stages of [
      [{ name: "Coding", rounds: [coding, design] }],
      [{ name: "Coding", rounds: [coding] }, { name: "Design", rounds: [design] }],
    ]) {
      const result = validateCoach({ kind: "process", description }, { stages });
      expect(result).toEqual(source === "Design" ? undefined : { stages });
    }
  }
});

test("clock times and interview names preserve explicit round durations", () => {
  for (const [description, name, source] of [
    ["45 min Coding, start time: 10:30", "Coding", "45 min Coding"],
    ["45 min Coding, Time: 9:05.", "Coding", "45 min Coding"],
    ["Coding (45 min), start time: 10:30", "Coding", "Coding (45 min)"],
    ["Start time: 0:00. Coding (45 min)", "Coding", "Coding (45 min)"],
    ["Start time: 23:59. Coding (45 min)", "Coding", "Coding (45 min)"],
    ["Start time: 10:30. Coding (45 min)", "Coding", "Coding (45 min)"],
    ["Start time: 10:30. 45 min Coding", "Coding", "45 min Coding"],
    ["Start time: 10:30, 45 min Coding", "Coding", "45 min Coding"],
    ["Start time: 9:05, 45 min Coding", "Coding", "45 min Coding"],
    ["Distributed computing (45 min)", "Distributed computing", "Distributed computing (45 min)"],
    ["45 min Distributed computing", "Distributed computing", "45 min Distributed computing"],
  ]) {
    const stages = [{ name, rounds: [{ source, type: "Other" }] }];
    expect(validateCoach({ kind: "process", description }, { stages })).toEqual({ stages });
    expect(parseRound(source)).toEqual({ name, minutes: 45 });
  }
});

test("Distributed systems is a round name with or without minutes", () => {
  const name = "Distributed systems";
  for (const source of [name, "Distributed systems (60 min)", "60 min Distributed systems"]) {
    const stages = [
      { name: "Recruiter", rounds: [{ source: "Recruiter (30 min)", type: "Recruiter" }] },
      { name, rounds: [{ source, type: "System design" }] },
    ];
    const description = "Recruiter (30 min). Then " + source;
    expect(validateCoach({ kind: "process", description }, { stages })).toEqual({ stages });
    expect(parseRound(source)).toEqual(source === name ? { name } : { name, minutes: 60 });
  }
});

test("an untimed pair cannot hide an allocation between round quotes", () => {
  const description = "60 min Coding and Design, 30 minutes each, then Recruiter";
  const stages = [
    { name: "Coding", rounds: [{ source: "60 min Coding", type: "Coding" }] },
    { name: "Design", rounds: [{ source: "Design", type: "System design" }] },
    { name: "Recruiter", rounds: [{ source: "Recruiter", type: "Recruiter" }] },
  ];
  expect(validateCoach({ kind: "process", description }, { stages })).toBeUndefined();
});

test("an onsite list ends when the next parent stage begins", () => {
  const coding = { source: "Coding", type: "Coding" };
  const design = { source: "Design", type: "System design" };
  const call = { source: "Recruiter call", type: "Recruiter" };
  const stages = [
    { name: "Onsite", rounds: [coding, design] },
    { name: "Recruiter call", rounds: [call] },
  ];
  for (const description of [
    "1. Onsite:\n - Coding\n - Design\n2. Recruiter call",
    "1. Onsite:\n  1. Coding\n  2. Design\n2. Recruiter call",
    "- Onsite:\r\n  - Coding\r\n  - Design\r\n- Recruiter call",
    "Onsite:\n  Coding\n  Design\nRecruiter call",
    "1. Onsite:\n- Coding\n- Design\n2. Recruiter call",
  ]) {
    const task = { kind: "process" as const, description };
    expect(validateCoach(task, { stages })).toEqual({ stages });
    expect(validateCoach(task, {
      stages: [{ name: "Onsite", rounds: [coding, design, call] }],
    })).toBeUndefined();
  }
});

test("omitted list siblings preserve grounded interviews and flag the missing rounds", () => {
  const screen = "Recruiter screen";
  const intro = screen + " about thirty minutes, then Onsite:";
  const groups = ["two system design rounds", "two leadership rounds", "one business partner round"];
  const draft = (sources: string[]) => ({
    stages: [
      { name: screen, rounds: [{ source: screen, type: "Recruiter" }] },
      { name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) },
    ],
  });
  for (const markers of [["- ", "- ", "- "], ["  1. ", "  2. ", "  3. "]]) {
    const text = intro + groups.map((name, i) => "\n" + markers[i] + name).join("");
    for (const missing of [0, 1, 2]) {
      const sources = groups.filter((_, i) => i !== missing);
      const kept = ["Coding", "Leadership"];
      const listed = [...kept];
      listed.splice(missing, 0, "Debugging");
      const description = intro + listed.map((name, i) => "\n" + markers[i] + name).join("") + ", each sixty minutes";
      for (const partial of [true, false]) {
        const result = resolveProcess(text, draft(sources), partial);
        expect(result?.stages[0].interviews[0].minutes).toBe(30);
        expect(result?.stages[1].interviews).toHaveLength(missing === 2 ? 4 : 3);
        if (!partial) expect(result?.notes.join(" ")).toContain("missing from the initial draft for Onsite");
        const unknown = resolveProcess(description, draft(kept), partial);
        expect(unknown?.stages[1].interviews.map(row => row.name)).toEqual(kept);
        if (!partial) {
          expect(unknown?.stages[1].interviews.map(row => row.minutes)).toEqual([60, 60]);
          expect(unknown?.notes.join(" ")).toContain("missing from the initial draft for Onsite");
        }
      }
    }
  }
  for (const line of ["  - Design", "* Design", "- Then Design", "- Design:"]) {
    for (const prefix of [[], ["Coding"]]) {
      const text = intro + (prefix.length ? "\n- Coding" : "") + "\n" + line + "\n- Leadership";
      expect(resolveProcess(text, draft([...prefix, "Leadership"]))).toBeUndefined();
    }
    const trailing = resolveProcess(intro + "\n- Coding\n" + line, draft(["Coding"]));
    expect(trailing?.notes.join(" ")).not.toContain("missing from the initial draft for Onsite");
  }
});

test("shared durations after skipped list items respect the original list boundary", () => {
  const draft = {
    stages: [{ name: "Onsite", rounds: ["Coding", "Design"].map(source => ({ source, type: "Other" })) }],
  };
  const list = "Onsite:\n - Coding\n - Design\n";
  const last = "two leadership rounds, each sixty minutes";
  for (const marker of ["- ", "  - ", " * ", " 1. ", " - Then "]) {
    for (const partial of [true, false]) {
      const result = resolveProcess(list + marker + last, draft, partial);
      expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual([undefined, undefined]);
      expect(result?.notes.join(" ")).not.toContain("missing from the initial draft for Onsite");
    }
  }
  for (const [prefix, separator] of [[list, " - "], ["Onsite: Coding, Design, ", "and "]]) {
    const text = prefix + separator + "two leadership rounds, both last sixty minutes";
    for (const partial of [true, false]) {
      const omitted = resolveProcess(text, draft, partial);
      expect(omitted?.stages[0].interviews.map(row => row.minutes)).toEqual([undefined, undefined]);
      if (!partial) expect(omitted?.notes.join(" ")).toContain("missing from the initial draft for Onsite");
      for (const source of ["two leadership rounds", "leadership rounds"]) {
        const rounds = [...draft.stages[0].rounds, { source, type: "Other" }];
        const full = resolveProcess(text, { stages: [{ name: "Onsite", rounds }] }, partial);
        expect(full?.stages[0].interviews.map(row => row.minutes)).toEqual([undefined, undefined, 60, 60]);
        const middle = resolveProcess(text + (prefix === list ? "\n - Coding" : ", Coding"), {
          stages: [{ name: "Onsite", rounds: [...rounds, { source: "Coding", type: "Other" }] }],
        }, partial);
        expect(middle?.stages[0].interviews.map(row => row.minutes))
          .toEqual([undefined, undefined, 60, 60, undefined]);
      }
    }
  }
});

test("both requires adjacent source rounds while each spans omissions", () => {
  const draft = (...sources: string[]) => ({
    stages: [{ name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) }],
  });
  for (const [group, separator, last] of [
    ["Onsite: Coding, Design and Leadership", ", ", "Debugging"],
    ["Onsite:\n- Coding\n- Design\n- Leadership", "\n- ", "Debugging"],
    ["Onsite: Coding, Debugging and Leadership", ", ", "Design"],
    ["Onsite:\n- Coding\n- Debugging\n- Leadership", "\n- ", "Design"],
    ["Onsite:\n1. Coding\n2. Debugging\n3. Leadership", "\n4. ", "Design"],
  ]) {
    const next = separator + last;
    for (const partial of [true, false]) {
      for (const tail of ["", next]) {
        const sources = tail ? ["Coding", "Leadership", last] : ["Coding", "Leadership"];
        const result = resolveProcess(group + ", both last sixty minutes" + tail, draft(...sources), partial);
        expect(result?.stages[0].interviews.map(row => row.minutes))
          .toEqual(tail ? [undefined, undefined, undefined] : [undefined, undefined]);
        expect(result?.notes.join(" ")).toContain("Check the duration");
        if (!partial) expect(result?.notes.join(" ")).toContain("missing");
      }
      const intact = resolveProcess(group + next + ", both last sixty minutes",
        draft("Coding", "Leadership", last), partial);
      expect(intact?.stages[0].interviews.map(row => row.minutes)).toEqual([undefined, 60, 60]);
      const each = resolveProcess(group + ", each sixty minutes", draft("Coding", "Leadership"), partial);
      expect(each?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60]);
      if (!partial) {
        expect(each?.notes.join(" ")).toContain("missing");
        expect(each?.notes.join(" ")).toContain("original description");
      }
    }
  }
});

test("a heading cannot supply the first round of its own group", () => {
  const group = {
    name: "Coding interviews",
    rounds: [
      { source: "Coding", type: "Coding" },
      { source: "Debugging", type: "Coding" },
    ],
  };
  const intro = { name: "Intro", rounds: [{ source: "Intro", type: "Other" }] };
  for (const [description, stages] of [
    ["Coding interviews:\n- Coding\n- Debugging", [group]],
    ["Intro. Coding interviews: Coding, Debugging", [intro, group]],
  ] as const) {
    expect(validateCoach({ kind: "process", description }, { stages })).toEqual({ stages });
  }
  expect(
    validateCoach(
      { kind: "process", description: "Coding interviews:\n- Debugging" },
      { stages: [group] },
    ),
  ).toBeUndefined();
});

test("only an explicit group can span a multiline list of rounds", () => {
  for (const [a, b] of [
    ["Coding", "System design"],
    ["Coding (30 min)", "45 min System design"],
  ]) {
    const rounds = [
      { source: a, type: "Coding" },
      { source: b, type: "System design" },
    ];
    const onsite = { stages: [{ name: "Onsite", rounds }] };
    const unlabelled = { stages: [{ name: "Coding", rounds }] };
    for (const newline of ["\n", "\r\n"]) {
      for (const [first, next] of [
        ["", ""],
        ["- ", "- "],
        ["  * ", "  * "],
        ["• ", "• "],
        ["1. ", "2. "],
      ]) {
        const list = first + a + newline + next + b;
        for (const heading of ["Onsite:", "Onsite with two interviews:"]) {
          const description = heading + newline + list;
          expect(validateCoach({ kind: "process", description }, onsite)).toEqual(onsite);
        }
        expect(
          validateCoach({ kind: "process", description: list }, unlabelled),
        ).toBeUndefined();
      }
    }
    for (const gap of ["\n- Then ", "\nNext stage:\n- ", ".\n", "\nOther\n"]) {
      const description = "Onsite:\n- " + a + gap + b;
      expect(validateCoach({ kind: "process", description }, onsite)).toBeUndefined();
    }
  }
});

test("literal times work for custom names and the seven-round process", () => {
  for (const source of ["Architecture 45 min", "45 min Architecture"]) {
    const proposal = {
      stages: [{ name: "Architecture", rounds: [{ source, type: "Other" }] }],
    };
    expect(validateCoach({ kind: "process", description: source }, proposal)).toEqual(proposal);
    expect(parseRound(source)).toEqual({ name: "Architecture", minutes: 45 });
  }

  const description =
    "First, recruiter call (30 min). Then, hiring manager screen (45 min). Finally, onsite with five interviews: systems design (60 min), technical deep dive (45 min), people management (45 min), cross-functional partnership (30 min), and leadership values (30 min).";
  const proposal = {
    stages: [
      {
        name: "recruiter call",
        rounds: [{ source: "recruiter call (30 min)", type: "Recruiter" }],
      },
      {
        name: "hiring manager screen",
        rounds: [{ source: "hiring manager screen (45 min)", type: "Hiring manager" }],
      },
      {
        name: "onsite",
        rounds: [
          { source: "systems design (60 min)", type: "System design" },
          { source: "technical deep dive (45 min)", type: "Technical" },
          { source: "people management (45 min)", type: "Behavioral" },
          { source: "cross-functional partnership (30 min)", type: "Cross-functional" },
          { source: "leadership values (30 min)", type: "Behavioral" },
        ],
      },
    ],
  };
  expect(validateCoach({ kind: "process", description }, proposal)).toEqual(proposal);
  expect(
    proposal.stages.map((stage) =>
      stage.rounds.map(({ source }) => parseRound(source).minutes),
    ),
  ).toEqual([[30], [45], [60, 45, 45, 30, 30]]);
});

test("process progress requires grounded, ordered rounds and never emits raw provider text", () => {
  const events: unknown[] = [];
  const emit = project({ kind: "process", description: "Onsite: Coding, Design" }, event => events.push(event));
  const first = { source: "Coding", type: "Coding" };
  const second = { source: "Design", type: "System design" };
  const draft = (rounds: typeof first[]) => ({ stages: [{ name: "Onsite", rounds }] });
  const partial = JSON.stringify(draft([first])).slice(0, -4);
  emit(partial.slice(0, -3));
  emit(JSON.stringify(draft([{ ...first, source: "Private" }])));
  emit(JSON.stringify(draft([second, first])));
  expect(events).toEqual([]);
  emit(partial);
  emit(partial + ",");
  expect(events).toEqual([{ type: "process", draft: draft([first]) }]);
  emit(JSON.stringify(draft([first, second])));
  expect(events.at(-1)).toEqual({ type: "process", draft: draft([first, second]) });
  expect(events).toHaveLength(2);
});

test("a disputed counted duration clears every copy and preserves independent rounds", () => {
  const coding = { source: "two coding rounds 45 minutes", type: "Coding" };
  const other = { source: "Behavioral 20 minutes", type: "Behavioral" };
  for (const [description, rounds, expected] of [
    ["Onsite: two coding rounds 45 minutes. Possibly 60 on Fridays.", [coding], [undefined, undefined]],
    ["Onsite: two coding rounds 45 minutes. Possibly 60 unless cancelled.", [coding], [undefined, undefined]],
    ["Onsite: two coding rounds 45 minutes. Maybe 60.", [coding], [undefined, undefined]],
    ["Onsite: two coding rounds 45 minutes. Possibly 60.", [coding], [undefined, undefined]],
    ["Onsite: two coding rounds 45 minutes. Maybe 60 minutes.", [coding], [undefined, undefined]],
    ["Onsite: two coding rounds 45 minutes. Or maybe 60.", [coding], [undefined, undefined]],
    ["Onsite: Behavioral 20 minutes and two coding rounds 45 minutes. Or maybe 60.", [other, coding], [20, undefined, undefined]],
    ["Onsite: two coding rounds 45 minutes. Or maybe 60, and Behavioral 20 minutes.", [coding, other], [undefined, undefined, 20]],
    ["Onsite with three rounds, each round is thirty minutes, including Behavioral 20 minutes and two coding rounds 45 minutes. Or maybe 60.", [other, coding], [20, undefined, undefined]],
  ] as const) {
    const draft = { stages: [{ name: "Onsite", rounds }] };
    for (const result of [resolveProcess(description, draft, true), resolveProcess(description, draft), recoverProcess(description)]) {
      expect.soft(result?.stages[0].interviews.map(row => row.minutes), description).toEqual(expected);
      expect.soft(result?.notes.join(" "), description).toContain("Check the duration");
    }
  }
});

test("an immediate group member correction leaves sibling times intact", () => {
  for (const [first, second, description, expected] of [
    ["Coding 20 minutes", "Behavioral 30 minutes", "Onsite: Coding 20 minutes and Behavioral 30 minutes. Maybe 45 minutes.", [20, undefined]],
    ["Coding 20 minutes", "Behavioral 30 minutes", "Onsite: Coding 20 minutes. Maybe 45 on Fridays, and Behavioral 30 minutes.", [undefined, 30]],
    ["Coding 20 minutes", "Behavioral 30 minutes", "Onsite: Coding 20 minutes. Maybe 45 if needed, and Behavioral 30 minutes.", [undefined, 30]],
    ["Coding 20 minutes", "Behavioral 30 minutes", "Onsite: Coding 20 minutes. Maybe 45, and Behavioral 30 minutes.", [undefined, 30]],
    ["Coding 20 minutes", "Behavioral 30 minutes", "Onsite: Coding 20 minutes. Maybe 45 minutes, and Behavioral 30 minutes.", [undefined, 30]],
    ["Coding", "Behavioral 30 minutes", "Onsite: Coding and Behavioral 30 minutes. Or maybe 45.", [undefined, undefined]],
    ["Coding 20 minutes", "Behavioral 30 minutes", "Onsite: Coding 20 minutes and Behavioral 30 minutes. Or maybe 45.", [20, undefined]],
    ["Coding 20 minutes", "Behavioral 30 minutes", "Onsite: Coding 20 minutes. Or maybe 45, and Behavioral 30 minutes.", [undefined, 30]],
  ] as const) {
    const draft = { stages: [{ name: "Onsite", rounds: [
      { source: first, type: "Coding" }, { source: second, type: "Behavioral" },
    ] }] };
    for (const result of [resolveProcess(description, draft, true), resolveProcess(description, draft), recoverProcess(description)]) {
      expect.soft(result?.stages[0].interviews.map(row => row.minutes), description).toEqual(expected);
      expect.soft(result?.notes.join(" "), description).toContain("Check the duration");
    }
  }
});

test("a unitless alternative after a shared duration leaves both rounds unresolved", () => {
  const draft = { stages: [{ name: "Onsite", rounds: [
    { source: "Coding", type: "Coding" }, { source: "Design", type: "System design" },
  ] }] };
  const description = "Onsite: Coding and Design. Each round is 30 minutes.";
  for (const partial of [true, false]) {
    for (const ending of [" Or 45 per round.", " Or 45 for senior candidates.", " Or maybe 45.", " Or possibly 45."]) {
      const result = resolveProcess(description + ending, draft, partial);
      expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual([undefined, undefined]);
      expect(result?.notes.join(" ")).toContain("Check the duration");
    }
    for (const ending of [" Or 2 interviewers attend.", " Or maybe 2 interviewers attend."]) {
      const participants = resolveProcess(description + ending, draft, partial);
      expect(participants?.stages[0].interviews.map(row => row.minutes)).toEqual([30, 30]);
    }
  }
});

test("shared durations must agree across the introduction and list", () => {
  const draft = { stages: [{ name: "Onsite", rounds: [
    { source: "coding", type: "Coding" }, { source: "behavioral", type: "Behavioral" },
  ] }] };
  for (const [amount, minutes, correction] of [["sixty minutes.", undefined], ["thirty minutes.", 30],
    ["sixty minutes.", undefined, "Actually, Each round is "],
    ["Make that 45 unless the panel runs late.", undefined, ""],
    ["Make that 45 depending on availability.", undefined, ""],
    ["Actually, 45 or 60 depending on availability.", undefined, ""],
    ["Actually, 45 or 60 per round.", undefined, ""],
    ["Or 45 per round.", undefined, ""],
    ["Or maybe 45.", undefined, ""],
    ["Or 45 for senior candidates.", undefined, ""],
    ["Actually, 45 per round.", undefined, ""], ["Make that forty-five.", undefined, ""], ["Make that 45 instead.", undefined, ""],
    ["45 minutes?", undefined], ["about thirty minutes?", undefined], ["TBD.", undefined],
    ["thirty minutes. Each interview will be", undefined], ["thirty minutes. Each round is 30?", undefined]] as const) {
    const description = "Onsite with two rounds, each round is thirty minutes, including coding and behavioral. " + (correction ?? "Each round is ") + amount;
    const prefixes: unknown[] = [];
    const emit = project({ kind: "process", description }, event => {
      if (event.type === "process") prefixes.push(event.draft);
    });
    const json = JSON.stringify(draft);
    emit(json.slice(0, json.indexOf(',"type":"Behavioral"')));
    emit(json);
    expect(prefixes).toHaveLength(2);
    const first = resolveProcess(description, prefixes[0], true);
    expect(first?.stages[0].interviews).toHaveLength(1);
    if (!minutes) expect(first?.stages[0].interviews[0].minutes).toBeUndefined();
    for (const result of [resolveProcess(description, prefixes[1], true), resolveProcess(description, draft), recoverProcess(description)]) {
      expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual([minutes, minutes]);
      if (!minutes) expect(result?.notes.join(" ")).toContain("Check the duration");
    }
  }
});

test("round counts, participants, missing groups and per-round time stay distinct", () => {
  const group = (...sources: string[]) => ({
    stages: [{ name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) }],
  });
  const panel = "three engineers on one panel";
  expect(resolveProcess("Onsite: " + panel, group(panel))?.stages[0].interviews).toEqual([
    { name: panel, type: "Other" },
  ]);
  const questions = "two coding questions in one interview";
  expect(resolveProcess("Onsite: " + questions, group(questions))?.stages[0].interviews).toHaveLength(1);
  const conflict = resolveProcess("Onsite: Coding 45 min and Design. Each round is 60 minutes.", group("Coding 45 min", "Design"));
  expect(conflict?.notes.join(" ")).toContain(
    "The initial draft used 45 minutes for Coding, but the description specified 60 minutes per round.",
  );
  for (const suffix of [". Each round is 60 minutes.", ", 60 minutes each.", ", sixty minutes each."]) {
    const resolved = resolveProcess("Onsite: Coding and Design" + suffix, group("Coding", "Design"));
    expect(resolved?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60]);
  }
  const description = "Onsite with five rounds: two system designs, two leadership interviews, one business partner and one project deep dive.";
  const result = resolveProcess(description, group("two system designs", "two leadership interviews", "one project deep dive"));
  expect(result?.notes.join(" ")).toContain("missing from the initial draft for Onsite");
});

test("count ranges remain editable without selecting either endpoint", () => {
  for (const range of ["two to three", "2 to 3", "2-3"]) {
    const phrase = range + " coding rounds";
    const text = "Onsite: " + phrase + ", each sixty minutes";
    for (const source of [phrase, phrase.split(/ +|-/).slice(-3).join(" "), "coding rounds"]) {
      const rounds = [{ source, type: "Coding" }];
      for (const partial of [true, false]) {
        const result = resolveProcess(text, { stages: [{ name: "Onsite", rounds }] }, partial);
        expect(result?.stages[0].interviews).toEqual([{ name: phrase, type: "Coding" }]);
        expect(result?.notes.join(" ")).toContain("Check the count");
      }
    }
    const omitted = resolveProcess("Onsite: " + phrase + ", Design", {
      stages: [{ name: "Onsite", rounds: [{ source: "Design", type: "Other" }] }],
    });
    expect(omitted?.notes.join(" ")).toContain("missing");
  }
});

test("embedded durations keep count ranges editable alongside a recruiter estimate", () => {
  const screen = "Recruiter screen";
  const phrase = "two to three 45-minute coding rounds";
  const text = screen + " about thirty minutes, then Onsite: " + phrase;
  const draft = (source: string) => ({
    stages: [
      { name: screen, rounds: [{ source: screen, type: "Recruiter" }] },
      { name: "Onsite", rounds: [{ source, type: "Coding" }] },
    ],
  });
  for (const source of [phrase, "three 45-minute coding rounds", "45-minute coding rounds", "coding rounds"]) {
    for (const partial of [true, false]) {
      const result = resolveProcess(text, draft(source), partial);
      expect(result?.stages[0].interviews[0].minutes).toBe(30);
      expect(result?.stages[1].interviews).toEqual([{ name: phrase, type: "Coding" }]);
      expect(result?.notes.join(" ")).toContain("Check the count");
    }
  }
  const omitted = resolveProcess(text + ", Algorithms", draft("Algorithms"));
  expect(omitted?.notes.join(" ")).toContain("missing");
});

test("combined counted quotes cannot conceal the five-round conflict", () => {
  const first = ["two system designs", "two leadership interviews"];
  for (const combined of [
    "one business partner and one project deep dive",
    "one business partner, one project deep dive",
    "two coding rounds, one project deep dive",
    "two system design rounds with the architecture team and one project deep dive",
  ]) {
    const text = "Onsite with five rounds: " + [...first, combined].join(", ") + ", each sixty minutes";
    for (const source of [combined, combined.slice(4)]) {
      const rounds = [...first, source].map(source => ({ source, type: "Other" }));
      for (const partial of [true, false]) {
        const result = resolveProcess(text, { stages: [{ name: "Onsite", rounds }] }, partial);
        expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60, 60, 60, undefined]);
        expect(result?.stages[0].interviews.at(-1)?.name).toBe(combined);
        expect(result?.notes.join(" ")).toContain("Check the count");
      }
    }
  }
});

test("quoted prefixes distinguish shared durations from untimed interviews", () => {
  const draft = (...sources: string[]) => ({
    stages: [{ name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) }],
  });
  for (const partial of [true, false]) {
    const counted = resolveProcess(
      "Onsite: Coding and 45 min two design rounds, each forty-five minutes",
      draft("Coding", "45 min two design rounds"),
      partial,
    );
    expect(counted?.stages[0].interviews.map(row => [row.name, row.minutes]))
      .toEqual([["Coding", 45], ["design rounds", 45], ["design rounds", 45]]);
    expect(counted?.notes).toEqual([]);
    for (const suffix of ["each sixty minutes", "sixty minutes each", "each 60 minutes"]) {
      const text = "Onsite: Coding and 60 min Design, " + suffix;
      const pair = resolveProcess(text, draft("Coding", "60 min Design"), partial);
      expect(pair?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60]);
      const longer = resolveProcess(text + ", and 45 min Leadership, each forty-five minutes",
        draft("Coding", "60 min Design", "45 min Leadership"), partial);
      expect(longer?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60, 45]);
      expect(resolveProcess(text + ", and Leadership",
        draft("Coding", "60 min Design", "Leadership"), partial)).toBeUndefined();
    }
  }
});

test("unquoted duration prefixes prevent conflicting shared allocations", () => {
  for (const partial of [true, false]) {
    for (const [text, sources, expected] of [
      ["Coding and 45 min Design, each 60 minutes", ["Coding", "Design"], [undefined, undefined]],
      ["45 min Design and Coding, each 60 minutes", ["Design", "Coding"], [undefined, 60]],
      ["Coding and 45 min Design, each 60 minutes, and Leadership, each 30 minutes",
        ["Coding", "Design", "Leadership"], [undefined, undefined, 30]],
      ["Coding and 45 min two design rounds, each 60 minutes",
        ["Coding", "two design rounds"], [undefined, undefined, undefined]],
    ] as const) {
      const rounds = sources.map(source => ({ source, type: "Other" }));
      const result = resolveProcess("Onsite: " + text, { stages: [{ name: "Onsite", rounds }] }, partial);
      expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual(expected);
      expect(result?.notes.join(" ")).toContain("Check the duration");
    }
  }
});

test("product designs require an explicit interview label to expand", () => {
  for (const [label, count] of [
    ["product designs", 1], ["product design rounds", 2], ["product design interviews", 2],
    ["system designs", 2], ["systems designs", 2],
  ] as const) {
    const text = "two " + label;
    for (const shortened of [false, true]) {
      const sources = shortened ? ["Coding", label] : [text];
      const rounds = sources.map(source => ({ source, type: "Other" }));
      const description = "Onsite: " + (shortened ? "Coding and " : "") + text;
      const result = resolveProcess(description, { stages: [{ name: "Onsite", rounds }] });
      expect(result?.stages[0].interviews).toHaveLength(shortened ? count + 1 : count);
    }
  }
});

test("stage gaps, adjacent count words and conflicting individual durations are checked", () => {
  const stage = (name: string, ...sources: string[]) => ({
    name, rounds: sources.map(source => ({ source, type: "Other" })),
  });
  const omitted = resolveProcess("Recruiter screen, then Hiring manager, then Onsite: Coding", {
    stages: [stage("Recruiter screen", "Recruiter screen"), stage("Onsite", "Coding")],
  });
  expect(omitted?.notes.join(" ")).toContain("missing from the initial draft");
  const counted = resolveProcess("Onsite: Coding, two system designs", {
    stages: [stage("Onsite", "Coding", "system designs")],
  });
  expect(counted?.stages[0].interviews).toHaveLength(3);
  const conflict = resolveProcess("Coding 45 min. Each round is 60 minutes.", {
    stages: [stage("Coding", "Coding 45 min")],
  });
  expect(conflict?.notes.join(" ")).toContain(
    "The initial draft used 45 minutes for Coding, but the description specified 60 minutes per round.",
  );
});

test("team details preserve explicit round counts and the five-round conflict", () => {
  for (const label of ["system design rounds with the architecture team", "system design interviews with the architecture team"]) {
    const first = "two " + label;
    const rest = ["two leadership rounds", "one business partner round", "one project deep dive"];
    const text = "Onsite with five rounds: " + [first, ...rest].join(", ") + ", each sixty minutes";
    for (const source of [first, label]) {
      const rounds = [source, ...rest].map(source => ({ source, type: "Other" }));
      for (const partial of [true, false]) {
        const result = resolveProcess(text, { stages: [{ name: "Onsite", rounds }] }, partial);
        const rows = result?.stages[0].interviews;
        expect(rows?.slice(0, 2).map(row => row.name)).toEqual([label, label]);
        expect(rows?.map(row => row.minutes)).toEqual([60, 60, 60, 60, 60, 60]);
        if (!partial) expect(result?.notes.join(" ")).toContain("Check the count");
      }
    }
  }
});

test("counted groups keep topic details, scoped estimates and explicit total conflicts", () => {
  const screen = "Recruiter screen";
  const sources = [
    "two system designs, product focus",
    "two leadership interviews, people management",
    "one business partner with Design",
    "one experience interview with Project Deep Dive",
  ];
  const description = screen + ", for about thirty minutes, then virtual on-site with five different rounds of interview, including " + sources.join(", ");
  const group = (items: string[]) => ({
    stages: [
      { name: screen, rounds: [{ source: screen, type: "Recruiter" }] },
      { name: "virtual on-site", rounds: items.map(source => ({ source, type: "Other" })) },
    ],
  });
  for (const suffix of [". Each round is 60 minutes.", ", each sixty minutes. The total is five rounds."]) {
    const draft = resolveProcess(description + suffix, group(sources));
    expect(draft?.stages.map(stage => stage.interviews.map(row => row.minutes))).toEqual([
      [30], [60, 60, 60, 60, 60, 60],
    ]);
    expect(draft?.notes.join(" ")).toContain("Check the count");
  }
  const omitted = resolveProcess(description, group(sources.slice(1)));
  expect(omitted?.notes.join(" ")).toContain("missing");
  expect(omitted?.stages[0].interviews[0].minutes).toBe(30);
  for (const source of ["two business partners on one panel", "two leadership interviewers on one panel"]) {
    const result = resolveProcess("Onsite: " + source, {
      stages: [{ name: "Onsite", rounds: [{ source, type: "Other" }] }],
    });
    expect(result?.stages[0].interviews).toHaveLength(1);
  }
});

test("round totals preserve individual times and missing onsite rounds keep their group time", () => {
  const groups = [
    "two system design rounds",
    "two leadership rounds",
    "one business partner round",
    "one project deep dive",
  ];
  const onsite = groups.slice(0, 3).join(", ") + " and " + groups[3];
  for (const recruiter of ["Recruiter screen about thirty minutes", "Recruiter screen 30 min"]) {
    const screen = recruiter.includes("about") ? "Recruiter screen" : recruiter;
    const draft = (items: string[]) => ({
      stages: [
        { name: "Recruiter screen", rounds: [{ source: screen, type: "Recruiter" }] },
        { name: "Onsite", rounds: items.map(source => ({ source, type: "Other" })) },
      ],
    });
    const list = recruiter + ", then Onsite:\n- " + groups.join("\n- ");
    for (const suffix of [". Each round is 60 minutes.", ", each sixty minutes"]) {
      for (const partial of [true, false]) {
        const full = resolveProcess(list + suffix, draft(groups), partial);
        expect(full?.stages.flatMap(stage => stage.interviews.map(row => row.minutes)))
          .toEqual([30, 60, 60, 60, 60, 60, 60]);
      }
      for (const missing of [0, 1, 3]) {
        const omitted = resolveProcess(list + suffix, draft(groups.filter((_, i) => i !== missing)));
        expect(omitted?.stages[1].interviews.map(row => row.minutes))
          .toEqual(missing === 3 ? [60, 60, 60, 60, 60] : [60, 60, 60, 60]);
        expect(omitted?.notes.join(" ")).toContain("missing");
      }
    }
    for (const heading of [
      "a total of five rounds",
      "a total of 5 different rounds of interview",
      "five rounds total",
      "5 interviews in total",
      "five different rounds of interview in total",
      "5 different rounds of interviews total",
    ]) {
      for (const intro of ["Onsite with ", "Onsite: "]) {
        const description = recruiter + ", then " + intro + heading + ", including " + onsite + ", each sixty minutes";
        for (const partial of [true, false]) {
          const result = resolveProcess(description, draft(groups), partial);
          expect(result?.stages.flatMap(stage => stage.interviews.map(row => row.minutes)))
            .toEqual([30, 60, 60, 60, 60, 60, 60]);
          if (!partial) expect(result?.notes.join(" ")).toContain("Check the count");
        }
      }
    }
    for (const total of [
      "Five rounds in total.",
      "Five different rounds of interview in total.",
      "Five rounds total.",
      "5 interviews total.",
      "The stated total of five.",
      "The stated total of five conflicts with the six listed.",
      "5 interviews in total.",
    ]) {
      for (const time of [", each sixty minutes.", ", 60 minutes each.", ". Each round is 60 minutes."]) {
        const description = recruiter + ", then Onsite: " + onsite + time + " " + total;
        const full = resolveProcess(description, draft(groups));
        expect(full?.stages.flatMap(stage => stage.interviews.map(row => row.minutes)))
          .toEqual([30, 60, 60, 60, 60, 60, 60]);
        expect(full?.notes.join(" ")).toContain("Check the count");
        const omitted = resolveProcess(description, draft(groups.slice(0, 3)));
        expect(omitted?.stages.flatMap(stage => stage.interviews.map(row => row.minutes)))
          .toEqual([30, 60, 60, 60, 60, 60]);
        expect(omitted?.notes.join(" ")).toContain("missing");
      }
    }
  }
});

test("group estimates never supply individual interview durations", () => {
  const recruiter = { name: "Recruiter", rounds: [{ source: "Recruiter", type: "Recruiter" }] };
  for (const [text, sources] of [
    ["two coding rounds", ["two coding rounds"]],
    ["two coding rounds", ["coding rounds"]],
    ["Coding and Design", ["Coding", "Design"]],
  ] as const) {
    const rounds = sources.map(source => ({ source, type: "Other" }));
    for (const heading of ["Onsite: ", ""]) {
      const stage = { name: heading ? "Onsite" : sources[0], rounds };
      const draft = { stages: [recruiter, stage] };
      const description = "Recruiter about thirty minutes, then " + heading + text;
      for (const partial of [true, false]) {
        for (const amount of ["60", "sixty"]) {
          const result = resolveProcess(description + ", about " + amount + " minutes.", draft, partial);
          expect(result?.stages.flatMap(item => item.interviews.map(row => row.minutes)))
            .toEqual([30, undefined, undefined]);
          expect(result?.notes.join(" ")).toContain("Check the duration");
        }
        const each = resolveProcess(description + ", each sixty minutes.", draft, partial);
        expect(each?.stages[1].interviews.map(row => row.minutes)).toEqual([60, 60]);
      }
    }
  }
});

test("line breaks and interview introductions preserve scoped estimates", () => {
  const screen = "Recruiter screen";
  const stages = [
    { name: screen, rounds: [{ source: screen, type: "Recruiter" }] },
    { name: "Virtual onsite", rounds: [{ source: "two system design rounds", type: "System design" }] },
  ];
  for (const [intro, estimate, separator] of [
    ["", "thirty", "\n"],
    ["", "30", "\r\n"],
    ["An interview starts with a ", "thirty", ", then "],
    ["An interview start with a ", "thirty", ", then "],
  ]) {
    const text = intro + screen + " about " + estimate + " minutes" + separator +
      "Virtual onsite: two system design rounds, each sixty minutes";
    for (const partial of [true, false]) {
      const result = resolveProcess(text, { stages }, partial);
      expect(result?.stages.flatMap(stage => stage.interviews.map(row => row.minutes))).toEqual([30, 60, 60]);
      expect(result?.notes).toEqual([expect.stringContaining("Confirm the estimate")]);
    }
  }
  const missing = resolveProcess("An interview starts with a Coding interview, then " + screen, {
    stages: [stages[0]],
  });
  expect(missing?.notes.join(" ")).toContain("missing");
});

test("ordering labels and introductory text preserve individual recruiter estimates", () => {
  const screen = { name: "Recruiter screen", rounds: [{ source: "Recruiter screen", type: "Recruiter" }] };
  const onsite = { name: "virtual onsite", rounds: [{ source: "two system design rounds", type: "System design" }] };
  const text = "Recruiter screen about thirty minutes, then virtual onsite with two system design rounds, each sixty minutes";
  for (const partial of [true, false]) {
    for (const intro of ["First, ", "1st, ", "To start, "]) {
      const result = resolveProcess(intro + text, { stages: [screen, onsite] }, partial);
      expect(result?.stages.flatMap(stage => stage.interviews.map(row => row.minutes))).toEqual([30, 60, 60]);
      expect(result?.notes).toEqual([expect.stringContaining("Confirm the estimate")]);
    }
    expect(resolveProcess("Second, " + text, { stages: [screen, onsite] }, partial)).toBeUndefined();
  }
});

test("source coordination and multiplicity determine estimate scope across stage layouts", () => {
  const stage = (name: string, ...sources: string[]) => ({
    name, rounds: sources.map(source => ({ source, type: "Other" })),
  });
  for (const partial of [true, false]) {
    for (const [text, screen] of [
      ["Phone: Recruiter screen", stage("Phone", "Recruiter screen")],
      ["one recruiter screen", stage("one recruiter screen", "one recruiter screen")],
      ["one recruiter screen", stage("recruiter screen", "recruiter screen")],
    ] as const) {
      const result = resolveProcess(text + " about thirty minutes", { stages: [screen] }, partial);
      expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual([30]);
      expect(result?.notes.join(" ")).toContain("Confirm the estimate");
    }
    for (const [coding, design, expected] of [
      ["Coding", "Design", [undefined, undefined]],
      ["Coding 45 min", "two design rounds", [45, undefined, undefined]],
    ] as const) {
      for (const amount of ["sixty", "60"]) {
        const text = coding + " and " + design + ", about " + amount + " minutes";
        for (const [description, stages] of [
          ["Onsite: " + text, [stage("Onsite", coding, design)]],
          [text, [stage("Coding", coding), stage(design, design)]],
        ] as const) {
          const result = resolveProcess(description, { stages }, partial);
          expect(result?.stages.flatMap(item => item.interviews.map(row => row.minutes))).toEqual(expected);
          expect(result?.notes.join(" ")).toContain("Check the duration");
        }
      }
    }
  }
});

test("an attached estimate and a separate literal time can share a sentence", () => {
  const screen = { name: "Recruiter screen", rounds: [{ source: "Recruiter screen", type: "Recruiter" }] };
  const coding = { source: "Coding 45 min", type: "Coding" };
  const onsite = { name: "Onsite", rounds: [coding, { source: "Design", type: "Other" }] };
  const draft = { stages: [screen, onsite] };
  for (const amount of ["thirty", "30"]) {
    const recruiter = "Recruiter screen about " + amount + " minutes";
    const text = recruiter + ", then Onsite: Coding 45 min and Design, each sixty minutes";
    for (const partial of [true, false]) {
      const result = resolveProcess(text, draft, partial);
      expect(result?.stages.flatMap(stage => stage.interviews.map(row => row.minutes))).toEqual([30, 45, 60]);
      expect(result?.notes.join(" ")).toContain("Confirm the estimate");
    }
    const reversed = resolveProcess("Coding 45 min, then " + recruiter, {
      stages: [{ name: "Coding", rounds: [coding] }, screen],
    });
    expect(reversed?.stages.map(stage => stage.interviews[0].minutes)).toEqual([45, 30]);
    for (const suffix of ["?", ". The stated total of five hours.", ". Total 60 minutes."])
      expect(resolveProcess(recruiter + ", then Onsite: Coding 45 min and Design" + suffix, draft)).toBeUndefined();
  }
});

test("count expansion cannot turn ordered interviews into a parallel stage", () => {
  for (const source of ["two coding rounds", "coding rounds"]) {
    const draft = { stages: [{ name: "Onsite", rounds: [{ source, type: "Coding" }] }] };
    const text = "Onsite: two coding rounds";
    expect(resolveProcess(text, draft)?.stages[0].interviews).toHaveLength(2);
    for (const suffix of [
      " in sequence",
      " one at a time",
      " consecutively",
      ", first technical, second behavioral",
      ", 1st technical, 2nd behavioral",
    ])
      expect(resolveProcess(text + suffix, draft)).toBeUndefined();
    const ordered = source + ", first technical";
    expect(resolveProcess(text + ", first technical", {
      stages: [{ name: "Onsite", rounds: [{ source: ordered, type: "Coding" }] }],
    })).toBeUndefined();
  }
});

test("a shared onsite duration ends before the next stage", () => {
  const onsite = {
    name: "Onsite",
    rounds: ["Coding", "Design"].map(source => ({ source, type: "Other" })),
  };
  const manager = { name: "Manager", rounds: [{ source: "Manager 30 min", type: "Other" }] };
  for (const time of ["each 60 minutes", "sixty minutes each", "each round lasts sixty minutes"]) {
    for (const transition of [", then ", ", followed by ", ". "]) {
      const description = "Onsite: Coding and Design, " + time + transition + "Manager 30 min";
      for (const partial of [true, false]) {
        const result = resolveProcess(description, { stages: [onsite, manager] }, partial);
        expect(result?.stages.map(stage => stage.interviews.map(row => row.minutes)))
          .toEqual([[60, 60], [30]]);
      }
    }
  }
  const unrelated = resolveProcess("Onsite: Coding and Design, then Manager 30 min", {
    stages: [onsite, manager],
  });
  expect(unrelated?.stages[0].interviews.map(row => row.minutes)).toEqual([undefined, undefined]);
});

test("sentence-wide uncertainty applies across stage transitions", () => {
  const coding = { name: "Coding", rounds: [{ source: "Coding 45 min", type: "Coding" }] };
  const design = { name: "Design", rounds: [{ source: "Design", type: "Other" }] };
  for (const transition of [", then ", ", followed by "]) {
    for (const partial of [true, false]) {
      expect(resolveProcess("Coding 45 min" + transition + "Design, all times approximate",
        { stages: [coding, design] }, partial)).toBeUndefined();
      expect(resolveProcess("Both durations are estimates: Design" + transition + "Coding 45 min",
        { stages: [design, coding] }, partial)).toBeUndefined();
    }
  }
});

test("count sentences and shared times belong to the same grounded stage", () => {
  const phone = { name: "Phone", rounds: [{ source: "Recruiter", type: "Recruiter" }] };
  const recruiter = { name: "Recruiter screen", rounds: [{ source: "Recruiter screen 30 min", type: "Recruiter" }] };
  const onsite = {
    name: "Onsite",
    rounds: ["Coding", "Design"].map(source => ({ source, type: "Other" })),
  };
  const manager = { name: "Manager", rounds: [{ source: "Manager 45 min", type: "Other" }] };
  for (const separator of [". ", "\n", ", then "]) {
    const text = "Phone: Recruiter" + separator + "Onsite: Coding and Design. ";
    const stages = [phone, onsite];
    expect(resolveProcess(text + "Two rounds in total.", { stages })?.notes).toEqual([]);
    const conflict = resolveProcess(text + "Three rounds in total.", { stages });
    expect(conflict?.notes).toEqual([expect.stringContaining("3 rounds for Onsite")]);
  }
  for (const duration of ["Each round is 60 minutes", "Sixty minutes each"]) {
    const group = "Recruiter screen 30 min, then Onsite: Coding and Design. ";
    const text = group + "Two rounds in total. " + duration;
    const conflict = resolveProcess(group + "The stated total of three conflicts with the two listed. " + duration, {
      stages: [recruiter, onsite],
    });
    expect(conflict?.stages[1].interviews.map(row => row.minutes)).toEqual([60, 60]);
    expect(conflict?.notes.join(" ")).toContain("Check the count");
    for (const partial of [true, false]) {
      const last = resolveProcess(text + ".", { stages: [recruiter, onsite] }, partial);
      expect(last?.stages.flatMap(stage => stage.interviews.map(row => row.minutes))).toEqual([30, 60, 60]);
      const middle = resolveProcess(text + ", then Manager 45 min", { stages: [recruiter, onsite, manager] }, partial);
      expect(middle?.stages.flatMap(stage => stage.interviews.map(row => row.minutes))).toEqual([30, 60, 60, 45]);
    }
  }
});

test("duration verbs preserve grouped rounds and estimated headings qualify their times", () => {
  for (const sources of [["Coding", "Design"], ["two coding rounds"], ["coding rounds"]]) {
    const draft = { stages: [{ name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) }] };
    const group = sources.length === 2 ? "Onsite: Coding and Design" : "Onsite: two coding rounds";
    for (const partial of [true, false]) {
      for (const time of [", both last sixty minutes", " last 60 minutes", ", each 60 minutes"]) {
        const exact = resolveProcess(group + time, draft, partial);
        expect(exact?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60]);
        expect(exact?.notes).toEqual([]);
        const estimate = resolveProcess("Estimated durations:\n" + group + time, draft, partial);
        expect(estimate?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60]);
        expect(estimate?.notes.join(" ")).toContain("The original estimate for Onsite was about 60 minutes per round. Confirm the estimate.");
      }
      expect(resolveProcess(group + ", first technical, last behavioral", draft, partial)).toBeUndefined();
    }
  }
});

test("a later group cannot supply minutes to rows before a timed pair", () => {
  const sources = ["Coding", "two design rounds", "two leadership rounds"];
  const text = "Onsite: Coding, two design rounds, both last sixty minutes, and two leadership rounds, each 45 minutes";
  for (const [count, partial] of [[2, true], [3, true], [3, false]] as const) {
    const rounds = sources.slice(0, count).map(source => ({ source, type: "Other" }));
    const result = resolveProcess(text, { stages: [{ name: "Onsite", rounds }] }, partial);
    expect(result?.stages[0].interviews.map(row => row.minutes))
      .toEqual(count === 2 ? [undefined, 60, 60] : [undefined, 60, 60, 45, 45]);
  }
});

test("successive counted groups keep their own shared durations as quotes arrive", () => {
  const recruiter = { name: "Recruiter", rounds: [{ source: "Recruiter 30 min", type: "Recruiter" }] };
  const rounds = ["two coding rounds", "two design rounds"].map(source => ({ source, type: "Other" }));
  for (const first of ["each 45 minutes", "forty-five minutes each"]) {
    const description = "Recruiter 30 min, then Onsite: two coding rounds, " + first + ", and two design rounds, each 60 minutes";
    for (const [count, partial] of [[1, true], [2, true], [2, false]] as const) {
      const onsite = { name: "Onsite", rounds: rounds.slice(0, count) };
      const result = resolveProcess(description, { stages: [recruiter, onsite] }, partial);
      expect(result?.stages[1].interviews.map(row => row.minutes))
        .toEqual(count === 1 ? [45, 45] : [45, 45, 60, 60]);
      expect(result?.notes).toEqual([]);
    }
  }
});

test("duration verbs with uncertain times leave grounded rows editable", () => {
  const rounds = ["Coding", "Design"].map(source => ({ source, type: "Other" }));
  for (const partial of [true, false]) {
    for (const time of [
      "both last about sixty minutes",
      "both last around 60 minutes",
      "both last about an hour",
      "both last roughly 1 hr",
      "each 2 hours",
    ]) {
      const result = resolveProcess("Onsite: Coding and Design, " + time, {
        stages: [{ name: "Onsite", rounds }],
      }, partial);
      expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual([undefined, undefined]);
      expect(result?.notes.join(" ")).toContain("The original description was unclear about timing for Onsite. Check the duration.");
    }
  }
});

test("omitted timed groups never lend their minutes to the returned interviews", () => {
  const sources = ["two leadership rounds", "one project deep dive"];
  const onsite = { name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) };
  for (const screen of ["Recruiter screen about thirty minutes", "Recruiter screen 30 min"]) {
    const source = screen.includes("about") ? "Recruiter screen" : screen;
    const recruiter = { name: "Recruiter screen", rounds: [{ source, type: "Recruiter" }] };
    for (const index of [0, 1, 2]) {
      const items = [...sources];
      items.splice(index, 0, "two system design rounds (45 min)");
      const description = screen + ", then Onsite: " + items.slice(0, 2).join(", ") + " and " + items[2];
      for (const partial of [true, false]) {
        const result = resolveProcess(description, { stages: [recruiter, onsite] }, partial);
        expect(result?.stages.flatMap(stage => stage.interviews.map(row => row.minutes)))
          .toEqual([30, undefined, undefined, undefined]);
        if (!partial) expect(result?.notes.join(" ")).toContain("missing");
      }
    }
  }
});

test("an interview total between stages is not a missing interview", () => {
  const onsite = { name: "Onsite", rounds: ["Coding", "Design"].map(source => ({ source, type: "Other" })) };
  const manager = { name: "Manager", rounds: [{ source: "Manager 45 min", type: "Other" }] };
  const draft = { stages: [onsite, manager] };
  for (const total of ["Two interviews in total.", "The total is two interviews."]) {
    const text = "Onsite: Coding and Design. " + total + " Manager 45 min";
    expect(resolveProcess(text, draft)?.notes).toEqual([]);
  }
});

test("omitting a counted group also omits its own per-round suffix", () => {
  const recruiter = { name: "Recruiter", rounds: [{ source: "Recruiter 30 min", type: "Recruiter" }] };
  const groups = ["two coding rounds", "two design rounds", "two leadership rounds"];
  for (const time of ["each 45 minutes", "forty-five minutes each"]) {
    const clauses = [groups[0] + ", " + time, groups[1] + ", each 60 minutes", groups[2] + ", 30 minutes each"];
    for (const [length, omitted, expected] of [
      [2, 0, [60, 60]],
      [2, 1, [45, 45]],
      [3, 1, [45, 45, 30, 30]],
    ] as const) {
      const rounds = groups.slice(0, length).filter((_, i) => i !== omitted)
        .map(source => ({ source, type: "Other" }));
      for (const heading of ["Onsite: ", ""]) {
        const description = "Recruiter 30 min, then " + heading + clauses.slice(0, length).join(", and ");
        const stage = { name: heading ? "Onsite" : rounds[0].source, rounds };
        for (const partial of [true, false]) {
          const result = resolveProcess(description, { stages: [recruiter, stage] }, partial);
          expect(result?.stages[1].interviews.map(row => row.minutes)).toEqual(expected);
          if (!partial) expect(result?.notes.join(" ")).toContain("missing");
        }
      }
    }
  }
});

test("an omitted round's shared time separates earlier rows from later durations", () => {
  for (const partial of [true, false]) {
    for (const [heading, time] of [["", "each sixty minutes"], ["Onsite: ", "60 minutes each"]]) {
      for (const extra of ["", ", and Recruiter, 30 minutes each"]) {
        const sources = ["Coding", "Leadership"];
        if (extra) sources.push("Recruiter");
        const rounds = sources.map(source => ({ source, type: "Other" }));
        const result = resolveProcess(
          heading + "Coding and Design, " + time + ", and Leadership, 45 minutes each" + extra,
          { stages: [{ name: heading ? "Onsite" : "Coding", rounds }] },
          partial,
        );
        expect(result?.stages[0].interviews.map(row => row.minutes))
          .toEqual(extra ? [undefined, 45, 30] : [undefined, 45]);
        expect(result?.notes.join(" ")).toContain("Check the duration");
        if (!partial) expect(result?.notes.join(" ")).toContain("missing");
      }
    }
  }
});

test("timing inside omitted rounds blocks later allocations to earlier rows", () => {
  for (const partial of [true, false]) {
    for (const omitted of [
      "Design last 60 minutes",
      "Design last sixty minutes",
      "Design (60 min)",
      "Behavioral (60 min)",
      "Behavioral last sixty minutes",
    ]) {
      const text = "Onsite: Coding and " + omitted;
      for (const [tail, sources, expected] of [
        ["", ["Coding"], [undefined]],
        [", and Leadership, 45 minutes each", ["Coding"], [undefined]],
        [", and Leadership, 45 minutes each", ["Coding", "Leadership"], [undefined, 45]],
      ] as const) {
        const rounds = sources.map(source => ({ source, type: "Other" }));
        const result = resolveProcess(text + tail, { stages: [{ name: "Onsite", rounds }] }, partial);
        expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual(expected);
        expect(result?.notes.join(" ")).toContain("Check the duration");
        if (!partial) expect(result?.notes.join(" ")).toContain("missing");
      }
    }
  }
});

test("omitted interview labels account for attached times alongside a timed recruiter", () => {
  const recruiter = { name: "Recruiter", rounds: [{ source: "Recruiter 30 min", type: "Recruiter" }] };
  const rounds = ["Coding", "Leadership"].map(source => ({ source, type: "Other" }));
  const draft = { stages: [recruiter, { name: "Onsite", rounds }] };
  const intro = "Recruiter 30 min, then Onsite: ";
  for (const label of ["Behavioral", "Technical", "Cross-functional", "Other"]) {
    for (const [text, expected] of [
      [label + " (60 min), Coding and Leadership, 45 minutes each", [30, 45, 45]],
      ["Coding and " + label + " (60 min), and Leadership, 45 minutes each", [30, undefined, 45]],
      ["Coding and Leadership, " + label + " (60 min)", [30, undefined, undefined]],
    ] as const) {
      for (const partial of [true, false]) {
        const result = resolveProcess(intro + text, draft, partial);
        expect(result?.stages.flatMap(stage => stage.interviews.map(row => row.minutes))).toEqual(expected);
        if (!partial) expect(result?.notes.join(" ")).toContain("missing");
      }
    }
  }
  expect(resolveProcess(intro + "Coding, 60 min, and Leadership, 45 minutes each", draft)).toBeUndefined();
});

test("counted phrases supply their own stage and scoped time without a heading", () => {
  const screen = { name: "Recruiter screen", rounds: [{ source: "Recruiter screen", type: "Recruiter" }] };
  const description = "Recruiter screen about thirty minutes, then two system design rounds, each sixty minutes";
  for (const source of ["two system design rounds", "system design rounds"]) {
    const first = { source, type: "System design" };
    const stage = { name: source, rounds: [first] };
    for (const partial of [true, false]) {
      const draft = { stages: [screen, stage] };
      const result = resolveProcess(description, draft, partial);
      expect(result?.stages.map(item => item.interviews.map(row => row.minutes))).toEqual([[30], [60, 60]]);
      expect(resolveProcess(description + " in sequence", draft, partial)).toBeUndefined();
      const longer = resolveProcess(description + ", and two coding rounds, each 45 minutes", {
        stages: [screen, { ...stage, rounds: [first, { source: "two coding rounds", type: "Coding" }] }],
      }, partial);
      expect(longer?.stages[1].interviews.map(row => row.minutes)).toEqual([60, 60, 45, 45]);
    }
  }
});

test("unlabelled groups apply each time only to the rounds in its scope", () => {
  const rounds = ["Coding", "Design", "Leadership"].map(source => ({ source, type: "Other" }));
  for (const partial of [true, false]) {
    const pair = { stages: [{ name: "Coding", rounds: rounds.slice(0, 2) }] };
    const text = "Coding and Design, each sixty minutes";
    expect(resolveProcess(text, pair, partial)?.stages[0].interviews.map(row => row.minutes))
      .toEqual([60, 60]);
    const all = resolveProcess(text + ", and Leadership, 45 minutes each", {
      stages: [{ name: "Coding", rounds }],
    }, partial);
    expect(all?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60, 45]);
  }
});

test("unresolved per-round ranges keep verified rows and unrelated literal times", () => {
  const recruiter = { name: "Recruiter", rounds: [{ source: "Recruiter 30 min", type: "Recruiter" }] };
  const rounds = ["Coding", "Design"].map(source => ({ source, type: "Other" }));
  const onsite = { name: "Onsite", rounds };
  for (const partial of [true, false]) {
    for (const suffix of ["each 45 to 60 minutes", "45 to 60 minutes each", "each 45–60 minutes"]) {
      const text = "Onsite: Coding and Design, " + suffix;
      for (const withScreen of [true, false]) {
        const result = resolveProcess(withScreen ? "Recruiter 30 min, then " + text : text, {
          stages: withScreen ? [recruiter, onsite] : [onsite],
        }, partial);
        expect(result?.stages.flatMap(stage => stage.interviews.map(row => row.minutes)))
          .toEqual(withScreen ? [30, undefined, undefined] : [undefined, undefined]);
        expect(result?.notes.join(" ")).toContain("Check the duration");
      }
      const longer = resolveProcess("Recruiter 30 min, then " + text + ", and Leadership, each 30 minutes", {
        stages: [recruiter, { ...onsite, rounds: [...rounds, { source: "Leadership", type: "Other" }] }],
      }, partial);
      expect(longer?.stages[1].interviews.map(row => row.minutes)).toEqual([undefined, undefined, 30]);
    }
  }
  expect(resolveProcess("Recruiter 30 min, then Onsite: Coding and Design, 45 minutes", {
    stages: [recruiter, onsite],
  })).toBeUndefined();
});

test("a count before a duration expands the same full and shortened quotes", () => {
  for (const partial of [true, false]) {
    for (const time of ["45-minute", "45 to 60-minute"]) {
      const phrase = "two " + time + " coding rounds";
      for (const source of [phrase, time + " coding rounds", "coding rounds"]) {
        const round = { source, type: "Coding" };
        const result = resolveProcess("Onsite: " + phrase, {
          stages: [{ name: "Onsite", rounds: [round] }],
        }, partial);
        const rows = result?.stages[0].interviews;
        expect(rows?.map(row => row.name)).toEqual(["coding rounds", "coding rounds"]);
        if (time === "45-minute") {
          expect(rows?.map(row => row.minutes)).toEqual([45, 45]);
        } else {
          expect(rows?.map(row => row.minutes)).toEqual([undefined, undefined]);
          expect(result?.notes.join(" ")).toContain("Check the duration");
        }
      }
    }
  }
});

test("embedded times stay with counted rounds across omitted and shortened quotes", () => {
  const text = "Recruiter 30 min, then Onsite: two 45-minute coding rounds and two 60-minute design rounds";
  const recruiter = { name: "Recruiter", rounds: [{ source: "Recruiter 30 min", type: "Recruiter" }] };
  const coding = { source: "coding rounds", type: "Coding" };
  const design = { source: "design rounds", type: "Other" };
  for (const [rounds, times] of [
    [[coding], [45, 45]],
    [[design], [60, 60]],
    [[coding, design], [45, 45, 60, 60]],
  ] as const) {
    const result = resolveProcess(text, { stages: [recruiter, { name: "Onsite", rounds }] });
    expect(result?.stages[1].interviews.map(row => row.minutes)).toEqual(times);
    if (rounds.length === 1) expect(result?.notes.join(" ")).toContain("missing");
  }
});

test("shared times skip every copy of a round with an unresolved range", () => {
  const coding = "two 45 to 60-minute coding rounds";
  const design = "two design rounds";
  for (const source of [coding, "coding rounds"]) {
    const rounds = [
      { source, type: "Coding" },
      { source: design, type: "System design" },
    ];
    const text = "Onsite: " + coding + " and " + design + ", each ninety minutes";
    for (const partial of [true, false]) {
      const final = resolveProcess(text, { stages: [{ name: "Onsite", rounds }] }, partial);
      expect(final?.stages[0].interviews.map(row => row.minutes))
        .toEqual([undefined, undefined, 90, 90]);
      expect(final?.notes.join(" ")).toContain("Check the duration");
      const longer = resolveProcess(text + ", and Leadership, 30 minutes each", {
        stages: [{ name: "Onsite", rounds: [...rounds, { source: "Leadership", type: "Other" }] }],
      }, partial);
      expect(longer?.stages[0].interviews.map(row => row.minutes))
        .toEqual([undefined, undefined, 90, 90, 30]);
      expect(longer?.notes.join(" ")).toContain("Check the duration");
    }
  }
});

test("omitted named interviews are flagged at every position without reordering rows", () => {
  const text = "Onsite: Coding, Design and Leadership, each sixty minutes";
  const names = ["Coding", "Design", "Leadership"];
  const draft = (sources: string[]) => ({
    stages: [{ name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) }],
  });
  for (const missing of names) {
    const kept = names.filter(name => name !== missing);
    const partial = resolveProcess(text, draft(kept), true);
    expect(partial?.stages[0].interviews.map(row => row.name)).toEqual(kept);
    expect(partial?.notes).toEqual([]);
    const result = resolveProcess(text, draft(kept));
    expect(result?.stages[0].interviews.map(row => [row.name, row.minutes]))
      .toEqual(kept.map(name => [name, 60]));
    expect(result?.notes.join(" ")).toContain("missing");
    expect(resolveProcess(text, draft([...kept].reverse()))).toBeUndefined();
  }
  expect(resolveProcess(text, draft(names))?.notes).toEqual([]);
  expect(resolveProcess("Onsite: Coding, then Design and Leadership", draft(["Design", "Leadership"])))
    .toBeUndefined();
});

test("shortened counted quotes cannot bypass budgets or unverified times", () => {
  const phrase = "two 45-minute coding rounds";
  const group = "Onsite: " + phrase;
  const recruiter = { name: "Recruiter", rounds: [{ source: "Recruiter", type: "Recruiter" }] };
  const manager = { name: "Manager", rounds: [{ source: "Manager", type: "Other" }] };
  for (const source of [phrase, "45-minute coding rounds", "coding rounds"]) {
    const stage = { name: "Onsite", rounds: [{ source, type: "Coding" }] };
    const draft = { stages: [stage] };
    for (const partial of [true, false]) {
      expect(resolveProcess(group, draft, partial)?.stages[0].interviews.map(row => row.minutes))
        .toEqual([45, 45]);
      expect(resolveProcess(group + ". Total 60 minutes.", draft, partial)).toBeUndefined();
      expect(resolveProcess("Recruiter 20 min, then " + group, {
        stages: [recruiter, stage],
      }, partial)).toBeUndefined();
      expect(resolveProcess(group + ", 20 min, then Manager", {
        stages: [stage, manager],
      }, partial)).toBeUndefined();
      const later = { name: "Onsite", rounds: [{ source: "Design", type: "Other" }, ...stage.rounds] };
      expect(resolveProcess("Onsite: Design, " + phrase + ". Total 60 minutes.", {
        stages: [later],
      }, partial)).toBeUndefined();
    }
    expect(resolveProcess(group + ". 60 minutes.", draft)).toBeUndefined();
  }
});

test("process progress stops at closed rounds across provider chunk boundaries", () => {
  const task = { kind: "process" as const, description: "Onsite: Coding and Design, then Manager" };
  const coding = { source: "Coding", type: "Coding" };
  const design = { source: "Design", type: "System design" };
  const onsite = { name: "Onsite", rounds: [coding, design] };
  const manager = { name: "Manager", rounds: [{ source: "Manager", type: "Other" }] };
  const first = { stages: [{ ...onsite, rounds: [coding] }] };
  const pair = { stages: [onsite] };
  const full = { stages: [onsite, manager] };
  const events: unknown[] = [];
  const emit = project(task, event => events.push(event));
  const firstRow = JSON.stringify(first).slice(0, -4);
  const firstStage = JSON.stringify(pair).slice(0, -2);
  emit(firstRow.slice(0, -1));
  expect(events).toEqual([]);
  emit(firstRow + ',{"source":"Des');
  expect(events).toEqual([{ type: "process", draft: first }]);
  emit(firstRow + "," + JSON.stringify(design).slice(0, -1));
  expect(events).toHaveLength(1);
  emit(firstStage + ',{"name":"Man');
  expect(events.at(-1)).toEqual({ type: "process", draft: pair });
  emit(firstStage + ',{"name":"Manager","rounds":[{"source":"Manager","type":"Oth');
  expect(events).toHaveLength(2);
  emit(JSON.stringify(full));
  expect(events).toHaveLength(3);
  expect(events.at(-1)).toEqual({ type: "process", draft: full });
  for (const suffix of [
    ',{"name":"Manager","rounds":[{"source":"Man',
    ',{"rounds":[{"source":"Manager","type":"Other"}],"name":"Man',
  ]) {
    const projected: unknown[] = [];
    project(task, event => projected.push(event))(firstStage + suffix);
    expect(projected).toEqual([{ type: "process", draft: pair }]);
  }
  const invalid = { stages: [{ ...onsite, rounds: [coding, {}, design] }] };
  const rejected: unknown[] = [];
  project(task, event => rejected.push(event))(JSON.stringify(invalid));
  expect(rejected).toEqual([]);
  expect(validateCoach(task, invalid)).toBeUndefined();
});

test("braces in an unfinished field cannot close a progress row", () => {
  const events: unknown[] = [];
  const emit = project({ kind: "process", description: "Onsite: Coding and Design" }, event => events.push(event));
  const first = { name: "Onsite", rounds: [{ source: "Coding", type: "Coding" }] };
  const fragment = JSON.stringify({ stages: [first] }).slice(0, -4);
  emit(fragment + String.raw`,{"source":"Design","type":"System design","extra":"escaped \" } {`);
  expect(events).toEqual([{ type: "process", draft: { stages: [first] } }]);
});

test("dictated lists keep grounded qualifiers, repeated rounds and scoped estimates", () => {
  const [screen, onsite] = dictatedDraft.stages;
  for (const partial of [true, false]) {
    for (const shortened of [true, false]) {
      const stages = shortened ? [
        { ...screen, rounds: [{ source: screen.name, type: "Other" }] },
        { ...onsite, rounds: [
          ...onsite.rounds.slice(0, 2),
          { source: "Project Dive Deep", type: "Other" },
          { source: "cross team collaboration", type: "Cross-functional" },
        ] },
      ] : dictatedDraft.stages;
      const result = resolveProcess(dictation.description, { stages }, partial);
      const rows = result?.stages.flatMap(stage => stage.interviews);
      expect(rows?.map(row => row.minutes)).toEqual([30, 60, 60, 60, 60, 60]);
      expect(rows?.map(row => row.name)).toEqual([
        "recorded screening", "system designs", "system designs", "behavioral interview",
        "unclear, interview with Project Dive Deep", "cross team collaboration with XY or designer",
      ]);
      if (!partial) {
        expect(result?.notes.join(" ")).toContain("XY or designer");
        expect(result?.notes.join(" ")).toContain("about 60 minutes per round");
        expect(result?.notes.join(" ")).not.toContain("missing");
      }
    }
    for (const time of ["four mi sixty", "60 to 90", "600"]) {
      const text = dictation.description.replace("six mi sixty", time);
      const result = resolveProcess(text, dictatedDraft, partial);
      expect(result?.stages.flatMap(stage => stage.interviews.map(row => row.minutes)))
        .toEqual([30, undefined, undefined, undefined, undefined, undefined]);
      expect(result?.notes.join(" ")).toContain("Check the duration");
    }
  }
  const invented = dictation.description.replace("XY or designer", "designer");
  expect(resolveProcess(invented, dictatedDraft)).toBeUndefined();
  const alternate = dictation.description.replace("XY or designer", "Coding or Design");
  expect(resolveProcess(alternate, {
    stages: [screen, { ...onsite, rounds: onsite.rounds.slice(0, 3) }],
  })).toBeUndefined();
});

test("uncertain timing before a list never supplies an endpoint or erases other times", () => {
  const expected = [
    ["recruiter screen", "Recruiter", 30],
    ["system designs", "System design", undefined],
    ["system designs", "System design", undefined],
    ["behavior question", "Behavioral", undefined],
    ["project dive deep", "Other", undefined],
    ["cross functionality team interview with PM", "Cross-functional", undefined],
  ];
  for (const result of [
    resolveProcess(unclearDuration, listedDraft, true),
    resolveProcess(unclearDuration, listedDraft),
    recoverProcess(unclearDuration),
    recoverProcess(unclearDuration.replace("each one with thirty sixty minutes, ", "")),
    recoverProcess(unclearDuration.replace("thirty sixty", "30 to 60")),
  ]) {
    expect(result?.stages.flatMap(stage => stage.interviews.map(row => [row.name, row.type, row.minutes])))
      .toEqual(expected);
  }
  expect(resolveProcess(unclearDuration, listedDraft)?.notes.join(" ")).toContain("thirty sixty minutes");
  const timed = unclearDuration.replace("one project dive deep", "one project dive deep (45 min)");
  for (const [amount, shared] of [["thirty sixty", undefined], ["sixty", 60]] as const) {
    const result = recoverProcess(timed.replace("thirty sixty", amount));
    expect(result?.stages[1].interviews.map(row => row.minutes)).toEqual([shared, shared, shared, 45, shared]);
  }
  for (const text of [
    "Virtual onsite with five interviews",
    "Onsite: Coding or Design",
    unclearDuration.replace("five rounds", "six rounds"),
    unclearDuration.replace("one behavior question", "one unspecified"),
    unclearDuration.replace("two system designs", "two to three system designs"),
    unclearDuration.replace("one project dive deep", "skip one project dive deep"),
  ]) expect(recoverProcess(text)).toBeUndefined();
});

test("sentence lists retain named rounds, scoped times and participant alternatives", () => {
  const result = resolveProcess(sentenceList, sentenceDraft);
  expect(recoverProcess(sentenceList)).toEqual(result);
  expect(result?.stages[0]).toEqual({
    name: "Screening", interviews: [{ name: "Screening", type: "Other", minutes: 30 }],
  });
  const rows = result?.stages[1].interviews;
  expect(rows?.map(row => row.type)).toEqual([
    "System design", "System design", "Behavioral", "Behavioral", "Cross-functional", "Other",
  ]);
  expect(rows?.map(row => row.minutes)).toEqual(Array(6).fill(60));
  expect(rows?.[4].name).toContain("PM or designer");
  expect(rows?.[5].name).toBe("Product deep dive");
  const shortened = structuredClone(sentenceDraft);
  shortened.stages[1].rounds[3].source = "one inexperienced interview";
  expect(resolveProcess(sentenceList, shortened)?.stages).toEqual(result?.stages);
  expect(result?.notes).toContain("Description says five onsite rounds; six are listed. Review the draft.");
  const variant = sentenceList.replace("five", "six").replace("recorder screaming", "phone screen")
    .replace("thirty", "15").replace("sixty", "45").replace("this behavior", "behavioral")
    .replace("product", "project");
  const match = recoverProcess(variant);
  expect(match?.notes.join(" ")).not.toContain("onsite rounds");
  expect(match?.stages[1].interviews.at(-1)?.name).toBe("Project deep dive");
  expect(match?.stages.flatMap(stage => stage.interviews.map(row => row.minutes))).toEqual([15, 45, 45, 45, 45, 45, 45]);
  expect(recoverProcess(variant.replace("45", "30 60"))?.stages[1].interviews.map(row => row.minutes))
    .toEqual(Array(6).fill(undefined));
});

test("repeated shared declarations agree before a timed group is published", () => {
  const rounds = ["coding", "behavioral", "system design"].map(source => ({ source, type: "Other" }));
  for (const [second, minutes] of [
    ["Each round is sixty minutes", undefined], ["Each round is about sixty minutes", undefined], ["Each round is 30 minutes", 30],
    ["Each round will be sixty minutes", undefined], ["Each round will be 30 minutes", 30], ["Each round with sixty minutes", undefined],
    ["Each round is 45 minutes?", undefined], ["Each round is TBD", undefined], ["Each round is thirty sixty minutes", undefined],
    ["Each round is 45-60", undefined], ["Each round is 45 if available", undefined],
    ["Every interview lasts forty-five unless the panel runs late", undefined],
    ["Each round is 30 60 minutes", undefined], ["Each round will be about thirty sixty minutes", undefined],
    ["Sorry, 60 minutes", undefined], ["Actually about sixty minutes", undefined],
    ["Make that 45 unless the panel runs late", undefined],
    ["Actually, forty five provided the panel agrees", undefined],
    ["Make that 45 depending on availability", undefined],
    ["Actually, forty five if available", undefined],
    ["Actually, maybe 45 to 60 depending on the interviewer", undefined],
    ["Correction: between forty-five and sixty depending on availability", undefined],
    ["I meant 45-60 each on weekdays", undefined],
    ["Actually, 45 to 60 per round", undefined], ["Sorry, 45-60 each", undefined],
    ["Correction: between forty-five and sixty apiece", undefined],
    ["I meant forty five or sixty per interview", undefined], ["Actually, maybe 45 to 60 per round?", undefined],
    ["Actually, 45 per round", undefined], ["I meant forty five each", undefined],
    ["Correction: sixty apiece", undefined], ["Sorry, 45 per interview", undefined],
    ["Make that 45 minutes each", undefined], ["Actually, forty-five for each round", undefined],
    ["Actually, two engineers will attend", 30], ["Actually, 3 people will attend", 30],
    ["Actually, two panelists will attend", 30],
    ["Each interviewer asks a different question", 30], ["Every round covers a different topic", 30],
    ["Each interview is with a different engineer", 30], ["Every participant gets feedback", 30],
    ["We start at 10", 30], ["Make that 45 instead", undefined], ["I meant sixty", undefined],
    ["45 instead", undefined], ["Instead, forty five", undefined], ["Sorry, 45", undefined],
    ["Make that 45", undefined], ["Sorry, make that forty five", undefined],
    ["Actually, uh, sixty", undefined], ["Correction: forty-five", undefined],
    ["Or one hour", undefined], ["Make that 45 min", undefined],
    ["Actually, each round is sixty minutes", undefined],
    ["The recruiter says each round is sixty minutes", undefined],
    ["The hiring manager confirms each round is thirty minutes", 30],
    ["Wait a moment - every interview is 60 minutes", undefined],
    ["On second thought each round is thirty minutes", 30],
  ] as const) {
    const group = "Onsite: coding and behavioral. Each round is " +
      (second.startsWith("Sorry") ? "30 minutes, " : "thirty minutes. ") + second;
    for (const more of [false, true]) {
      const description = group + (more ? ", and system design, each 45 minutes." : second.endsWith("?") ? "" : ".");
      const draft = { stages: [{ name: "Onsite", rounds: rounds.slice(0, more ? 3 : 2) }] };
      const expected = more ? [minutes, minutes, 45] : [minutes, minutes];
      const prefixes: unknown[] = [];
      const emit = project({ kind: "process", description }, event => {
        if (event.type === "process") prefixes.push(event.draft);
      });
      const json = JSON.stringify(draft);
      for (const match of json.matchAll(/"type":"Other"\}/g)) emit(json.slice(0, match.index + match[0].length));
      expect(prefixes).toHaveLength(expected.length);
      for (const [index, prefix] of prefixes.entries()) {
        const rows = resolveProcess(description, prefix, true)?.stages[0].interviews;
        expect(rows?.map(row => row.minutes)).toEqual(index ? expected.slice(0, index + 1) : [undefined]);
      }
      for (const result of [resolveProcess(description, draft), recoverProcess(description)]) {
        expect(result?.stages[0].interviews.map(row => row.minutes)).toEqual(expected);
        if (!minutes) expect(result?.notes.join(" ")).toContain("Check the duration");
      }
    }
  }
});

test("a typed list keeps every counted round, focus note and shared time", () => {
  const [screen, onsite] = typedDraft.stages;
  const shortened = ["two system design", "2 behavioral interviews", "business partner", "In-experience interview"]
    .map((source, i) => ({ ...onsite.rounds[i], source }));
  for (const newline of ["\n", "\r\n"]) {
    const description = typedList.replace(/\n/g, newline);
    const results = [recoverProcess(description)];
    for (const name of [onsite.name, "virtual on-site 6 rounds", "virtual on-site 6 rounds each 60 mins"])
      for (const rounds of [onsite.rounds, shortened])
        for (const partial of [true, false])
          results.push(resolveProcess(description, { stages: [screen, { name, rounds }] }, partial));
    for (const result of results) {
      expect(result?.notes).toEqual([]);
      expect(result?.stages.map(stage => stage.name)).toEqual(["recruiter screen", "virtual on-site"]);
      expect(result?.stages[0].interviews.map(row => [row.name, row.minutes])).toEqual([["recruiter screen", 30]]);
      expect(result?.stages[1].interviews.map(row => row.name)).toEqual(typedRounds);
      expect(result?.stages[1].interviews.map(row => row.minutes)).toEqual(Array(6).fill(60));
    }
  }
});

test("a counted heading applies only certain per-round times", () => {
  const sources = ["Coding (Python)", "Design", "Leadership"];
  const resolve = (heading: string, names = sources, list = sources) => {
    const description = "30 min recruiter screen\nOnsite " + heading + "\n" + list.join("\n ");
    return resolveProcess(description, { stages: [
      typedDraft.stages[0],
      { name: "Onsite", rounds: names.map(source => ({ source, type: "Other" })) },
    ] });
  };
  const times = (...args: Parameters<typeof resolve>) =>
    resolve(...args)?.stages[1].interviews.map(row => row.minutes);
  for (const heading of ["3 rounds each 60 mins", "3 rounds, 60 min each", "with three rounds, each 1 hour",
    "(3 rounds, each 60 mins)", "- 3 interviews, each round is 60 minutes:",
    "3 rounds of 60 mins each", "3 rounds (60 mins each)", "3 rounds - 60 mins each", "3 rounds: 60 mins each",
    "3 rounds, 60 mins per round"])
    expect(times(heading)).toEqual([60, 60, 60]);
  for (const heading of ["3 rounds each 45-60 mins", "3 rounds each 1-2 hours", "3 rounds each 60 mins or 45 mins",
    "3 rounds of 45-60 mins each", "3 rounds (45 or 60 mins each)", "3 rounds, 45-60 mins per round"]) {
    expect(times(heading)).toEqual([undefined, undefined, undefined]);
    expect(resolve(heading)?.notes.join(" ")).toContain("Confirm the duration for Onsite");
  }
  expect(times("3 rounds")).toEqual([undefined, undefined, undefined]);
  expect(resolve("3 rounds each about 60 mins")?.notes.join(" ")).toContain("Confirm the estimate");
  for (const heading of ["3 rounds total 60 mins", "2-3 rounds each 60 mins", "no 3 rounds each 60 mins", "",
    "3 rounds of 60 mins", "3 rounds (60 mins total)", "3 rounds: 60 mins"])
    expect(resolve(heading)).toBeUndefined();
  const own = ["Coding (45 min)", "Design", "Leadership"];
  expect(times("3 rounds each 60 mins", own, own)).toEqual([45, 60, 60]);
  expect(resolve("4 rounds each 60 mins")?.notes.join(" ")).toContain("stated 4 rounds");
  expect(resolve("3 rounds each 60 mins", ["Coding (Python)", "Leadership"])?.notes.join(" ")).toContain("missing");
  // A numbered note may list the counted interviews, so never repeat it.
  const listed = ["two interviews (one coding, one design)", "Leadership"];
  expect(times("3 rounds each 60 mins", listed, listed)).toHaveLength(2);
});

test("a timed step omitted before a group is rejected", () => {
  const onsite = { name: "Onsite", rounds: ["Coding", "Design", "Leadership"].map(source => ({ source, type: "Other" })) };
  const list = "\nCoding\nDesign\nLeadership";
  const dictated = "Onsite with 3 rounds, each round is 60 minutes, including Coding, Design, Leadership";
  for (const [before, group] of [
    ["45 min take-home\n", "Onsite 3 rounds each 60 mins" + list],
    ["45 min take-home\n", "Onsite 3 rounds (60 mins each)" + list],
    ["45 min take-home. ", dictated],
  ]) {
    const screen = "30 min recruiter screen" + (group === dictated ? ". " : "\n");
    const stages = [typedDraft.stages[0], onsite];
    expect(rejectedProcess(screen + before + group, { stages })).toBe("timing");
    expect(resolveProcess(screen + group, { stages })?.stages[1].interviews.map(row => row.minutes)).toEqual([60, 60, 60]);
  }
});

test("times outside a group leave its per-round time intact", () => {
  const stages = [{ name: "Onsite", rounds: ["Coding", "Design", "Leadership"].map(source => ({ source, type: "Other" })) }];
  const dictated = "Onsite with 3 rounds, each round is 60 minutes, including Coding, Design, Leadership";
  for (const description of [
    dictated + ". Expect 2 hours of prep.",
    "The process takes 3 hours. " + dictated,
    "Onsite 3 rounds each 60 mins\nCoding\nDesign\nLeadership\nDecision within 48 hours",
  ])
    expect(resolveProcess(description, { stages })?.stages[0].interviews.map(row => row.minutes)).toEqual([60, 60, 60]);
});

test("focus notes under a counted heading do not trigger choice or order checks", () => {
  const reject = (heading: string, lines: string[], sources = lines) =>
    rejectedProcess(heading + "\n" + lines.join("\n"), {
      stages: [{ name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) }],
    });
  for (const heading of ["Onsite 2 rounds each 60 mins", "Onsite: 2 rounds"])
    for (const note of ["(PM or design)", "(first principles)", "(design, then code)", "(after an incident)",
      "(no coding)", "(no leetcode)", "(without IDE)", "(not a whiteboard)",
      "(skip-level)", "(skip level)", "(coding not required)", "(laptop not needed)"]) {
      const lines = ["Coding " + note, "Leadership"];
      for (const sources of [lines, ["Coding", "Leadership"]]) {
        const result = resolveProcess(heading + "\n" + lines.join("\n"), {
          stages: [{ name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) }],
        });
        expect(result?.stages[0].interviews.map(row => row.name)).toEqual(lines);
        expect(result?.notes).toEqual([]);
      }
    }
  const counted = "Onsite 2 rounds each 60 mins";
  for (const heading of [counted, "Onsite: 2 rounds"])
    for (const note of ["(cancelled)", "(canceled)", "(not required)", "(no longer happening)", "(isn’t needed)", "(skipped)",
      "(no longer part of the loop)", "(not part of the onsite)", "(won't be held)", "(isn't being held)",
      "(will not be required)", "(is not required)"])
      expect(reject(heading, ["Coding " + note, "Leadership"])).toBe("choice");
  expect(reject(counted, ["Coding (PM or design) or Design", "Leadership"])).toBe("choice");
  expect(reject(counted, ["Coding (30min or 45min)", "Leadership"])).toBeDefined();
  expect(reject(counted, ["Coding (Python)", "second Leadership"])).toBe("order");
  expect(reject(counted, ["Coding", "Design (PM or data)", "Leadership"], ["Coding", "Leadership"])).toBe("choice");
  expect(reject("Onsite:", ["Coding (PM or design)", "Leadership"])).toBe("choice");
  expect(reject("Onsite:", ["Coding (first principles)", "second Leadership"])).toBe("order");
});

test("local line recovery requires known interviews that match the stated count", () => {
  const list = "Onsite 3 rounds each 60 mins\n";
  expect(recoverProcess(list + "- coding\n- system design\n- behavioral")?.stages[0].interviews).toHaveLength(3);
  for (const rest of ["coding\nsystem design", "coding\nsystem design\nbehavioral\nhiring manager call",
    "coding\nsystem design\nlunch", "coding\nsystem design or behavioral\nbehavioral"])
    expect(recoverProcess(list + rest)).toBeUndefined();
  expect(recoverProcess("Onsite\ncoding")).toBeUndefined();
});

test("a rejected draft reports a fixed cause without agent text", () => {
  const cause = (description: string, ...sources: string[]) => rejectedProcess(description, {
    stages: [{ name: "Onsite", rounds: sources.map(source => ({ source, type: "Other" })) }],
  });
  expect(rejectedProcess("Coding", { stages: [] })).toBe("format");
  expect(cause("Onsite: Coding", "Invented")).toBe("quote");
  expect(cause("Onsite\nCoding\nDesign", "Coding", "Design")).toBe("group");
  expect(cause("Onsite: Coding or Design", "Coding", "Design")).toBe("choice");
  expect(cause("Onsite: Coding and Design in sequence", "Coding", "Design")).toBe("order");
  expect(cause("Onsite: Coding before lunch, Design", "Coding before lunch", "Design")).toBe("order");
  expect(cause("Onsite:\nCoding (design, then code)\nLeadership", "Coding (design, then code)", "Leadership")).toBe("order");
  expect(cause("Onsite: Coding, Design", "Cod", "Design")).toBe("quote");
  for (const [description, name, expected] of [
    ["Onsite after lunch: Coding, Design", "Onsite after lunch", "order"],
    ["Onsite: Coding, Design", "site", "group"],
  ])
    expect(rejectedProcess(description, {
      stages: [{ name, rounds: ["Coding", "Design"].map(source => ({ source, type: "Other" })) }],
    })).toBe(expected);
  expect(cause("Onsite: Coding 30 min?", "Coding 30 min")).toBe("timing");
  expect(rejectedProcess(typedList, typedDraft)).toBeUndefined();
});
