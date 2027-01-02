import { z } from "zod";
import { postingLink } from "../greenhouse";
import { usageLog } from "../usage";
import { preferences } from "../watches";

const posting = z.string().refine(value => postingLink(value)?.source === value && !!postingLink(value)?.endpoint);
const timestamp = z.int().min(0).max(8.64e15);
const historicalReport = z.strictObject({
  id: z.uuid(),
  board: preferences.shape.board,
  attempt: timestamp.optional(),
  success: timestamp.optional(),
  outcome: z.enum(["failed", "found", "empty"]).optional(),
  matches: z.array(z.strictObject({ source: posting, title: z.string().min(1), roles: z.array(z.uuid()).min(1) })),
}).refine(report => (report.attempt === undefined) === (report.outcome === undefined));

export const companionHistory = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("unavailable") }),
  z.strictObject({
    status: z.literal("available"),
    reports: z.array(historicalReport),
    usage: usageLog,
  }),
]);
export type CompanionHistory = z.infer<typeof companionHistory>;
