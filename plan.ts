import { targetFields } from "./targetList";
import { documents } from "./resume/documents";
import { defaults } from "./preferences";
import { followedRole, identity, preferences, projection, syncBody } from "./watches";
import { useState, useSyncExternalStore } from "react";
import { assessment, profile, provider, providers, receipt, type Profile } from "./agents";
import {
  session,
  stage,
  signal,
  prompt,
  opening,
  application,
  practice,
  reuse,
} from "./interviews";
import { z } from "zod";

export const questions = [
  {
    id: "incident",
    version: "1",
    rubric:
      "Explain how you would check in-flight order safety before rollback.",
    area: "Incident leadership",
    title: "A stalled rollout",
    action: "Manage",
    preview:
      "Checkout latency has doubled. Would you roll back if it could strand orders?",
    prompt:
      "A routing change doubles checkout latency in one region. Rollback could strand orders in flight. How would you lead the first ten minutes, and what would make you roll back?",
    minutes: 10,
  },
  {
    id: "capacity",
    version: "1",
    rubric:
      "Quantify the backlog and explain a queue limit and duplicate prevention.",
    area: "Capacity planning",
    title: "A sudden surge",
    action: "Plan for",
    preview:
      "Ticket requests are outpacing your workers. How would you keep the queue under control?",
    prompt:
      "A ticket release brings 40,000 requests per second for five minutes. Your workers process 25,000 per second. How would you bound the queue and protect customers from duplicate orders?",
    minutes: 15,
  },
  {
    id: "recovery",
    version: "1",
    rubric:
      "Explain how to reconcile conflicting writes and verify the repaired data.",
    area: "Data recovery",
    title: "The missing writes",
    action: "Recover",
    preview:
      "Two replicas accepted edits during a network split. How would you reconcile them?",
    prompt:
      "A replica promoted during a network split is missing seven minutes of writes. Both sides accepted edits. How would you reconcile the records and verify the repair?",
    minutes: 15,
  },
];

export function newestFirst(a: { date: string }, b: { date: string }) {
  return Date.parse(b.date) - Date.parse(a.date);
}

export const goal = z.object({
  id: z.uuid(),
  date: z.iso.date().optional(),
  hours: z.number().min(0.5).max(80).multipleOf(0.5).optional(),
});
const role = z.object({
  ...followedRole.shape,
  stages: z.array(stage).optional(),
  watch: z.boolean().optional(),
  level: z.string().max(80),
  location: z.string().max(80),
  goal: goal.optional(),
});
const company = z.object({
  ...targetFields,
  monitor: preferences.optional(),
  restoredWatch: preferences.optional(),
  id: z.uuid(),
  name: z.string(),
  logo: z
    .string()
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/)
    .optional(),
  sessions: z.array(session).optional(),
  runbookVersion: z.number().optional(),
  signals: z.array(signal).optional(),
  questions: z.array(prompt).optional(),
  openings: z.array(opening).optional(),
  applications: z.array(application).optional(),
  practice: z.array(practice).optional(),
  reuse: z.array(reuse).optional(),
  roles: z.array(role).default([]),
  goal: goal.optional(),
});
export type Company = z.infer<typeof company>;
export type Role = z.infer<typeof role>;

const attempt = z.object({
  id: z.uuid(),
  company: z.uuid().nullable(),
  role: z.uuid().optional(),
  goal: z.uuid().optional(),
  question: z.string(),
  prompt: z.string(),
  response: z.string(),
  date: z.iso.datetime(),
  assessments: z
    .array(assessment)
    .default([])
    .transform((records) => records.sort(newestFirst)),
});
export const answerRubrics = z.partialRecord(prompt.shape.type, z.string().trim().min(1));
const schema = z
  .object({
    answerRubrics: answerRubrics.optional(),
    documents: documents.optional(),
    monitor: identity.optional(),
    restoreId: z.uuid().optional(),
    defaults: defaults.extend({ generation: z.uuid() }).optional(),
    companies: z.array(company),
    questions: z.array(prompt).optional(),
    sessions: z.array(session).optional(),
    pendingLinks: z.array(z.string()).optional(),
    standaloneRoles: z.array(role).optional(),
    selectedRole: z.uuid().optional(),
    selected: z.uuid().nullable(),
    attempts: z.array(attempt),
    connections: z.array(provider).default([]),
    profiles: z.array(profile).optional(),
    // A damaged preference must not lock people out of Settings or their drafts.
    defaultProfile: profile.shape.id.optional().catch(undefined),
    destinationRevision: z.uuid().optional().catch(undefined),
    tests: z
      .array(receipt)
      .default([])
      .transform((records) => records.sort(newestFirst)),
  })
  .refine(({ companies, selected, selectedRole, attempts }) => {
    const byId = new Map(companies.map((c) => [c.id, c]));
    return (
      (selected === null || byId.has(selected)) &&
      (!selectedRole ||
        (!!selected &&
          byId.get(selected)?.roles.some((r) => r.id === selectedRole))) &&
      attempts.every((a) => {
        if (!a.company) return !a.role && !a.goal;
        const c = byId.get(a.company);
        const scope = a.role ? c?.roles.find((r) => r.id === a.role) : c;
        return !!scope && (!a.goal || a.goal === scope.goal?.id);
      })
    );
  });
