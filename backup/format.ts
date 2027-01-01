import { scene } from "../catalog/scene";
import { mapResponses } from "../catalog/practice";
import { compose, pinnedTarget, practiceTarget } from "../answer";
import { targetFields } from "../targetList";
import { normalizeName, roleKey } from "../NameLookup";
import { defaults } from "../preferences";
import { z } from "zod";
import { practiceAssistance, reuse, signal, application, opening, practice, legacyPrompt, prompt, session, legacyStage, stage, type Round } from "../interviews";
import { answerRubrics, newestFirst, questions, type Plan } from "../plan";
import { criteria } from "../runbook";
import { followedRole, preferences } from "../watches";
import { assessments, consistentBehavior, consistentDesign, consistentStatus, consistentTarget, history, runbookHistory } from "./history";
import { draft, readResumes, restoredOriginal, shared, version } from "./resumes";

const id = z.uuid();
const text = z.string();
const goal = z.object({
  id, date: z.iso.date().optional(), hours: z.number().min(0.5).max(80).multipleOf(0.5).optional(),
}).refine(g => g.date !== undefined || g.hours !== undefined);
const legacyRole = z.object({
  id: followedRole.shape.id, title: followedRole.shape.title, level: text.max(80), location: text.max(80),
  stages: z.array(legacyStage).optional(), goal: goal.optional(), watch: z.boolean().optional(),
});
const role = legacyRole.extend({ stages: z.array(stage).optional() });
const savedSession = session.pick({
    id: true, role: true, round: true, label: true, answer: true,
    revision: true, finished: true, story: true, origin: true,
  }).extend({ question: prompt, revision: z.int().nonnegative() })
    .refine(s => !s.finished || !!s.answer.trim())
    .refine(s => s.question.type === "Behavioral" ||
      (s.question.type === "System design" && s.story === undefined && s.origin === undefined));
const company = z.object({
  id, name: text.trim().min(1), goal: goal.optional(), roles: z.array(legacyRole),
  monitor: preferences.optional(),
  questions: z.array(legacyPrompt).optional(),
  openings: z.array(opening.pick({
    id: true, role: true, title: true, location: true, date: true,
  })).optional(),
  applications: z.array(application.pick({
    id: true, title: true, role: true, opening: true, status: true,
    applied: true, submitted: true, followUp: true, next: true, notes: true, schedule: true,
  })).optional(),
  sessions: z.array(savedSession.safeExtend({ question: legacyPrompt })).optional(),
  practice: z.array(practice.pick({
    id: true, role: true, round: true, name: true, question: true, paused: true, prompt: true,
    kind: true, date: true, assistance: true, notes: true,
  }).refine(p => p.kind !== "New practice" || !!p.notes.trim())).optional(),
});
const attempt = z.object({
  id, company: id.nullable(), role: id.optional(), goal: id.optional(),
  question: text.min(1), catalogVersion: text.min(1), response: text.regex(/\S/), date: z.iso.datetime(),
});
const header = { format: "offerbound.local-backup", schemaVersion: 1 } as const;
const schema = z.object({
  format: z.literal(header.format), schemaVersion: z.literal(header.schemaVersion),
  companies: z.array(company), standaloneRoles: z.array(legacyRole), attempts: z.array(attempt),
  drafts: z.array(draft), versions: z.array(version),
});
const fullSession = savedSession.safeExtend({
  catalogResponses: session.shape.catalogResponses,
  ...history,
  practiceLevel: session.shape.practiceLevel, practiceRole: session.shape.practiceRole, parts: session.shape.parts,
});
const v2 = schema.extend({
  answerRubrics: answerRubrics.optional(),
  questions: z.array(prompt).optional(), sessions: z.array(fullSession).optional(),
  versions: z.array(version.safeExtend({ savedAt: z.iso.datetime({ precision: 3 }) })),
  schemaVersion: z.literal(2), defaults: defaults.optional(), shared: shared.optional(),
  standaloneRoles: z.array(role),
  companies: z.array(company.extend({
    roles: z.array(role),
    ...targetFields, questions: z.array(prompt).optional(),
    runbookVersion: z.int().positive().optional(), signals: z.array(signal).optional(),
    reuse: z.array(reuse).optional(), sessions: z.array(fullSession).optional(),
  })),
  attempts: z.array(attempt.extend({ assessments })),
});
export function companyRecord(c: z.infer<typeof v2>["companies"][number]) {
  const { id, name, goal, priority, archived, pursuit, cooldown } = c;
  return { id, name, goal, priority, archived, pursuit, cooldown };
}

