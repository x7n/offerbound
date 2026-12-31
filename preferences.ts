import { z } from "zod";
import { preferences } from "./watches";

// Keep the legacy field readable for stored plans and version 2 backups.
export const zones = ["UTC", ...Intl.supportedValuesOf("timeZone")];
export const defaults = z.object({
  appearance: z.enum(["system", "light", "dark"]),
  timeZone: z.string().refine(value => !value || zones.includes(value)),
  cadence: preferences.shape.cadence,
});
export type Defaults = z.infer<typeof defaults>;

export function storedPreferences(raw: string | null): Record<string, unknown> {
  try {
    const value = JSON.parse(raw ?? "null");
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* A subsequent edit replaces unreadable legacy preferences. */ }
  return {};
}

export function preferencesFrom(raw: string | null): Defaults {
  const value = storedPreferences(raw);
  return {
    appearance: defaults.shape.appearance.catch("light").parse(value?.appearance),
    timeZone: defaults.shape.timeZone.catch("").parse(value?.timeZone),
    cadence: defaults.shape.cadence.catch("Daily").parse(value?.cadence),
  };
}
