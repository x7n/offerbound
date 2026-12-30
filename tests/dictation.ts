export const dictation = {
  kind: "process" as const,
  description:
    "The interview includes one, 30 minutes recorded screening and then the vir virtual on site. " +
    "The virtual on site includes two system designs and one, behavioral interview, " +
    "one unclear, interview with Project Dive Deep, and one, cross team collaboration with XY or designer. " +
    "Every interview is about six mi sixty minutes.",
};

export const dictatedDraft = {
  stages: [
    {
      name: "recorded screening",
      rounds: [{ source: "30 minutes recorded screening", type: "Other" }],
    },
    {
      name: "virtual on site",
      rounds: [
        { source: "two system designs", type: "System design" },
        { source: "behavioral interview", type: "Behavioral" },
        { source: "unclear, interview with Project Dive Deep", type: "Other" },
        { source: "cross team collaboration with XY or designer", type: "Cross-functional" },
      ],
    },
  ],
};
