import { z } from "zod";
import { profile, receipt } from "../agents";
import { unchanged } from "../backup/format";
import { postingLink } from "../greenhouse";
import { answerRubrics, type Plan } from "../plan";
import { defaults, type Defaults } from "../preferences";
import { documents } from "../resume/documents";
import { companionHistory } from "./companion";
import { preferences } from "../watches";

const link = z.string().refine(value => postingLink(value)?.source === value);
const posting = link.refine(value => !!postingLink(value)?.endpoint);
export const setupSchema = z.strictObject({
  defaults: defaults.strict(),
  profiles: z.array(profile.strict()),
  defaultProfile: profile.shape.id.optional(),
  tests: z.array(receipt.strict()),
  documents: documents.optional(),
  answerRubrics: answerRubrics.optional(),
  watches: z.array(z.strictObject({
    companyId: z.uuid(), settings: preferences.optional(), roles: z.array(z.uuid()),
  })),
  dismissed: z.array(posting),
  pendingLinks: z.array(link),
  selected: z.uuid().nullable(),
  selectedRole: z.uuid().optional(),
  currentCompanion: z.enum(["available", "unavailable"]),
  companion: companionHistory,
});
export type Setup = z.infer<typeof setupSchema>;

function unique(values: string[]) {
  return new Set(values).size === values.length;
}

export function validateSetup(input: unknown, companies: Plan["companies"]): Setup {
  const setup = setupSchema.parse(input);
  const owners = new Map(companies.map(c => [c.id, new Set(c.roles.map(r => r.id))]));
  const scoped = (company: string, roles: string[]) =>
    owners.has(company) && unique(roles) && roles.every(id => owners.get(company)!.has(id));
  const reports = setup.companion.status === "available" ? setup.companion.reports : [];
  if (!unchanged(input, setup) ||
      (setup.currentCompanion === "available" && setup.companion.status !== "available") ||
      !unique(setup.profiles.map(p => p.id)) || !unique(setup.tests.map(t => t.id)) ||
      (setup.defaultProfile && !setup.profiles.some(p => p.id === setup.defaultProfile)) ||
      !unique(setup.watches.map(w => w.companyId)) ||
      setup.watches.some(w => !scoped(w.companyId, w.roles)) ||
      !unique(setup.dismissed) || !unique(setup.pendingLinks) ||
      (setup.selected !== null && !owners.has(setup.selected)) ||
      (setup.selectedRole && (!setup.selected || !scoped(setup.selected, [setup.selectedRole]))) ||
      !unique(reports.map(report => JSON.stringify(report))) || reports.some(report =>
        !owners.has(report.id) || !unique(report.matches.map(m => m.source)) ||
        report.matches.some(m => !scoped(report.id, m.roles) ||
          !m.source.startsWith(`https://job-boards.greenhouse.io/${report.board}/jobs/`)))) throw Error();
  return setup;
}

export function portableSetup(plan: Plan, defaults: Defaults, history: Pick<Setup, "currentCompanion" | "companion">, profiles: NonNullable<Plan["profiles"]>): Setup {
  return {
    defaults, profiles, defaultProfile: profiles.some(profile => profile.id === plan.defaultProfile) ? plan.defaultProfile : undefined,
    tests: plan.tests, documents: plan.documents, answerRubrics: plan.answerRubrics,
    watches: plan.companies.flatMap(company => {
      const settings = company.monitor ?? company.restoredWatch;
      const roles = company.roles.filter(role => role.watch).map(role => role.id);
      return settings || roles.length ? [{ companyId: company.id, settings, roles }] : [];
    }),
    dismissed: [...new Set([...(plan.restoredDismissals ?? []), ...(plan.monitor?.dismissed ?? [])])],
    pendingLinks: plan.pendingLinks ?? [], selected: plan.selected, selectedRole: plan.selectedRole,
    ...history,
  };
}

export function restoreSetup(plan: Plan, setup: Setup, generation: string): Plan {
  const watches = new Map(setup.watches.map(w => [w.companyId, w]));
  return {
    ...plan,
    defaults: { ...setup.defaults, generation },
    profiles: setup.profiles, unconfirmedProfiles: setup.profiles.map(profile => profile.id),
    defaultProfile: setup.defaultProfile,
    tests: setup.tests, historicalTests: setup.tests.map(test => test.id),
    documents: setup.documents, answerRubrics: setup.answerRubrics,
    restoredDismissals: setup.dismissed, pendingLinks: setup.pendingLinks,
    selected: setup.selected, selectedRole: setup.selectedRole,
    companionHistory: setup.companion, historyImportedAt: Date.now(),
    companies: plan.companies.map(company => {
      const watch = watches.get(company.id);
      return watch ? {
        ...company, restoredWatch: watch.settings,
        roles: company.roles.map(role => watch.roles.includes(role.id) ? { ...role, watch: true } : role),
      } : company;
    }),
  };
}
