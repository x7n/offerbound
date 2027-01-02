import { createHash } from "node:crypto";
import { z } from "zod";
import { catalog, key, latest, normalize, type Bundle } from "./contract.ts";

const forms = {
  "Catalog company": ["companies"],
  "Catalog role process": ["processes"],
  "Catalog question type or format": ["types", "formats"],
  "Catalog question": ["questions"],
  "Catalog rubric": ["rubrics"],
} as const;

const collections = ["companies", "families", "types", "formats", "questions", "rubrics", "processes"] as const;

export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

type Issue = { title: string; body: string | null };

export function contribution(issue: Issue, base: Bundle, target: string) {
  const body = issue.body?.replace(/\r\n/g, "\n") ?? "";
  const match = body.match(/^### (Catalog [^\n]+)\n\n```json\n([\s\S]*?)\n```\s*$/);
  if (!match || !Object.hasOwn(forms, match[1])) throw new Error("Use a catalog issue form with a single JSON payload.");

  const proposed: unknown = JSON.parse(match[2]);
  if (!proposed || typeof proposed !== "object" || Array.isArray(proposed)) throw new Error("Expected a JSON object.");
  const patch = proposed as Record<string, unknown>;
  const names = Object.keys(patch);
  const allowed: readonly string[] = forms[match[1] as keyof typeof forms];
  if (!names.length || !names.every(name => allowed.includes(name) && Array.isArray(patch[name]) && patch[name].length)) {
    throw new Error("Include nonempty record arrays for this form's collections.");
  }

  const combined: Record<string, unknown> = { ...base };
  for (const name of collections) {
    if (Array.isArray(patch[name])) combined[name] = [...base[name], ...patch[name]];
  }
  const bundle = catalog.parse(combined);
  const added = Object.fromEntries(collections.filter(name => Object.hasOwn(patch, name))
    .map(name => [name, bundle[name].slice(base[name].length)]));
  const warnings: string[] = [];
  const formats: Bundle["formats"] = [];
  for (const name of collections) {
    const newRows = bundle[name].slice(base[name].length);
    const versions = new Map<string, number>();
    for (const row of base[name]) versions.set(row.id, Math.max(row.version, versions.get(row.id) ?? 0));
    for (const row of [...newRows].sort((a, b) => a.version - b.version)) {
      if (row.version !== (versions.get(row.id) ?? 0) + 1) {
        throw new Error(`${name}/${key(row)} must use the next revision.`);
      }
      versions.set(row.id, row.version);
    }
  }
  for (const type of bundle.types.slice(base.types.length)) {
    if (latest(bundle.types).some(other => other.id !== type.id &&
      normalize(other.name) === normalize(type.name))) {
      warnings.push(`Possible duplicate question type for ${key(type)}.`);
    }
  }
  const questions = latest(bundle.questions);
  for (const q of bundle.questions.slice(base.questions.length)) {
    if (questions.some(other => other.id !== q.id &&
      (normalize(other.title) === normalize(q.title) || normalize(other.prompt) === normalize(q.prompt)))) {
      warnings.push(`Possible duplicate question for ${key(q)}.`);
    }
    const format = bundle.formats.find(f => key(f) === key(q.format))!;
    if (!formats.includes(format)) formats.push(format);
  }
  for (const format of bundle.formats.slice(base.formats.length)) {
    if (!formats.includes(format)) formats.push(format);
  }
  const preview = formats.map(format => ({
    format: key(format),
    steps: format.steps.map(step => ({
      title: step.title,
      sections: step.sections.map(section => ({
        title: section.title,
        optional: section.optional,
        inputs: section.fields.map(field => ({
          label: field.label, kind: field.kind, required: field.required,
          choices: field.options?.map(option => option.label),
        })),
      })),
    })),
  }));
  return { bundle, added, preview, warnings, issueRevision: digest(json(issue)),
    approval: digest(json({ target, issue, base })) };
}

const collection = z.enum(collections);
const recordId = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
const positive = z.int().positive();
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const retirement = z.strictObject({ collection, id: recordId });
const takedown = retirement.extend({ version: positive });

export const dispositions = z.strictObject({
  retirements: z.array(retirement),
  takedowns: z.array(takedown),
});
type Dispositions = z.infer<typeof dispositions>;

export const manifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  version: positive,
  commit: sha,
  tag: z.string().regex(/^catalog-v[1-9][0-9]*$/),
  bundleUrl: z.url(),
  bundleSha256: fingerprint,
  retirements: dispositions.shape.retirements,
  takedowns: dispositions.shape.takedowns,
});

function recordMap(bundle: Bundle) {
  return new Map<string, Bundle[typeof collections[number]][number]>(
    collections.flatMap(name => bundle[name].map(row => [`${name}/${key(row)}`, row] as const)),
  );
}

export function prepareRelease({
  repository, commit, source, policy, previous,
}: {
  repository: string; commit: string; source: Bundle; policy: Dispositions;
  previous?: { version: number; source: Bundle; policy: Dispositions };
}) {
  const records = recordMap(source);
  const prior = previous && recordMap(previous.source);
  for (const [name, row] of prior ?? []) {
    if (json(row) !== json(records.get(name))) throw new Error(`Published record changed or disappeared: ${name}.`);
  }
  const retired = policy.retirements.map(row => `${row.collection}/${row.id}`);
  const removed = policy.takedowns.map(row => `${row.collection}/${key(row)}`);
  const identities = new Set([...records.keys()].map(name => name.split("@")[0]));
  if (new Set(retired).size !== retired.length || retired.some(name => !identities.has(name)) ||
      new Set(removed).size !== removed.length || removed.some(name => !records.has(name))) {
    throw new Error("Disposition entries must be unique and refer to catalog records.");
  }
  for (const row of previous?.policy.takedowns ?? []) {
    if (!removed.includes(`${row.collection}/${key(row)}`)) {
      throw new Error("Keep published takedowns so older clients can reconcile them.");
    }
  }
  const added = Object.fromEntries([...records].filter(([name]) => !prior?.has(name) && !removed.includes(name)));
  if (previous && !Object.keys(added).length && json(previous.policy) === json(policy)) {
    throw new Error("No catalog changes since the last release.");
  }
  const version = previous ? previous.version + 1 : source.version;
  const tag = `catalog-v${version}`;
  const output: Record<string, unknown> = { ...source, version };
  for (const name of collections) {
    output[name] = source[name].filter(row => !removed.includes(`${name}/${key(row)}`));
  }
  const bundle = json(catalog.parse(output));
  const manifest = manifestSchema.parse({
    schemaVersion: 1, version, commit, tag,
    bundleUrl: `https://github.com/${repository}/releases/download/${tag}/catalog-bundle.json`,
    bundleSha256: digest(bundle), ...policy,
  });
  const restored = (previous?.policy.retirements ?? [])
    .map(row => `${row.collection}/${row.id}`).filter(name => !retired.includes(name));
  return { bundle, manifest, preview: { added, restored, manifest, approval: digest(json(manifest)) } };
}
