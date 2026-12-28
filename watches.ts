import { z } from "zod";
import { postingLink } from "./greenhouse.ts";
import type { Plan } from "./plan";

export const frequencies = { Daily: 24, "Every 6 hours": 6, Weekly: 168 };
export const preferences = z.strictObject({
  board: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  cadence: z.enum(["Daily", "Every 6 hours", "Weekly"]),
  paused: z.boolean(),
});
export const identity = z.strictObject({
  token: z.uuidv4(),
  revision: z.int().positive(),
  dismissed: z.array(z.string()),
});
const config = preferences.extend({
  id: z.uuid(),
  roles: z.array(
    z.strictObject({ id: z.uuid(), title: z.string().trim().min(1).max(100) }),
  ),
  excluded: z.array(z.int().positive()),
});
export const syncRequest = z.strictObject({
  token: z.uuidv4(),
  revision: z.int().positive(),
  watches: z
    .array(config)
    .refine((items) => new Set(items.map((w) => w.id)).size === items.length),
});
export type Sync = z.infer<typeof syncRequest>;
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

// If even the request is too large, revoke the old schedules with a bounded
// update. The browser still owns the settings, saved openings and dismissals.
export function syncBody(plan: Plan) {
  if (!plan.monitor) return { body: "null", oversized: false };
  const { token, revision } = plan.monitor;
  const body = JSON.stringify({ token, revision, watches: projection(plan) });
  if (new TextEncoder().encode(body).length <= 65536)
    return { body, oversized: false };
  return {
    body: JSON.stringify({ token, revision, watches: [] }),
    oversized: true,
  };
}
