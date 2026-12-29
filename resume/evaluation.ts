import { z } from "zod";
import { completeBlock, factAt, containsStoryTerm, sourceMetrics, containsTerm, reviewText, roleLines, savedRoleMatches, storyFacts, storyRows, type Task } from "./protocol";
import { bullet, continuesBullet } from "./roles";
import { criteria, rubric, runbook } from "./rubric";
import type { Company, Story } from "./store";
import { segmentExperience } from "./template";

function passageBoundary(previous: string, next: string) {
  return bullet.test(next) ||
    (/[.!?]\s*$/.test(previous) && !continuesBullet(previous, next));
}

export function isImportedStory(story: Story, sourceBlock?: string) {
  return !!story.excerpt || !!story.origin || !!story.proposal || story.detected === true ||
    (story.detected === false && !!sourceBlock);
}

export function completeRewriteFacts(
  story: Story,
  source: string,
  sourceBlock?: string,
) {
  if (!isImportedStory(story, sourceBlock)) return true;
  if (!source) return false;
  const { origin } = story;
  const block = origin?.block ?? sourceBlock;
  const segment = segmentExperience(source);
  const { blocks, roleBoundaries } = segment;
  const metrics = sourceMetrics(source, roleBoundaries);
  if (block && !completeBlock(source, block, () => segment)) return false;
  const facts = storyFacts(story);
  if (origin) {
    if (!savedRoleMatches(origin.block, story, origin)) return false;
  } else {
    if (story.proposal) return false;
    if (story.detected === false && !story.excerpt) return true;
  }
  if (!block || !facts.length) return false;
  const normalized = block.trim().replace(/\r\n/g, "\n");
  const [heading, ...body] = roleLines(normalized);
  const exact = blocks.filter(({ text }) => text === block);
  const matches = exact.length || !origin ? exact : blocks.filter(({ text }) => {
    const role = text.replace(/\r\n/g, "\n");
    const [original] = roleLines(role);
    return original.endsWith(heading) &&
      role.startsWith(normalized, original.length - heading.length);
  });
  let position = heading.length + 1;
  const selected = storyRows(body).map(row => {
    const content = row.replace(bullet, "").trimStart();
    const text = content.trimEnd();
    const start = position + row.length - content.length;
    position += row.length + 1;
    return { text, start, end: start + text.length };
  });
  const excerpt = story.excerpt.replace(/\r\n/g, "\n");
  return matches.length > 0 && matches.every(({ scanText, offset }) => {
    if (!factAt(source, scanText, metrics, offset)) return false;
    const passages = storyRows(roleLines(scanText).slice(1)).map((row, i, rows) => {
      if (
        (i > 0 && !passageBoundary(rows[i - 1], row)) ||
        (i + 1 < rows.length && !passageBoundary(row, rows[i + 1]))
      ) return;
      return row.replace(bullet, "").trim();
    });
    return selected.some(({ start }, index) => {
      if (!facts.every((fact, offset) =>
        passages[index + offset] === fact && selected[index + offset]?.text === fact
      )) return false;
      if (!excerpt) return !origin;
      const citation = normalized.lastIndexOf(excerpt, start);
      return citation >= 0 && citation + excerpt.length >= selected[index + facts.length - 1].end;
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
          const fields = {
            role: [employer, title, team, location, dates].filter(Boolean).join(" · "),
            title: story.title?.trim(),
            context: story.context.trim(),
            contribution: story.contribution.trim(),
            outcome: story.outcome.trim(),
            wording: story.wording === story.contribution ? "" : story.wording.trim(),
          };
          return {
            id: story.id!,
            story,
            sourceBlock: role.sourceBlock,
            fields,
            text: reviewText(fields),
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
  metadata?: string[],
): ReviewLink | undefined {
  const { text } = task;
  const automatic = typeof text === "string";
  if (automatic) {
    if (metadata?.some(value => containsTerm(value, excerpt))) return;
    if (!containsTerm(text, excerpt, true)) return;
  } else if (text.some(({ role, title }) =>
    containsTerm(role, excerpt) || (title && containsTerm(title, excerpt))
  )) return;
  const matches = rows.filter(({ story }) =>
    automatic ? containsTerm(story.contribution, excerpt) : containsStoryTerm(story, excerpt),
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
