import { openDB } from "idb";
import { profilesFor } from "../AgentControls";
import { currentDefaults, preferencesKey } from "../LocalDate";
import { activeGeneration, readPlanStorage, readWorkspace, restorePending, ownsWatch, writerLock } from "../plan";
import { hasPendingRestore, libraryLock, settleRestore, withLibrary } from "../resume/store";
import { companionHistory, type CompanionHistory } from "./companion";
import { portableSetup, restoreSetup, type Setup } from "./setup";
import { hasWorkspaceFence, workspaceProjectionCurrent } from "./fence";
import { inspectArchive, makeArchive, restoreTargets, targetRecords } from "./archive";

export class MigrationError extends Error {}

const emptyRequired = "Choose an empty workspace before importing.";
const sourceChanged = "The source workspace changed. Try the export again.";

async function readHistory(plan: NonNullable<ReturnType<typeof readWorkspace>>["plan"]): Promise<Pick<Setup, "currentCompanion" | "companion">> {
  const companies = new Map(plan.companies.map(c => [c.id, new Set(c.roles.map(role => role.id))]));
  const linkedReports = (reports: Extract<CompanionHistory, { status: "available" }>["reports"]) =>
    reports.flatMap(report => {
      const ids = companies.get(report.id);
      if (!ids) return [];
      return [{
        ...report,
        matches: report.matches.flatMap(match => {
          const roles = match.roles.filter(id => ids.has(id));
          return roles.length ? [{ ...match, roles }] : [];
        }),
      }];
    });
  const saved: CompanionHistory = plan.companionHistory?.status === "available"
    ? { ...plan.companionHistory, reports: linkedReports(plan.companionHistory.reports) }
    : { status: "unavailable" };
  const hosted = { currentCompanion: "unavailable", companion: saved } as const;
  if (location.hostname !== "127.0.0.1" || location.protocol !== "http:") return hosted;
  const token = plan.monitor?.token;
  try {
    if (token && !ownsWatch(token)) throw Error();
    const request = {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(token ?? null), cache: "no-store", redirect: "error",
      credentials: "omit", signal: AbortSignal.timeout(5000),
    } as const;
    const response = await fetch("/local-migration-history", request);
    if (response.status === 404 || response.status === 405) {
      // An older companion recognizes the read-only null watch probe.
      const probe = await fetch("/local-watches", { ...request, body: "null" });
      if (probe.status === 404 || probe.status === 405) return hosted;
      throw Error();
    }
    if (!response.ok) throw Error();
    const data = companionHistory.parse(await response.json());
    if (data.status !== "available") throw Error();
    const currentCompanion = data.status;
    const reports = linkedReports(data.reports);
    const cutoff = plan.historyImportedAt;
    if (cutoff === undefined) return { currentCompanion, companion: { ...data, reports } };
    const requests = data.usage.requests.filter(entry => entry.time >= cutoff);
    if (saved.status === "unavailable")
      return {
        currentCompanion,
        companion: { ...data, reports, usage: { since: Math.max(cutoff, data.usage.since), requests } },
      };
    const combined = new Map([...saved.reports, ...reports].map(report => [JSON.stringify(report), report]));
    return {
      currentCompanion,
      companion: {
        status: "available",
        reports: [...combined.values()],
        usage: { since: saved.usage.since, requests: [...saved.usage.requests, ...requests] },
      },
    };
  } catch {
    throw new MigrationError("Could not read companion history. Reconnect the local service and try again.");
  }
}

export async function exportTargets() {
  return navigator.locks.request(libraryLock, { mode: "shared" }, () =>
    navigator.locks.request(writerLock, { mode: "shared" }, async () => {
      const before = readPlanStorage();
      const preferences = localStorage.getItem(preferencesKey);
      const workspace = readWorkspace(before);
      const generation = activeGeneration();
      if (!workspace || restorePending() || await hasPendingRestore() ||
          !await workspaceProjectionCurrent(generation, key => localStorage.getItem(key)))
        throw new MigrationError(sourceChanged);
      const { plan } = workspace;
      const defaults = currentDefaults();
      const data = targetRecords(plan);
      const history = await readHistory(plan);
      if (restorePending() || !workspace.isCurrent() ||
          activeGeneration() !== generation || localStorage.getItem(preferencesKey) !== preferences)
        throw new MigrationError(sourceChanged);
      return makeArchive(data, portableSetup(plan, defaults, history, profilesFor(plan)));
    }));
}

function emptyPlan() {
  const raw = readPlanStorage();
  if (raw === false || activeGeneration() !== null ||
      restorePending() || localStorage.getItem(preferencesKey) !== null) throw new MigrationError(emptyRequired);
  if (raw !== null) {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
        Object.entries(parsed).some(([key, value]) =>
          key === "selected" ? value !== null
            : !["companies", "attempts", "connections", "tests", "standaloneRoles", "questions", "sessions", "pendingLinks", "profiles"].includes(key) ||
              !Array.isArray(value) || value.length > 0)) throw new MigrationError(emptyRequired);
  }
  const workspace = readWorkspace(raw);
  if (!workspace || workspace.plan.monitor) throw new MigrationError(emptyRequired);
  return workspace;
}

async function emptyDatabases() {
  const infos = await indexedDB.databases();
  for (const { name } of infos) {
    if (name !== "offerbound-resumes" && name !== "offerbound-experience") continue;
    const db = await openDB(name, undefined, { upgrade(_db, _old, _version, tx) { tx.abort(); } });
    try {
      const stores = Array.from(db.objectStoreNames);
      if ((await Promise.all(stores.map(store => db.count(store)))).some(Boolean))
        throw new MigrationError(emptyRequired);
    } finally { db.close(); }
  }
}

export async function previewTargets(file: Blob) {
  let data: Awaited<ReturnType<typeof inspectArchive>>;
  try {
    data = await inspectArchive(file);
  } catch {
    throw new MigrationError("Invalid or unsupported target archive.");
  }
  return navigator.locks.request(libraryLock, { mode: "exclusive" }, async () => {
    const workspace = emptyPlan();
    await emptyDatabases();
    if (!workspace.isCurrent() || await hasWorkspaceFence()) throw new MigrationError(emptyRequired);
    emptyPlan();
    return { data, isCurrent: workspace.isCurrent };
  });
}

export async function importTargets({ data, isCurrent }: Awaited<ReturnType<typeof previewTargets>>) {
  const companies = restoreTargets(data.records);
  await withLibrary(async db => {
    const workspace = emptyPlan();
    if (!isCurrent()) throw new MigrationError(emptyRequired);
    await emptyDatabases();
    const id = crypto.randomUUID();
    const tx = db.transaction("restore", "readwrite", { durability: "strict" });
    await Promise.all([
      tx.store.add({ id, kind: "target-migration", previous: null, shared: false, drafts: [], versions: [] }, "pending"),
      tx.done,
    ]);
    let committed = false;
    try {
      const targetPlan = { ...workspace.plan, companies, restoreId: id };
      const next = data.setup ? restoreSetup(targetPlan, data.setup, id) : targetPlan;
      committed = await workspace.publish(next, () => {
        emptyPlan();
        if (!isCurrent()) throw new MigrationError(emptyRequired);
      }, true);
      if (!committed) throw new MigrationError(emptyRequired);
    } finally {
      // If the tab closes before cleanup, the next library opener recovers.
      await settleRestore(db).catch(error => {
        if (!committed) throw error;
      });
    }
  }, "exclusive");
}
