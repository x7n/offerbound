import { z } from "zod";
import { containsStoryTerm, sourceFacts, containsTerm, reviewText, savedCitation, savedRoleMatches, storyFacts, type Task } from "./protocol";
import { bullet, continuesBullet, sectionBoundary } from "./roles";
import { criteria, rubric, runbook } from "./rubric";
import { roleDetail, segmentExperience } from "./template";
import type { Company, Role, Story } from "./store";

function passageBoundary(previous: string, next: string, legacy: boolean) {
  return bullet.test(next) ||
    (/[.!?]\s*$/.test(previous) && !continuesBullet(previous, next, legacy));
}

export function requiresCitation(story: Story) {
  return !!story.unverifiedExcerpt || !!story.sourceLine || !!story.excerpt || !!story.origin || !!story.proposal || story.detected === true;
}

export function isImportedStory(story: Story, sourceBlock?: string) {
  return requiresCitation(story) || (story.detected === false && !!sourceBlock);
}

export function completeRewriteFacts(
  story: Story,
  source: string,
  sourceBlock?: string,
) {
  if (!isImportedStory(story, sourceBlock)) return true;
  if (!source || story.sourceLine || story.unverifiedExcerpt) return false;
  const { origin } = story;
  const block = origin?.block ?? sourceBlock;
  const { blocks, factAt, completeBlock } = sourceFacts(source);
  if (block && !completeBlock(block)) return false;
  if (!story.excerpt) return !requiresCitation(story);
  const facts = storyFacts(story);
  if (origin) {
    if (!savedRoleMatches(origin.block, story, origin)) return false;
  } else if (story.proposal) return false;
  if (!block || !facts.length) return false;
  const normalized = block.trim().replace(/\r\n/g, "\n");
  const { header: heading, rows: body, valid } = savedCitation(normalized);
  const exact = blocks.filter(({ text }) => text === block);
  const matches: { scanText: string; offset: number }[] = exact.length || !origin ? exact : blocks.filter(({ text }) => {
    const role = text.replace(/\r\n/g, "\n");
    const { header: original } = savedCitation(role);
    return original.endsWith(heading) &&
      role.startsWith(normalized, original.length - heading.length);
  });
  if (!matches.length && valid) {
    const offset = source.indexOf(block);
    const end = offset + block.length;
    const next = source.slice(end).split("\n", 2);
    if (offset >= 0 && offset === source.lastIndexOf(block) &&
        !source.slice(source.lastIndexOf("\n", offset - 1) + 1, offset).trim() &&
        !next[0].trim() && (!next[1]?.trim() || sectionBoundary(next[1])))
      matches.push({ scanText: block, offset });
  }
  let position = heading.length + 1;
  const selected = body.map(row => {
    const content = row.replace(bullet, "").trimStart();
    const text = content.trimEnd();
    // A list may have intervening project headings or blank lines.
    const offset = normalized.indexOf(row, position);
    const start = offset + row.length - content.length;
    position = offset + row.length + 1;
    return { text, start, end: start + text.length };
  });
  const excerpt = story.excerpt.replace(/\r\n/g, "\n");
  return matches.length > 0 && matches.every(({ scanText, offset }) => {
    if (!factAt(scanText, offset)) return false;
    const { rows: sourceRows, legacy } = savedCitation(scanText);
    const passages = sourceRows.map((row, i, rows) => {
      if (
        (i > 0 && !passageBoundary(rows[i - 1], row, legacy)) ||
        (i + 1 < rows.length && !passageBoundary(row, rows[i + 1], legacy))
      ) return;
      return row.replace(bullet, "").trim();
    });
    return selected.some(({ start }, index) => {
      if (!facts.every((fact, offset) =>
        passages[index + offset] === fact && selected[index + offset]?.text === fact
      )) return false;
      const citation = normalized.lastIndexOf(excerpt, start);
      return citation >= 0 && citation + excerpt.length >= selected[index + facts.length - 1].end;
    });
  });
}

// Dated assignments and tables have physical line citations instead of
// sourceBlock. Reparse the immutable import with the original intake rules.
// A matching substring alone cannot establish a complete story or its role.
export function completeReviewStory(story: Story, role: Role, employer: string, source: string) {
  if (completeRewriteFacts(story, source, role.sourceBlock)) return true;
  if (!source || story.unverifiedExcerpt || story.origin || story.proposal || story.context || story.outcome || !story.excerpt) return false;
  const { blocks, assignments, tables } = segmentExperience(source, "", true);
  // A contact elsewhere can exclude a complete block from remote scanning.
  // Accept only an intact, unambiguous list item in its original local block.
  if (role.sourceBlock && !story.sourceLine) {
    const matches = blocks.filter(block => block.text === role.sourceBlock);
    if (matches.length !== 1 || !bullet.test(story.excerpt) ||
        story.excerpt.replace(bullet, "").trim() !== story.contribution) return false;
    const lines = source.split("\n");
    const {start,end} = matches[0];
    const length = story.excerpt.split("\n").length;
    const indices = lines.slice(start,end).flatMap((_, offset) => {
      const at = start + offset;
      return at + length <= end && lines.slice(at,at + length).join("\n").trim() === story.excerpt ? [at] : [];
    });
    if (indices.length !== 1) return false;
    const next = lines[indices[0] + length];
    return !next?.trim() || bullet.test(next) || !!roleDetail(next) || sectionBoundary(next);
  }
  if (!story.sourceLine) return false;
  const sameRole = (r: Pick<Role, "title" | "team" | "dates">) =>
    r.title === role.title && r.team === role.team && r.dates === role.dates;
  if (role.assignment) return assignments.some(group => group.employer === employer &&
    group.roles.some(r => sameRole(r) &&
      JSON.stringify(r.assignment.lines) === JSON.stringify(role.assignment?.lines) &&
      r.stories.some(s => s.sourceLine === story.sourceLine && s.excerpt === story.excerpt &&
        s.contribution === story.contribution)));
  return tables.some(table => table.rows.some(row => row.employer === employer && sameRole(row) &&
    row.line === story.sourceLine && row.row === story.excerpt && row.contribution === story.contribution));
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
