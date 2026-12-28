import { z } from "zod";
import { containsTerm, roleLines, savedRoleMatches, storyFacts, storyRows, type Task } from "./protocol";
import { bullet, continuesBullet } from "./roles";
import { criteria, rubric, runbook } from "./rubric";
import type { Company, Story } from "./store";
import { segmentExperience } from "./template";

function passageBoundary(previous: string, next: string) {
  return bullet.test(next) ||
    (/[.!?]\s*$/.test(previous) && !continuesBullet(previous, next));
}

export function completeRewriteFacts(
  story: Story,
  source: string,
  sourceBlock?: string,
) {
  const { origin } = story;
  const facts = storyFacts(story);
  if (origin) {
    if (!savedRoleMatches(origin.block, story, origin)) return false;
  } else {
    if (story.proposal) return false;
    if (story.detected === undefined) return true;
    if (!story.detected && !story.excerpt && !facts.some((fact) => sourceBlock?.includes(fact)))
      return true;
  }
  const block = origin?.block ?? sourceBlock;
  if (!block) return false;
  const [heading, ...body] = roleLines(block);
  const matches = segmentExperience(source).blocks.filter(({ text }) => {
    if (!origin) return text === block;
    const [original] = roleLines(text);
    return original.endsWith(heading) &&
      text.startsWith(block, original.length - heading.length);
  });
  const selected = storyRows(body);
  const excerpt = story.excerpt.replace(/\r\n/g, "\n");
  if (!matches.length) return false;
  return matches.every(({ scanText }) => {
    if (!scanText) return false;
    const passages = storyRows(roleLines(scanText).slice(1)).map((row, i, rows) => {
      if (
        (i > 0 && !passageBoundary(rows[i - 1], row)) ||
        (i + 1 < rows.length && !passageBoundary(row, rows[i + 1]))
      ) return;
      return row.replace(bullet, "").trim();
    });
    return selected.some((_, start) => {
      if (!facts.every((fact, offset) =>
        passages[start + offset] === fact &&
        selected[start + offset]?.replace(bullet, "").trim() === fact
      )) return false;
      const span = selected.slice(start, start + facts.length).join("\n");
      return !origin || excerpt.includes(span.replace(bullet, "").trim());
    });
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
            sourceBlock: role.sourceBlock,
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
    ).some((value) => containsTerm(value, excerpt)),
  );
  if (matches.length !== 1) return;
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
