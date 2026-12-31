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

export const sentenceList =
  "First round is recorder screaming which is thirty minutes, then followed by virtual on site " +
  "With five rounds and each round will be sixty minutes. There are two system design interviews, " +
  "two this behavior interviews, and one business partner interviews with PM or designer, " +
  "and one inexperienced interview, to dive deep into the product.";

export const sentenceDraft = {
  stages: [
    { name: "recorder screaming", rounds: [{ source: "recorder screaming", type: "Other" }] },
    {
      name: "virtual on site",
      rounds: [
        { source: "two system design interviews", type: "System design" },
        { source: "two this behavior interviews", type: "Behavioral" },
        { source: "one business partner interviews with PM or designer", type: "Cross-functional" },
        { source: "one inexperienced interview, to dive deep into the product", type: "Other" },
      ],
    },
  ],
};

export const typedList = `30 min recruiter screen
virtual on-site 6 rounds each 60 mins
two system design (product engineer focus) interviews
2 behavioral interviews(people management strategy)
 business partner (PM/Design)
 In-experience interview (project dive deep)`;

export const typedDraft = {
  stages: [
    { name: "recruiter screen", rounds: [{ source: "30 min recruiter screen", type: "Recruiter" }] },
    {
      name: "virtual on-site",
      rounds: [
        { source: "two system design (product engineer focus) interviews", type: "System design" },
        { source: "2 behavioral interviews(people management strategy)", type: "Behavioral" },
        { source: "business partner (PM/Design)", type: "Cross-functional" },
        { source: "In-experience interview (project dive deep)", type: "Other" },
      ],
    },
  ],
};

export const typedRounds = [
  "system design (product engineer focus) interviews",
  "system design (product engineer focus) interviews",
  "behavioral interviews(people management strategy)",
  "behavioral interviews(people management strategy)",
  "business partner (PM/Design)",
  "In-experience interview (project dive deep)",
];
