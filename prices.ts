import type { Provider, Receipt } from "./agents.ts";

type Rate = {
  version: string;
  provider: Provider;
  model: string;
  // Applies to requests from this UTC date until a later row for the same model.
  from: string;
  publisher: string;
  source: string;
  checked: string;
  // Larger requests use other published rates, so they stay unpriced.
  maxInput: number;
  // USD per one million tokens.
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
};

const openai = {
  version: "openai-2026-12-31",
  provider: "codex",
  from: "2026-12-31",
  publisher: "OpenAI",
  // Standard tier, short context. Cache writes use the 30 minute rate.
  source: "https://developers.openai.com/api/docs/pricing",
  checked: "2026-12-31",
  maxInput: 272000,
} as const;

// Append rows. Never edit a published one, because recorded requests name its
// version. See docs/agent-usage.md for the steps.
export const rates: Rate[] = [
  { ...openai, model: "gpt-6.2-sol", input: 2, cacheRead: 0.1, cacheWrite: 2.5, output: 10 },
  { ...openai, model: "gpt-6.2-astra", input: 8, cacheRead: 0.4, cacheWrite: 10, output: 40 },
];

// The agent's own estimate, as returned with the result.
export const reported = "reported";

type Counts = Receipt["usage"];

export function reportedInput(provider: string, { input, cacheRead, cacheWrite }: Counts) {
  if (input === undefined) return;
  // Codex counts cached input inside input. Claude Code reports it separately.
  if (provider === "codex") return input;
  if (provider !== "claude" || cacheRead === undefined || cacheWrite === undefined) return;
  return input + cacheRead + cacheWrite;
}

export function tokens(provider: string, usage: Counts) {
  const input = reportedInput(provider, usage);
  if (input !== undefined && usage.output !== undefined) return input + usage.output;
}

export function estimate(provider: string, model: string, usage: Counts, time: number) {
  if (usage.cost !== undefined) {
    // A CLI that cannot price a model may report zero for real work.
    if (!usage.cost && tokens(provider, usage) !== 0) return;
    return { cost: usage.cost, rate: reported };
  }
  const rate = rates.findLast(row => row.provider === provider && row.model === model &&
    Date.parse(row.from) <= time);
  const { input, output, cacheRead, cacheWrite } = usage;
  if (!rate || input === undefined || output === undefined ||
      cacheRead === undefined || cacheWrite === undefined || input > rate.maxInput) return;
  const uncached = input - cacheRead - cacheWrite;
  if (uncached < 0) return;
  return {
    cost: (uncached * rate.input + cacheRead * rate.cacheRead +
      cacheWrite * rate.cacheWrite + output * rate.output) / 1e6,
    rate: rate.version,
  };
}
