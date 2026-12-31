import { visibleStory } from "./protocol";
import {
  checkRequest,
  checkTask,
  checkVersion,
  evidenceText,
  findings,
  type PriorFinding,
  type CheckRequest,
  selection,
  type CheckTask,
  type CheckItem,
  type CheckRecord,
  type SavedCheck,
} from "./checks";
import { historicalLine } from "./roles";
import { scanFieldLimit } from "./scan";
import { privateLabel } from "./chinese";
import { maskContacts } from "./rolePrivacy";
import { privatePatterns, sharingFilter, workLine } from "./sharingFilter";
import type { Draft } from "./store";
import { supportingKind } from "./template";

export function checkSelection(
  { template: t, companies, runbooks }: Draft,
  summary: boolean,
  file?: CheckTask["document"],
  version: number = checkVersion,
) {
  const legacy = version < 5;
  const items: CheckItem[] = [];
  const excluded = new Set<string>();
  const missingContributions = new Map<string, string>();
  const maskedRoles = new Set<string>();
  const historicalWork = (line: string) => workLine(line, historicalLine);
  // An evaluation sends reviewed text as written, except Chinese contact and
  // identity details.
  const safe: ReturnType<typeof sharingFilter> = version < 6 ? sharingFilter(t) : value => !privateLabel.test(value);
  const profile = version === 5 ? privatePatterns(t) : undefined;
  function project(text: string, id: string) {
    const projected = maskContacts(text, profile);
    if (projected === text) return text;
    omitted = true;
    maskedRoles.add(id);
    // A fully hidden leading/trailing line can be removed. Interior masks
    // stay in place so a quote never bridges two disjoint source passages.
    const lines = projected.split("\n");
    const visible = (line: string) => /[\p{L}\p{N}]/u.test(line);
    const start = lines.findIndex(visible);
    if (start < 0) return "";
    return lines.slice(start, lines.findLastIndex(visible) + 1).join("\n");
  }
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
      excluded.add(itemId);
      oversized.push(label);
      return;
    }
    if (profile && roleId) {
      fields = fields.map(f => ({ ...f, text: project(f.text, roleId) })).filter(f => f.text.trim());
      if (!fields.length || (section === "experience" && !fields.some(f => f.fieldId === "contribution"))) return;
      context = "";
    } else {
      const work =
        section === "experience" ||
        section === "roleSummary" ||
        section === "summary";
      const allowed = (text: string) => safe(text, work ? historicalWork : historicalLine);
      const blocked = fields.find((f) => !allowed(f.text));
      if (blocked) {
        omitted = true;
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
        if (!fields.length) return;
      }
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
      if (version >= 6 && role.id) {
        const missing = role.stories.flatMap((story, index) =>
          !story.contribution.trim() && visibleStory(story, role.id).trim() ? ["story " + (index + 1)] : []);
        if (missing.length) {
          missingContributions.set(role.id, "Role " + roleNumber + ", " + missing.join(", "));
          continue;
        }
      }
      const start = items.length;
      const visible = (v: string | undefined) => {
        if (!v) return false;
        if (safe(v, historicalLine)) return true;
        omitted = true;
        return false;
      };
      const details = [
        company.employer,
        role.title,
        role.team,
        role.dates,
      ];
      const projectDetails = (values: string[]) => !profile || !role.id
        ? values.filter(visible)
        : values.map(value => project(value, role.id!)).filter(Boolean);
      const headingParts = projectDetails(details);
      const tokens = role.skills ?? [];
      const skills = projectDetails(tokens);
      const context = legacy ? [
        ...headingParts,
        ...(role.summary && safe(role.summary, historicalWork) ? [role.summary] : []),
        ...skills,
      ].join(" · ") : "";
      for (const [index, story] of role.stories.entries()) {
        if (!story.id || !role.id || !story.contribution.trim()) continue;
        const { confirmation } = story;
        const wording = version >= 6 ? visibleStory(story, role.id) :
          story.approved || (version === 5 && confirmation && "roleId" in confirmation &&
            confirmation.roleId === role.id && confirmation.wording === story.wording)
            ? story.wording : story.contribution;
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
              text: wording !== story.contribution ? wording : "",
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
          [...headingParts, ...skills].join(" · "),
          [{ fieldId: "roleSummary", text: role.summary }],
          role.id,
          "Role " + roleNumber + " summary",
        );
      }
      if (version >= 4 && role.id) {
        const parts = items.splice(start);
        const label = "Role " + roleNumber;
        labels.set(role.id, label);
        const ids = [role.id, ...role.stories.map(s => s.id).filter((id): id is string => !!id)];
        if (ids.some(id => excluded.has(id))) {
          excluded.add(role.id);
          continue;
        }
        const heading = headingParts.join(" · ");
        const fields = parts.find(i => i.section === "roleSummary")?.fields ?? [];
        if (heading) fields.push({fieldId: "heading", text: heading});
        const stories = parts.filter(i => i.section === "experience")
          .map(i => ({ storyId: i.itemId, fields: i.fields }));
        if (profile && !stories.length && !fields.some(f => f.fieldId === "roleSummary") &&
            (maskedRoles.has(role.id) || skills.length !== tokens.length)) continue;
        if (!stories.length && !fields.length) continue;
        items.push({section: "role", itemId: role.id, roleId: role.id,
          context: skills.join(" · "), fields, stories});
      }
    }
  add(
    "skills",
    "skills",
    "Skills",
    t.skills.flatMap((s, i) => {
      if (!privateLabel.test(s.label + "：" + s.value)) return { fieldId: "skill-" + i, text: s.value };
      omitted = true;
      return [];
    }),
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
      /^(projects?|awards?|certifications?|certificates?|languages?|publications?|volunteer(?:ing| experience)?)$/.test(
        supportingKind(label),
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
    missingContributions,
    labels,
    oversized,
  };
}

