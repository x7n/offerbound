import { z } from "zod";
import type { Company } from "./plan";

export const priorities = ["High", "Medium", "Low"] as const;
export const targetFields = {
  priority: z.enum(priorities).optional(),
  archived: z.boolean().optional(),
  pursuit: z.enum(["Researching", "Rejected"]).optional(),
  cooldown: z.object({
    scope: z.string().trim().min(1),
    source: z.string().optional(),
    // A recorded cooldown without a confirmed date awaits confirmation.
    reapply: z.iso.date().optional(),
  }).optional(),
};

export const targetStatuses = ["Researching", "Applied", "Interviewing", "Offer", "Rejected"];

export function targetStatus(company: Company) {
  const stages = new Set(company.applications?.map(a => a.status));
  if (stages.has("Offer") || stages.has("Accepted")) return "Offer";
  if (stages.has("Interviewing") || stages.has("Recruiter screen")) return "Interviewing";
  if (stages.has("Applied")) return "Applied";
  // A legacy Closed application alone doesn't establish rejection.
  return company.pursuit ?? "Researching";
}

export function compareTargets(a: Company, b: Company) {
  const rank = (c: Company) => c.priority ? priorities.indexOf(c.priority) : priorities.length;
  return rank(a) - rank(b) || a.name.localeCompare(b.name);
}

export const initialFilters = {
  view: "active" as "active" | "archived",
  active: { search: "", status: "" },
  archived: { search: "", status: "" },
};
