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
import { sharingFilter, workLine } from "./sharingFilter";
import type { Draft } from "./store";

export function checkSelection(
  { template: t, companies, runbooks }: Draft,
  summary: boolean,
  file?: CheckTask["document"],
  historical = false,
) {
  const items: CheckItem[] = [];
  const excluded = new Map<string, "profile" | "contact" | "size">();
  const partial = new Set<string>();
  const hiddenSummaries = new Map<string, "profile" | "contact">();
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
    const work =
      section === "experience" ||
      section === "roleSummary" ||
      section === "summary";
    const allowed = (text: string) => safe(text, work ? workLine : undefined);
    const blocked = fields.find((f) => !allowed(f.text));
    if (blocked) {
      omitted = true;
      // Keep intact source fields or whole lines only. Never join across a
      // hidden span or send a partial summary for a rewrite.
      if (section === "skills" || section === "education") {
        fields = fields.filter((f) => allowed(f.text));
      } else if (
        (section === "roleSummary" || section === "summary") &&
        fields.length === 1
      ) {
        const lines = blocked.text.split("\n").filter((line) => line.trim());
        const retained = lines.filter(allowed);
        const contactsOnly = lines.every(
          (line) =>
            allowed(line) ||
            /^\s*(?:email|phone|linkedin|github)\s*:\s*\S+\s*$/i.test(line),
        );
        fields =
          contactsOnly &&
          retained.length === 1 &&
          blocked.text.indexOf(retained[0]) ===
            blocked.text.lastIndexOf(retained[0])
            ? [{ ...blocked, text: retained[0] }]
            : [];
      } else fields = [];
      if (!fields.length) {
        excluded.set(
          itemId,
          safe(blocked.text, () => true) ? "contact" : "profile",
        );
        return;
      }
      partial.add(itemId);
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
      const start = items.length;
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
        ...(role.summary && safe(role.summary, workLine) ? [role.summary] : []),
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
      if (!historical && role.id) {
        const parts = items.splice(start);
        const label = "Role " + roleNumber;
        labels.set(role.id, label);
        const ids = [role.id, ...role.stories.map(s => s.id).filter((id): id is string => !!id)];
        if (ids.some(id => excluded.get(id) === "size")) {
          excluded.set(role.id, "size");
          continue;
        }
        if (ids.some(id => excluded.has(id) || partial.has(id)) ||
          details.length !== [company.employer, role.title, role.team, role.dates].filter(Boolean).length ||
          skills.length !== (role.skills ?? []).length) partial.add(role.id);
        const hidden = excluded.get(role.id);
        if (hidden && hidden !== "size") {
          hiddenSummaries.set(role.id, hidden);
          excluded.delete(role.id);
        }
        const heading = details.join(" · ");
        const fields = parts.find(i => i.section === "roleSummary")?.fields ?? [];
        if (heading) fields.push({fieldId: "heading", text: heading});
        const stories = parts.filter(i => i.section === "experience")
          .map(i => ({ storyId: i.itemId, fields: i.fields }));
        if (!stories.length && !fields.length) continue;
        items.push({section: "role", itemId: role.id, roleId: role.id,
          context: skills.join(" · "), fields, stories});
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
    hiddenSummaries,
    partial,
    labels,
    oversized,
  };
}

function evidenceText(item: CheckItem) {
  return [item.context, ...item.fields.map(f => f.text),
    ...(item.stories ?? []).flatMap(s => s.fields.map(f => f.text))].filter(Boolean);
}

// A position is indivisible. Never certify a subset of an oversized role.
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
  const ids = task.items.flatMap(i => [i.itemId, ...(i.stories ?? []).map(s => s.storyId)]);
  if (new Set(ids).size !== ids.length) return { requests, oversized, limited };
  const single = fit(task.items);
  if (single) return { requests: [single], oversized, limited };
  let pending: CheckRequest | undefined;
  for (const item of task.items) {
    const combined = fit([...(pending?.task.items ?? []), item]);
    if (combined) pending = combined;
    else {
      const separate = fit([item]);
      if (!separate) oversized.push(labels.get(item.itemId) ?? item.section);
      else {
        if (pending) requests.push(pending);
        pending = separate;
      }
    }
  }
  // Use spare room for whole positions. Never start a call for context.
  const last = pending?.task.items.at(-1);
  if (pending && last?.section === "summary" && requests.length) {
    const previous = requests.flatMap((r) => r.task.items);
    const primary = previous.filter(i => i.roleId || i.section === "skills");
    const evidence: string[] = [];
    let partial = false;
    const others = pending.task.items.slice(0, -1);
    for (const entry of primary) {
      const text = evidenceText(entry).join(" · ");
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

// A retry keeps the original batch boundaries. Already checked items can
// supply evidence for an unchecked summary, never another result slot.
export function retryChecks(batches: CheckRequest[], completed: CheckRecord[]) {
  const done = new Set(completed.map((r) => r.itemId));
  return batches.flatMap((input) => {
    const remaining = input.task.items.filter((i) => !done.has(i.itemId));
    if (!remaining.length) return [];
    const prior = input.task.items.filter((i) => done.has(i.itemId));
    const items = remaining.map((item) => {
      if (item.section === "summary") {
        const texts = prior
          .filter((i) => i.roleId || i.section === "skills")
          .flatMap(evidenceText)
          .filter(Boolean);
        if (texts.length)
          return {
            ...item,
            careerEvidence: [...(item.careerEvidence ?? []), ...texts],
          };
      }
      return item;
    });
    const next = { ...input, task: { ...input.task, items } };
    if (checkRequest.safeParse(next).success && new Blob([JSON.stringify(next)]).size <= 65536)
      return [next];
    return [{ ...input, task: { ...input.task, items: remaining } }];
  });
}

// Project the same privacy-filtered evidence into a single-item recheck.
// No other role or Profile fields travel with a role summary.
export function summaryCheck(
  task: CheckTask,
  itemId: string,
  wording?: string,
) {
  const target = task.items.find((i) => i.itemId === itemId);
  if (!target) return;
  const item = { ...target };
  if (target.section === "role") {
    if (!target.fields.some(f => f.fieldId === "roleSummary")) return;
    if (wording) item.fields = target.fields.map(f =>
      f.fieldId === "roleSummary" ? { ...f, text: wording } : f);
  } else if (target.section === "summary") {
    const evidence = task.items.filter(i => i.roleId || i.section === "skills")
      .map(i => evidenceText(i).join(" · "));
    if (wording) item.fields = [{fieldId: "summary", text: wording}];
    if (evidence.length) item.careerEvidence = evidence;
  } else return;
  return { ...task, items: [item] };
}

// Only a completed rewrite recheck can pin a pass. A role's evidence is
// independent of edits elsewhere. The overview depends on every role.
export function pinnedSummaries(
  draft: Draft,
  task: CheckTask,
  rewrite: NonNullable<SavedCheck["validatedRewrite"]>["document"],
) {
  const passes = new Map<string, CheckRecord>();
  for (const saved of [draft.evaluation, ...(draft.earlierEvaluations ?? [])]) {
    const pin = saved?.validatedRewrite;
    if (
      !saved ||
      !pin ||
      passes.has(pin.itemId) ||
      JSON.stringify(pin.document) !== JSON.stringify(rewrite) ||
      !draft.receipts.some(
        (r) => r.id === saved.requestId && r.outcome === "Completed",
      )
    )
      continue;
    const current = summaryCheck(task, pin.itemId);
    if (!current) continue;
    try {
      const prior = summaryCheck(JSON.parse(saved.snapshot), pin.itemId);
      const row = saved.records.find((r) => r.itemId === pin.itemId);
      if (
        row?.state === "pass" &&
        row.roleId === current.items[0].roleId &&
        JSON.stringify(prior) === JSON.stringify(current)
      )
        passes.set(pin.itemId, row);
    } catch {
      // Unreadable historical snapshots cannot authorize a pass.
    }
  }
  return passes;
}
