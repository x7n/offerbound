import { savedCheck } from "./checks";
import { revisions, sameRunbook } from "./rubric";
import { isImportedStory, requiresCitation, reviewLink } from "./evaluation";
import { recoverWorkspaceEdit, settleLegacyPlan, settleTargetPlan, readWorkspace, type Plan } from "../plan";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { z } from "zod";

import { bullet, describe, describeHeading, readPeriod } from "./roles";
import { clearRole, savedCitation, storyRows } from "./protocol";
import {
  template,
  emptyTemplate,
  readTemplate,
  segmentExperience,
  roleDetails,
} from "./template";
import { joinLines } from "./VersionText";
import { receipt } from "../agents";
import {
  citedEvidence,
  confirmation,
  sourceFacts,
  sourceMetrics,
  containsFact,
  finding,
  matchingBlock,
  roleLines,
  roleMetrics,
  savedRoleMatches,
  supportedNumbers,
  type Association,
  type Output,
} from "./protocol";

const story = z.object({
  confirmation: confirmation.optional(),
  id: z.string().optional(),
  title: z.string().optional(),
  context: z.string(),
  contribution: z.string(),
  outcome: z.string(),
  excerpt: z.string(),
  sourceLine: z.int().positive().optional(),
  unverifiedExcerpt: z.literal(true).optional(),
  wording: z.string(),
  approved: z.boolean(),
  reviewedAfterRestore: z.literal(true).optional(),
  detected: z.boolean().optional(),
  legacyAuthored: z.literal(true).optional(),
  proposal: z.string(),
  origin: z
    .object({
      block: z.string(),
      employer: z.string(),
      title: z.string(),
      team: z.string(),
      dates: z.string(),
    })
    .optional(),
});
export const assignment = z.object({ lines: z.array(z.int().positive()), tenure: z.string().optional() });
const role = z.object({
  assignment: assignment.optional(),
  id: z.string().optional(),
  title: z.string(),
  team: z.string(),
  dates: z.string(),
  location: z.string().optional(),
  summary: z.string().optional(),
  skills: z.array(z.string()).optional(),
  sourceBlock: z.string().optional(),
  sourceEmployer: z.string().optional(),
  period: z
    .object({ start: z.string(), end: z.string(), present: z.boolean() })
    .optional(),
  stories: z.array(story),
});
const company = z.object({
  id: z.string().optional(),
  employer: z.string(),
  roles: z.array(role),
});
const versionHeader = z.object({
  name: z.string().optional(),
  versionId: z.string(),
  savedAt: z.date(),
});
const lineage = z.object({
  openingId: z.string(),
  resumeId: z.string(),
  versionId: z.string(),
  label: z.string(),
});
const baseline = z.object({
    link: reviewLink.optional(),
    selection: z.string().optional(),
    requestId: z.string().optional(),
    version: z.string(),
    finding: z.string(),
    excerpt: z.string(),
    count: z.number(),
    partial: z.boolean(),
    preliminary: z.string().optional(),
    changed: z.boolean().optional(),
});
const draft = z.object({
  evaluation: savedCheck.optional(),
  earlierEvaluations: savedCheck.array().optional(),
  lifetime: z.uuid().optional(),
  archived: z.boolean().optional(),
  targetCompany: z.string().optional(),
  targetRole: z.string().optional(),
  tailoredFrom: lineage.optional(),
  name: z.string().optional(),
  versions: z.array(versionHeader).optional(),
  metadataWrites: z.number().int().nonnegative().optional(),
  runbooks: revisions.optional(),
  previousBaselines: z.array(baseline).optional(),
  baseline: baseline.optional(),
  revision: z.number().int().nonnegative(),
  companies: z.array(company),
  contact: z.string().optional(),
  template: template.optional(),
  receipts: z.array(receipt.extend({ task: z.string() })),
  findings: z.array(
    finding.extend({
      link: reviewLink.optional(),
      criterion: z.string(),
      target: z.string(),
      selection: z.string(),
      requestId: z.string(),
    }),
  ),
});
const original = z.object({
  // Line ranges refer only to this immutable text, never to edited wording.
  matches: z.array(z.object({
    line: z.int().positive(), end: z.int().positive(), label: z.string(),
  })).optional(),
  name: z.string(),
  text: z.string(),
  blank: z.boolean().optional(),
  imported: z.literal(true).optional(),
  file: z.instanceof(File).optional(),
  blocks: z.array(z.string()).optional(),
  lineCitations: z.array(z.object({ line: z.int().positive(), excerpt: z.string() })).optional(),
});

