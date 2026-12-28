import { z } from "zod";
import { containsTerm, roleLines, savedRoleMatches, storyFacts, storyRows, type Task } from "./protocol";
import { bullet, continuesBullet, describe, startsRole } from "./roles";
import { criteria, rubric, runbook } from "./rubric";
import type { Company, Story } from "./store";
import { heading as sectionHeading, segmentExperience } from "./template";

function passageBoundary(previous: string, next: string) {
  return bullet.test(next) ||
    (/[.!?]\s*$/.test(previous) && !continuesBullet(previous, next));
}

export function rewriteEvidence(
  story: Story,
  source: string,
  sourceBlock?: string,
) {
  const review: string[] = [];
  const { origin } = story;
  const facts = storyFacts(story);
  if (origin) {
    if (!savedRoleMatches(origin.block, story, origin)) return { complete: false, review };
  } else {
    if (story.proposal) return { complete: false, review };
    if (story.detected === undefined) return { complete: true, review };
    if (!story.detected && !story.excerpt && !facts.some((fact) => sourceBlock?.includes(fact)))
      return { complete: true, review };
  }
  const block = origin?.block ?? sourceBlock;
  if (!block || !facts.length) return { complete: false, review };
  const normalized = block.trim().replace(/\r\n/g, "\n");
  const [heading, ...body] = roleLines(normalized);
  const { blocks } = segmentExperience(source);
  const matches = blocks.filter(({ text }) => {
    if (!origin) return text === block;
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
  const lines = source.split("\n");
  const complete = matches.length > 0 && matches.every(({ scanText, start, end }) => {
    let contextEnd = end;
    let ambiguous = false;
    while (contextEnd < lines.length && !sectionHeading(lines[contextEnd])) {
      if (startsRole(lines, start, contextEnd)) {
        const line = lines[contextEnd];
        const next = blocks.find(block => block.start === contextEnd);
        const header = describe(next ? next.text.split("\n") : [line]);
        if (header.title && (header.employer || header.dates)) break;
        if (next) {
          ambiguous = true;
          break;
        }
      }
      contextEnd++;
    }
    const original = lines.slice(start, contextEnd).join("\n").trim();
    const passages = storyRows(roleLines(scanText).slice(1)).map((row, i, rows) => {
      if (
        (i > 0 && !passageBoundary(rows[i - 1], row)) ||
        (i + 1 < rows.length && !passageBoundary(row, rows[i + 1]))
      ) return;
      return row.replace(bullet, "").trim();
    });
    const matched = selected.some(({ start }, index) => {
      if (!facts.every((fact, offset) =>
        passages[index + offset] === fact && selected[index + offset]?.text === fact
      )) return false;
      if (!excerpt) return !origin;
      const citation = normalized.lastIndexOf(excerpt, start);
      return citation >= 0 && citation + excerpt.length >= selected[index + facts.length - 1].end;
    });
    const omitted = ambiguous || original !== scanText || passages.length > facts.length;
    if ((omitted || (!matched && origin)) && !review.includes(original)) review.push(original);
    return matched;
  });
  return { complete, review };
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
