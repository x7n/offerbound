import {
  checkRequest,
  type CheckRequest,
  selection,
  type CheckTask,
  type CheckItem,
  type CheckRecord,
  type SavedCheck,
} from "./checks";
import { scanFieldLimit } from "./scan";
import { sharingFilter } from "./sharingFilter";
import type { Draft } from "./store";

export function checkSelection(
  { template: t, companies, runbooks }: Draft,
  summary: boolean,
  file?: CheckTask["document"],
) {
  const items: CheckItem[] = [];
  const excluded = new Map<string, "privacy" | "size">();
  const safe = sharingFilter(t);
  let omitted = false;
  const oversized: string[] = [];
  const labels = new Map<string, string>();
  let roleNumber = 0;
  function add(
    section: CheckItem["section"],
    itemId: string,
    context: string,
    fields: CheckItem["fields"],
    roleId: string | null = null,
    label = context,
  ) {
    fields = fields.filter((f) => f.text.trim());
    if (!fields.length) return;
    if (fields.some((f) => f.text.length > scanFieldLimit)) {
      excluded.set(itemId, "size");
      oversized.push(label);
      return;
    }
    if (!fields.every((f) => safe(f.text))) {
      excluded.set(itemId, "privacy");
      omitted = true;
      return;
    }
    labels.set(itemId, label);
    items.push({
      section,
      itemId,
      roleId,
      context,
      fields,
    });
  }
  for (const company of companies)
    for (const role of company.roles) {
      roleNumber++;
      const visible = (v: string | undefined) => {
        if (!v) return false;
        if (safe(v)) return true;
        omitted = true;
        return false;
      };
      const details = [
        company.employer,
        role.title,
        role.team,
        role.dates,
      ].filter(visible);
      const skills = (role.skills ?? []).filter(visible);
      const context = [
        ...details,
        ...(visible(role.summary) ? [role.summary] : []),
        ...skills,
      ].join(" · ");
      for (const [index, story] of role.stories.entries()) {
        if (!story.id || !role.id || !story.contribution.trim()) continue;
        add(
          "experience",
          story.id,
          context,
          [
            { fieldId: "contribution", text: story.contribution },
            { fieldId: "context", text: story.context },
            { fieldId: "outcome", text: story.outcome },
            {
              fieldId: "wording",
              text:
                story.approved && story.wording !== story.contribution
                  ? story.wording
                  : "",
            },
          ],
          role.id,
          "Role " + roleNumber + ", story " + (index + 1),
        );
      }
      if (role.id && role.summary?.trim()) {
        add(
          "roleSummary",
          role.id,
          [...details, ...skills].join(" · "),
          [{ fieldId: "roleSummary", text: role.summary }],
          role.id,
          "Role " + roleNumber + " summary",
        );
      }
    }
  add(
    "skills",
    "skills",
    "Skills",
    t.skills.map((s, i) => ({ fieldId: "skill-" + i, text: s.value })),
  );
  add("education", "education", "Education", [
    { fieldId: "education", text: t.education },
    ...(t.schools ?? []).map((s, i) => ({
      fieldId: "school-" + i,
      text: Object.values(s).filter(Boolean).join(" · "),
    })),
  ]);
  t.sections.forEach(({ label, value }, i) => {
    if (
      /^(projects?|awards?|certifications?|certificates?|languages?|publications?|volunteer(?:ing| experience)?)$/i.test(
        label,
      )
    )
      add("sections", "section-" + i, label, [
        { fieldId: "value", text: value },
      ]);
    else if (value.trim()) omitted = true;
  });
  if (summary)
    add("summary", "summary", "Summary", [
      { fieldId: "summary", text: t.summary },
    ]);
  return {
    task: selection(items, runbooks?.at(-1), file),
    omitted,
    excluded,
    labels,
    oversized,
  };
}

