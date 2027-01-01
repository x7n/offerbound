import type { Page } from "@playwright/test";

export const workspaceWriterLock = "offerbound-plan-writers";

// The browser may acknowledge a click before its Web Lock callback runs.
export function savedPlan<T = ReturnType<typeof JSON.parse>>(page: Page): Promise<T> {
  return page.evaluate(lock => navigator.locks.request(lock, { mode: "shared" }, () => {
    const key = "offerbound.plan.v2";
    const generation = localStorage.getItem(key + ".generation");
    return JSON.parse(localStorage.getItem(generation ? key + "." + generation : key)!);
  }), workspaceWriterLock);
}
