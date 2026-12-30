import { profilePreview, reviewSections } from "./recognition";
import { roleLines, storyRows } from "./protocol";
import { scanStoryCount, contributionsFor, type Accepted, type resolveScan, type ScanTask } from "./scan";
import { appendSection, applyProposal, sourceChecks, type Draft, type Story } from "./store";

// Only an untouched upload can replace a local suggestion. Keep edits made
// during the request, including removals, and preserve all omitted sections.
export function applyScan(
  d: Draft,
  initial: Draft,
  task: ScanTask,
  { data: result, stories }: NonNullable<ReturnType<typeof resolveScan>>,
  source: string,
) {
  const t = d.template;
  for (const key of Object.keys(result.profile) as (keyof typeof result.profile)[]) {
    if (result.profile[key] && !initial.template[key] && !t[key])
      t[key] = result.profile[key];
  }
  for (const key of ["summary", "education"] as const) {
    if (result[key] && t[key] === initial.template[key]) t[key] = result[key];
  }
  for (const key of ["links", "custom"] as const) {
    for (const row of result[key]) {
      if (
        task.profile.some(
          (p) => p.field === "unassigned" && p.value === row.value,
        ) &&
        !initial.template[key].some((r) => r.value.includes(row.value)) &&
        !t[key].some((r) => r.value === row.value)
      )
        t[key].push(row);
    }
  }
  const checks = sourceChecks({ text: source });
  const extendsBlock = (longer: string, shorter: string) =>
    longer.startsWith(shorter) && /^\r?\n/.test(longer.slice(shorter.length));
  const accepted: (() => void)[] = [];
  const mapped = new Set<Story>();
  const completed = initial.receipts.some(
    (r) => r.task === "Resume scan" && r.outcome === "Completed",
  );
  for (const { block, item, index } of stories) {
    if (!checks.contains(block) || (!item.employer && !checks.unique(block))) continue;
    const candidates = initial.companies.flatMap((company) =>
      company.roles
        .filter(({ sourceBlock, stories }) => sourceBlock
          ? sourceBlock === block || extendsBlock(block, sourceBlock) || extendsBlock(sourceBlock, block)
          : stories.some(s => s.origin?.block === block))
        .map((role) => ({ company, role })),
    );
    const exact = candidates.filter(({ role }) => !role.sourceBlock || role.sourceBlock === block);
    const matches = exact.length ? exact : candidates;
    if (!matches.length) {
      if (!completed)
        accepted.push(() => mapped.add(appendSection(d, { stories: [item] }, block, checks)[0]));
      continue;
    }
    if (matches.length !== 1) continue;
    const { company, role } = matches[0];
    const current = d.companies.find((c) => c.id === company.id);
    const job = current?.roles.find((r) => r.id === role.id);
    if (!job || !current || current.employer !== company.employer ||
        role.title !== item.title || role.dates !== item.dates || role.team !== item.team) continue;
    const { stories: before, ...originalRole } = role;
    const { stories: after, ...currentRole } = job;
    if (JSON.stringify(originalRole) !== JSON.stringify(currentRole)) continue;
    const original = role.sourceBlock;
    if (original && original !== block) {
      if (original.length > block.length || completed || !checks.unique(block) ||
          source.indexOf(original) !== source.lastIndexOf(original) ||
          index < contributionsFor(original).length ||
          current.employer !== (item.employer || role.sourceEmployer || "") ||
          before.some(s => s.origin && !s.origin.employer && role.sourceEmployer)) continue;
      accepted.push(() => {
        job.sourceBlock = block;
        mapped.add(applyProposal(job, block, item));
      });
      continue;
    }
    const sameOrigin = (story: Story) =>
      story.origin?.block === block && story.contribution === item.contribution;
    const existing = before.filter(sameOrigin);
    if (existing.length) {
      const targets = after.filter(sameOrigin);
      const claims = contributionsFor(block);
      const occurrences = claims.filter(value => value === item.contribution).length;
      if (occurrences > 1) {
        const rows = storyRows(roleLines(block).slice(1));
        const copies = before.filter(s => s.contribution === item.contribution);
        if (!checks.unique(block) || before.length !== claims.length ||
            new Set(before.map(s => s.id).filter(Boolean)).size !== claims.length ||
            JSON.stringify(before) !== JSON.stringify(after) ||
            copies.slice(0, existing.length).some(s => s.detected) ||
            stories.filter(s => s.block === block && s.item.contribution === item.contribution).length !== occurrences ||
            !before.every((s, i) => s.contribution === claims[i] && (s.detected
              ? original === block && !s.origin && !s.proposal && !s.approved && !s.title && !s.context &&
                !s.outcome && s.wording === claims[i] && s.excerpt === rows[i].trim()
              : s.origin?.block === block))) continue;
      } else if (existing.length !== 1 || targets.length !== 1 || occurrences !== 1) continue;
      if (!existing.every((prior, i) =>
          JSON.stringify(prior) === JSON.stringify(targets[i]) &&
          prior.origin?.employer === item.employer &&
          prior.proposal === item.wording && prior.wording === item.wording &&
          prior.excerpt === item.excerpt && !prior.title && !prior.context && !prior.outcome &&
          checks.supports(prior, { employer: current.employer, ...job }))) continue;
      if (occurrences === 1 || !before[index]?.detected) {
        mapped.add(occurrences === 1 ? targets[0] : after[index]);
        continue;
      }
    }
    const prior = before[index];
    if (!original || !prior?.detected || !prior.excerpt || prior.approved ||
        prior.contribution !== item.contribution || prior.wording !== item.contribution) continue;
    const target = after.find(s => s.id === prior.id);
    if (!target || JSON.stringify(prior) !== JSON.stringify(target)) continue;
    const bind = item.employer && !company.employer;
    if (bind) {
      if (company.roles.length !== 1 || job.stories.some(s => s.approved) ||
          JSON.stringify(current) !== JSON.stringify(company)) continue;
    } else if (current.employer !== (item.employer || role.sourceEmployer || "")) continue;
    accepted.push(() => {
      if (bind) {
        current.employer = item.employer;
        job.sourceEmployer = item.employer;
      }
      mapped.add(applyProposal(job, block, item, target));
    });
  }
  for (const apply of accepted) apply();
  return mapped;
}

