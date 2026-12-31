import { pinnedTarget, practiceTarget } from "../answer";
import { matchesDraft } from "../interviews";
import { currentDefaults } from "../LocalDate";
import { activeGeneration, publishRestore, questions, readPlanStorage, type Company, type Plan, type Workspace } from "../plan";
import { matchesVersion, openExperience, settleRestore, withLibrary } from "../resume/store";
import { projection } from "../watches";
import { BackupError, companyRecord, compare, inspect, project, unchanged, type Snapshot } from "./format";
import { readUnlocked, restoredOriginal } from "./resumes";

type Incoming = ReturnType<typeof inspect>;
type Current = ReturnType<typeof project>;

function append<T extends { id: string }>(local: T[] = [], incoming: T[] = []) {
  const ids = new Set(local.map(r => r.id));
  return [...local, ...incoming.filter(r => !ids.has(r.id))];
}

function optional<T extends { id: string }>(local?: T[], incoming?: T[]) {
  return incoming ? append(local, incoming) : local;
}

function merge(plan: Plan, data: Incoming["data"]): Plan {
  function mergeSessions(next: Plan, company?: {
    saved: Company; incoming: Incoming["data"]["companies"][number]; merged: Company;
  }) {
    const { saved, incoming, merged } = company ?? {};
    const local = (saved ?? plan).sessions;
    const imported = (incoming ?? data).sessions;
    const sessions = optional(local, imported?.map(s => ({ ...s, evaluations: s.evaluations ?? [], changes: s.changes ?? [] })));
    const originals = new Set(local);
    return sessions?.map(d => {
      if (d.finished || d.practiceLevel || d.needsLevel) return d;
      const source = originals.has(d) ? practiceTarget(plan, saved, d) : practiceTarget(data, incoming, d);
      const target = practiceTarget(next, merged, d);
      if (source.value === target.value && source.title === target.title &&
          !sessions.some(other => other !== d && matchesDraft(other, d))) return d;
      return { ...d, ...pinnedTarget(source) };
    });
  }
  const companies = new Map(plan.companies.map(c => [c.id, c]));
  for (const c of data.companies) {
    const saved: Company = companies.get(c.id) ?? { ...companyRecord(c), roles: [] };
    const merged: Company = {
      ...saved,
      signals: saved.signals ?? c.signals,
      runbookVersion: saved.runbookVersion ?? c.runbookVersion,
      reuse: c.reuse ? [...(saved.reuse ?? []), ...c.reuse.filter(link =>
        !saved.reuse?.some(old => old.round === link.round && old.attempt === link.attempt))] : saved.reuse,
      restoredWatch: saved.monitor ? undefined : saved.restoredWatch ?? c.monitor,
      roles: append(saved.roles, c.roles),
      questions: optional(saved.questions, c.questions),
      applications: optional(saved.applications, c.applications),
      openings: optional(saved.openings, c.openings?.map(o => ({ ...o, source: "Restored opening" }))),
      practice: optional(saved.practice, c.practice?.map(p => ({ ...p, source: "Restored practice" }))),
    };
    merged.sessions = mergeSessions(plan, { saved, incoming: c, merged });
    companies.set(c.id, merged);
  }
  const next: Plan = {
    ...plan,
    companies: Array.from(companies.values()),
    answerRubrics: data.answerRubrics ? { ...data.answerRubrics, ...plan.answerRubrics } : plan.answerRubrics,
    questions: optional(plan.questions, data.questions),
    standaloneRoles: append(plan.standaloneRoles, data.standaloneRoles),
    attempts: append(plan.attempts, data.attempts.map(({ catalogVersion, assessments, ...a }) => {
      const { prompt, rubric } = questions.find(q => q.id === a.question && q.version === catalogVersion)!;
      return { ...a, prompt, assessments: (assessments ?? []).map(({ answer, ...record }) => ({
        ...record, evidence: { answer, question: prompt, rubric },
      })) };
    })),
  };
  next.sessions = mergeSessions(next);
  return next;
}