function careerItem(item: CheckItem) {
  return !!item.roleId || item.section === "skills";
}

function withCareerEvidence(
  summary: CheckItem,
  items: CheckItem[],
  fits: (candidate: CheckItem) => boolean,
) {
  let item = summary;
  let limited = false;
  for (const entry of items) {
    if (!careerItem(entry)) continue;
    const text = evidenceText(entry).join(" · ");
    const candidate = { ...item, careerEvidence: [...(item.careerEvidence ?? []), text] };
    if (fits(candidate)) item = candidate;
    else limited = true;
  }
  return { item, limited };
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
      task: { ...task, items, report: true },
    }).data;
    return input && new Blob([JSON.stringify(input)]).size <= 65536
      ? input
      : undefined;
  }
  const ids = task.items.flatMap(i => [i.itemId, ...(i.stories ?? []).map(s => s.storyId)]);
  if (new Set(ids).size !== ids.length) return { requests, oversized, limited };
  const single = fit(task.items);
  if (single) return { requests: reportLast([single]), oversized, limited };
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
    const others = pending.task.items.slice(0, -1);
    const result = withCareerEvidence(last, previous, candidate => !!fit([...others, candidate]));
    pending.task.items = [...others, result.item];
    if (result.limited) limited.push("overall Summary");
  }
  if (pending) requests.push(pending);
  return { requests: reportLast(requests), oversized, limited };
}

// One report covers the whole run, written once every other result is known.
function reportLast(requests: CheckRequest[]) {
  return requests.map((request, index): CheckRequest => ({
    ...request,
    task: { ...request.task, report: index === requests.length - 1 ? true : undefined },
  }));
}

// Attach verified results the reporting request does not evaluate itself.
export function withPriorFindings(input: CheckRequest, items: CheckItem[], records: CheckRecord[]) {
  if (!input.task.report) return { input, limited: false };
  const included = new Set(input.task.items.map(i => i.itemId));
  let result = input;
  let limited = false;
  for (const item of items) {
    if (included.has(item.itemId)) continue;
    const row = records.find(r => r.itemId === item.itemId);
    if (!row) {
      limited = true;
      continue;
    }
    const entry: PriorFinding = {
      itemId: item.itemId,
      section: item.section,
      heading: item.fields.find(f => f.fieldId === "heading")?.text ?? "",
      verdict: row.review?.verdict ?? null,
      findings: row.review?.recommendations ?? findings(row).map(gap => ({
        action: "gap",
        evidence: [{ storyId: null, fieldId: gap.fieldId, quote: gap.quote }],
        reason: gap.reason,
        question: gap.question,
      })),
    };
    const next = { ...result, task: { ...result.task, priorFindings: [...(result.task.priorFindings ?? []), entry] } };
    if (checkRequest.safeParse(next).success && new Blob([JSON.stringify(next)]).size <= 65536) result = next;
    else limited = true;
  }
  return { input: result, limited };
}

