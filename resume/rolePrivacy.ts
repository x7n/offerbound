import { actionVerb, bullet, contactObject, extractUrls, isAction, phoneText, privateToken } from "./roles.ts";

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
const label = new RegExp(String.raw`${privateToken.source}|\bmobiles?\b`, "iu");
const workProduct = /^(?:location (?:search|tracking|data|intelligence)|email (?:campaigns?|delivery|routing|marketing|notification)|address (?:verification|validation)|contact (?:cent(?:er|re)|management)|phone support|social media|mobile (?:apps?|calendar))\b/i;

export function hasPrivateLabel(value: string) {
  return label.test(value);
}

function privateList(text: string) {
  const sentence = text.match(/(?<=[.!?])\s+([A-Za-z]+[ \t]+[\p{Ll} \t-]+[.!?])\s*$/u);
  return sentence && actionVerb.test(sentence[1]) ? text.slice(0, sentence.index) : text;
}
const listSeparator = new RegExp(String.raw`[,，;|:：=＝\t\n]|${marker}`, "gu");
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
  const matches = new RegExp(label.source, "giu");
  for (const sentence of text.matchAll(/.+?(?:[.!?](?=\s)|$)/gs)) {
    for (const match of sentence[0].matchAll(matches)) {
      const index = sentence.index + match.index;
      const before = sentence[0].slice(0, match.index).split(/[\r\n\u2028\u2029]/).at(-1)!.trim();
      const rest = sentence[0].slice(match.index);
      if (contactObject(text.slice(0, index), text.slice(index))) continue;
      if (/^location team$/i.test(text.trim()) || /^(?:location-based|github checks?)\b/i.test(rest)) continue;
      if ((isAction(before) || /^our team\b/i.test(before)) &&
          (workProduct.test(rest) || /\bthe$/i.test(before) && /^website to\b/i.test(rest) ||
           /\bto$/i.test(before) && /^address \p{Ll}/u.test(rest))) continue;
      const end = index + match[0].length;
      const separator = text.slice(end).match(/^[*_~`\]]*\s*[:：=＝]?\s*/u)![0];
      labels.push({ index, start: end + separator.length, reference: /^refere/i.test(match[0]) });
    }
  }
  for (const [index, { index: from, start, reference }] of labels.entries()) {
    spans.push([from, start]);
    const value = text.slice(start, labels[index + 1]?.index);
    const end = known.get(start);
    if (!reference && end && /^[ \t]+(?:for|to|with)[ \t]+[\p{Ll} -]+[.!?]?\s*$/u.test(value.slice(end - start))) continue;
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
