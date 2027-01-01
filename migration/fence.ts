import { openDB, type DBSchema } from "idb";

// WebKit can grant a Web Lock before it delivers the previous renderer's
// Web Storage changes. Keep the migration decision in IndexedDB.
type Fence = { kind: "edit" }
  | { kind: "reserved"; id: string }
  | { kind: "committed"; id: string; plan: string }
  | { kind: "published"; id: string };

interface MigrationFence extends DBSchema {
  workspace: { key: string; value: Fence };
}

const key = "workspace";
const database = "offerbound-target-migration";

export async function hasWorkspaceFence() {
  if (!(await indexedDB.databases()).some(entry => entry.name === database)) return false;
  const db = await openDB<MigrationFence>(database, undefined, {
    upgrade(_db, _old, _next, tx) { tx.abort(); },
  });
  try {
    return !!await db.get("workspace", key);
  } finally { db.close(); }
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

export async function fenceWorkspaceEdit(generation: string | null) {
  return edit(current => {
    if (current?.kind === "reserved" || current?.kind === "committed" ||
        (current?.kind === "published" && generation === null))
      return { value: current, result: "blocked" as const };
    if (current) return { value: current, result: "existing" as const };
    return { value: { kind: "edit" }, result: "added" as const };
  });
}

export function releaseFailedEdit() {
  return edit(current => ({ value: current?.kind === "edit" ? undefined : current, result: undefined }));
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
    result: current?.kind !== "edit" && current?.id === id ? current : undefined,
  }));
}

export function finishTargetGeneration(id: string, committed: boolean) {
  return edit(current => {
    if (current?.kind === "edit" || current?.id !== id) return { value: current, result: undefined };
    return { value: committed ? { kind: "published", id } : undefined, result: undefined };
  });
}
