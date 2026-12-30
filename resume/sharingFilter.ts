import type { Template } from "./template";
import { safeLine, wrappedPrivateLabel } from "./roles";
import { scanFieldLimit } from "./scan";

// Keep the same private-value boundaries for scan and optional evaluation.
export function privatePatterns(
  t: Template,
  headlineNames: Iterable<string> = [],
) {
  return [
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
          "giu",
        ),
    );
}

export function sharingFilter(t: Template, headlineNames: Iterable<string> = []) {
  const privateValues = privatePatterns(t, headlineNames);
  function safeValue(value: string, check = safeLine) {
    return (
      value.length <= scanFieldLimit &&
      value.split("\n").every((line, i, lines) =>
        check(line) && (!i || !wrappedPrivateLabel(lines[i - 1], line))) &&
      !privateValues.some((pattern) => value.search(pattern) !== -1)
    );
  }
  return safeValue;
}

// A work predicate plus a specific product noun can disambiguate a label.
// Check the original against every Profile value, then run all the normal
// label, address, phone and URL checks on the rest of the sentence.
export function workLine(line: string) {
  if (safeLine(line)) return true;
  const prose = line.replace(
    /\b(owned|built|led|managed|developed|maintained|operated|shipped|designed|scaled|improved) ((?:the |our )?)(?:email (?:delivery|marketing|notification)|location (?:search|tracking|data)|address (?:validation|verification)|contact center|phone support) (platforms?|infrastructure|services?|systems?|workflows?|tools?|pipeline|software|operations|products?)\b(?= (?:for|serving|used by|across|that|to) [\p{L}\p{N}]|[.]?$)/giu,
    "$1 $2product $3",
  );
  return prose !== line && safeLine(prose);
}