export type Snapshot = z.infer<typeof schema>;
function migrateV1(data: Snapshot) {
  // V1 had no settings. Never synthesize them from the receiving device.
  for (const resume of [...data.drafts, ...data.versions]) {
    for (const company of resume.companies) {
      if (company.roles.some(role => role.stories.some(story => story.confirmation)))
        throw new BackupError("Invalid or unknown records. Choose an unedited export.");
    }
  }
  const versions = data.versions.map(row => {
    if (/\.\d{3}\d*[1-9]\d*Z$/.test(row.savedAt))
      throw new BackupError("A saved timestamp exceeds browser millisecond precision.");
    return { ...row, savedAt: new Date(row.savedAt).toISOString() };
  });
  return v2.parse({ ...data, versions, schemaVersion: 2 });
}
export const limit = 16 * 1024 * 1024;

export class BackupError extends Error {}

function checkSize(value: unknown) {
  let remaining = 10_000;
  function visit(item: unknown, depth: number) {
    if (!item || typeof item !== "object") return;
    if (depth > 24) throw new BackupError("Invalid backup nesting.");
    if (Array.isArray(item)) {
      remaining -= item.length;
      if (remaining < 0) throw new BackupError("Backups support up to 10,000 array entries in total.");
      for (const child of item) visit(child, depth + 1);
    } else {
      for (const [key, child] of Object.entries(item)) {
        if (key === "scene" && typeof child === "string" && child) {
          let decoded: unknown;
          try {
            decoded = JSON.parse(child);
          } catch {
            throw new BackupError("Invalid or unknown records. Choose an unedited export.");
          }
          visit(decoded, depth + 1);
        } else visit(child, depth + 1);
      }
    }
  }
  visit(value, 0);
}

function promptText(q: z.infer<typeof prompt>) {
  return [q.text, q.detail].filter(Boolean).join("\n");
}