export type Story = z.infer<typeof story>;
export type Company = z.infer<typeof company>;
export type Role = z.infer<typeof role>;
export type Draft = z.infer<typeof draft> & {
  template: z.infer<typeof template>;
};
export type Original = z.infer<typeof original>;
export type Resume = { id: string; source: Original; draft: Draft; latestVersion?: ResumeVersion };

function restoreDraft(value: unknown) {
  const saved = draft.parse(value);
  for (const company of saved.companies) {
    company.id ??= crypto.randomUUID();
    for (const role of company.roles) {
      role.id ??= crypto.randomUUID();
      for (const story of role.stories) story.id ??= crypto.randomUUID();
    }
  }
  if (!saved.template) {
    const fields = emptyTemplate();
    if (saved.contact) {
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(saved.contact))
        fields.email = saved.contact;
      else
        fields.custom.push({ label: "Contact details", value: saved.contact });
    }
    saved.template = fields;
    delete saved.contact;
  }
  return { ...saved, template: saved.template };
}

export function newStory(): Story {
  return {
    id: crypto.randomUUID(),
    context: "",
    contribution: "",
    outcome: "",
    excerpt: "",
    wording: "",
    proposal: "",
    approved: false,
  };
}

export function newRole(): Role {
  return {
    id: crypto.randomUUID(),
    title: "",
    team: "",
    dates: "",
    stories: [newStory()],
  };
}

type StoryRole = Association & Pick<Role, "sourceBlock" | "sourceEmployer">;

type Source = Pick<Original, "text" | "blocks" | "lineCitations">;

function savedHeading(block: string) {
  const citation = savedCitation(block);
  return citation.valid && citation.structured && citation.legacy
    ? describeHeading(citation.header.split("\n"), "", true)
    : describe(block.split("\n"));
}

export function promotionSource(blocks: string[], block: string) {
  const matches = blocks.filter(row => row.includes(block));
  if (matches.length !== 1 || matches[0] !== block) return;
  for (let i = blocks.indexOf(block) - 1; i >= 0; i--) {
    const heading = savedHeading(blocks[i]);
    if (heading.employer) return { block: blocks[i], employer: heading.employer };
    if (!heading.canInherit) return;
  }
}

export function sourceChecks({ text, blocks, lineCitations }: Source) {
  const complete = new Map<string, boolean>();
  const distinct = new Map<string, boolean>();
  const roleMasks = new Map<string, ReturnType<typeof roleMetrics> | undefined>();
  let parsed: ReturnType<typeof sourceFacts> | undefined;
  const segment = () => parsed ??= sourceFacts(text);

  let rows: string[] | undefined;
  function containsLine(line: number, excerpt: string) {
    if (blocks) return !!lineCitations?.some(c => c.line === line && c.excerpt === excerpt);
    rows ??= text.split("\n");
    return rows.slice(line - 1, line - 1 + excerpt.split("\n").length).join("\n") === excerpt;
  }

  function contains(block: string) {
    if (!complete.has(block))
      complete.set(block, blocks ? blocks.includes(block) : segment().completeBlock(block));
    return complete.get(block)!;
  }

  function unique(block: string) {
    if (!distinct.has(block)) {
      const index = text.indexOf(block);
      distinct.set(block, index >= 0 && index === text.lastIndexOf(block) &&
        segment().blocks.some(row => row.text === block));
    }
    return distinct.get(block)!;
  }

  function inheritedCitation(block: string, employer: string) {
    const promotion = savedHeading(block);
    if (!promotion.canInherit || promotion.employer || !promotion.title) return false;
    if (blocks) return promotionSource(blocks, block)?.employer === employer;
    const start = text.indexOf(block);
    if (start < 0 || start !== text.lastIndexOf(block)) return false;
    const end = start + block.length;
    const following = text.indexOf("\n", end);
    return !text.slice(text.lastIndexOf("\n", start - 1) + 1, start).trim() &&
      !text.slice(end, following < 0 ? text.length : following).trim() &&
      containsFact(text.slice(0, start), employer, segment().metrics);
  }

  function supports(item: Story, role: StoryRole) {
    if (
      item.unverifiedExcerpt ||
      !item.contribution.trim() ||
      !item.wording.trim() ||
      !supportedNumbers(item)
    )
      return false;
    if (item.sourceLine) {
      if (item.origin || item.proposal || !item.excerpt || !containsLine(item.sourceLine, item.excerpt)) return false;
      return blocks ? citedEvidence(item.excerpt, item, sourceMetrics(item.excerpt))
        : citedEvidence(text, item, segment().metrics);
    }
    if (!item.proposal) {
      const block = role.sourceBlock;
      if (!item.excerpt)
        return !requiresCitation(item) && (!block || item.detected !== false || contains(block));
      if (block) {
        if (!contains(block)) return false;
        if (!roleMasks.has(block)) {
          const { valid, structured, header } = savedCitation(block);
          roleMasks.set(block, valid && structured ? roleMetrics(block, header) : undefined);
        }
        const mask = roleMasks.get(block);
        return !!mask && citedEvidence(block, item, mask);
      }
      return !blocks && citedEvidence(text, item, segment().metrics);
    }

    const { origin } = item;
    if (!origin) return false;
    const inherited = !origin.employer && role.sourceEmployer;
    if (inherited && (role.sourceBlock !== origin.block ||
        !inheritedCitation(origin.block, inherited))) return false;
    return (
      role.employer === (inherited || origin.employer) &&
      role.title === origin.title &&
      role.team === origin.team &&
      role.dates === origin.dates &&
      contains(origin.block) &&
      savedRoleMatches(origin.block, item, origin)
    );
  }

  return { contains, containsLine, unique, supports };
}