// Keep a role together whenever it fits. A single large role can span
// requests, but its individual stories and their evidence stay intact.
export function planChecks(
  selection: ReturnType<typeof checkSelection>,
  model: Pick<CheckRequest, "provider" | "engine">,
) {
  const { task, labels } = selection;
  const oversized = [...selection.oversized];
  const requests: CheckRequest[] = [];
  const limited: string[] = [];
  function fit(items: CheckItem[]) {
    const input = checkRequest.safeParse({
      provider: model.provider,
      engine: model.engine,
      task: { ...task, items },
    }).data;
    return input && new Blob([JSON.stringify(input)]).size <= 65536
      ? input
      : undefined;
  }
  const single = fit(task.items);
  if (single) return { requests: [single], oversized, limited };
  if (new Set(task.items.map((i) => i.itemId)).size !== task.items.length)
    return { requests, oversized, limited };
  let pending: CheckRequest | undefined;
  // Stories already in this request are available by roleId. Carry only
  // previously selected, privacy-filtered evidence across a batch boundary.
  function earlierStories(summary: CheckItem, prior: CheckItem[]) {
    return requests
      .flatMap((r) => r.task.items)
      .concat(prior)
      .filter((i) => i.section === "experience" && i.roleId === summary.roleId)
      .flatMap((i) => i.fields.map((f) => f.text));
  }
  function withContext(group: CheckItem[], prior: CheckItem[]) {
    if (group[0].section !== "roleSummary") return group;
    const evidence = earlierStories(group[0], prior);
    return evidence.length
      ? [{ ...group[0], earlierStories: evidence }]
      : group;
  }
  function append(group: CheckItem[]) {
    const combined = fit([
      ...(pending?.task.items ?? []),
      ...withContext(group, []),
    ]);
    if (combined) {
      pending = combined;
      return;
    }
    const separateGroup = withContext(group, pending?.task.items ?? []);
    let separate = fit(separateGroup);
    if (!separate && separateGroup[0].earlierStories) {
      // Keep the summary intact. Only whole fields may accompany it.
      const summary = group[0];
      separate = fit(group);
      for (const text of separateGroup[0].earlierStories) {
        const prior = separate?.task.items[0].earlierStories ?? [];
        separate =
          fit([{ ...summary, earlierStories: [...prior, text] }]) ?? separate;
      }
      if (separate) limited.push(labels.get(summary.itemId)!);
    }
    if (separate) {
      if (pending) requests.push(pending);
      pending = separate;
    } else if (group.length > 1) {
      for (const item of group) append([item]);
    } else oversized.push(labels.get(group[0].itemId) ?? group[0].section);
  }
  for (let start = 0; start < task.items.length;) {
    const role = task.items[start].roleId;
    let end = start + 1;
    while (role && task.items[end]?.roleId === role) end++;
    append(task.items.slice(start, end));
    start = end;
  }
  // Use spare room in the final request for career context. Prefer breadth
  // across roles before adding more stories. Never start a call for context.
  const last = pending?.task.items.at(-1);
  if (pending && last?.section === "summary" && requests.length) {
    const previous = requests.flatMap((r) => r.task.items);
    const seen = new Set<string>();
    const primary: CheckItem[] = [];
    const rest: CheckItem[] = [];
    for (const entry of previous) {
      if (entry.section === "skills") primary.unshift(entry);
      else if (entry.roleId) {
        if (entry.section === "roleSummary" || !seen.has(entry.roleId))
          primary.push(entry);
        else rest.push(entry);
        seen.add(entry.roleId);
      }
    }
    const evidence: string[] = [];
    let partial = false;
    const others = pending.task.items.slice(0, -1);
    for (const entry of [...primary, ...rest]) {
      const text = [entry.context, ...entry.fields.map((f) => f.text)].join(
        " · ",
      );
      const candidate = fit([
        ...others,
        { ...last, careerEvidence: [...evidence, text] },
      ]);
      if (candidate) {
        evidence.push(text);
        pending = candidate;
      } else partial = true;
    }
    if (partial) limited.push("overall Summary");
  }
  if (pending) requests.push(pending);
  return { requests, oversized, limited };
}

// Project the same privacy-filtered evidence into a single-item recheck.
// No other role or Profile fields travel with a role summary.
export function summaryCheck(task: CheckTask, itemId: string, wording?: string) {
  const target = task.items.find(i => i.itemId === itemId);
  if (!target || (target.section !== "roleSummary" && target.section !== "summary")) return;
  const role = target.section === "roleSummary";
  const evidence = task.items.flatMap(i => {
    if (role) return i.section === "experience" && i.roleId === itemId
      ? i.fields.map(f => f.text) : [];
    return i.roleId || i.section === "skills"
      ? [[i.context, ...i.fields.map(f => f.text)].filter(Boolean).join(" · ")] : [];
  });
  const item = { ...target };
  if (wording) item.fields = [{ fieldId: target.section, text: wording }];
  if (evidence.length) {
    if (role) item.earlierStories = evidence;
    else item.careerEvidence = evidence;
  }
  return { ...task, items: [item] };
}

// Only a completed rewrite recheck can pin a pass. A role's evidence is
// independent of edits elsewhere. The overview depends on every role.
export function pinnedSummaries(draft: Draft, task: CheckTask, rewrite: NonNullable<SavedCheck["validatedRewrite"]>["document"]) {
  const passes = new Map<string, CheckRecord>();
  for (const saved of [draft.evaluation, ...(draft.earlierEvaluations ?? [])]) {
    const pin = saved?.validatedRewrite;
    if (!saved || !pin || passes.has(pin.itemId) ||
      JSON.stringify(pin.document) !== JSON.stringify(rewrite) ||
      !draft.receipts.some(r => r.id === saved.requestId && r.outcome === "Completed")) continue;
    const current = summaryCheck(task, pin.itemId);
    if (!current) continue;
    try {
      const prior = summaryCheck(JSON.parse(saved.snapshot), pin.itemId);
      const row = saved.records.find(r => r.itemId === pin.itemId);
      if (row?.state === "pass" && row.roleId === current.items[0].roleId &&
        JSON.stringify(prior) === JSON.stringify(current)) passes.set(pin.itemId, row);
    } catch {
      // Unreadable historical snapshots cannot authorize a pass.
    }
  }
  return passes;
}
