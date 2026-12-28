import { z } from "zod";
import { preferences } from "./watches";

export const zones = ["UTC", ...Intl.supportedValuesOf("timeZone")];
export const defaults = z.object({
  appearance: z.enum(["system", "light", "dark"]),
  timeZone: z.string().refine(value => !value || zones.includes(value)),
  cadence: preferences.shape.cadence,
});
export type Defaults = z.infer<typeof defaults>;

export function preferencesFrom(raw: string | null): Defaults {
  let value;
  try { value = JSON.parse(raw ?? "null"); } catch { value = null; }
  return {
    appearance: defaults.shape.appearance.catch("system").parse(value?.appearance),
    timeZone: defaults.shape.timeZone.catch("").parse(value?.timeZone),
    cadence: defaults.shape.cadence.catch("Daily").parse(value?.cadence),
  };
}