export function independentResume(source: Original) {
  // Older backups have no import marker but can retain source citations.
  return !source.blank || !!source.imported || !!source.blocks?.length || !!source.lineCitations?.length;
}

export function needsQualificationReview(source: Original, story: Story, sourceBlock?: string) {
  return !!source.blocks && isImportedStory(story, sourceBlock) &&
    !(story.approved && story.reviewedAfterRestore);
}

export function confirmedStories(companies: Company[], source: Original) {
  const { supports } = sourceChecks(source);
  return companies.flatMap(({ employer, roles }) =>
    roles.flatMap((role) =>
      role.stories.filter((story) =>
        story.approved && !needsQualificationReview(source, story, role.sourceBlock) &&
        supports(story, { employer, ...role }),
      ),
    ),
  );
}

export function approvedText({ source, draft }: Resume) {
  return confirmedStories(draft.companies, source)
    .map((story) => story.wording)
    .join("\n\n");
}

export type ResumeVersion = Recognition & Pick<Draft, "targetCompany" | "targetRole"> & {
  tailoredFrom?: z.infer<typeof lineage>;
  resumeId: string;
  versionId: string;
  name: string;
  savedAt: Date;
};

export function hasResumeContent({ template, companies }: Recognition) {
  // Order alone is not content.
  return Object.entries(template).some(([key, field]) => key !== "layout" && field !== undefined && (
    typeof field === "string" ? field.trim() : field.some((row) => Object.values(row).some((value) => value.trim()))),
  ) || companies.some(({ employer, roles }) => employer.trim() || roles.some((role) =>
    role.summary?.trim() || role.skills?.some(skill => skill.trim()) || role.title.trim() || role.team.trim() || role.location?.trim() || role.dates.trim() ||
    role.stories.some((story) => story.title?.trim() || story.context.trim() ||
      story.contribution.trim() || story.outcome.trim() || story.wording.trim()),
  ));
}

export function resumeName({ draft, source }: Resume) {
  return draft.name?.trim() || (source.blank && !source.blocks ? "Untitled resume" : source.name);
}

function versionCompanies(companies: Company[]) {
  return JSON.stringify(companies.map(({ employer, roles }) => ({
    employer,
    roles: roles.map((role) => {
      const { start, end, present } = role.period ?? readPeriod(role.dates);
      return {
        title: role.title,
        team: role.team,
        location: role.location ?? "",
        summary: role.summary,
        skills: role.skills,
        sourceBlock: role.sourceBlock,
        sourceEmployer: role.sourceEmployer,
        period: { start, end: present ? "" : end, present },
        stories: role.stories.map((story) => ({
          title: story.title ?? "",
          context: story.context,
          contribution: story.contribution,
          outcome: story.outcome,
          excerpt: story.excerpt,
          sourceLine: story.sourceLine,
          unverifiedExcerpt: story.unverifiedExcerpt,
          legacyAuthored: story.legacyAuthored,
          wording: story.wording,
          confirmation: story.confirmation,
          approved: story.approved,
          reviewedAfterRestore: story.reviewedAfterRestore,
          proposal: story.proposal,
          origin: story.origin,
        })),
      };
    }),
  })));
}

export function sameTemplate(a: Draft["template"], b: Draft["template"]) {
  return JSON.stringify(template.parse(a)) === JSON.stringify(template.parse(b));
}

