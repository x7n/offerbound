import { z } from "zod";
import { unchanged } from "../backup/format";
import { stage } from "../interviews";
import { goal, type Plan } from "../plan";
import { targetFields } from "../targetList";
import { followedRole } from "../watches";
import { validateSetup, type Setup } from "./setup";
import { archiveLimit, entryLimit, pack, unpack } from "./zip";

const companyFields = z.strictObject({
  id: z.uuid(), name: z.string().regex(/\S/), ...targetFields,
  cooldown: targetFields.cooldown.unwrap().strict().optional(),
});
const interviewStage = stage.safeExtend({
  interviews: z.array(stage.shape.interviews.element.strict()).min(1),
}).strict();
const roleFields = z.strictObject({
  ...followedRole.shape,
  level: z.string().max(80),
  location: z.string().max(80),
  stages: z.array(interviewStage).max(100).optional(),
});
const schemas = {
  companies: z.array(companyFields).max(1000),
  roles: z.array(roleFields.extend({ companyId: z.uuid() })).max(1000),
  goals: z.array(goal.strict().extend({ companyId: z.uuid(), roleId: z.uuid().optional() })
    .refine(row => row.date !== undefined || row.hours !== undefined)).max(1000),
};
const collections = ["companies", "roles", "goals"] as const;
const allCollections = [...collections, "setup"] as const;
const paths = new Set(["manifest.json", ...allCollections.map(name => `records/${name}.json`)]);
const records = z.strictObject(schemas);
type Records = z.infer<typeof records>;
const format = "offerbound.complete-export";
const producerVersion = "0.1.0";
const manifest = z.strictObject({
  format: z.literal(format),
  version: z.literal(1),
  scope: z.enum(["target-slice", "target-setup-slice"]),
  createdAt: z.iso.datetime({ precision: 3 }),
  exportId: z.uuidv4(),
  producerVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  attachments: z.tuple([]),
  records: z.array(z.strictObject({
    collection: z.enum(allCollections),
    path: z.string(),
    count: z.int().min(0).max(1000),
    bytes: z.int().min(2).max(entryLimit),
    sha256: z.hash("sha256", { enc: "hex" }).regex(/^[0-9a-f]{64}$/),
  })).min(collections.length).max(allCollections.length),
});

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function decode(bytes: Uint8Array) {
  const text = decoder.decode(bytes);
  const result: unknown = JSON.parse(text);
  // JSON.parse accepts duplicate keys. Reject them before schema validation.
  const fieldNames: Set<string>[] = [];
  for (const [token, key] of text.matchAll(/("(?:[^"\\]|\\[\s\S])*")(?=\s*:)|"(?:[^"\\]|\\[\s\S])*"|[{}]/g)) {
    if (token === "{") fieldNames.push(new Set());
    else if (token === "}") fieldNames.pop();
    else if (key) {
      const name: string = JSON.parse(key);
      const fields = fieldNames.at(-1)!;
      if (fields.has(name)) throw Error();
      fields.add(name);
    }
  }
  return result;
}

async function digest(bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes)));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

function validated(input: unknown): Records {
  const data = records.parse(input);
  const ids = [...data.companies, ...data.roles, ...data.goals].map(row => row.id);
  const companyIds = new Set(data.companies.map(row => row.id));
  const roleOwners = new Map(data.roles.map(row => [row.id, row.companyId]));
  const goalOwners = new Set(data.goals.map(row => row.roleId ?? row.companyId));
  if (!unchanged(input, data) || new Set(ids).size !== ids.length || goalOwners.size !== data.goals.length ||
      data.roles.some(row => !companyIds.has(row.companyId)) ||
      data.goals.some(row => !companyIds.has(row.companyId) ||
        (row.roleId !== undefined && roleOwners.get(row.roleId) !== row.companyId))) throw Error();
  return data;
}

export function targetRecords(plan: Plan) {
  const data: Records = { companies: [], roles: [], goals: [] };
  for (const { id, name, priority, archived, pursuit, cooldown, roles, goal } of plan.companies) {
    data.companies.push({ id, name, priority, archived, pursuit, cooldown });
    if (goal) data.goals.push({ ...goal, companyId: id });
    for (const { id: roleId, title, level, location, stages, goal } of roles ?? []) {
      data.roles.push({ id: roleId, companyId: id, title, level, location, stages });
      if (goal) data.goals.push({ ...goal, companyId: id, roleId });
    }
  }
  return validated(data);
}

export async function makeArchive(input: Records, setup?: Setup) {
  const data = validated(input);
  const files = new Map<string, Uint8Array>();
  const rows = setup ? { ...data, setup: [validateSetup(setup, restoreTargets(data))] } : data;
  const declarations = await Promise.all((setup ? allCollections : collections).map(async collection => {
    const path = `records/${collection}.json`;
    const records = collection === "setup" ? ("setup" in rows ? rows.setup : []) : rows[collection];
    const bytes = encoder.encode(JSON.stringify(records));
    if (bytes.length > entryLimit) throw Error();
    files.set(path, bytes);
    return { collection, path, count: records.length, bytes: bytes.length, sha256: await digest(bytes) };
  }));
  const header = manifest.parse({
    format, version: 1, scope: setup ? "target-setup-slice" : "target-slice", createdAt: new Date().toISOString(),
    exportId: crypto.randomUUID(), producerVersion, attachments: [], records: declarations,
  });
  files.set("manifest.json", encoder.encode(JSON.stringify(header)));
  const archive = await pack(files);
  if (archive.size > archiveLimit) throw Error();
  return archive;
}

export async function inspectArchive(file: Blob) {
  const files = await unpack(file, paths, collections.length + 1);
  const header = manifest.parse(decode(files.get("manifest.json")!));
  const withSetup = header.scope === "target-setup-slice";
  const expected = withSetup ? allCollections.length : collections.length;
  if (files.size !== expected + 1 || header.records.length !== expected) throw Error();
  const seen = new Set<string>();
  const data: Record<string, unknown> = {};
  for (const { collection, path, bytes, count, sha256 } of header.records) {
    if (seen.has(collection) || path !== `records/${collection}.json`) throw Error();
    seen.add(collection);
    const contents = files.get(path);
    if (!contents || (!withSetup && collection === "setup")) throw Error();
    if (contents.length !== bytes || await digest(contents) !== sha256) throw Error();
    const rows = decode(contents);
    if (!Array.isArray(rows) || rows.length !== count) throw Error();
    data[collection] = rows;
  }
  const { setup, ...targets } = data;
  const records = validated(targets);
  if (!withSetup) {
    if (!records.companies.length) throw Error();
    return { records };
  }
  if (!Array.isArray(setup) || setup.length !== 1) throw Error();
  return { records, setup: validateSetup(setup[0], restoreTargets(records)) };
}

export function restoreTargets(input: Records): Plan["companies"] {
  const { companies, roles, goals } = validated(input);
  const byOwner = new Map(goals.map(({ companyId, roleId, ...goal }) => [roleId ?? companyId, goal]));
  return companies.map(company => ({
    ...company,
    goal: byOwner.get(company.id),
    roles: roles.filter(role => role.companyId === company.id).map(({ id, title, level, location, stages }) => ({
      id, title, level, location, stages, goal: byOwner.get(id),
    })),
  }));
}
