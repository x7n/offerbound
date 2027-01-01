import { openDB } from "idb";
import { z } from "zod";
import { assignment, promotionSource, sourceChecks, libraryLock, hasResumeContent, type Original, type Draft, type ResumeVersion } from "../resume/store";
import { requiresCitation } from "../resume/evaluation";
import { backupConfirmation, savedRole, confirmation } from "../resume/protocol";
import { emptyTemplate, template } from "../resume/template";

const text = z.string();
const story = z.object({
  id: z.uuid(), title: text.optional(), context: text, contribution: text,
  outcome: text, excerpt: text, wording: text, approved: z.boolean(),
  detected: z.boolean().optional(), proposal: text, sourceLine: z.int().positive().optional(),
  origin: z.object({ block: text, employer: text, title: text, team: text, dates: text }).optional(),
});
// inspect() rejects any input changed by projection, including extra answer text.
const savedStory = story.extend({
  confirmation: confirmation.optional(),
  legacyAuthored: z.literal(true).optional(),
  unverifiedExcerpt: z.literal(true).optional(),
}).transform(item => {
  const evidence = backupConfirmation(item);
  if (evidence) return { ...item, confirmation: evidence };
  delete item.confirmation;
  return item;
});
const job = z.object({
  assignment: assignment.optional(),
  id: z.uuid(), title: text, team: text, dates: text, location: text.optional(),
  summary: text.optional(), skills: z.array(text).optional(),
  sourceBlock: text.optional(), sourceEmployer: text.optional(),
  period: z.object({ start: text, end: text, present: z.boolean() }).optional(),
  stories: z.array(savedStory),
});
const resumeId = text.min(1).refine(id => id === id.trim());
const content = z.object({
  resumeId,
  name: text.optional(), targetCompany: text.optional(), targetRole: text.optional(),
  template: template.pick({
    name: true, email: true, phone: true, location: true, authorization: true,
    links: true, custom: true, summary: true, skills: true, education: true, schools: true, sections: true,
    layout: true,
  }),
  companies: z.array(z.object({ id: z.uuid(), employer: text, roles: z.array(job) })),
  tailoredFrom: z.object({ openingId: z.uuid(), resumeId, versionId: z.uuid(), label: text.min(1) }).optional(),
});
const sharedStory = story.omit({ origin: true, sourceLine: true }).extend({
  excerpt: z.literal(""), proposal: z.literal(""), approved: z.literal(false), detected: z.literal(false).optional(),
});
const sharedRole = job.omit({ assignment: true, summary: true, skills: true, sourceBlock: true, sourceEmployer: true }).extend({
  stories: z.array(sharedStory),
});
export const shared = z.object({
  template: template.extend({
    summary: z.literal(""), education: z.literal(""), skills: z.tuple([]), sections: z.tuple([]),
    schools: z.tuple([]).optional(),
  }),
  companies: z.array(content.shape.companies.element.extend({ roles: z.array(sharedRole) })),
  revision: z.int().positive(),
});
export const draft = content.extend({
  imported: z.literal(true).optional(),
  archived: z.boolean().optional(), revision: z.int().nonnegative(), versions: z.array(z.uuid()),
}).refine(r => r.revision >= r.versions.length && (!r.tailoredFrom || r.versions.length > 0));
export const version = content.extend({
  name: text.min(1), versionId: z.uuid(), savedAt: z.iso.datetime(),
}).refine(hasResumeContent);

