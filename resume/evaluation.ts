import { z } from "zod";
import { containsFact, savedRoleMatches, type Task } from "./protocol";
import { criteria, rubric, runbook } from "./rubric";
import type { Company, Story } from "./store";
import { contributionsFor } from "./scan";
import { segmentExperience } from "./template";

export function completeRewriteFacts(story: Story, source: string) {
  const { origin } = story;
  if (!origin) return !story.proposal;
  if (!savedRoleMatches(origin.block, story, origin)) return false;
  const matches = segmentExperience(source).blocks.filter(
    (entry) => entry.text.startsWith(origin.block),
  );
  const selected = contributionsFor(origin.block);
  if (!matches.length) return false;
  const facts = [story.contribution, story.context, story.outcome]
    .map((fact) => fact.trim())
    .filter(Boolean);
  return matches.every(({ scanText }) => {
    if (!scanText) return false;
    const passages = contributionsFor(scanText);
    return facts.every((fact) =>
      selected.some((text, index) => text === fact && passages[index] === text),
    );
  });
}

export function reviewStories(companies: Company[]) {
  return companies.flatMap((company) =>
    company.roles.flatMap((role) =>
      role.stories
        .filter((story) => story.id && story.contribution.trim())
        .map((story) => {
          const { employer } = company;
          const { title, team, dates, location } = role;
          const text = [
            [employer, title, team, location, dates]
              .filter(Boolean)
              .join(" · "),
            story.title && "Story: " + story.title,
            story.context && "Context: " + story.context,
            "Contribution: " + story.contribution,
            story.outcome && "Outcome: " + story.outcome,
            story.wording &&
              story.wording !== story.contribution &&
              "Draft wording: " + story.wording,
          ]
            .filter(Boolean)
            .join("\n");
          return {
            id: story.id!,
            story,
            text,
            snapshot: JSON.stringify([
              company.id,
              employer,
              role.id,
              title,
              team,
              dates,
              location,
              story.id,
              story.title,
              story.context,
              story.contribution,
              story.outcome,
              story.excerpt,
              story.wording,
            ]),
          };
        }),
    ),
  );
}
export type ReviewStory = ReturnType<typeof reviewStories>[number];
export const reviewLink = z.strictObject({
  storyId: z.string(),
  selection: z.array(z.strictObject({ id: z.string(), snapshot: z.string() })),
  revision: z.int().nonnegative(),
  rubric,
  criterion: criteria,
  role: z.string(),
  level: z.string(),
});
export type ReviewLink = z.infer<typeof reviewLink>;

export function linkFinding(
  task: Extract<Task, { kind: "review" }>,
  rows: ReviewStory[],
  excerpt: string,
  revision: number,
  baseline = false,
): ReviewLink | undefined {
  const matches = rows.filter(({ story }) =>
    (baseline
      ? [story.contribution]
      : [story.contribution, story.context, story.outcome, story.wording]
    ).some((value) => containsFact(value, excerpt)),
  );
  if (!excerpt.trim() || matches.length !== 1) return;
  const [{ id }] = matches;
  return {
    storyId: id,
    selection: rows.map(({ id, snapshot }) => ({ id, snapshot })),
    revision,
    rubric: task.rubric ?? runbook,
    criterion: task.criterion,
    role: task.role,
    level: task.level,
  };
}

export function matchesSelection(link: ReviewLink, rows: ReviewStory[]) {
  const ids = new Set(link.selection.map((row) => row.id));
  const selected = rows.filter((row) => ids.has(row.id));
  return (
    selected.length === link.selection.length &&
    selected.every((row, i) => row.snapshot === link.selection[i].snapshot)
  );
}
