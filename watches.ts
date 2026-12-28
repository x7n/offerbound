import { z } from "zod";
import { postingLink } from "./greenhouse.ts";
import type { Plan } from "./plan";

export const frequencies = { Daily: 24, "Every 6 hours": 6, Weekly: 168 };
export const preferences = z.strictObject({
  board: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  cadence: z.enum(Object.keys(frequencies) as (keyof typeof frequencies)[]),
  paused: z.boolean(),
});
export const identity = z.strictObject({
  token: z.uuidv4(),
  revision: z.int().positive(),
  dismissed: z.array(z.string()),
  cleared: z.literal(true).optional(),
  conflict: z.strictObject({
    revision: z.int().positive(),
    withdrawalsOnly: z.boolean(),
  }).optional(),
});
const config = preferences.extend({
  id: z.uuid(),
  roles: z.array(
    z.strictObject({ id: z.uuid(), title: z.string().trim().min(1).max(100) }),
  ),
  excluded: z.array(z.int().positive()),
});
const version = identity.pick({ token: true, revision: true });
function uniqueCompanies(items: { id: string }[]) {
  return new Set(items.map((w) => w.id)).size === items.length;
}
const full = version.extend({
  watches: z.array(config).refine(uniqueCompanies),
});
const consent = config.pick({ id: true, board: true, paused: true });
export const syncRequest = full.or(
  version.extend({ consent: z.array(consent).refine(uniqueCompanies) }),
);
export type Sync = z.infer<typeof full>;
export type Config = Sync["watches"][number];
export type Match = { source: string; title: string; roles: string[] };
export type Report = {
  id: string;
  next: number | null;
  attempt?: number;
  success?: number;
  outcome?: "checking" | "failed" | "found" | "empty";
  matches: Match[];
};

// Only send posting IDs on boards the user explicitly chose to monitor.
export function projection(plan: Plan): Config[] {
  const links = [
    ...(plan.monitor?.dismissed ?? []),
    ...plan.companies.flatMap((c) => c.openings?.map((o) => o.source) ?? []),
  ].map(postingLink);
  return plan.companies.flatMap((c) =>
    c.monitor
      ? [
          {
            ...c.monitor,
            id: c.id,
            roles: c.roles
              .filter((r) => r.watch)
              .map(({ id, title }) => ({ id, title })),
            excluded: links.flatMap((link) =>
              link?.id && link.source === source(c.monitor!.board, link.id)
                ? [link.id]
                : [],
            ),
          },
        ]
      : [],
  );
}

export function source(board: string, id: number) {
  return `https://job-boards.greenhouse.io/${board}/jobs/${id}`;
}

export function syncBody(plan: Plan) {
  if (!plan.monitor || plan.monitor.cleared)
    return { body: "null", oversized: false };
  const { token, revision } = plan.monitor;
  const watches = projection(plan);
  const body = JSON.stringify({ token, revision, watches });
  if (new TextEncoder().encode(body).length <= 65536)
    return { body, oversized: false };
  const consent = watches.map(({ id, board, paused, roles }) => ({
    id,
    board,
    paused: paused || !roles.length,
  }));
  return {
    body: JSON.stringify({ token, revision, consent }),
    oversized: true,
  };
}