export function restoredOriginal(records: Pick<ResumeVersion, "companies">[], original?: Original): Original {
  const checks = original && sourceChecks(original);
  const blocks = new Map<string, string[]>();
  const promotions = new Map<string, string>();
  function retain(block: string) {
    if (blocks.has(block)) return;
    if (checks && !checks.contains(block))
      throw new Error("Missing source block");
    blocks.set(block, []);
  }
  // Tables and assignment lists cite individual rows instead of role blocks.
  // Rebuild only the excerpts carried by the draft and its immutable versions.
  const lines = new Map<string, { line: number; excerpt: string }>();
  const history = records.map(({ companies }) => {
    const groups = companies.map(({ roles }) => roles.flatMap(role => {
      for (const item of role.stories) {
        const { sourceLine, excerpt, origin, proposal } = item;
        if (item.unverifiedExcerpt && sourceLine) throw new Error("Unverified line citation");
        if (!sourceLine || !excerpt || origin || proposal) continue;
        if (checks && !checks.containsLine(sourceLine, excerpt)) {
          // Export only. The IndexedDB snapshot is detached from stored records.
          // Preserve edited text without attributing it to the original.
          if (item.approved) throw new Error("Unverified line citation");
          delete item.sourceLine;
          item.unverifiedExcerpt = true;
          item.detected = true;
          continue;
        }
        lines.set(sourceLine + ":" + excerpt, { line: sourceLine, excerpt });
      }
      const sources = new Set([role.sourceBlock, ...role.stories.map(item => item.origin?.block)]);
      return [...sources].filter((block): block is string => !!block && savedRole(block));
    }));
    const citations = groups.flat();
    citations.forEach(retain);
    return { groups, citations };
  });
  const approved = records.flatMap(({ companies }) => companies.flatMap(({ employer, roles }) =>
    roles.flatMap(role => role.stories.filter(item => item.approved).map(item => ({
      item, role, employer, block: item.sourceLine ? undefined : item.proposal ? item.origin?.block : role.sourceBlock,
    })))));
  for (const { item, role, employer, block } of approved) {
    if (!block || !item.proposal || item.origin?.employer || !role.sourceEmployer) continue;
    if (promotions.has(block)) {
      if (promotions.get(block) !== employer) throw new Error("Ambiguous promotion");
      continue;
    }
    let parentBlock: string | undefined;
    for (const { groups, citations } of history) {
      if (!citations.includes(block)) continue;
      if (citations.filter(row => row.includes(block)).length !== 1)
        throw new Error("Ambiguous promotion");
      for (const group of groups) {
        const parent = promotionSource(group, block);
        if (!parent) continue;
        if (parent.employer !== employer) throw new Error("Ambiguous promotion");
        parentBlock ??= parent.block;
      }
    }
    if (!parentBlock) throw new Error("Missing promotion source");
    blocks.get(parentBlock)!.push(block);
    promotions.set(block, employer);
  }
  const ordered = [...blocks].flatMap(([block, children]) => promotions.has(block) ? [] : [block, ...children]);
  const source = { name: "Untitled resume", blank: true, text: "", blocks: ordered,
    lineCitations: [...lines.values()] };
  const retained = sourceChecks(source);
  for (const { item, role, employer, block } of approved) {
    if ((requiresCitation(item) && ((block ? !blocks.has(block) : !item.sourceLine) || !item.excerpt || !!item.proposal !== !!item.origin)) ||
        !retained.supports(item, { employer, ...role }) ||
        (checks && !checks.supports(item, { employer, ...role })))
      throw new Error("Unverified resume citation");
  }
  return source;
}

function legacyTemplate(value: unknown) {
  const contact = text.optional().parse(value);
  const fields = emptyTemplate();
  if (contact) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) fields.email = contact;
    else fields.custom.push({ label: "Contact details", value: contact });
  }
  return fields;
}

// library() can initialize or upgrade storage and normalizes missing IDs.
// A snapshot must do neither, including when the DB disappears during open.
export function readResumes() {
  return navigator.locks.request(libraryLock, { mode: "shared" }, readUnlocked);
}

export async function readUnlocked() {
  const databases = await indexedDB.databases();
  const info = databases.find(db => db.name === "offerbound-resumes");
  const experience = databases.find(db => db.name === "offerbound-experience");
  let records: z.infer<typeof shared> | undefined;
  if (experience) {
    if (experience.version !== 1) throw Error();
    const db = await openDB("offerbound-experience", undefined, {
      upgrade(_db, _old, _next, tx) { tx.abort(); },
    });
    try {
      if (db.version !== 1 || await db.get("records", "restore")) throw Error();
      const row = await db.get("records", "shared");
      if (row !== undefined) records = shared.parse(row);
    } finally { db.close(); }
  }
  if (!info) return { drafts: [], versions: [], shared: records };
  if (info.version !== 2 && info.version !== 3) throw Error();
  const db = await openDB("offerbound-resumes", undefined, {
    upgrade(_db, _old, _next, tx) { tx.abort(); },
  });
  try {
    if (db.version !== info.version) throw Error();
    // Inspection cannot settle an interrupted transaction or expose staged rows.
    if (db.version === 3 && await db.get("restore", "pending")) throw Error();
    const tx = db.transaction(["drafts", "versions", "originals"], "readonly");
    const drafts = tx.objectStore("drafts");
    const versions = tx.objectStore("versions");
    const [ids, originals, rows, keys, saved, sources] = await Promise.all([
      drafts.getAllKeys(), tx.objectStore("originals").getAllKeys(), drafts.getAll(),
      versions.getAllKeys(), versions.getAll(), tx.objectStore("originals").getAll(), tx.done,
    ]);
    if (JSON.stringify(ids) !== JSON.stringify(originals)) throw Error();
    const history = new Map<IDBValidKey, Pick<ResumeVersion, "companies">[]>(ids.map((id, i) => [id, [rows[i]]]));
    for (const row of saved) {
      const records = history.get(row.resumeId);
      if (!records) throw Error();
      records.push(row);
    }
    for (const [i, id] of ids.entries()) restoredOriginal(history.get(id)!, sources[i]);
    return {
      shared: records,
      drafts: rows.map((row: Partial<Draft>, index) => ({
        imported: sources[index].blank ? sources[index].imported : true,
        resumeId: ids[index], name: row.name, companies: row.companies,
        template: row.template === undefined ? legacyTemplate(row.contact) : row.template,
        archived: row.archived, targetCompany: row.targetCompany, targetRole: row.targetRole,
        tailoredFrom: row.tailoredFrom, revision: row.revision,
        versions: (row.versions ?? []).map(header => header.versionId),
      })),
      versions: saved.map((row: ResumeVersion, index) => {
        if (indexedDB.cmp(keys[index], [row.resumeId, row.versionId])) throw Error();
        return { ...row, savedAt: row.savedAt.toISOString() };
      }),
    };
  } finally {
    db.close();
  }
}
