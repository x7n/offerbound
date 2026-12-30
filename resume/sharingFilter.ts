import type { Template } from "./template";
import { safeLine } from "./roles";
import { scanFieldLimit } from "./scan";

// Keep the same private-value boundaries for scan and optional evaluation.
export function sharingFilter(
  t: Template,
  headlineNames: Iterable<string> = [],
) {
  const privateValues = [
    ...headlineNames,
    t.name,
    t.email,
    t.phone,
    t.location,
    t.authorization,
    ...t.links.map((r) => r.value),
    ...t.custom.map((r) => r.value),
  ]
    .filter((value) => value && value.length <= scanFieldLimit)
    .map(
      (value) =>
        new RegExp(
          String.raw`(?<![\p{L}\p{N}\p{M}])` +
            value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
            String.raw`(?![\p{L}\p{N}\p{M}])`,
          "iu",
        ),
    );
  function safeValue(value: string, check = safeLine) {
    return (
      value.length <= scanFieldLimit &&
      value.split("\n").every(check) &&
      !privateValues.some((pattern) => pattern.test(value))
    );
  }
  return safeValue;
}
