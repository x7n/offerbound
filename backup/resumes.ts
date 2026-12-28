import { openDB } from "idb";
import { z } from "zod";
import { hasResumeContent, type Draft, type ResumeVersion } from "../resume/store";

const text = z.string();
const pair = z.object({ label: text, value: text });
const story = z.object({
  id: z.uuid(), title: text.optional(), context: text, contribution: text,
  outcome: text, excerpt: text, wording: text, approved: z.boolean(),
  detected: z.boolean().optional(), proposal: text,
  origin: z.object({ block: text, employer: text, title: text, team: text, dates: text }).optional(),
});
const job = z.object({
  id: z.uuid(), title: text, team: text, dates: text, location: text.optional(),
  sourceBlock: text.optional(), sourceEmployer: text.optional(),
  period: z.object({ start: text, end: text, present: z.boolean() }).optional(),
  stories: z.array(story),
});
const resumeId = text.regex(/^\d+-[a-f0-9-]{36}$/).refine(id => z.uuid().safeParse(id.slice(id.indexOf("-") + 1)).success);
const content = z.object({
  resumeId,
  name: text.optional(),
  template: z.object({
    name: text, email: text, phone: text, location: text, authorization: text,
    links: z.array(pair), custom: z.array(pair), summary: text, skills: z.array(pair),
    education: text, sections: z.array(pair),
  }),
  companies: z.array(z.object({ id: z.uuid(), employer: text, roles: z.array(job) })),
  tailoredFrom: z.object({ openingId: z.uuid(), resumeId, versionId: z.uuid(), label: text.min(1) }).optional(),
});
export const draft = content.extend({
  revision: z.int().nonnegative(), versions: z.array(z.uuid()),
}).refine(r => r.revision >= r.versions.length && (!r.tailoredFrom || r.versions.length > 0));
export const version = content.extend({
  name: text.min(1), versionId: z.uuid(), savedAt: z.iso.datetime(),
}).refine(hasResumeContent);

// library() can initialize or upgrade storage and normalizes missing IDs.
// A snapshot must do neither, including when the DB disappears during open.
export async function readResumes() {
  const info = (await indexedDB.databases()).find(db => db.name === "offerbound-resumes");
  if (!info) return { drafts: [], versions: [] };
  if (info.version !== 2) throw Error();
  const db = await openDB("offerbound-resumes", undefined, {
    upgrade(_db, _old, _next, tx) { tx.abort(); },
  });
  try {
    if (db.version !== 2) throw Error();
    const tx = db.transaction(["drafts", "versions", "originals"], "readonly");
    const drafts = tx.objectStore("drafts");
    const versions = tx.objectStore("versions");
    const [ids, originals, rows, keys, saved] = await Promise.all([
      drafts.getAllKeys(), tx.objectStore("originals").getAllKeys(), drafts.getAll(),
      versions.getAllKeys(), versions.getAll(), tx.done,
    ]);
    if (JSON.stringify(ids) !== JSON.stringify(originals)) throw Error();
    return {
      drafts: rows.map((row: Draft, index) => ({
        resumeId: ids[index], name: row.name, template: row.template, companies: row.companies,
        tailoredFrom: row.tailoredFrom, revision: row.revision,
        versions: (row.versions ?? []).map(header => header.versionId),
      })),
      versions: saved.map((row: ResumeVersion, index) => {
        if (indexedDB.cmp(keys[index], [row.resumeId, row.versionId])) throw Error();
        return version.parse({ ...row, savedAt: row.savedAt.toISOString() });
      }),
    };
  } finally {
    db.close();
  }
}
