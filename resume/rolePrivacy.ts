import { actionVerb, bullet, extractUrls, formattedLabel, isAction, phoneText, privateLabel, privateToken, qualifiedLabel, referenceHeading } from "./roles.ts";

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
const references = /(?<![\p{L}\p{N}])(?:references?|referees?)(?![\p{L}\p{N}])/iu;
const continuation = new RegExp(String.raw`${references.source}|(?<![\p{L}\p{N}])contacts?(?![\p{L}\p{N}])`, "iu");
const suffix = String.raw`[*_~\x60\]]*(?:[ _-]+(?:user[ _-]*name|handle|account|profile|id|url|address|status|number|details?|website)){0,2}(?:\s*[(\[{（][^\n)\]}）]{1,40}[)\]}）])?[*_~\x60\]]*`;
const separator = String.raw`(?:\s*[:：=＝|·•▪●◦]|\s*\p{Pd}\s|\t|\s{2,})`;
const fieldPrefix = String.raw`(?:^|[,，;|·•▪●◦])[ \t]*(?:#{1,6}[ \t]+|${marker})?`;
const heading = String.raw`${fieldPrefix}[*_~\x60\[]*${referenceHeading.source.slice(1)}|${references.source}${suffix}(?:${separator}|\s*[,，;\p{Pd}]|(?=[ \t]*(?:[\r\n]|$))|(?=${marker}))`;
const contact = String.raw`(?:full[ _-]+name|name|location|address|phone|mobile|e-?mail|contact|linkedin|github|website|portfolio|social|link|(?:work[ _-]+)?authori[sz]ation|visa)${suffix}${separator}`;
const fieldStart = String.raw`${fieldPrefix}${privateToken.source}(?=[^\r\n.:：=＝|·•▪●◦]*?[,，;\p{Pd}\r\n])`;
const label = new RegExp(String.raw`(?:${heading}|\b${contact}|${qualifiedLabel.source}|${formattedLabel.source}|(?!location-based\b)(?:${privateLabel.source}|${fieldStart}))\s*[*_~\x60]*`, "imu");

export function hasPrivateLabel(value: string) {
  return continuation.test(value) || label.test(value + "\n");
}

function privateList(text: string) {
  const sentence = text.match(/(?<=[.!?])\s+([A-Za-z]+[ \t]+[\p{Ll} \t-]+[.!?])\s*$/u);
  return sentence && actionVerb.test(sentence[1]) ? text.slice(0, sentence.index) : text;
}
const listSeparator = new RegExp(String.raw`[,，;|\t\n]|${marker}`, "gu");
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
  const known = new Map(spans);
  const labels = [];
  const matches = new RegExp(`${label.source}|(?<continued>${continuation.source})`, label.flags + "g");
  for (const sentence of text.matchAll(/.+?(?:[.!?](?=\s)|$)/gs)) {
    for (const match of sentence[0].matchAll(matches)) {
      const index = sentence.index + match.index;
      const reference = references.test(match[0]);
      if (match.groups?.continued) {
        if (!/[\r\n\u2028\u2029]/.test(text.slice(index))) continue;
        const before = sentence[0].slice(0, match.index).split(/[\r\n\u2028\u2029]/).at(-1)!.trim();
        if (!reference && isAction(before)) continue;
      }
      labels.push({ index, start: index + match[0].length, reference });
    }
  }
  for (const [index, { index: from, start, reference }] of labels.entries()) {
    spans.push([from, start]);
    const value = text.slice(start, labels[index + 1]?.index);
    const end = known.get(start);
    if (!reference && end && /^[ \t]+\p{Ll}+[ \t]+[\p{Ll} -]+[.!?]?\s*$/u.test(value.slice(end - start))) continue;
    const list = privateList(value);
    add(start, list);
    for (const entry of list.split(listSeparator)) {
      const name = entry.trim().replace(/\.$/, "");
      if (/\p{L}/u.test(name)) hidden?.add(name.toLowerCase());
    }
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
