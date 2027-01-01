import { openDB, type DBSchema } from "idb";

// WebKit can grant a Web Lock before it delivers the previous renderer's
// Web Storage changes. Keep the migration decision in IndexedDB.
export type StorageWrite = { key: string; value: string };

type SettledEdit = { kind: "edit" } | { kind: "published"; id: string };
type Fence = SettledEdit
  | { kind: "writing"; writes: StorageWrite[]; previous?: SettledEdit }
  | { kind: "legacy"; id: string; previous?: SettledEdit }
  | { kind: "reserved"; id: string }
  | { kind: "committed"; id: string; plan: string };

interface MigrationFence extends DBSchema {
  workspace: { key: string; value: Fence };
}

const key = "workspace";
const database = "offerbound-target-migration";

async function readFence() {
  if (!(await indexedDB.databases()).some(entry => entry.name === database)) return undefined;
  const db = await openDB<MigrationFence>(database, undefined, {
    upgrade(_db, _old, _next, tx) { tx.abort(); },
  });
  try {
    return await db.get("workspace", key);
  } finally { db.close(); }
}

export async function hasWorkspaceFence() {
  return !!await readFence();
}

export async function pendingWorkspaceEdit() {
  const fence = await readFence();
  return fence?.kind === "writing" ? fence.writes : undefined;
}

async function edit<T>(run: (current: Fence | undefined) => { value?: Fence; result: T }) {
  const db = await openDB<MigrationFence>(database, 1, {
    upgrade(db) { db.createObjectStore("workspace"); },
  });
  try {
    const tx = db.transaction("workspace", "readwrite", { durability: "strict" });
    const current = await tx.store.get(key);
    const { value, result } = run(current);
    if (value !== current) {
      if (value) await tx.store.put(value, key);
      else await tx.store.delete(key);
    }
    await tx.done;
    return result;
  } finally { db.close(); }
}

function canWrite(current: Fence | undefined, generation: string | null): current is SettledEdit | undefined {
  return !current || current.kind === "edit" ||
    (current.kind === "published" && generation !== null);
}

export function beginWorkspaceEdit(generation: string | null, writes: StorageWrite[]) {
  return edit(current => canWrite(current, generation)
    ? { value: { kind: "writing", writes, previous: current }, result: true }
    : { value: current, result: false });
}

export function finishWorkspaceEdit(committed: boolean) {
  return edit(current => ({
    value: current?.kind === "writing"
      ? current.previous ?? (committed ? { kind: "edit" } : undefined)
      : current,
    result: undefined,
  }));
}

export function beginLegacyPublication(id: string, generation: string | null) {
  return edit(current => canWrite(current, generation)
    ? { value: { kind: "legacy", id, previous: current }, result: true }
    : { value: current, result: false });
}

export function finishLegacyPublication(id: string, committed: boolean) {
  return edit(current => ({
    value: current?.kind === "legacy" && current.id === id
      ? current.previous ?? (committed ? { kind: "edit" } : undefined)
      : current,
    result: undefined,
  }));
}

export function reserveTargetGeneration(id: string) {
  return edit(current => ({
    value: current ?? { kind: "reserved", id },
    result: current === undefined,
  }));
}

export function commitTargetGeneration(id: string, plan: string) {
  return edit(current => {
    if (current?.kind !== "reserved" || current.id !== id) throw Error("Target reservation lost");
    return { value: { kind: "committed", id, plan }, result: undefined };
  });
}

export function targetGeneration(id: string) {
  return edit(current => ({
    value: current,
    result: (current?.kind === "reserved" || current?.kind === "committed" ||
      current?.kind === "published") && current.id === id ? current : undefined,
  }));
}

export function finishTargetGeneration(id: string, committed: boolean) {
  return edit(current => {
    if (!current || !("id" in current) || current.kind === "legacy" || current.id !== id) return { value: current, result: undefined };
    return { value: committed ? { kind: "published", id } : undefined, result: undefined };
  });
}
