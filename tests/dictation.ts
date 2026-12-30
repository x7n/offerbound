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

export const unclearDuration =
  "One thirty minutes recruiter screen followed by a virtual on site, with five rounds of interview, " +
  "each one with thirty sixty minutes, including two system designs, one behavior question, " +
  "one project dive deep, one cross functionality team interview with PM.";

export const listedDraft = {
  stages: [
    { name: "recruiter screen", rounds: [{ source: "recruiter screen", type: "Recruiter" }] },
    {
      name: "virtual on site",
      rounds: [
        { source: "two system designs", type: "System design" },
        { source: "one behavior question", type: "Behavioral" },
        { source: "one project dive deep", type: "Other" },
        { source: "one cross functionality team interview with PM", type: "Cross-functional" },
      ],
    },
  ],
};
