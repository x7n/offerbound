import { openDB, type DBSchema } from "idb";

// WebKit can grant a Web Lock before it delivers the previous renderer's
// Web Storage changes. Keep the migration decision in IndexedDB.
export type StorageWrite = { key: string; value: string };

type SettledEdit = { kind: "edit"; generation: string | null; writes: StorageWrite[] };
type ExpectedWrite = { key: string; value: string | null };
type Fence = SettledEdit
  | { kind: "writing"; generation: string | null; writes: StorageWrite[]; previous?: SettledEdit }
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

export async function settledWorkspaceWrites(generation: string | null) {
  const fence = await readFence();
  return fence?.kind === "edit" && fence.generation === generation ? fence.writes : [];
}

export async function workspaceProjectionCurrent(generation: string | null, read: (key: string) => string | null) {
  const fence = await readFence();
  return !fence || (fence.kind === "edit" && fence.generation === generation &&
    fence.writes.every(({ key, value }) => read(key) === value));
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

function canWrite(
  current: Fence | undefined,
  generation: string | null,
  expected: ExpectedWrite[],
): current is SettledEdit | undefined {
  if (!current) return true;
  if (current.kind !== "edit" || current.generation !== generation) return false;
  return expected.every(({ key, value }) => {
    const latest = current.writes.find(write => write.key === key);
    return !latest || latest.value === value;
  });
}

function overlay(previous: StorageWrite[] = [], writes: StorageWrite[]) {
  return [...previous.filter(old => !writes.some(write => write.key === old.key)), ...writes];
}

export function beginWorkspaceEdit(generation: string | null, writes: StorageWrite[], expected: ExpectedWrite[]) {
  return edit(current => canWrite(current, generation, expected)
    ? { value: { kind: "writing", generation, writes, previous: current }, result: true }
    : { value: current, result: false });
}

export function finishWorkspaceEdit() {
  return edit(current => ({
    value: current?.kind === "writing"
      ? { kind: "edit", generation: current.generation, writes: overlay(current.previous?.writes, current.writes) }
      : current,
    result: undefined,
  }));
}

export function beginLegacyPublication(id: string, generation: string | null, expected: ExpectedWrite[]) {
  return edit(current => canWrite(current, generation, expected)
    ? { value: { kind: "legacy", id, previous: current }, result: true }
    : { value: current, result: false });
}

export function finishLegacyPublication(id: string, projected?: StorageWrite, previousPlanKey?: string) {
  return edit(current => ({
    value: current?.kind === "legacy" && current.id === id
      ? projected ? {
        kind: "edit",
        generation: id,
        writes: overlay(current.previous?.writes.filter(write => write.key !== previousPlanKey), [projected]),
      } : current.previous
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
    result: (current?.kind === "reserved" || current?.kind === "committed") && current.id === id
      ? current
      : current?.kind === "edit" && current.generation === id ? { kind: "published" as const } : undefined,
  }));
}

export function finishTargetGeneration(id: string, planKey: string) {
  return edit(current => {
    if ((current?.kind !== "reserved" && current?.kind !== "committed") || current.id !== id)
      return { value: current, result: undefined };
    return {
      value: current.kind === "committed"
        ? { kind: "edit", generation: id, writes: [{ key: planKey, value: current.plan }] }
        : undefined,
      result: undefined,
    };
  });
}