function inventory(data: z.infer<typeof v2>, source: "workspace" | "file") {
  function check(valid: unknown, category: string): asserts valid {
    if (valid) return;
    throw new BackupError(source === "file"
      ? "Duplicate ID or broken reference. Choose a complete export with its original versions."
      : "Duplicate ID or broken reference in this browser. Review local " + category + " before retrying.");
  }

  const groups = new Map<string, Map<string, string>>();
  function add(kind: string, key: string, value: unknown) {
    const rows = groups.get(kind) ?? new Map<string, string>();
    check(!rows.has(key), kind.toLowerCase());
    rows.set(key, JSON.stringify(value, (_, item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map(k => [k, item[k]]))
        : item));
    groups.set(kind, rows);
  }
  for (const [type, text] of Object.entries(data.answerRubrics ?? {}))
    add("Answer rubrics", type, text);
  const openings = new Set<string>();
  type Story = { text: string; employer: string; role: string; title?: string };
  const versions = new Map<string, { name: string; number: number; stories: Map<string, Story> }>();
  const key = (r: { resumeId: string; versionId: string }) => JSON.stringify([r.resumeId, r.versionId]);
  const records = [...data.drafts, ...data.versions];
  const histories = new Map<string, typeof records>();
  for (const record of records) {
    const history = histories.get(record.resumeId) ?? [];
    history.push(record);
    histories.set(record.resumeId, history);
  }
  for (const history of histories.values()) {
    try {
      restoredOriginal(history);
    } catch {
      throw new BackupError("Cannot verify approved resume evidence. Check contributions, wording, numbers and cited role or proposal blocks. Original documents are excluded.");
    }
  }
  for (const r of records) {
    const ids = new Set<string>();
    const stories = new Map<string, Story>();
    function unique(id: string) {
      check(!ids.has(id), "resume work experience");
      ids.add(id);
    }
    for (const employer of r.companies) {
      unique(employer.id);
      for (const job of employer.roles) {
        unique(job.id);
        for (const story of job.stories) {
          unique(story.id);
          stories.set(story.id, {
            employer: employer.employer, role: job.title, title: story.title,
            text: story.wording.trim() ||
              [story.context, story.contribution, story.outcome].filter(Boolean).join("\n").trim(),
          });
        }
      }
    }
    if ("versionId" in r) {
      versions.set(key(r), { name: r.name, number: 0, stories });
      add("Resume versions", key(r), r);
    } else add("Resume drafts", r.resumeId, r);
  }
  if (data.shared) {
    const ids = data.shared.companies.flatMap(c => [c.id, ...c.roles.flatMap(r => [r.id, ...r.stories.map(s => s.id)])]);
    check(ids.length === new Set(ids).size, "shared experience");
    add("Shared Profile and Work Experience", "shared", data.shared);
  }
  let linked = 0;
  for (const r of data.drafts) {
    for (const [index, versionId] of r.versions.entries()) {
      const saved = versions.get(key({ resumeId: r.resumeId, versionId }));
      check(saved && !saved.number, "resume version history");
      saved.number = index + 1;
      linked++;
    }
  }
  check(linked === versions.size, "resume version history");
  const resumes = new Map(data.drafts.map(r => [r.resumeId, r]));
  const verified = new Set<string>();
  for (const r of data.drafts) {
    const path = new Set<string>();
    let current: string | undefined = r.resumeId;
    while (current && !verified.has(current)) {
      check(!path.has(current), "tailored resume sources");
      path.add(current);
      current = resumes.get(current)?.tailoredFrom?.resumeId;
    }
    for (const id of path) verified.add(id);
  }
  const goals = new Map<string, string | undefined>();
  const stageIds = new Set<string>();
  const goalIds = new Set<string>();
  function uniqueGoal(value?: z.infer<typeof goal>) {
    if (!value) return;
    check(!goalIds.has(value.id), "target goals");
    goalIds.add(value.id);
  }
  const rounds = new Map<string, string>();
  const expected = new Map<string, Round["type"]>();
  function round(id: string, role: string) {
    check(!rounds.has(id), "interview rounds");
    rounds.set(id, role);
  }
  const companyNames = new Set<string>();
  const roleNames = new Set<string>();
  function normalized(value: string) {
    return normalizeName(value).toLowerCase();
  }
  function target(r: z.infer<typeof role>, parent: string | null) {
    const identity = JSON.stringify(parent === null ? [normalized(r.title)] :
      [parent, roleKey(r)]);
    check(!roleNames.has(identity), "duplicate target roles");
    roleNames.add(identity);
    add("Roles", r.id, { parent, ...r });
    uniqueGoal(r.goal);
    goals.set(r.id, r.goal?.id);
    for (const stage of r.stages ?? []) {
      check(!stageIds.has(stage.id), "interview stages");
      stageIds.add(stage.id);
      for (const interview of stage.interviews) {
        round(interview.id, r.id);
        expected.set(interview.id, interview.type);
      }
    }
  }
  for (const r of data.standaloneRoles) target(r, null);
  const companies = new Map(data.companies.map(c => [c.id, c]));
  const prompts = new Map(data.companies.flatMap(c =>
    (c.questions ?? []).map(q => [q.id, { owner: c.id, q }] as const)));
  for (const q of data.questions ?? []) prompts.set(q.id, { owner: "", q });
  const tagLabels = new Map<string, string>();
  const snapshots = new Map<string, string>();
  const logs = new Map(data.companies.flatMap(c =>
    (c.practice ?? []).map(p => [p.id, { company: c.id, practice: p }] as const)));
  const historical = new Set<string>();
  function uniqueHistory(id: string) {
    check(!historical.has(id), "assessment history");
    historical.add(id);
  }
  const attempts = new Set(data.attempts.map(a => a.id));
  function practiceRecords(owner: typeof data.companies[number] | undefined, roles: Set<string>) {
    const ownerId = owner?.id ?? "";
    const c: Pick<typeof data.companies[number], "questions" | "sessions" | "signals" | "runbookVersion"> = owner ?? data;
    function question(q: z.infer<typeof prompt>, session = false) {
      if (q.catalog) {
        const catalog = q.catalog;
        check(session && q.id === catalog.question.practiceId && q.version === catalog.question.version &&
          q.text === catalog.question.title && q.detail === catalog.question.prompt && q.type === "Behavioral" &&
          (!catalog.rubric.company || ownerId), "catalog practice version");
        return;
      }
      const current = prompts.get(q.id);
      check(current && (q.version ?? 1) <= (current.q.version ?? 1), "practice question versions");
      const scope = q.companies ?? [current.owner];
      check(current.owner || q.companies, "private question companies");
      check(scope === "all" || (new Set(scope).size === scope.length &&
        scope.every(id => companies.has(id)) && (!session || !ownerId || scope.includes(ownerId))), "private question companies");
      if (q.categoryIds)
        check(q.type === "Behavioral" && new Set(q.categoryIds).size === q.categoryIds.length, "private question categories");
      if (q.tags) {
        const labels = new Set<string>();
        for (const tag of q.tags) {
          const label = tag.label.toLowerCase();
          check(!labels.has(label) && (!tagLabels.has(tag.id) || tagLabels.get(tag.id) === label), "private question tags");
          labels.add(label);
          tagLabels.set(tag.id, label);
        }
      }
      const local = current.owner === ownerId;
      check(local || !q.roles.length, "private question roles");
      check(new Set(q.roles).size === q.roles.length && q.roles.every(role => roles.has(role)), "private question roles");
      if (q.criteria?.length) {
        check((q.type === "Behavioral" || q.companies !== undefined) && new Set(q.criteria).size === q.criteria.length &&
          q.criteria.every(name => Object.hasOwn(criteria, name)), "private question criteria");
      }
      const version = q.version ?? 1;
      const key = q.id + "/" + version;
      // Shared practice snapshots omit role IDs from the original company.
      const activeCriteria = q.type === "Behavioral" ? q.criteria : undefined;
      const value = JSON.stringify([q.text, q.detail, q.type, activeCriteria, q.focus, q.companies, q.categoryIds, q.weights, q.source, q.tags]);
      if (local) {
        const rolesKey = key + "/roles";
        const ids = JSON.stringify(q.roles);
        check(!snapshots.has(rolesKey) || snapshots.get(rolesKey) === ids, "private question roles");
        snapshots.set(rolesKey, ids);
      }
      check(!snapshots.has(key) || snapshots.get(key) === value, "private question versions");
      snapshots.set(key, value);
    }
    for (const q of c.questions ?? []) {
      question(q);
      add("Private questions", q.id, [ownerId, q]);
    }
    const { check: checkSignals, requestsFit } = runbookHistory(c);
    const drafts = new Set<string>();
    for (const s of c.sessions ?? []) {
      question(s.question, true);
      if (s.question.catalog) {
        const mapped = mapResponses(s.question.catalog, s.catalogResponses ?? {});
        const fields = s.question.catalog.format.steps.flatMap(step => step.sections.flatMap(section => section.fields));
        check(Object.entries(s.catalogResponses ?? {}).every(([id, value]) => {
          const field = fields.find(f => f.id === id);
          if (!field) return false;
          if (field.kind === "excalidraw") {
            const parsed = scene.safeParse(value);
            return parsed.success && parsed.data === value;
          }
          if (field.kind === "multi-select") return Array.isArray(value) && new Set(value).size === value.length &&
            value.every(id => field.options?.some(option => option.id === id));
          return typeof value === "string" && (!field.options || !value || field.options.some(option => option.id === value));
        }) && s.answer === mapped.answer && (!s.finished || !mapped.missing.length), "catalog responses");
      } else check(!s.catalogResponses, "catalog responses");
      check(!s.role || (roles.has(s.role) && (!s.question.roles.length || s.question.roles.includes(s.role))), "practice session roles");
      if (s.round) {
        const type = expected.get(s.round);
        check(s.role && rounds.get(s.round) === s.role && (type === "Other" || type === s.question.type), "practice session rounds");
      }
      let record = s;
      if (!s.finished) {
        const target = practiceTarget(data, owner, s);
        if (!s.practiceLevel && !s.needsLevel) record = { ...s, ...pinnedTarget(target) };
        const scope = JSON.stringify([s.question.id, s.question.type, s.role, s.round, target.value]);
        check(!drafts.has(scope), "practice drafts");
        drafts.add(scope);
      }
      const log = logs.get(s.id);
      if (s.finished && s.round) {
        check(log && log.company === ownerId, "completed practice logs");
        const p = log.practice;
        check(p.role === s.role && p.round === s.round && p.question === s.question.id &&
          p.prompt === promptText(s.question) && (s.evaluated === undefined || p.assistance === practiceAssistance(s)) &&
          p.name === s.label && p.notes === s.answer && p.date === s.finished &&
          p.kind === "New practice" && !p.paused, "completed practice logs");
      } else check(!log, "practice logs");
      if (s.needsLevel) check(!s.finished && !s.practiceLevel, "unselected practice level");
      if (s.parts) check(s.question.type === "Behavioral" && compose(s.parts) === s.answer, "guided answer");
      if (s.rewriteFields) check(s.rewritten && s.rewriteFields.every(i => (s.parts ?? [s.answer])[i]?.trim()), "rewrite fields");
      if (s.practiceLevel && s.design) check(s.design.answer.level === s.practiceLevel, "design target");
      for (const receipt of s.receipts ?? []) uniqueHistory(receipt.id);
      const evaluations = s.evaluations ?? [];
      const changes = s.changes ?? [];
      const session = { ...s, evaluations, changes };
      check(consistentTarget(session, !ownerId), "submitted practice target");
      check(consistentStatus(session, c), "practice assessment status");
      check(consistentDesign(session, checkSignals, !ownerId), "design revisions");
      check(s.question.type === "Behavioral" ? consistentBehavior(session, checkSignals, promptText(s.question)) :
        !evaluations.length && !changes.length && !s.rewritten, "evaluation history");
      for (const e of evaluations) {
        uniqueHistory(e.id);
        for (const f of e.findings) uniqueHistory(f.receipt.id);
      }
      for (const change of changes) uniqueHistory(change.receipt.id);
      for (const r of s.design?.reports ?? []) {
        for (const card of r.cards) uniqueHistory(card.receipt.id);
      }
      for (const { origin, story: wording } of [s, ...evaluations]) {
        if (!origin) continue;
        const saved = versions.get(key(origin));
        const story = saved?.stories.get(origin.storyId);
        check(saved && story && wording && story.text === wording, "practice stories and their linked resume versions");
        const { label } = origin;
        if (label !== saved.name.trim() && / · Version \d+(?: · |$)/.test(label)) {
          const prefix = saved.name + " · Version " + saved.number;
          check(label === prefix.trim() ||
            label === [prefix, story.employer, story.role, story.title].filter(Boolean).join(" · ").trim(), "practice stories and their linked resume versions");
        }
      }
      add("Practice sessions", s.id, [ownerId, record]);
    }
    check(requestsFit(), "assessment request limits");
  }
  practiceRecords(undefined, new Set());
  for (const c of data.companies) {
    const name = normalized(c.name);
    check(!companyNames.has(name), "duplicate company names");
    companyNames.add(name);
    if (c.signals || c.runbookVersion) {
      for (const signal of c.signals ?? []) uniqueHistory(signal.id);
      add("Runbooks", c.id, [c.runbookVersion, c.signals]);
    }
    add("Companies", c.id, companyRecord(c));
    uniqueGoal(c.goal);
    if (c.monitor) add("Watches", c.id, c.monitor);
    const roles = new Set(c.roles.map(r => r.id));
    for (const r of c.roles) target(r, c.id);
    practiceRecords(c, roles);
    const sources = new Map<string, string>();
    for (const o of c.openings ?? []) {
      check(roles.has(o.role), "saved opening roles");
      sources.set(o.id, o.role);
      openings.add(o.id);
      add("Saved openings", o.id, [c.id, o]);
    }
    for (const a of c.applications ?? []) {
      check(roles.has(a.role) && (!a.opening || sources.get(a.opening) === a.role), "application roles and openings");
      if (a.submitted) {
        const saved = versions.get(key(a.submitted));
        check(saved && saved.number === a.submitted.number, "submitted resume versions");
        const { label } = a.submitted;
        if (label !== saved.name.trim() && / · Version \d+$/.test(label))
          check(label === (saved.name + " · Version " + saved.number).trim() ||
            label === "Saved resume · Version " + saved.number, "submitted resume versions");
      }
      for (const s of a.schedule) {
        check(!s.expected || (expected.has(s.expected) && rounds.get(s.expected) === a.role), "scheduled interviews");
        round(s.id, a.role);
      }
      add("Applications", a.id, [c.id, a]);
    }
    for (const link of c.reuse ?? []) {
      const log = logs.get(link.attempt)?.practice;
      check(roles.has(rounds.get(link.round) ?? "") &&
        (attempts.has(link.attempt) || (log && !log.paused && log.round !== link.round)), "practice reuse links");
      add("Practice reuse", JSON.stringify([link.round, link.attempt]), c.id);
    }
    const paused = new Set<string>();
    for (const p of c.practice ?? []) {
      if (p.paused) {
        check(p.kind === "New practice" && !paused.has(p.round), "paused practice logs");
        paused.add(p.round);
      }
      check(roles.has(p.role) && rounds.get(p.round) === p.role, "interview practice rounds");
      if (p.question) {
        const record = prompts.get(p.question);
        check(record, "interview practice questions");
        const { owner, q } = record;
        const scope = q.companies ?? [owner];
        check(scope === "all" || scope.includes(c.id) || (q.companies && (q.version ?? 1) > 1), "interview practice questions");
        if (q.version === 1) {
          const type = expected.get(p.round) ?? "Other";
          check((type === "Other" || type === q.type) &&
            (owner !== c.id || !q.roles.length || q.roles.includes(p.role)) && p.prompt === promptText(q), "interview practice questions");
        }
      }
      add("Interview practice", p.id, [c.id, p]);
    }
  }
  for (const r of [...data.drafts, ...data.versions]) {
    const from = r.tailoredFrom;
    check(JSON.stringify(from) === JSON.stringify(resumes.get(r.resumeId)?.tailoredFrom), "tailored resume sources");
    if (from) {
      const saved = versions.get(key(from));
      check(saved && from.resumeId !== r.resumeId && openings.has(from.openingId), "tailored resumes and their source versions and openings");
      if (from.label !== saved.name && / · Version \d+ · [a-f0-9]{8}$/i.test(from.label))
        check(from.label === saved.name + " · Version " + saved.number + " · " + from.versionId.slice(0, 8), "tailored resume sources");
    }
  }
  for (const a of data.attempts) {
    check(!logs.has(a.id), "starter answers");
    const c = a.company ? companies.get(a.company) : undefined;
    check(!a.company || c, "starter answers");
    check(!a.role || c?.roles.some(r => r.id === a.role), "starter answers");
    check(!a.goal || (a.role ? goals.get(a.role) : c?.goal?.id) === a.goal, "starter answers");
    check(questions.some(q => q.id === a.question && q.version === a.catalogVersion), "starter answers");
    for (const assessment of a.assessments ?? []) {
      uniqueHistory(assessment.id);
      check(assessment.version === a.catalogVersion && (assessment.outcome === "Completed") === !!assessment.feedback, "starter assessment versions");
    }
    add("Starter answers", a.id, a);
  }
  return groups;
}