function sameContent(a: Recognition, b: Recognition) {
  return sameTemplate(a.template, b.template) &&
    versionCompanies(a.companies) === versionCompanies(b.companies);
}

export function sameReviewInputs(a: Draft, b: Draft) {
  return sameContent(a, b) && sameRunbook(a.runbooks?.at(-1), b.runbooks?.at(-1));
}

// Receipts, review findings and revision bookkeeping are not versioned content.
export function matchesVersion(record: Resume) {
  const { latestVersion, draft } = record;
  return !!latestVersion && resumeName(record) === latestVersion.name &&
    draft.targetCompany === latestVersion.targetCompany &&
    draft.targetRole === latestVersion.targetRole &&
    sameContent(draft, latestVersion);
}

interface Library extends DBSchema {
  restore: { key: string; value: { id: string; previous?: string | null; kind?: "target-migration"; shared: boolean; drafts: string[]; versions: [string, string][] } };
  versions: { key: [string, string]; value: ResumeVersion };
  originals: { key: string; value: Original };
  drafts: { key: string; value: Draft };
  copies: {
    key: number;
    value: { id: string; text: string; date: Date };
    indexes: { resume: string };
  };
}

function connect() {
  return openDB<Library>("offerbound-resumes", 3, {
    upgrade(db, oldVersion) {
      db.createObjectStore("restore");
      if (oldVersion >= 2) return;
      db.createObjectStore("versions");
      if (oldVersion >= 1) return;
      db.createObjectStore("originals");
      db.createObjectStore("drafts");
      db.createObjectStore("copies", { autoIncrement: true }).createIndex(
        "resume",
        "id",
      );
    },
  });
}

// Keep provisional additions invisible to all library operations. A tab
// closing releases the lock, so the next opener can finish recovery.
export const libraryLock = "offerbound-resumes";
type Database = IDBPDatabase<Library>;

export async function settleRestore(db: Database) {
  const pending = await db.get("restore", "pending");
  if (!pending) return;
  const committed = pending.kind === "target-migration"
    ? await settleTargetPlan(pending.id, pending.previous)
    : await settleLegacyPlan(pending.id, pending.previous);
  if (pending.shared) {
    const experience = await openExperience();
    try {
      const tx = experience.transaction("records", "readwrite", { durability: "strict" });
      if (await tx.store.get("restore") === pending.id) {
        if (!committed) await tx.store.delete("shared");
        await tx.store.delete("restore");
      }
      await tx.done;
    } finally {
      experience.close();
    }
  }
  const tx = db.transaction(["restore", "drafts", "originals", "versions"], "readwrite");
  const deletes = committed ? [] : [
    ...pending.drafts.flatMap(id => [
      tx.objectStore("drafts").delete(id), tx.objectStore("originals").delete(id),
    ]),
    ...pending.versions.map(key => tx.objectStore("versions").delete(key)),
  ];
  await Promise.all([...deletes, tx.objectStore("restore").delete("pending"), tx.done]);
}

async function existingRestoreLibrary() {
  const info = (await indexedDB.databases()).find(db => db.name === "offerbound-resumes");
  if (!info?.version || info.version < 3) return;
  if (info.version !== 3) throw Error("Unsupported restore journal");
  return openDB<Library>("offerbound-resumes", undefined, {
    upgrade(_db, _old, _next, tx) { tx.abort(); },
  });
}

// The caller holds the library lock. Opening an old or absent library would
// change the source during export, so only inspect an existing journal store.
export async function hasPendingRestore() {
  const db = await existingRestoreLibrary();
  if (!db) return false;
  try {
    return !!await db.get("restore", "pending");
  } finally { db.close(); }
}

export function recoverTargetMigration() {
  return navigator.locks.request(libraryLock, async () => {
    await recoverWorkspaceEdit();
    const db = await existingRestoreLibrary();
    if (!db) return;
    try {
      const pending = await db.get("restore", "pending");
      if (pending?.kind === "target-migration") await settleRestore(db);
    } finally { db.close(); }
  });
}

export function withLibrary<T>(run: (db: Database) => Promise<T>, mode: LockMode = "shared") {
  return navigator.locks.request(libraryLock, { mode }, async () => {
    const db = await connect();
    try {
      if (await db.get("restore", "pending"))
        await navigator.locks.request("offerbound-restore-recovery", () => settleRestore(db));
      return await run(db);
    } finally {
      db.close();
    }
  });
}

