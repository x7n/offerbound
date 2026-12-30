import { actionVerb, bullet, extractUrls, phoneText } from "./roles.ts";

// Every run between boundaries is a verbatim slice of the same source field.
// Keep boundaries in place through batching, retries and quote validation.
export const boundary = "█";

const contacts = [
  /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}.-]*[\p{L}\p{N}]/giu,
  /(?<![\p{L}\p{N}_])@[\w.-]+/gu,
  /(?:https?:\/\/|www\.)[^\s<>()]+|\b(?:linkedin|github)\.com\/[^\s<>()]+/gi,
  /\b\d{1,6}\s+(?:(?!to\s+drive\b)[\p{L}\p{N}.'-]+\s+){1,6}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|blvd)\b(?:,\s*[\p{L} .'-]+,?\s+[A-Z]{2}(?:\s+\d{5})?)?/giu,
  /\b(?:github|linkedin|social)[ _-]+(?:user[ _-]*name|handle|account|profile|id)\s+[\w.-]+/giu,
  /\b(?:US citizen|permanent resident|authori[sz]ed to work\b[^.;\n]*)/gi,
];
const marker = bullet.source.slice(1);
export const references = /\b_*(?:references?|referees?)(?=\b|_)/i;
const suffix = String.raw`[*_~\x60\]]*(?:[ _-]+(?:user[ _-]*name|handle|account|profile|id|url|address|status|number|details?|website)){0,2}(?:\s*[(\[{（][^\n)\]}）]{1,40}[)\]}）])?[*_~\x60\]]*`;
const separator = String.raw`(?:\s*[:：=＝|·•▪●◦]|\s*\p{Pd}\s|\t|\s{2,})`;
const heading = String.raw`(?<reference>${references.source}${suffix}(?:${separator}|\s*[,，;\p{Pd}]|(?=[ \t]*(?:[\r\n]|$))|(?=${marker})))`;
const contact = String.raw`(?:full[ _-]+name|name|location|address|phone|mobile|e-?mail|contact|linkedin|github|website|portfolio|social|link|(?:work[ _-]+)?authori[sz]ation|visa)${suffix}${separator}`;
const label = new RegExp(String.raw`(?:${heading}|\b${contact})\s*[*_~\x60]*`, "giu");
function referenceList(text: string) {
  const sentence = text.match(/(?<=[.!?])\s+([A-Za-z]+[ \t]+[\p{Ll} \t-]+[.!?])\s*$/u);
  return sentence && actionVerb.test(sentence[1]) ? text.slice(0, sentence.index) : text;
}
const referenceSeparator = new RegExp(String.raw`[,，;|\t\n]|${marker}`, "gu");
const labeledValue = /^[^\n;|•·▪●◦\t!?]*?(?=(?<!\b(?:dr|mrs?|ms|mx|prof|sr|jr|[a-z]))\.(?:\s|$)|[\n;|•·▪●◦\t!?]|$)/iu;

// Match concrete spans in work prose. The more conservative safeLine rules
// still govern scan, Profile and supporting sections.
export function maskContacts(text: string, profile: RegExp[] = [], hidden?: Set<string>) {
  const spans: [number, number][] = [];
  function add(start: number, value: string) {
    if (!value) return;
    spans.push([start, start + value.length]);
    hidden?.add(value.toLowerCase());
  }
  for (const pattern of [...contacts, ...profile])
    for (const match of text.matchAll(pattern)) add(match.index, match[0]);
  for (const match of text.matchAll(/\+?\(?\d(?:[ ().+-]*\d){9,}(?:\s*(?:ext\.?|x)\s*\d+)?/gi)) {
    const tail = text.slice(match.index + match[0].length);
    if (/^\d+$/.test(match[0]) && /^\s+(?:requests|transactions|events|records|users|messages|rows|bytes)\b/i.test(tail)) continue;
    if (!phoneText(match[0]).includes("|")) add(match.index, match[0]);
  }
  let next = 0;
  for (const {value} of extractUrls(text).urls) {
    const offset = text.indexOf(value, next);
    if (offset < 0) continue;
    next = offset + value.length;
    add(offset, value);
  }
  // Preserve prose immediately following a known address, handle or number.
  // For a labeled free-text value, stop at the next sentence or list boundary.
  const starts = new Set(spans.map(([start]) => start));
  const labels = [...text.matchAll(label)];
  for (const [index, match] of labels.entries()) {
    const start = match.index + match[0].length;
    spans.push([match.index, start]);
    if (match.groups?.reference) {
      const next = labels[index + 1];
      const list = referenceList(text.slice(start, next?.groups?.reference ? next.index : undefined));
      add(start, list);
      for (const entry of list.split(referenceSeparator)) {
        const name = entry.trim().replace(/\.$/, "");
        if (name) hidden?.add(name.toLowerCase());
      }
    } else if (!starts.has(start)) add(start, text.slice(start).match(labeledValue)?.[0].trimEnd() ?? "");
  }
  if (!spans.length) return text;
  let end = 0, result = "";
  for (const [start, stop] of spans.sort((a,b) => a[0] - b[0])) {
    if (start > end) result += text.slice(end, start);
    if (start > end || !result) result += boundary;
    end = Math.max(end, stop);
  }
  return result + text.slice(end);
}
