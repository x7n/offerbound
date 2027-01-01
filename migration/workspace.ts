import { openDB } from "idb";
import { preferencesKey } from "../LocalDate";
import { activeGeneration, readPlanStorage, readWorkspace, restorePending } from "../plan";
import { hasPendingRestore, libraryLock, settleRestore, withLibrary } from "../resume/store";
import { hasWorkspaceFence } from "./fence";
import { inspectArchive, makeArchive, restoreTargets, targetRecords } from "./archive";

export class MigrationError extends Error {}

const emptyRequired = "Choose an empty workspace before importing.";
const sourceChanged = "The source workspace changed. Try the export again.";

export async function exportTargets() {
  const data = await navigator.locks.request(libraryLock, { mode: "shared" }, async () => {
    const before = readPlanStorage();
    const workspace = readWorkspace(before);
    if (!before || !workspace || restorePending() || await hasPendingRestore()) throw new MigrationError(sourceChanged);
    const data = targetRecords(JSON.parse(before));
    if (restorePending() || !workspace.isCurrent()) throw new MigrationError(sourceChanged);
    return data;
  });
  return makeArchive(data);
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
  const companies = restoreTargets(data);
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
      committed = await workspace.publish({ ...workspace.plan, companies, restoreId: id }, () => {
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
