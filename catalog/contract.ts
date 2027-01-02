import { z } from "zod";

export const id = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
export const version = z.int().positive();
const text = z.string().trim().min(1);
const ref = z.strictObject({ id, version });
// IANA's special-use registry applies to the names and their subdomains.
const specialUse = ["alt", "arpa", "example", "example.com", "example.net", "example.org",
  "internal", "invalid", "local", "localhost", "onion", "test"];
const source = z.strictObject({
  category: z.enum(["original", "licensed", "official-reference"]),
  url: z.url({ protocol: /^https?$/, hostname: /^(?:[a-z\d-]+\.)+[a-z][a-z\d-]*\.?$/i })
    .refine(url => {
      if (!URL.canParse(url)) return false;
      const parsed = new URL(url);
      const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
      return !parsed.username && !parsed.password &&
        !specialUse.some(domain => hostname === domain || hostname.endsWith("." + domain));
    }),
  attribution: text,
});
const record = ref.extend({ source });
// Only cleared bundled marks are addressable. See docs/company-logos.md.
const logos = new Map<string, string>();
export const catalogLogo = (logo?: string) => logo ? logos.get(logo) : undefined;
const company = record.extend({ name: text, aliases: z.array(text), logo: id.refine(id => logos.has(id)).optional() });
const family = record.extend({ name: text, levels: z.array(id).min(1) });
const type = record.extend({ name: text });
const field = z.strictObject({
  id, label: text, required: z.boolean(),
  kind: z.enum(["short-text", "long-text", "single-select", "multi-select", "excalidraw"]),
  options: z.array(z.strictObject({ id, label: text })).min(2).optional(),
}).refine(f => !!f.options === (f.kind === "single-select" || f.kind === "multi-select"));
const format = record.extend({
  type: ref,
  steps: z.array(z.strictObject({
    id, title: text,
    sections: z.array(z.strictObject({
      id, title: text, optional: z.boolean(), fields: z.array(field).min(1),
    })).min(1),
  })).min(1),
});
const question = record.extend({
  practiceId: z.uuid(),
  title: text, prompt: text, format: ref,
  companies: z.array(ref).min(1).optional(),
  family: ref.optional(),
  answer: text.optional(),
});
const criterion = z.strictObject({ name: text, expectation: text });
const rubric = record.extend({
  type: ref, company: ref.optional(), family: ref.optional(), level: id.optional(),
  question: ref.optional(), criteria: z.array(criterion).min(1),
}).refine(r => !r.level || !!r.family);
const process = record.extend({
  company: ref, family: ref, role: text,
  levelMappings: z.record(text, id).optional(),
  rounds: z.array(z.strictObject({ id, name: text, type: ref })).min(1),
});

const bundle = z.strictObject({
  schemaVersion: z.literal(1), version,
  companies: z.array(company), families: z.array(family), types: z.array(type),
  formats: z.array(format), questions: z.array(question), rubrics: z.array(rubric),
  processes: z.array(process),
});
export const staging = bundle.omit({ schemaVersion: true, version: true });
type Ref = z.infer<typeof ref>;
export type Bundle = z.infer<typeof bundle>;
export const key = (r: Ref) => r.id + "@" + r.version;
const unique = (values: string[]) => new Set(values).size === values.length;