export async function library() {
  return withLibrary(async db => {
    const tx = db.transaction(["originals", "drafts", "versions"]);
    const ids = await tx.objectStore("originals").getAllKeys();
    const records = await Promise.all(
      ids.map(async (id) => {
        const source = original.parse(await tx.objectStore("originals").get(id));
        const draft = restoreDraft(await tx.objectStore("drafts").get(id));
        const latest = draft.versions?.at(-1);
        const latestVersion = latest
          ? await tx.objectStore("versions").get([id, latest.versionId])
          : undefined;
        return { id, source, draft, latestVersion };
      }),
    );
    await tx.done;
    return records.sort((a, b) => b.id.localeCompare(a.id));
  });
}

export function localCompanies(text: string) {
  const groups: Company[] = [];
  // Group consecutive roles only. Returning to an earlier employer starts a
  // new entry so the source order survives.
  const lastCompany = (employer: string) => {
    const last = groups.at(-1);
    return last?.employer === employer ? last : undefined;
  };
  const sourceLines = text.split("\n");
  let previous: { company: Company; end: number; childDepth?: number } | undefined;
  const { blocks, tables, assignments } = segmentExperience(text, "", true);
  const entries = [...blocks, ...tables, ...assignments].sort((a, b) => a.start - b.start);
  for (const entry of entries.slice(0, 100)) {
    if ("roles" in entry) {
      previous = undefined;
      let company = lastCompany(entry.employer);
      if (!company) {
        company = { id: crypto.randomUUID(), employer: entry.employer, roles: [] };
        groups.push(company);
      }
      for (const { stories, ...role } of entry.roles)
        company.roles.push({
          ...role, id: crypto.randomUUID(),
          stories: stories.map(item => ({ ...newStory(), ...item, detected: true, wording: item.contribution })),
        });
      continue;
    }
    if ("rows" in entry) {
      previous = undefined;
      const roles = new Map<string, Role>();
      for (const { employer, title, team, dates, contribution, row, line } of entry.rows) {
        const key = JSON.stringify([employer, title, team, dates]);
        let role = roles.get(key);
        if (!role) {
          let company = lastCompany(employer);
          if (!company) {
            company = { id: crypto.randomUUID(), employer, roles: [] };
            groups.push(company);
          }
          role = { ...newRole(), title, team, dates, stories: [] };
          roles.set(key, role);
          company.roles.push(role);
        }
        role.stories.push({ ...newStory(), detected: true, contribution, wording: contribution,
          excerpt: row, sourceLine: line });
      }
      continue;
    }
    const { text: block, start, end } = entry;
    const lines = block.split("\n");
    const { employer, canInherit, title, dates, team, location, count } = describe(lines);
    const depth = (line: string) => line.trim().match(/^#+(?=\s)/)?.[0].length;
    const childDepth = depth(lines[0]) && count > 1 ? lines.slice(1, count).map(depth).find(Boolean) : undefined;
    const sibling = previous?.childDepth && previous.childDepth === depth(lines[0]) &&
      sourceLines.slice(previous.end, start).every(line => !line.trim());
    if (!title || !clearRole(block, true)) continue;
    const bodies = storyRows(roleLines(block).slice(1));
    if (bodies.length > 80) continue;
    // A second title immediately below the first role can be a promotion.
    // Only carry the company inside the same uninterrupted source group.
    const company = employer
      ? lastCompany(employer)
      : canInherit && previous && (previous.end === start || sibling)
        ? previous.company
        : undefined;
    const group: Company = company ?? {
      id: crypto.randomUUID(),
      employer,
      roles: [],
    };
    if (!company) groups.push(group);
    const details = roleDetails(lines.slice(count));
    const summary = details.filter(item => item.field === "summary").map(item => joinLines(item.value)).join("\n");
    const skills = details.filter(item => item.field === "skills")
      .flatMap(item => item.value.split(/[,;，、；\n]/).map(token => token.trim()).filter(Boolean));
    group.roles.push({
      ...newRole(),
      ...(summary && { summary }),
      ...(skills.length && { skills }),
      title,
      dates,
      team,
      location,
      sourceBlock: block,
      sourceEmployer: group.employer,
      stories: bodies.map((line) => {
        const contribution = line.replace(bullet, "").trim();
        return {
          ...newStory(),
          detected: true,
          contribution,
          excerpt: line.trim(),
          wording: contribution,
        };
      }),
    });
    previous = { company: group, end, childDepth: childDepth || (sibling ? previous?.childDepth : undefined) };
  }
  return groups;
}

export type Recognition = Pick<Draft, "companies" | "template">;

export function recognize(text: string): Recognition {
  return { template: readTemplate(text), companies: localCompanies(text) };
}

function copyCompanies(companies: Company[], retain = new Set<Story>()) {
  const copy = structuredClone({ companies, retain });
  for (const company of copy.companies) {
    for (const role of company.roles) {
      for (const story of role.stories) {
        if (!story.confirmation || copy.retain.has(story)) continue;
        delete story.confirmation;
        if (!supportedNumbers(story)) story.approved = false;
      }
    }
  }
  return copy.companies;
}

export function createBlank() {
  return newRecord({ blank: true, name: "Blank draft", text: "" });
}

export async function create(source: Original, detected?: Recognition,
  duplicate?: { from: Resume; fields: Pick<Draft, "name" | "targetRole" | "targetCompany"> }) {
  return insertResume(newRecord(source, detected, duplicate), duplicate?.from);
}

function newRecord(source: Original, detected?: Recognition,
  duplicate?: { fields: Pick<Draft, "name" | "targetRole" | "targetCompany"> }): Resume {
  const id = Date.now() + "-" + crypto.randomUUID();
  const fields = detected ?? recognize(source.text);
  const initial: Draft = {
    ...duplicate?.fields,
    lifetime: crypto.randomUUID(),
    // A duplicate may already differ from its preserved original.
    revision: duplicate ? 1 : 0,
    companies: duplicate && detected
      ? copyCompanies(detected.companies)
      : fields.companies,
    template: fields.template,
    receipts: [],
    findings: [],
  };
  return { id, source, draft: initial };
}

export function insertResume(record: Resume, from?: Resume) {
  const { id, source, draft } = record;
  const normalized = restoreDraft(draft);
  return withLibrary(async db => {
    const tx = db.transaction(["originals", "drafts"], "readwrite");
    if (from && !sameLifetime(await tx.objectStore("drafts").get(from.id), from.draft.lifetime))
      throw Error("Draft changed");
    await Promise.all([
      tx.objectStore("originals").add(source, id),
      tx.objectStore("drafts").add(normalized, id),
      tx.done,
    ]);
    return record;
  });
}

function sameLifetime(stored: Draft | undefined, lifetime: Draft["lifetime"]): stored is Draft {
  return !!stored && stored.lifetime === lifetime;
}

function sameRevision(stored: Draft | undefined, draft: Draft, revision = draft.revision): stored is Draft {
  return sameLifetime(stored, draft.lifetime) && stored.revision === revision;
}

export async function currentRevision({ id, draft }: Resume, revision = draft.revision) {
  return withLibrary(async db => sameRevision(await db.get("drafts", id), draft, revision));
}

export class DraftConflict extends Error {
  stored?: Draft;

  constructor(stored?: Draft) {
    super("Draft changed");
    this.stored = stored;
  }
}

export async function save(
  id: string,
  next: Draft,
  expected: number,
  beforeWrite?: () => void,
) {
  return withLibrary(async db => {
    const tx = db.transaction("drafts", "readwrite");
    const stored = await tx.store.get(id);
    const previous = stored && restoreDraft(stored);
    if (!sameRevision(previous, next, expected)) throw new DraftConflict(previous);
    beforeWrite?.();
    const normalized = restoreDraft(next);
    const reviewChanged = !sameReviewInputs(previous, normalized);
    await Promise.all([tx.store.put(normalized, id), tx.done]);
    return reviewChanged;
  });
}

// A new version and its history entry always commit together. Advancing the
// draft revision also invalidates stale saves and delete confirmations.
export async function saveVersion(record: Resume, mode: "existing" | "new" = "existing"): Promise<Resume> {
  return withLibrary(async db => {
    const { id, draft } = record;
    const tx = db.transaction(["originals", "drafts", "versions"], "readwrite");
    const drafts = tx.objectStore("drafts");
    const stored = mode === "new" ? draft : await drafts.get(id);
    if (!sameRevision(stored, draft)) throw Error("Draft changed");
    if (matchesVersion(record))
      throw Error("Version already saved");
    const revision = draft.revision + 1;
    const versionId = crypto.randomUUID();
    const savedAt = new Date();
    const next = {
      ...draft,
      metadataWrites: (draft.metadataWrites ?? 0) + 1,
      revision,
      versions: [...(stored.versions ?? []), { versionId, savedAt, name: resumeName(record) }],
    };
    const normalized = restoreDraft(draft);
    const latestVersion = {
      resumeId: id, versionId, savedAt, name: resumeName(record),
      template: normalized.template, companies: normalized.companies,
      tailoredFrom: normalized.tailoredFrom,
      targetCompany: normalized.targetCompany, targetRole: normalized.targetRole,
    };
    await Promise.all([
      tx.objectStore("versions").add(latestVersion, [id, versionId]),
      mode === "new" ? tx.objectStore("originals").add(record.source, id) : undefined,
      mode === "new" ? drafts.add(next, id) : drafts.put(next, id),
      tx.done,
    ]);
    return { ...record, draft: next, latestVersion };
  });
}

export async function readVersion(resumeId: string, versionId: string) {
  return withLibrary(async db => {
    return await db.get("versions", [resumeId, versionId]);
  });
}

export async function preserve(record: Resume) {
  return withLibrary(async db => {
    const tx = db.transaction(["drafts", "copies"], "readwrite");
    const stored = await tx.objectStore("drafts").get(record.id);
    if (!sameRevision(stored, record.draft))
      throw new Error("Draft changed");
    const copy = {
      id: record.id,
      text: approvedText(record),
      date: new Date(),
    };
    await Promise.all([tx.objectStore("copies").add(copy), tx.done]);
    return copy;
  });
}

export async function historyFor(id: string) {
  return withLibrary(async db => {
    return await db.getAllFromIndex("copies", "resume", id);
  });
}

// Append only. Never replace an existing proposal, even if the agent repeats it.
export function appendSection(
  draft: Draft,
  output: Extract<Output, { stories: unknown }>,
  selection: string,
  checks: ReturnType<typeof sourceChecks>,
) {
  const applied: Story[] = [];
  for (const row of output.stories) {
    const { employer, title, team, dates, ...item } = row;
    const association = { employer, title, team, dates };
    const block = matchingBlock(selection, item, association);
    if (!block || !checks.contains(block)) throw new Error("Missing source role");
    const matches = draft.companies.flatMap((company) =>
      company.roles
        .filter((role) => role.sourceBlock === block)
        .map((role) => ({ company, role })),
    );
    const sameRole = (role: Role) =>
      role.title === title && role.dates === dates && role.team === team;
    const local =
      matches.length === 1 &&
      (employer || checks.unique(block)) &&
      sameRole(matches[0].role) &&
      matches[0].company.employer === (employer || matches[0].role.sourceEmployer || "")
        ? matches[0]
        : undefined;
    let group = local?.company ?? draft.companies.find(
      (company) =>
        company.employer === employer &&
        (employer || company.roles.some(
          (role) => !role.sourceBlock && role.stories.some((s) => s.origin?.block === block),
        )),
    );
    if (!group) {
      group = { id: crypto.randomUUID(), employer, roles: [] };
      draft.companies.push(group);
    }
    const [heading] = roleLines(block);
    let job = local?.role ?? group.roles.find(
      (role) =>
        !role.sourceBlock &&
        !role.location &&
        sameRole(role) &&
        role.stories.every(
          (s) => !s.origin || savedCitation(s.origin.block).header === heading,
        ),
    );
    if (!job) {
      job = { id: crypto.randomUUID(), title, team, dates, stories: [] };
      group.roles.push(job);
    }
    const detected = job.stories.find(
      (s) =>
        s.detected && s.excerpt &&
        (s.contribution === item.contribution ||
          (item.excerpt.includes(s.contribution) &&
            s.contribution.includes(item.contribution))),
    );
    applied.push(applyProposal(job, block, row, detected));
  }
  return applied;
}

export function applyProposal(
  job: Role,
  block: string,
  { employer, title, team, dates, ...item }: Extract<Output, { stories: unknown }>["stories"][number],
  detected?: Story,
) {
  const proposal = {
    ...item,
    id: detected?.id ?? crypto.randomUUID(),
    origin: { block, employer, title, team, dates },
    proposal: item.wording,
    approved: false,
  };
  if (detected) return Object.assign(detected, proposal, { detected: false });
  job.stories.push(proposal);
  return proposal;
}

export type Change = (edit: (draft: Draft) => void) => void;

export async function recordSubmission(
  { resumeId, versionId }: { resumeId: string; versionId: string },
  lifetime: Draft["lifetime"],
  persist: () => boolean | Promise<boolean>,
) {
  // Gated persistence can await the writer journal. The regular path
  // still saves synchronously within the version-check transaction.
  const mode = process.env.NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST === "1" ? "exclusive" : "shared";
  return withLibrary(async db => {
    const tx = db.transaction(["drafts", "versions"], "readwrite");
    const exists = sameLifetime(await tx.objectStore("drafts").get(resumeId), lifetime) &&
      await tx.objectStore("versions").getKey([resumeId, versionId]);
    const result = exists
      ? persist()
      : "This resume version is no longer available. Review your selection.";
    await tx.done;
    return result;
  }, mode);
}

export function submissions(plan: Plan, id: string) {
  const versions = new Set<string>();
  for (const company of plan.companies)
    for (const { submitted } of company.applications ?? [])
      if (submitted?.resumeId === id) versions.add(submitted.versionId);
  return versions;
}

// Delete only this revision. Concurrent writes either win before this transaction
// (and force a fresh confirmation) or fail because the draft no longer exists.
export async function deleteResume({ id, draft }: Resume) {
  return withLibrary(async db => {
    const tx = db.transaction(["originals", "drafts", "copies", "versions"], "readwrite");
    const drafts = tx.objectStore("drafts");
    const copies = tx.objectStore("copies");
    const saved = await drafts.get(id);
    if (!sameRevision(saved, draft)) throw Error("Draft changed");
    const keys = await copies.index("resume").getAllKeys(id);
    const current = readWorkspace();
    if (!current || submissions(current.plan, id).size)
      throw Error("Check submitted versions before deleting");
    await Promise.all([
      ...keys.map((key) => copies.delete(key)),
      ...(saved.versions ?? []).map(({ versionId }) =>
        tx.objectStore("versions").delete([id, versionId]),
      ),
      tx.objectStore("originals").delete(id),
      drafts.delete(id),
      tx.done,
    ]);
  });
}

export async function saveTailored(
  from: z.infer<typeof lineage>,
  lifetime: Draft["lifetime"],
  name: string,
  edits: Map<number, string>,
  retainEvidence: number[],
) {
  return withLibrary(async db => {
    const tx = db.transaction(["originals", "drafts", "versions"], "readwrite");
    const originals = tx.objectStore("originals");
    const versions = tx.objectStore("versions");
    const base = await versions.get([from.resumeId, from.versionId]);
    const original = await originals.get(from.resumeId);
    if (!base || !original || !edits.size ||
        !sameLifetime(await tx.objectStore("drafts").get(from.resumeId), lifetime)) throw Error();
    const source = { name, text: original.text, blank: original.blank, imported: original.imported, blocks: original.blocks, lineCitations: original.lineCitations };
    const stories = confirmedStories(base.companies, source);
    const retain = new Set<Story>();
    for (const [index, story] of stories.entries()) {
      if (edits.has(index) || supportedNumbers({ ...story, confirmation: undefined })) continue;
      if (!retainEvidence.includes(index)) throw Error();
      retain.add(story);
    }
    for (const [index, wording] of edits) {
      const story = stories[index];
      if (!story || !wording.trim() || wording.trim() === story.wording.trim() ||
          !supportedNumbers({ ...story, wording })) throw Error();
      story.wording = wording.trim();
    }
    const resumeId = Date.now() + "-" + crypto.randomUUID();
    const versionId = crypto.randomUUID();
    const savedAt = new Date();
    const draft = restoreDraft({
      companies: copyCompanies(base.companies, retain), template: base.template,
      lifetime: crypto.randomUUID(), name, tailoredFrom: from, revision: 1,
      versions: [{ versionId, savedAt, name }], receipts: [], findings: [],
    });
    const version: ResumeVersion = {
      resumeId, versionId, savedAt, name, tailoredFrom: from,
      companies: draft.companies, template: draft.template,
    };
    await Promise.all([
      originals.add(source, resumeId),
      tx.objectStore("drafts").add(draft, resumeId),
      versions.add(version, [resumeId, versionId]),
      tx.done,
    ]);
    return { id: resumeId, draft, source, latestVersion: version };
  });
}

// Shared records are independent of the resume library. A stale tab must never
// overwrite another tab's changes, including a newly contributed role.
export async function sharedRecords(next?: Draft, expected = next ? next.revision - 1 : 0, source?: Resume | null): Promise<Draft> {
  return withLibrary(async library => {
    if (source && !sameRevision(await library.get("drafts", source.id), source.draft))
      throw Error("Source draft changed");
    const db = await openExperience();
    try {
      const tx = db.transaction("records", "readwrite");
      const current = restoreDraft((await tx.store.get("shared")) ?? {
        revision: 0, companies: [], receipts: [], findings: [],
      });
      if (!next) return current;
      if (expected !== current.revision || next.revision <= expected) throw Error("Shared records changed");
      await Promise.all([tx.store.put(next, "shared"), tx.done]);
      return next;
    } finally {
      db.close();
    }
  }, source ? "exclusive" : "shared");
}

export function openExperience() {
  return openDB("offerbound-experience", 1, {
    upgrade(db) { db.createObjectStore("records"); },
  });
}