export type Plan = z.infer<typeof schema>;
export function receiptIdentity(test: Plan["tests"][number]) {
  return test.profileId ?? test.provider;
}

export function matchesProfile(test: Plan["tests"][number], profile: Profile) {
  return receiptIdentity(test) === profile.id &&
    test.provider === profile.provider && test.engine === profile.engine;
}

export function evaluationKey(test?: Plan["tests"][number]) {
  return test ? [test.provider, test.engine, receiptIdentity(test)].join("/") : "";
}

export function modelConsentKey(plan: Plan, test?: Plan["tests"][number]) {
  if (!test) return;
  const ids = [evaluationKey(test), test.id];
  for (const receipt of plan.tests) {
    if (receipt.id === test.id) break;
    if (
      receipt.provider === test.provider &&
      receipt.engine === test.engine &&
      receipt.outcome === "Completed"
    ) ids.push(receipt.id);
  }
  if (plan.destinationRevision) ids.push(plan.destinationRevision);
  return ids.join("/");
}

export function testedModels(
  plan: Pick<Plan, "connections" | "tests" | "profiles">,
) {
  const tested = new Set(
    plan.tests.filter((test) => test.outcome === "Completed").map(receiptIdentity),
  );
  const latest = new Map<string, boolean>();
  const seen = new Set<string>();
  // Receipts are newest first. Failed retests block older successes across
  // shortcuts, even after removal. A failed first connection grants nothing.
  return plan.tests.filter((test) => {
    const { provider, engine, outcome } = test;
    const id = receiptIdentity(test);
    const model = provider + "/" + engine;
    if ((test.profileId !== provider && !tested.has(id)) ||
        !plan.connections.includes(provider) ||
        !providers[provider].engines.includes(engine)) return false;
    if (outcome === "Completed") {
      const saved = plan.profiles
        ? plan.profiles.some((p) => p.provider === provider && p.id === id &&
            (!test.profileId || p.engine === engine))
        : id === provider;
      if (!saved) return false;
    }
    if (!latest.has(model)) latest.set(model, outcome === "Completed");
    if (!latest.get(model) || outcome !== "Completed") return false;
    const key = evaluationKey(test);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
// A connection or a successful test alone is never a sharing destination.
export function defaultModel(plan: Pick<Plan, "connections" | "tests" | "profiles" | "defaultProfile">) {
  const profiles = plan.profiles?.filter((p) => p.id === plan.defaultProfile);
  if (profiles?.length !== 1) return;
  const [profile] = profiles;
  const test = testedModels(plan).find((receipt) => matchesProfile(receipt, profile));
  if (test) return { ...test, profileId: profile.id, profileName: profile.name };
}

export type Workspace = {
  plan: Plan;
  isCurrent: () => boolean;
  save: (next: Plan, onCommit?: (isCurrent: () => boolean) => void) => Promise<boolean>;
  publish: (next: Plan, check: () => void) => Promise<boolean>;
};

const tenantKey = "offerbound.watch.tenant";
const acknowledgedWatch = "offerbound.watch.acknowledged";
let confirmedBody: string | undefined;

export function prepareWatch(body: string, activating: boolean) {
  if (confirmedBody !== body) confirmedBody = undefined;
  if (activating) {
    const acknowledged = localStorage.getItem(acknowledgedWatch);
    if (acknowledged && acknowledged !== body)
      localStorage.removeItem(acknowledgedWatch);
  }
}

export function watchConfirmed(body: string, received = false) {
  if (received) {
    confirmedBody = body;
    if (localStorage.getItem(acknowledgedWatch) !== body)
      localStorage.setItem(acknowledgedWatch, body);
  }
  return confirmedBody === body || localStorage.getItem(acknowledgedWatch) === body;
}

export function startWatch(start: () => Promise<boolean>) {
  return navigator.locks.request("offerbound.first-watch", start);
}

export function ownsWatch(token: string) {
  try {
    return localStorage.getItem(tenantKey) === token;
  } catch {
    return false;
  }
}

const legacyKey = "offerbound.plan.v1";
const key = "offerbound.plan.v2";
const generationKey = key + ".generation";
const pendingKey = key + ".pending";

function generationPlan(id: string | null) {
  return id === null ? key : key + "." + id;
}

export function activeGeneration() {
  const id = localStorage.getItem(generationKey);
  return id === null ? null : z.uuid().parse(id);
}

const writerLock = "offerbound-plan-writers";

export function restorePending() {
  return localStorage.getItem(pendingKey) !== null;
}

export async function writeWorkspace(write: () => boolean) {
  try {
    return await navigator.locks.request(writerLock, () => !restorePending() && write());
  } catch {
    return false;
  }
}

export function settlePlan(id: string, previous?: string | null) {
  const committed = activeGeneration() === id;
  if (!committed) localStorage.removeItem(generationPlan(id));
  else if (previous !== undefined) localStorage.removeItem(generationPlan(previous));
  if (localStorage.getItem(pendingKey) === id) localStorage.removeItem(pendingKey);
  return committed;
}

export function readPlanStorage() {
  try {
    const active = generationPlan(activeGeneration());
    const raw = localStorage.getItem(active);
    return raw ?? (active === key ? localStorage.getItem(legacyKey) : false);
  } catch {
    return false;
  }
}

export function subscribeExternalPlan(refresh: () => void) {
  function changed(event: StorageEvent) {
    if (
      event.storageArea === localStorage &&
      (event.key?.startsWith(key) || event.key === legacyKey || event.key === null)
    )
      refresh();
  }
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
}

export function notifyPlanChange() {
  window.dispatchEvent(new Event("planchange"));
}

export function subscribePlan(refresh: () => void) {
  const unsubscribe = subscribeExternalPlan(refresh);
  window.addEventListener("planchange", refresh);
  return () => {
    unsubscribe();
    window.removeEventListener("planchange", refresh);
  };
}

export function readWorkspace(
  raw: ReturnType<typeof readPlanStorage> = readPlanStorage(),
): Workspace | undefined {
  if (raw === false) return;
  try {
    const plan = schema.parse(
      raw === null
        ? { companies: [], selected: null, attempts: [] }
        : JSON.parse(raw),
    );
    const tenant = localStorage.getItem(tenantKey);
    if (tenant && !plan.monitor)
      plan.monitor = identity.parse({ token: tenant, revision: 1, dismissed: [] });
    const isCurrent = () => readPlanStorage() === raw;
    function commit(next: Plan, onCommit?: (isCurrent: () => boolean) => void) {
      try {
        const parsed = schema.safeParse(next);
        if (!parsed.success || !isCurrent()) return false;
        parsed.data.destinationRevision =
          evaluationKey(defaultModel(plan)) === evaluationKey(defaultModel(parsed.data))
            ? plan.destinationRevision
            : crypto.randomUUID();
        const watches = projection(parsed.data);
        if (JSON.stringify(watches) !== JSON.stringify(projection(plan))) {
          const acknowledged = watchConfirmed(syncBody(plan).body);
          let token = plan.monitor?.token ?? localStorage.getItem(tenantKey);
          if (token === null) {
            token = crypto.randomUUID();
            localStorage.setItem(tenantKey, token);
          }
          parsed.data.monitor = {
            token: identity.shape.token.parse(token),
            previous: acknowledged && plan.monitor
              ? plan.monitor.revision
              : plan.monitor?.previous ?? 0,
            revision: (plan.monitor?.revision ?? 0) + 1,
            dismissed: parsed.data.monitor?.dismissed ?? [],
            withdrawalsOnly: plan.monitor?.withdrawalsOnly,
          };
        }
        const serialized = JSON.stringify(parsed.data);
        const previous = activeGeneration();
        const id = parsed.data.restoreId;
        if (id !== plan.restoreId) {
          if (!id || localStorage.getItem(pendingKey) !== id || !isCurrent()) return false;
          localStorage.setItem(generationPlan(id), serialized);
          if (!isCurrent()) return false;
          localStorage.setItem(generationKey, id);
        } else localStorage.setItem(generationPlan(previous), serialized);
        onCommit?.(() => readPlanStorage() === serialized);
        notifyPlanChange();
        return true;
      } catch {
        return false;
      }
    }
    return {
      plan,
      isCurrent,
      save(next, onCommit) {
        return writeWorkspace(() => next.restoreId === plan.restoreId && commit(next, onCommit));
      },
      publish(next, check) {
        const id = next.restoreId;
        if (!id || id === plan.restoreId) return Promise.resolve(false);
        return navigator.locks.request(writerLock, () => {
          check();
          localStorage.setItem(pendingKey, id);
          return commit(next);
        });
      },
    };
  } catch {
    return undefined;
  }
}

export function usePlan(): Workspace | "loading" | "unavailable" {
  const raw = useSyncExternalStore(subscribePlan, readPlanStorage, () => undefined);
  const [loaded, setLoaded] = useState<{
    raw: string | null;
    workspace: Workspace;
  }>();
  if (raw === undefined) return "loading";
  if (loaded?.raw === raw) return loaded.workspace;
  if (raw === false) return loaded?.workspace ?? "unavailable";
  const workspace = readWorkspace(raw);
  if (!workspace) return loaded?.workspace ?? "unavailable";
  setLoaded({ raw, workspace });
  return workspace;
}