export const catalog = bundle.superRefine((data, ctx) => {
  const check = (ok: unknown, message: string) => {
    if (!ok) ctx.addIssue({ code: "custom", message });
  };
  const find = <T extends Ref>(rows: T[], r: Ref) => rows.find(x => key(x) === key(r));
  const known = (rows: Ref[], r?: Ref) => !r || !!find(rows, r);
  for (const [name, rows] of Object.entries(data)) {
    if (Array.isArray(rows)) check(unique(rows.map(key)), "Duplicate version in " + name);
  }
  const currentCompanies = latest(data.companies);
  check(unique(currentCompanies.flatMap(c => [c.name, ...c.aliases].map(normalize))), "Ambiguous company name or alias");
  check(unique(latest(data.questions).map(q => q.practiceId)), "Duplicate practice ID");
  for (const q of data.questions) {
    check(data.questions.every(other => (other.id === q.id) === (other.practiceId === q.practiceId)), "Practice ID must stay stable");
  }
  for (const f of data.families) check(unique(f.levels), "Duplicate shared level");
  for (const f of data.formats) {
    check(known(data.types, f.type), "Unknown format type version");
    check(unique(f.steps.map(s => s.id)), "Duplicate step");
    const sections = f.steps.flatMap(s => s.sections);
    check(unique(sections.map(s => s.id)), "Duplicate section");
    const fields = sections.flatMap(s => s.fields);
    check(unique(fields.map(f => f.id)), "Duplicate input");
    for (const input of fields) check(unique(input.options?.map(o => o.id) ?? []), "Duplicate choice");
  }
  for (const q of data.questions) {
    const f = find(data.formats, q.format);
    check(f && known(data.families, q.family) && q.companies?.every(c => known(data.companies, c)) !== false, "Unknown question dependency version");
    check(f && data.rubrics.some(r => key(r.type) === key(f.type) &&
      !r.company && !r.question && !r.family), "Question requires a general rubric");
  }
  const scopes = new Map<string, string>();
  for (const r of data.rubrics) {
    const q = r.question && find(data.questions, r.question);
    const f = q && find(data.formats, q.format);
    const family = r.family && find(data.families, r.family);
    check(known(data.types, r.type) && known(data.companies, r.company) &&
      known(data.families, r.family) && (!r.level || family?.levels.includes(r.level)) &&
      (!r.question || (f && key(f.type) === key(r.type) &&
        (!r.company || !q?.companies || q.companies.some(c => key(c) === key(r.company!))) &&
        (!r.family || !q?.family || key(q.family) === key(r.family)))), "Incompatible rubric scope");
    check(unique(r.criteria.map(c => c.name)), "Duplicate rubric criterion");
    const scope = JSON.stringify([key(r.type), r.company && key(r.company), r.family && key(r.family), r.level, r.question && key(r.question)]);
    check(!scopes.has(scope) || scopes.get(scope) === r.id, "Ambiguous rubric scope");
    scopes.set(scope, r.id);
  }
  const activeProcesses = latest(data.processes);
  check(unique(activeProcesses.map(p => JSON.stringify([key(p.company), normalize(p.role)]))),
    "Ambiguous active role process");
  for (const p of data.processes) {
    const family = find(data.families, p.family);
    check(family && known(data.companies, p.company) &&
      unique(Object.keys(p.levelMappings ?? {}).map(normalize)) &&
      Object.values(p.levelMappings ?? {}).every(level => family.levels.includes(level)) &&
      p.rounds.every(r => known(data.types, r.type)) && unique(p.rounds.map(r => r.id)), "Incompatible role process");
  }
});

export function latest<T extends Ref>(rows: T[]) {
  const versions = new Map<string, T>();
  for (const row of rows) {
    if ((versions.get(row.id)?.version ?? 0) < row.version) versions.set(row.id, row);
  }
  return [...versions.values()];
}

export const normalize = (name: string) => name.trim().toLowerCase();

const matchesRef = (expected?: Ref, actual?: Ref) => !expected || (!!actual && key(expected) === key(actual));
const priority = (r: Bundle["rubrics"][number]) =>
  Number(!!r.company) * 8 + Number(!!r.question) * 4 + Number(!!r.family) * 2 + Number(!!r.level);

export const snapshot = z.strictObject({
  catalogVersion: version, question, format, type,
  rubric, company: company.optional(), family: family.optional(), level: id.optional(), general: z.boolean(),
}).refine(s => key(s.question.format) === key(s.format) && key(s.format.type) === key(s.type) &&
  key(s.rubric.type) === key(s.type) && matchesRef(s.question.family, s.family) &&
  (!s.question.companies || s.question.companies.some(company => matchesRef(company, s.company))) &&
  matchesRef(s.rubric.company, s.company) && matchesRef(s.rubric.question, s.question) &&
  matchesRef(s.rubric.family, s.family) && (!s.level || s.family?.levels.includes(s.level)) &&
  (!s.rubric.level || s.rubric.level === s.level) && s.general === !priority(s.rubric),
"Incompatible catalog snapshot dependencies");

export type Snapshot = z.infer<typeof snapshot>;

export function resolve(data: Bundle, q: Bundle["questions"][number], context?: {
  company: string; role?: string; level?: string;
}): z.infer<typeof snapshot> | undefined {
  const format = data.formats.find(f => key(f) === key(q.format))!;
  const type = data.types.find(t => key(t) === key(format.type))!;
  const matches = (c: Bundle["companies"][number]) => context &&
    [c.name, ...c.aliases].some(name => normalize(name) === normalize(context.company));
  const company = q.companies
    ? data.companies.find(c => q.companies!.some(r => key(r) === key(c)) && matches(c))
    : latest(data.companies).find(matches);
  if (q.companies && !company) return;
  const process = company && context?.role ? latest(data.processes).find(p =>
    key(p.company) === key(company) && normalize(p.role) === normalize(context.role!) &&
    (!q.family || key(p.family) === key(q.family))) : undefined;
  const familyRef = q.family ?? process?.family;
  const family = data.families.find(f => familyRef && key(f) === key(familyRef));
  const contextLevel = normalize(context?.level ?? "");
  const mappedLevel = Object.entries(process?.levelMappings ?? {}).find(([name]) => normalize(name) === contextLevel)?.[1]
    ?? contextLevel;
  const level = family?.levels.find(level => level === mappedLevel);
  const rubric = data.rubrics.filter(r => key(r.type) === key(type) &&
    matchesRef(r.company, company) && matchesRef(r.question, q) &&
    matchesRef(r.family, family) && (!r.level || r.level === level))
    .sort((a, b) => priority(b) - priority(a) || b.version - a.version)[0];
  return { catalogVersion: data.version, question: q, format, type, rubric, company, family, level, general: !priority(rubric) };
}