export function preview(workspace: Workspace, incoming: Incoming, current: Current) {
  const rows = compare(incoming.records, current.records);
  const state = { workspace, incoming, rows, local: current.data, defaults: currentDefaults() };
  if (rows.some(r => r.conflicts)) return { ...state, blocked: "Resolve conflicts before restoring." };
  // The normal workspace reader tolerates extra fields for compatibility.
  // Saving its projection would erase fields introduced by a newer app.
  const raw = readPlanStorage();
  if (raw === false || (raw !== null && !unchanged(JSON.parse(raw), workspace.plan, true)))
    return { ...state, blocked: "This workspace contains unsupported data. Restore with a compatible release." };
  const next = merge(workspace.plan, incoming.data);
  if (JSON.stringify(projection(next)) !== JSON.stringify(projection(workspace.plan)))
    return { ...state, blocked: "This file would change an active watch. Review its followed roles first." };
  const existing = new Set(current.data.drafts.map(r => r.resumeId));
  const drafts = incoming.data.drafts.filter(r => !existing.has(r.resumeId));
  const versions = incoming.data.versions.filter(r => !existing.has(r.resumeId));
  // Two valid snapshots can still collide on a nested round, goal or draft scope.
  const shared = current.data.shared ? undefined : incoming.data.shared;
  project(next, {
    shared: current.data.shared ?? shared,
    drafts: [...current.data.drafts, ...drafts],
    versions: [...current.data.versions, ...versions],
  });
  return { ...state, next, drafts, versions, shared };
}

function materialize({ drafts, versions }: Pick<Snapshot, "drafts" | "versions">) {
  const saved = versions.map(v => ({ ...v, savedAt: new Date(v.savedAt) }));
  const byId = new Map(saved.map(v => [JSON.stringify([v.resumeId, v.versionId]), v]));
  return {
    saved,
    rows: drafts.map(({ resumeId, versions, imported, ...content }) => {
      const history = versions.map(id => byId.get(JSON.stringify([resumeId, id]))!);
      const latestVersion = history.at(-1);
      const original = restoredOriginal([content, ...history]);
      if (imported) original.imported = true;
      const draft = {
        ...content, lifetime: crypto.randomUUID(), receipts: [], findings: [],
        versions: history.map(({ versionId, name, savedAt }) => ({ versionId, name, savedAt })),
      };
      if (!draft.name?.trim() && latestVersion && matchesVersion({
        id: resumeId, draft, source: { ...original, name: latestVersion.name }, latestVersion,
      })) original.name = latestVersion.name;
      return { resumeId, original, draft };
    }),
  };
}

export async function restore(review: ReturnType<typeof preview>, includeDefaults: boolean) {
  if ("blocked" in review) throw new BackupError(review.blocked);
  const { workspace, next, incoming, drafts, versions, shared } = review;
  const settings = includeDefaults && incoming.data.defaults;
  const changed = new BackupError("Workspace changed. Inspect the backup again.");
  function check() {
    if (!workspace.isCurrent() ||
        (settings && JSON.stringify(currentDefaults()) !== JSON.stringify(review.defaults))) throw changed;
  }
  check();
  if (!review.rows.some(r => r.added) &&
      (!settings || JSON.stringify(settings) === JSON.stringify(review.defaults))) return;
  const id = crypto.randomUUID();
  await withLibrary(async db => {
    const latest = project(workspace.plan, await readUnlocked());
    if (JSON.stringify(latest.data) !== JSON.stringify(review.local)) throw changed;
    const previous = activeGeneration();
    const { saved, rows } = materialize({ drafts, versions });
    const keys: [string, string][] = saved.map(v => [v.resumeId, v.versionId]);
    const tx = db.transaction(["restore", "originals", "drafts", "versions"], "readwrite", { durability: "strict" });
    // Only add new keys. Rollback never needs to rewrite an existing record.
    const writes: Promise<IDBValidKey>[] = [];
    try {
      writes.push(tx.objectStore("restore").add({
        id, previous, shared: !!shared, drafts: rows.map(r => r.resumeId), versions: keys,
      }, "pending"));
      for (const { resumeId, draft, original } of rows) {
        writes.push(tx.objectStore("originals").add(original, resumeId));
        writes.push(tx.objectStore("drafts").add(draft, resumeId));
      }
      saved.forEach((v, index) => writes.push(tx.objectStore("versions").add(v, keys[index])));
    } catch (error) {
      // A synchronous IndexedDB exception does not itself abort prior requests.
      tx.abort();
      await Promise.allSettled([tx.done, ...writes]);
      throw error;
    }
    await Promise.all([tx.done, ...writes]);
    try {
      if (shared) {
        const experience = await openExperience();
        try {
          const tx = experience.transaction("records", "readwrite", { durability: "strict" });
          await Promise.all([
            tx.done, tx.store.add(id, "restore"),
            tx.store.add({ ...shared, receipts: [], findings: [] }, "shared"),
          ]);
        } finally { experience.close(); }
      }
      await publishRestore(id, () => {
        check();
        if (!workspace.save({ ...next, restoreId: id, defaults: settings ? { ...settings, generation: id } : next.defaults }))
          throw new BackupError("Could not save the restore. Check browser storage and inspect again.");
      });
    } catch (error) {
      await settleRestore(db);
      throw error;
    }
    // A committed journal is also safe to clean on the next library open.
    await settleRestore(db).catch(() => {});
  }, "exclusive");
}
