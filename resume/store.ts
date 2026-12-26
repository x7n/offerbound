import { openDB, type DBSchema } from "idb";
import { z } from "zod";

import { receipt } from "../agents";
import {
  citedEvidence,
  containsFact,
  finding,
  matchingBlock,
  supportedNumbers,
  type Association,
  type Output,
} from "./protocol";

const story = z.object({
  context: z.string(),
  contribution: z.string(),
  outcome: z.string(),
  excerpt: z.string(),
  wording: z.string(),
  approved: z.boolean(),
  proposal: z.string(),
  origin: z.object({
    block: z.string(),
    employer: z.string(),
    title: z.string(),
    team: z.string(),
    dates: z.string(),
  }).optional(),
});
const role = z.object({
  title: z.string(),
  team: z.string(),
  dates: z.string(),
  stories: z.array(story),
});
const company = z.object({ employer: z.string(), roles: z.array(role) });
const draft = z.object({
  revision: z.number().int().nonnegative(),
  companies: z.array(company),
  contact: z.string(),
  receipts: z.array(receipt.extend({ task: z.string() })),
  findings: z.array(
    finding.extend({
      criterion: z.string(),
      target: z.string(),
      selection: z.string(),
      requestId: z.string(),
    }),
  ),
});
const original = z.object({
  name: z.string(),
  text: z.string().min(1),
  file: z.instanceof(File).optional(),
});

export type Story = z.infer<typeof story>;
export type Company = z.infer<typeof company>;
export type Role = z.infer<typeof role>;
export type Draft = z.infer<typeof draft>;
export type Original = z.infer<typeof original>;
export type Resume = { id: string; source: Original; draft: Draft };

export function newStory(): Story {
  return {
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
  return { title: "", team: "", dates: "", stories: [newStory()] };
}

export function supported(source: Original, item: Story, role: Association) {
  if (!item.contribution.trim() || !item.wording.trim() || !supportedNumbers(item))
    return false;
  if (!item.proposal)
    return !item.excerpt || citedEvidence(source.text, item);

  const { origin } = item;
  return !!origin &&
    role.employer === origin.employer &&
    role.title === origin.title &&
    role.team === origin.team &&
    role.dates === origin.dates &&
    containsFact(source.text, origin.block) &&
    !!matchingBlock(origin.block, item, role);
}

export function approvedText({ source, draft }: Resume) {
  return draft.companies
    .flatMap(({ employer, roles }) =>
      roles.flatMap(({ stories, ...role }) =>
        stories
          .filter((item) => item.approved && supported(source, item, { employer, ...role }))
          .map((item) => item.wording),
      ),
    )
    .join("\n\n");
}

interface Library extends DBSchema {
  originals: { key: string; value: Original };
  drafts: { key: string; value: Draft };
  copies: {
    key: number;
    value: { id: string; text: string; date: Date };
    indexes: { resume: string };
  };
}

function connect() {
  return openDB<Library>("offerbound-resumes", 1, {
    upgrade(db) {
      db.createObjectStore("originals");
      db.createObjectStore("drafts");
      db.createObjectStore("copies", { autoIncrement: true }).createIndex(
        "resume",
        "id",
      );
    },
  });
}

export async function library() {
  const db = await connect();
  try {
    const tx = db.transaction(["originals", "drafts"]);
    const ids = await tx.objectStore("originals").getAllKeys();
    const records = await Promise.all(
      ids.map(async (id) => ({
        id,
        source: original.parse(await tx.objectStore("originals").get(id)),
        draft: draft.parse(await tx.objectStore("drafts").get(id)),
      })),
    );
    await tx.done;
    return records.sort((a, b) => b.id.localeCompare(a.id));
  } finally {
    db.close();
  }
}

export async function create(source: Original) {
  const id = Date.now() + "-" + crypto.randomUUID();
  const [first, second] = source.text.trimStart().split(/\r?\n/, 2);
  const header =
    /^[\p{L}.'-]+(?: +[\p{L}.'-]+)+$/u.test(first.trim()) &&
    !/\b(?:references?|referees?|experience|employment|education|skills|summary|projects?|history)\b/i.test(first)
      ? second
      : first;
  const email = header?.trim().match(
    /^(?:email:\s*)?([\w.+-]+@[\w.-]+\.[a-z]+)$/i,
  )?.[1] ?? "";
  const initial: Draft = {
    revision: 0,
    companies: [],
    contact: email,
    receipts: [],
    findings: [],
  };
  const db = await connect();
  try {
    const tx = db.transaction(["originals", "drafts"], "readwrite");
    await Promise.all([
      tx.objectStore("originals").add(source, id),
      tx.objectStore("drafts").add(initial, id),
      tx.done,
    ]);
    return { id, source, draft: initial };
  } finally {
    db.close();
  }
}

export async function save(id: string, next: Draft, expected: number) {
  const db = await connect();
  try {
    const tx = db.transaction("drafts", "readwrite");
    const stored = await tx.store.get(id);
    if (stored?.revision !== expected) throw new Error("Draft changed");
    await Promise.all([tx.store.put(next, id), tx.done]);
  } finally {
    db.close();
  }
}

export async function preserve(record: Resume) {
  const db = await connect();
  try {
    const tx = db.transaction(["drafts", "copies"], "readwrite");
    const stored = await tx.objectStore("drafts").get(record.id);
    if (stored?.revision !== record.draft.revision)
      throw new Error("Draft changed");
    const copy = {
      id: record.id,
      text: approvedText(record),
      date: new Date(),
    };
    await Promise.all([tx.objectStore("copies").add(copy), tx.done]);
    return copy;
  } finally {
    db.close();
  }
}

export async function historyFor(id: string) {
  const db = await connect();
  try {
    return await db.getAllFromIndex("copies", "resume", id);
  } finally {
    db.close();
  }
}

// Append only. Never replace an existing proposal, even if the agent repeats it.
export function appendSection(
  draft: Draft,
  output: Extract<Output, { stories: unknown }>,
  selection: string,
) {
  for (const { employer, title, team, dates, ...item } of output.stories) {
    const association = { employer, title, team, dates };
    const block = matchingBlock(selection, item, association);
    if (!block) throw new Error("Missing source role");
    let group = employer
      ? draft.companies.find((c) => c.employer === employer)
      : undefined;
    if (!group) {
      group = { employer, roles: [] };
      draft.companies.push(group);
    }
    let job = group.roles.find(
      (r) => r.title === title && r.team === team && r.dates === dates,
    );
    if (!job) {
      job = { title, team, dates, stories: [] };
      group.roles.push(job);
    }
    job.stories.push({
      ...item,
      origin: { block, ...association },
      proposal: item.wording,
      approved: false,
    });
  }
}

export type Change = (edit: (draft: Draft) => void) => void;