// Resolve completed coordinates against the original local identities. Buffer
// later results behind the first unfinished section, even for unordered JSON.
export function acceptedReview(
  draft: Draft, task: ScanTask, localBlocks: Map<string, string>, accepted: Accepted[],
  checkedLocalWork = false,
) {
  const { template: source, companies } = draft;
  const document = profilePreview(source);
  const { template } = document;
  const visible = reviewSections(draft);
  const completed = new Set<Accepted["part"]>();
  let target = "";
  let part: Accepted["part"] | undefined;
  for (const key of visible) {
    if (part) break;
    if (key === "profile") {
      completed.add(key);
      target = "section-profile";
      continue;
    }
    const rows = accepted.filter(row => row.part === key);
    let ready = false;
    if (key === "experience") {
      const ids = new Set<string>();
      for (const { index, story } of rows) {
        const selected = task.experience[index];
        if (!selected || story === undefined) continue;
        const block = localBlocks.get(selected) ?? selected;
        const roles = companies.flatMap(c => c.roles.filter(r => r.sourceBlock === block));
        const item = roles[0]?.stories[story];
        if (roles.length === 1 && item?.id && item.contribution === contributionsFor(selected)[story])
          ids.add(item.id);
      }
      ready = task.experience.length ? ids.size === scanStoryCount(task.experience) : checkedLocalWork;
      document.companies = ready ? companies : companies.flatMap(({ id, employer, roles }) => {
        const visible = roles.flatMap(({ id, title, team, dates, stories }) => {
          const selected = stories.filter(s => s.id && ids.has(s.id));
          return selected.length ? [{ id, title, team, dates, stories: selected }] : [];
        });
        return visible.length ? [{ id, employer, roles: visible }] : [];
      });
      if (document.companies.length) {
        completed.add(key);
        const last = document.companies.at(-1)?.roles.at(-1)?.stories.at(-1);
        target = task.experience.length && last?.id ? "story-" + last.id : "section-experience";
      }
    } else if (key === "skills" || key === "sections") {
      const indices = new Set(rows.map(row => row.index));
      const selected = task[key].filter((_, i) => indices.has(i));
      ready = selected.length === task[key].length;
      template[key] = ready ? source[key] : selected;
      if (template[key].length) completed.add(key);
    } else {
      ready = !task[key] || (task[key] === source[key] && rows.some(row => row.index === 0));
      if (ready) {
        template[key] = source[key];
        completed.add(key);
      }
    }
    if (key !== "experience" && completed.has(key)) target = "section-" + key;
    if (!ready) part = key;
  }
  return { document, visible, completed, target, part };
}
