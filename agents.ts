import { z } from "zod";

export const providers = {
  codex: { name: "Codex", engines: ["gpt-6.2-sol", "gpt-6.2-astra"] },
  claude: {
    name: "Claude Code",
    engines: ["claude-sonnet-5-6", "claude-haiku-5-5"],
  },
};
export const provider = z.enum(["codex", "claude"]);
export type Provider = z.infer<typeof provider>;
export const ids = provider.options;

export const payload = z.strictObject({
  question: z.string().min(1).max(2000),
  answer: z
    .string()
    .max(8000)
    .refine((s) => !!s.trim()),
  rubric: z.string().min(1).max(1000),
});
export const request = z
  .strictObject({
    provider,
    engine: z.string(),
    evidence: payload.optional(),
  })
  .refine((r) => providers[r.provider].engines.includes(r.engine));
export type AgentRequest = z.infer<typeof request>;

const count = z.number().int().nonnegative().optional();
const storedUsage = z.object({
  input: count,
  output: count,
  cost: z.number().nonnegative().optional(),
  cacheRead: count,
  cacheWrite: count,
});
export const usage = storedUsage.strict().extend({
  cost: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
});
export const feedback = z.strictObject({
  finding: z.string().trim().min(1).max(3000),
  exercise: z.string().trim().min(1).max(1500),
});
export const result = z.strictObject({ feedback, usage });
export const failedResult = z.strictObject({ usage });
const profileId = z.union([provider, z.uuid()]);
const profileName = z.string().trim().min(1).max(48);
export const profile = z.object({
  id: profileId,
  name: profileName,
  provider,
  engine: z.string(),
});
export type Profile = z.infer<typeof profile>;

export const receipt = z.object({
  id: z.uuid(),
  date: z.iso.datetime(),
  provider,
  engine: z.string(),
  outcome: z.enum(["Completed", "Failed", "Canceled"]),
  usage: storedUsage,
  profileId: profileId.optional(),
  profileName: profileName.optional(),
});
export const assessment = receipt.extend({
  evidence: payload,
  feedback: feedback.optional(),
  assistance: z.string(),
  version: z.string(),
});
export type Receipt = z.infer<typeof receipt>;
export function profileLabel(provider: Provider, name?: string) {
  const label = providers[provider].name;
  return name && name !== label ? name + " · " + label : label;
}

export type Assessment = z.infer<typeof assessment>;
