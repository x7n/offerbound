import { z } from "zod";

export const evaluationFile = "resume-evaluation.md";
export const rewriteFile = "story-rewrite.md";
const evaluationV1 = `# Resume evaluation

## Used when
In Resume, after the candidate chooses Evaluate resume. Also used to validate a proposed story rewrite before Apply is available. Evaluate only the selected resume and sections. Profile and contact details are excluded.

## Scope
Can the reader tell what the candidate personally did, decided, or owned? Use the role and team for context. Keep team achievements separate from individual contributions. Ask about ownership only when it materially changes how the story reads.

## Impact
Can the reader tell what changed, for whom, or what issue the work prevented? Qualitative outcomes count. Ask for a number only when the candidate can verify it and it would clarify the result. Preserve qualifiers such as “in simulations” and “before launch.”

## Overall
Check that prominent skills and summary claims have support in the experience. Flag material contradictions and repeated claims. Skip absent sections. Check Summary last and only if selected.

## Decision and output
Review Work Experience role by role and story by story, then Skills and any selected supporting sections. Return a pass or one consequential gap for each checked item. When both Scope and Impact need work, raise the gap that most limits understanding first. Link every finding to its exact item and a short quote. Ask one question that the candidate can answer from memory or evidence. Leave the resume unchanged.

## Examples
- Pass: “Built a shared component library adopted by four product teams.” The action and observed adoption are clear.
- Impact: “Added keyboard checks to the release workflow.” Ask what the checks caught before release.
- Scope: “Improved account setup.” Ask which step the candidate changed and what they personally did.`;

export const defaults = {
  [evaluationFile]: `# Resume evaluation

## Used when
In Resume, after the candidate chooses Evaluate resume. Also used to validate a proposed story rewrite before Apply is available. Profile and contact details are excluded.

## Scope
Read each story in its role and team context. What problem did the candidate tackle, and what did they personally change, decide or own? Distinguish team results from individual actions. Ask about a missing method, workflow, tool or scale only if it would clarify the contribution.

## Impact
What was broken, slow or costly before? What changed, for whom, or what issue did the work prevent? A task alone is not an outcome. Qualitative results count. For an unclear metric or claim, ask about the baseline, attribution or missing qualification (for example, simulation versus production). Preserve stated qualifiers. Never require a number for a clear result or invent one.

## Overall
Check prominent skills and summary claims against the experience provided. Flag material contradictions, unsupported claims and repetition. Do not assume unseen experience is missing. Skip absent sections.

## Decision and output
Review Work Experience role by role and story by story, then Skills and supporting sections, with Summary last. Check Scope and Impact independently. Pass clear stories. Lead with the most consequential gap. Include a second only when the other criterion has an independent material gap requiring a different fact. Give at most one Overall gap per section. Quote exact evidence for each gap and ask one focused question per gap. Skip stylistic preferences. Leave the resume unchanged.

## Examples
- Pass: “Built a shared component library adopted by four product teams.” The action and observed adoption are clear.
- Impact: “Added keyboard checks to the release workflow.” Ask what the checks caught before release.
- Scope and Impact: “Helped improve deployment reliability.” Ask which change the candidate owned and separately what changed for teams deploying releases.`,
  [rewriteFile]: `# Story rewrite

## Used when
In Resume, when the candidate selects Guide me to rewrite on a story. Use the original story, its role context, and the candidate’s confirmed answers. Use resume-evaluation.md to decide whether the proposed story is ready.

## Ask
Start with the specific finding. For Scope, ask what the candidate did, owned, or decided. For Impact, ask what changed, who benefited, or which issue the work prevented. Ask one focused question at a time. If an answer still leaves a material gap, ask a narrower follow-up before drafting. If the candidate has no evidence, preserve the original or offer a narrower claim that the evidence supports.

## Write
Use plain verbs and the candidate’s own vocabulary. Make the smallest useful change. Keep technical terms that carry meaning. Preserve dates, quantities, team versus individual credit, and qualifiers. Drop generic praise and inflated claims. Keep the work as one scannable bullet unless the candidate chooses otherwise.

## Validate
Check the draft against Scope, Impact, and Overall in the evaluation rubric. Check that every new fact comes from a confirmed answer and still applies to this role. If a material criterion fails, ask about the specific remaining gap. Present the original and the proposed bullet together after validation. Apply only when the candidate approves.

## Recheck
Keep the validated result for the same wording, evidence, and rule versions. Ask new questions only when a material input changes. A stylistic preference alone does not reopen a passed story.

## Example
When the candidate confirms that keyboard checks caught a checkout focus trap and the team fixed it before launch, propose: “Added keyboard checks to the release workflow, catching a checkout focus trap that the team fixed before launch.”`,
};
export type Filename = keyof typeof defaults;
const markdown = z.string().max(12000).regex(/\S/);
const history = z.array(markdown).min(1);
export const documents = z.strictObject({
  [evaluationFile]: history.optional(),
  [rewriteFile]: history.optional(),
});
type Documents = z.infer<typeof documents>;
export function versions(files: Documents | undefined, filename: Filename) {
  return (
    files?.[filename] ??
    (filename === evaluationFile
      ? [evaluationV1, defaults[evaluationFile]]
      : [defaults[filename]])
  );
}

export function documentSchema<T extends Filename>(filename: T) {
  return z.strictObject({
    filename: z.literal(filename),
    version: z.int().positive(),
    markdown,
  });
}

export function activeDocument<T extends Filename>(
  files: Documents | undefined,
  filename: T,
) {
  const history = versions(files, filename);
  return { filename, version: history.length, markdown: history.at(-1)! };
}
