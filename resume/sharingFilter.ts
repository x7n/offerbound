import type { Template } from "./template";
import { isPersonName, privateLabel } from "./chinese";
import { safeLine } from "./roles";
import { scanFieldLimit } from "./scan";

// Chinese has no word breaks, so a Han name can sit inside a sentence.
function hanName(value: string) {
  const characters = [...value.replace(/\s/g, "")].map(literal).join(String.raw`\s*`);
  return new RegExp(characters, "giu");
}
function literal(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function privatePatterns(
  t: Template,
  headlineNames: Iterable<string> = [],
) {
  const names = [t.name, ...headlineNames].filter(isPersonName);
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
            literal(value) +
            String.raw`(?![\p{L}\p{N}\p{M}])`,
          "giu",
        ),
    )
    .concat(names.map(hanName));
}

export function sharingFilter(t: Template, headlineNames: Iterable<string> = []) {
  const privateValues = privatePatterns(t, headlineNames);
  function safeValue(value: string, check = safeLine) {
    return (
      value.length <= scanFieldLimit &&
      value.split("\n").every(line => check(line)) && !privateLabel.test(value) &&
      !privateValues.some((pattern) => value.search(pattern) !== -1)
    );
  }
  return safeValue;
}

// A work predicate plus a specific product noun can disambiguate a label.
// Check the original against every Profile value, then run all the normal
// label, address, phone and URL checks on the rest of the sentence.
export function workLine(line: string, check = safeLine) {
  if (check(line)) return true;
  const prose = line.replace(
    /\b(owned|built|led|managed|developed|maintained|operated|shipped|designed|scaled|improved) ((?:the |our )?)(?:email (?:delivery|marketing|notification)|location (?:search|tracking|data)|address (?:validation|verification)|contact center|phone support) (platforms?|infrastructure|services?|systems?|workflows?|tools?|pipeline|software|operations|products?)\b(?= (?:for|serving|used by|across|that|to) [\p{L}\p{N}]|[.]?$)/giu,
    "$1 $2product $3",
  );
  return prose !== line && check(prose);
}
