import type { Draft } from "./store";

// The editor and contribution controls share one revision per browser tab.
export const sharedWrites: {
  pending?: { draft: Draft; expected: number; failed: boolean };
} = {};