// A retry keeps the original batch boundaries. Already checked items can
// supply evidence for an unchecked summary, never another result slot.
export function retryChecks(batches: CheckRequest[], completed: CheckRecord[]) {
  const done = new Set(completed.map((r) => r.itemId));
  return reportLast(batches.flatMap((input) => {
    const remaining = input.task.items.filter((i) => !done.has(i.itemId));
    if (!remaining.length) return [];
    const prior = input.task.items.filter((i) => done.has(i.itemId));
    const items = remaining.map((item) => {
      if (item.section === "summary") {
        const texts = prior
          .filter(careerItem)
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
    const next: CheckRequest = { ...input, task: { ...input.task, items, report: true } };
    if (checkRequest.safeParse(next).success && new Blob([JSON.stringify(next)]).size <= 65536)
      return [next];
    return [{ ...input, task: { ...input.task, items: remaining } }];
  }));
}

// No other role or Profile fields travel with a role summary.
export function summaryCheck(
  task: CheckTask,
  itemId: string,
  envelope: (evaluation: CheckTask) => unknown,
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
    if (wording) item.fields = [{fieldId: "summary", text: wording}];
    const result = withCareerEvidence(item, task.items, candidate => {
      const input = { ...task, items: [candidate] };
      return checkTask.safeParse(input).success && new Blob([JSON.stringify(envelope(input))]).size <= 65536;
    });
    return { ...task, items: [result.item] };
  } else return;
  return { ...task, items: [item] };
}

// Recheck the complete role with exactly one replacement wording field.
export function rewriteCheck(
  task: CheckTask,
  itemId: string,
  envelope: (evaluation: CheckTask) => unknown,
  storyId?: string,
  wording?: string,
) {
  if (!storyId) return summaryCheck(task, itemId, envelope, wording);
  const role = task.items.find(i => i.section === "role" && i.itemId === itemId && i.roleId === itemId);
  if (!role?.stories?.some(s => s.storyId === storyId)) return;
  const stories = role.stories.map(s => s.storyId !== storyId || !wording ? s : {
    ...s, fields: [...s.fields.filter(f => f.fieldId !== "wording"), {fieldId:"wording", text:wording}],
  });
  return {...task, items:[{...role, stories}]};
}

export type RelatedResult = {
  summary?: CheckRecord;
  unchecked?: "length" | "unverified";
  limited: boolean;
};

// A role rewrite can leave the resume Summary unsupported or contradictory.
// Recheck both together, with the other roles and skills as its evidence.
export function relatedRecheck(
  { task, excluded, missingContributions }: Pick<ReturnType<typeof checkSelection>, "task" | "excluded" | "missingContributions">,
  edited: CheckTask,
  storyIds: string[],
  envelope: (evaluation: CheckTask) => unknown,
): { check: CheckTask } & Pick<RelatedResult, "unchecked" | "limited"> {
  const check: CheckTask = { ...edited, recheck: { storyIds } };
  const [role] = edited.items;
  const summary = task.items.find(i => i.section === "summary");
  const omitted = !!missingContributions.size || [...excluded].some(id =>
    id !== "summary" && id !== "education" && !id.startsWith("section-"));
  if (role.section === "summary") {
    const included = role.careerEvidence?.length ?? 0;
    return { check, limited: omitted || included < task.items.filter(careerItem).length };
  }
  if (!summary) return { check, unchecked: excluded.has("summary") ? "length" : undefined, limited: false };
  const fits = (candidate: CheckItem) => {
    const input = { ...check, items: [role, candidate] };
    return checkTask.safeParse(input).success && new Blob([JSON.stringify(envelope(input))]).size <= 65536;
  };
  if (!fits(summary)) return { check, unchecked: "length", limited: false };
  const { item, limited } = withCareerEvidence(summary, task.items.filter(i => i.itemId !== role.itemId), fits);
  return { check: { ...check, items: [role, item] }, limited: limited || omitted };
}

export function relatedResult(
  { check, unchecked, limited }: ReturnType<typeof relatedRecheck>,
  summary?: CheckRecord,
): RelatedResult {
  return { summary, limited, unchecked: unchecked ?? (check.items.length > 1 && !summary ? "unverified" : undefined) };
}

// Only a completed rewrite recheck can pin a pass. A role's evidence is
// independent of edits elsewhere. The overview depends on every role.
export function pinnedRewrites(
  draft: Draft,
  task: CheckTask,
  rewrite: NonNullable<SavedCheck["validatedRewrite"]>["document"],
) {
  const passes = new Map<string, CheckRecord>();
  let hasStory = false;
  for (const saved of [draft.evaluation, ...(draft.earlierEvaluations ?? [])]) {
    const pin = saved?.validatedRewrite;
    const receipt = draft.receipts.find(r => r.id === saved?.requestId && r.outcome === "Completed");
    if (
      !saved ||
      !pin ||
      passes.has(pin.itemId) ||
      JSON.stringify(pin.document) !== JSON.stringify(rewrite) ||
      !receipt
    )
      continue;
    // A guided role may have no summary. Its pin covers the entire position.
    const envelope = (task: CheckTask) => ({ provider: receipt.provider, engine: receipt.engine, task });
    const projected = (input: CheckTask) => {
      const role = input.items.find(i => i.itemId === pin.itemId && i.section === "role");
      return role && !pin.storyId ? {...input,items:[role]} : rewriteCheck(input, pin.itemId, envelope, pin.storyId);
    };
    const current = projected(task);
    if (!current) continue;
    try {
      const snapshot: CheckTask = JSON.parse(saved.snapshot);
      if (current.items[0].section === "summary" &&
          JSON.stringify(snapshot.items.filter(careerItem)) !== JSON.stringify(task.items.filter(careerItem))) continue;
      const prior = projected(snapshot);
      const row = saved.records.find((r) => r.itemId === pin.itemId);
      if (
        row?.state === "pass" &&
        row.roleId === current.items[0].roleId &&
        JSON.stringify(prior) === JSON.stringify(current)
      ) {
        passes.set(pin.itemId, row);
        if (pin.storyId) hasStory = true;
      }
    } catch {
      // Unreadable historical snapshots cannot authorize a pass.
    }
  }
  return {passes, hasStory};
}