export async function snapshot(plan: Plan) {
  return project(plan, await readResumes());
}

function exportSession(s: NonNullable<Plan["sessions"]>[number]) {
  return { ...s, evaluations: s.evaluations.length ? s.evaluations : undefined,
    changes: s.changes.length ? s.changes : undefined };
}

export function project(plan: Plan, resumes: { drafts: unknown[]; versions: unknown[]; shared?: unknown }) {
  const data = v2.parse({
    ...header, schemaVersion: 2,
    answerRubrics: plan.answerRubrics,
    questions: plan.questions,
    sessions: plan.sessions?.map(exportSession),
    companies: plan.companies.map(c => ({
      ...c, monitor: c.monitor ?? c.restoredWatch,
      sessions: c.sessions?.map(exportSession),
    })),
    standaloneRoles: plan.standaloneRoles ?? [],
    attempts: plan.attempts.map(a => ({
      id: a.id, company: a.company, role: a.role, goal: a.goal, date: a.date,
      response: a.response, question: a.question,
      assessments: a.assessments.length ? a.assessments.map(record => {
        const q = questions.find(q => q.id === a.question && q.version === record.version);
        if (!q || q.prompt !== record.evidence.question || q.rubric !== record.evidence.rubric)
          throw new BackupError("Review local starter assessment evidence before retrying.");
        return { ...record, answer: record.evidence.answer };
      }) : undefined,
      catalogVersion: questions.find(q => q.id === a.question && q.prompt === a.prompt)?.version,
    })),
    ...resumes,
  });
  checkSize(data);
  return { data, records: inventory(data, "workspace") };
}

