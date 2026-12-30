import {
  checkRequest,
  type CheckRequest,
  selection,
  type CheckTask,
  type CheckItem,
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
      oversized.push(label);
      return;
    }
    if (!fields.every((f) => safe(f.text))) {
      omitted = true;
      return;
    }
    labels.set(itemId, label);
    items.push({ section, itemId, roleId, context, fields });
  }
  for (const company of companies)
    for (const role of company.roles) {
      roleNumber++;
      const context = [
        company.employer,
        role.title,
        role.team,
        role.dates,
        role.summary,
        ...(role.skills ?? []),
      ]
        .filter((v) => {
          if (!v) return false;
          if (safe(v)) return true;
          omitted = true;
          return false;
        })
        .join(" · ");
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
  if (single) return { requests: [single], oversized };
  if (new Set(task.items.map((i) => i.itemId)).size !== task.items.length)
    return { requests, oversized };
  let pending: CheckRequest | undefined;
  function append(group: CheckItem[]) {
    const combined = fit([...(pending?.task.items ?? []), ...group]);
    if (combined) {
      pending = combined;
      return;
    }
    const separate = fit(group);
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
  if (pending) requests.push(pending);
  return { requests, oversized };
}
