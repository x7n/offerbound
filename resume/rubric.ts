import { z } from "zod";

// Version numbers are local to a resume. A request carries the exact rules,
// so editing another resume's v2 cannot change what this v2 means.
export const runbook = {
  version: "Resume review v1",
  criteria: {
    Scope:
      "Compare breadth, complexity and decisions across roles with the requested level. Identify missing evidence.",
    Impact:
      "Check outcomes, attribution and measurements. Ask for missing facts without inventing numbers.",
    Overall:
      "Review ordering, progression, clarity and repetition across the selection. Suggest the strongest opening story.",
  },
};
const rule = z.string().max(1000).regex(/\S/);
export const rules = z.strictObject({
  Scope: rule,
  Impact: rule,
  Overall: rule,
});
export const criteria = rules.keyof();
export const rubric = z
  .strictObject({
    version: z.string().regex(/^Resume review v[1-9]\d{0,8}$/),
    criteria: rules,
  })
  .refine(
    (book) =>
      book.version !== runbook.version ||
      criteria.options.every(
        (key) => book.criteria[key] === runbook.criteria[key],
      ),
  );
export type Rubric = z.infer<typeof rubric>;
export function sameRunbook(a: Rubric = runbook, b: Rubric = runbook) {
  return a.version === b.version &&
    criteria.options.every(key => a.criteria[key] === b.criteria[key]);
}

export const revisions = z
  .array(rubric)
  .refine((books) =>
    books.every((book, i) => book.version === "Resume review v" + (i + 2)),
  );
export function nextRevision(history: Rubric[], values: Rubric["criteria"]) {
  const previous = history.at(-1) ?? runbook;
  const parsed = rules.safeParse(values).data;
  if (
    !parsed ||
    criteria.options.every((key) => parsed[key] === previous.criteria[key])
  )
    return;
  return {
    version: "Resume review v" + (history.length + 2),
    criteria: parsed,
  };
}

// Independent of the editor and renderer. Preserve historical review v1 verbatim.
export const evaluationGuide = {
  id: "resume-evidence",
  version: 1,
  guidance: {
    Scope:
      "Can the reader identify the problem or audience and the candidate's own decision or action? Ask only if ambiguity hides the contribution.",
    Impact:
      "What changed for whom? Qualitative results and adoption count. Never demand a metric.",
    Overall:
      "Check Skills against role evidence. Flag material contradictions or duplication in other sections. Clarify unsupported Summary claims only if the distinction matters.",
  },
  rewrite:
    "Preserve accepted facts and attribution. Use only the cited evidence and confirmed answers. Require approval before changing wording.",
};