// Projection strips fields outside the contract on export. On input even nested
// extensions or lossy normalization must fail until explicitly supported.
export function unchanged(raw: unknown, parsed: unknown, allowDefaults = false): boolean {
  if (raw === parsed) return true;
  if (!raw || !parsed || typeof raw !== "object" || typeof parsed !== "object") return false;
  return (allowDefaults || Object.keys(raw).length === Object.keys(parsed).length) &&
    Object.entries(raw).every(([k, v]) => Object.hasOwn(parsed, k) && unchanged(v, Reflect.get(parsed, k), allowDefaults));
}

export function inspect(raw: unknown) {
  if (!raw || typeof raw !== "object" || !("format" in raw) || raw.format !== header.format)
    throw new BackupError("Choose an Offerbound backup JSON file.");
  if (!("schemaVersion" in raw) || (raw.schemaVersion !== 1 && raw.schemaVersion !== 2))
    throw new BackupError("Unsupported schema version. Choose a version 1 or 2 backup.");
  checkSize(raw);
  const parsed = (raw.schemaVersion === 1 ? schema : v2).safeParse(raw);
  if (!parsed.success || !unchanged(raw, parsed.data))
    throw new BackupError("Invalid or unknown records. Choose an unedited export.");
  const data = parsed.data.schemaVersion === 1 ? migrateV1(parsed.data) : parsed.data;
  for (const company of [data, ...data.companies]) {
    for (const session of company.sessions ?? []) {
      if (!session.evaluations?.length) delete session.evaluations;
      if (!session.changes?.length) delete session.changes;
    }
  }
  for (const attempt of data.attempts) {
    if (attempt.assessments?.length) attempt.assessments.sort(newestFirst);
    else delete attempt.assessments;
  }
  return { source: raw.schemaVersion, data, records: inventory(data, "file") };
}

export function compare(incoming: ReturnType<typeof inventory>, local: ReturnType<typeof inventory>) {
  return Array.from(incoming, ([kind, rows]) => {
    let added = 0, identical = 0;
    const saved = local.get(kind);
    for (const [key, value] of rows) {
      if (!saved?.has(key)) added++;
      else if (saved.get(key) === value) identical++;
    }
    return { kind, count: rows.size, added, identical, conflicts: rows.size - added - identical };
  });
}
