import { channelLabel, privateLabel } from "./chinese.ts";
import { extractUrls, phoneText } from "./roles.ts";

export const boundary = "█";

const contacts = [
  /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}.-]*[\p{L}\p{N}]/giu,
  /(?<![\p{L}\p{N}_])@[\w.-]+/gu,
  /(?:https?:\/\/|www\.)[^\s<>()]+|\b(?:linkedin|github)\.com\/[^\s<>()]+/gi,
  /\b\d{1,6}\s+(?:(?!to\s+drive\b)[\p{L}\p{N}.'-]+\s+){1,6}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|blvd)\b(?:,\s*[\p{L} .'-]+,?\s+[A-Z]{2}(?:\s+\d{5})?)?/giu,
  /\b(?:github|linkedin|social)[ _-]+(?:user[ _-]*name|handle|account|profile|id)\s+[\w.-]+/giu,
  /\b(?:US citizen|permanent resident|authori[sz]ed to work\b[^.;\n]*)/gi,
];
const label = /\b(?:full[ _-]+name|name|location|address|phone|mobile|e-?mail|contact|linkedin|github|website|portfolio|social|link|(?:work[ _-]+)?authori[sz]ation|visa|references?|referees?)(?:[ _-]+(?:user[ _-]*name|handle|account|profile|id|url|address|status|number|details?|website)){0,2}(?:\s*[(\[{（][^\n)\]}）]{1,40}[)\]}）])?[*_~\x60\]]*\s*(?:[:：=＝|]|\p{Pd}\s)\s*[*_~\x60]*/giu;
const chineseLabel = new RegExp(privateLabel.source, "giu");
const labeledValue = /^[^\n;；|｜•·!?。！？]*?(?=[.!?](?:\s|$)|[\n;；|｜•·!?。！？]|$)/u;

export function maskContacts(text: string, profile: RegExp[] = []) {
  const spans: [number, number][] = [];
  function add(start: number, value: string) {
    if (!value) return;
    spans.push([start, start + value.length]);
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
  const starts = new Set(spans.map(([start]) => start));
  for (const match of [...text.matchAll(label), ...text.matchAll(chineseLabel)]) {
    const start = match.index + match[0].length;
    spans.push([match.index, start]);
    if (starts.has(start)) continue;
    // An address or name list can hold commas. A number or account cannot.
    const value = text.slice(start).match(labeledValue)?.[0] ?? "";
    add(start, (channelLabel.test(match[0]) ? value.replace(/^([!-~\s]+)，.*$/u, "$1") : value).trimEnd());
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
