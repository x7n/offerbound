import * as zh from "./chinese.ts";

// Keep offsets implicit by returning exact contiguous source blocks. Do not
// synthesize a heading for a promotion or borrow facts from another role.
const occupation =
  /\b(?:engineer|developer|manager|product owner|director|designer|analyst|scientist|researcher|architect|specialist|consultant|associate|coordinator|administrator|officer|intern|lead|founder|technician|teacher|nurse|writer|editor|executive|president|accountant|recruiter|counsel|vp|cto|ceo)\b/i;
const titleStem = occupation.source + String.raw`(?:\s+(?:i{1,3}|iv|[1-5]))?`;
const legacyTitle = new RegExp(titleStem + "$", "i");
const titlePattern = new RegExp(titleStem + String.raw`(?:\s*\([^()\n]{1,40}\))?$`, "i");
// A leader can be titled by what they lead: Director of Billing Engineering.
const ledArea = /^(?:\p{Lu}[\p{L}.-]*\s+){0,3}(?:Director|Head|Chief|VP|President|Manager)\s+of\s+\p{Lu}[\p{L}\p{N}&-]*(?:\s+(?:(?:and|of|for)\s+)?[\p{Lu}&][\p{L}\p{N}&-]*){0,5}$/u;
const title = {
  test(value: string) {
    if (zh.present.test(value)) return zh.isTitle(value);
    return titlePattern.test(value) || ledArea.test(value);
  },
};
const endpoint = String.raw`(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\.?\s+|\d{1,2}\/)?(?:19|20)\d\d(?:\s*年(?:\s*\d{1,2}\s*月)?|[-./]\d{1,2})?`;
const ongoing = ["present", "now", "current", ...zh.ongoing];
const period = new RegExp(
  String.raw`(?<![a-z0-9])(${endpoint})\s*(?:[-–\u2014~～]{1,2}|to|至|到)\s*(${ongoing.join("|")}|${endpoint})(?![a-z0-9])`,
  "i",
);
// Dates leave with their brackets. A place beside them becomes its own field,
// and any other text keeps the brackets.
const bracketedPeriod = new RegExp(
  String.raw`([（(【[])([^（()）【】[\]\n]*?)${period.source}([^（()）【】[\]\n]*)([)）】\]])`, "i");
const edgeSeparators = /^[\s,，、;；|｜·•/\p{Pd}]+|[\s,，、;；|｜·•/\p{Pd}]+$/gu;
function withoutPeriod(line: string): string {
  const match = line.match(bracketedPeriod);
  if (!match) return line.replace(period, "");
  const [whole, open, before, , , after, close] = match;
  const rest = [before, after].map(text => text.replace(edgeSeparators, "")).filter(Boolean).join(", ");
  return line.replace(whole, () => metadataOnly(rest) ? "\t" + rest + "\t" : open + rest + close);
}
const phoneCandidate = /\+?\d(?:[ ().+-]*\d){9,}/g;
export function phoneText(line: string) {
  return line.replace(phoneCandidate, (candidate) =>
    candidate.match(period)?.[0] === candidate ? "|" : candidate,
  );
}
export function readPeriod(dates: string) {
  const match = dates.match(period);
  const parts = match && match[0] === dates
    ? match.slice(1)
    : dates.split(/\s+(?:-|–|\u2014|to)\s+/i);
  const present = ongoing.includes(parts[1]?.toLowerCase());
  return {
    start: parts.length === 2 ? parts[0] : dates,
    end: present ? "" : (parts[1] ?? ""),
    present,
  };
}
export const cityState = /^([\p{L} .'-]+),\s*[A-Z]{2}$/u;
const place = /^(?:remote|hybrid|on.site|[\p{L} .'-]+,\s*[\p{L} .'-]+)$/iu;
export const bullet = /^\s*(?:[-+*–]\s+|[•▪◦●◆‣►▸·○■✓✔]\s*|\d+[.)]\s+|\d{1,2}(?:[、．]|[.)）](?=\p{Script=Han}))\s*|[（(]\d{1,2}[)）]\s*(?=\p{Script=Han}))/u;
export const profileKeys = new Map<
  string,
  "name" | "email" | "phone" | "location" | "authorization"
>([
  ["name", "name"],
  ["full name", "name"],
  ["email", "email"],
  ["phone", "phone"],
  ["location", "location"],
  ["work authorization", "authorization"],
  ["work authorisation", "authorization"],
  ...zh.profileKeys,
]);

export const linkLabels = new Set(["linkedin", "github", "portfolio", "website", "social", "link"]);

const privateLabels = [...profileKeys.keys()].filter(key => !zh.present.test(key)).concat([...linkLabels, "authori[sz]ation", "contact", "address", "visa", "references?", "referees?"]).join("|").replaceAll(" ", String.raw`[\s_\p{Pd}]+`);
const qualifier = String.raw`[\s_\p{Pd}]+(?:user[\s_\p{Pd}]*name|handle|profile|account|id|url|link|website|address|page)\b`;
const technology = String.raw`github\s+(?:actions|copilot|enterprise|pages)`;
const technologyReference = String.raw`${technology}(?:\s+workflows?)?(?=\s*(?:$|[^\p{L}\p{N}\s_-]|(?:and|or|for|to|with)\s+))`;
export const technologySkill = new RegExp(`^${technologyReference}`, "iu");
const privateToken = new RegExp(
  String.raw`\b(?!${technologyReference})(?:${privateLabels})\b`,
  "giu",
);
const qualifiedLabel = new RegExp(
  String.raw`\b(?:${privateLabels})\b(?:\s*[(\[{（]|${qualifier}|[^\n,，|·•▪●◦;:：]*?(?:[:：=＝|·•▪●◦\t]|\s\p{Pd}|\s{2,}))`,
  "iu",
);
const privateLabel = new RegExp(
  String.raw`\b(?:${privateLabels})(?:\s*[:：=＝|·•▪●◦\p{Pd}]|\t|\s{2,})|(?:^|[,，|·•▪●◦;:：>\[(])\s*(?:${privateLabels})\s*$`,
  "iu",
);
const formattedLabel = new RegExp(String.raw`[*_~\x60\[]\s*(?:${privateLabels}|(?!${technology}\s*[*_~\x60\]])(?:${privateLabels})\b[^*_~\x60\]\n]*)\s*[*_~\x60\]]`, "iu");
const privateLine =
  /@|https?:|!\[[^\]]*\]\(|\b\d+\s+.+\s+(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|blvd)\b/i;
export const markdownLink = /\[[^\]]*\]\((?:[^()\n]|\([^()\n]*\))*\)/g;
const markdownImage = new RegExp("!" + markdownLink.source, "g");
export function extractUrls(text: string) {
  const links = /<(https?:\/\/[^\s<>]+)>|\[([^\]]+)\]\(((?=https?:\/\/|www\.|(?:[\w-]+\.)+[a-z]{2,}\/)(?:[^\s<>()]|\([^\s<>()]*\))+)\)|(?<=^|[\s(|·•▪●◦<])\(?((?:https?:\/\/|www\.)[^\s<>]+|((?:[\w-]+\.)+[a-z]{2,})\/[^\s<>]*)/gi;
  const urls: { label: string; value: string }[] = [];
  const visible = text.replace(markdownImage, "\n");
  const plain = visible.replace(links, (raw, autolink, label, markdown, target, host) => {
    if (host && /(?:\.js|^asp\.net)$/i.test(host)) return raw;
    let value = autolink ?? markdown ?? target;
    let remainder = "";
    if (target) {
      let depth = 0;
      for (let i = 0; i < target.length; i++) {
        if (target[i] === "(") depth++;
        if (target[i] === ")" && --depth < 0) {
          value = target.slice(0, i);
          remainder = target.slice(i + 1);
          break;
        }
      }
      value = value.replace(/[.,;:!?]+$/, "");
    }
    urls.push({ label: label ?? "Website", value });
    return "\n" + remainder;
  });
  return { urls, plain, hasImage: visible !== text };
}
export function clean(line: string) {
  return line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^\*\*([^*]+)\*\*$/, "$1")
    .trim();
}
const experienceHeading =
  /^(?:(?:work|professional|relevant|career|employment|industry) )?(?:experience|employment|work history|history|work|career highlights)$/i;
export function knownHeading(line: string) {
  if (zh.present.test(line)) return zh.heading(clean(line));
  const title = clean(line.trim().replace(/:$/, ""))
    .replace(/^#{1,6}\s+/, "")
    .replace(/:$/, "")
    .trim();
  if (/^(?:about me|career summary|executive summary|overview)$/i.test(title))
    return "Summary";
  if (
    /^(?:competencies|core competencies|core skills|tools & technologies|technologies|skills & tools)$/i.test(
      title,
    )
  )
    return "Skills";
  if (
    /^(?:academic background|education & training|academic qualifications)$/i.test(
      title,
    )
  )
    return "Education";
  if (experienceHeading.test(title)) return "experience";
  if (/^(?:personal |professional )?(?:references?|referees?)\b/i.test(title))
    return "References";
  if (/^(?:contact|personal|basic) (?:details|information|info)$/i.test(title))
    return "contact";
  if (
    /^(?:summary|professional summary|skills|technical skills|education|certifications|awards|projects|languages|community|references|referees|volunteering|interests|custom|contact|profile|additional information)$/i.test(
      title,
    )
  )
    return title;
}

export function sectionBoundary(line: string) {
  return /^#{1,6}\s/.test(line.trim()) || !!knownHeading(line);
}

export function parts(line: string) {
  return clean(line)
    .split(/\s*(?:[|｜·•]|\t)\s*|\s+(?:[-–\u2014]|at)\s+|\s{2,}/i)
    .map(clean)
    .filter(Boolean)
    .flatMap(zh.spacedFields);
}
const corporateSuffix = /\b(?:Inc|Corp|Ltd)\.$/i;
const percentage = /^[+＋−－-]?\s*(?:\p{Nd}*[.,٫．，])?\p{Nd}+\s*[%％٪]/u;
export const actionVerb = /^(?:built|led|cut|taught|grew|ran|wrote|oversaw|managed|designed|developed|created|implemented|delivered|improved|worked|owned|reduced|increased|launched|migrated|shipped|maintained|supported|mentored|hired)\b/i;
export function isAction(text: string) {
  if (zh.present.test(text) && zh.isAction(text)) return true;
  return (
    percentage.test(text) ||
    actionVerb.test(text) || /^(?:responsible|i|we)\b/i.test(text) ||
    /^[a-zA-Z]+ed\s+[\p{Ll}\p{Nd}]/u.test(text)
  );
}
function isPlace(value: string) {
  if (zh.isPlace(value)) return true;
  return (
    place.test(value) &&
    !isAction(value) &&
    !corporateSuffix.test(value) &&
    (!value.endsWith(".") || /,\s*\p{Lu}[\p{L}. ]*\.$/u.test(value))
  );
}
function nameField(s: string, safe: (line: string) => boolean) {
  return (
    !!s &&
    s.length <= 90 &&
    !bullet.test(s) &&
    safe(s) &&
    !/[!?;:！？；：，。、]/.test(s) &&
    !narrative(s)
  );
}
const nameText = /[\p{L}\p{N}]/u;
function isName(s: string) {
  return nameText.test(s) && nameField(s, safeLine);
}
// In a dated "Title, Company | ..." entry only split the first comma.
function headingParts(line: string) {
  const fields = parts(line);
  const pair = fields[0]?.match(/^([^,]+),\s+(.+)$/);
  if (pair && line.includes("|") && title.test(pair[1]) && isName(pair[1]) &&
      employerCandidate(pair[2]) && !title.test(pair[2]) && !isPlace(pair[2]))
    fields.splice(0, 1, pair[1], pair[2]);
  return fields;
}

export function hasRole(s: string) {
  return (
    s.length < 240 &&
    !bullet.test(s) &&
    headingParts(withoutPeriod(s)).map(titleValue).some((v) => title.test(v) && isName(v))
  );
}
const singleDate = new RegExp(`^${endpoint}$`, "i");
const metadataLabel = new RegExp(String.raw`^(location|dates|team|${zh.metadataLabels.join("|")})\s*[:：]\s*`, "i");
function metadataKey(label: string) {
  return zh.metadataKeys.get(label) ?? label.toLowerCase();
}
function titleValue(part: string) {
  const label = part.match(metadataLabel);
  return label && metadataKey(label[1]) === "title" ? part.slice(label[0].length) : part;
}
export function hasInlineClaim(header: string) {
  const fields = header.split("\n").flatMap(parts);
  return /[:：]\s*\S/.test(fields.map((field) => field.replace(metadataLabel, "")).join("|"));
}
function metadata(s: string) {
  return !!s.trim() && (period.test(s) || metadataOnly(s));
}
export function metadataOnly(line: string) {
  const value = clean(line).replace(bullet, "").trim();
  return parts(withoutPeriod(value)).every(
    (part) =>
      singleDate.test(part) ||
      (metadataLabel.test(part) && titleValue(part) === part) ||
      isPlace(part),
  );
}
function employerCandidate(value: string) {
  return isName(value) && (value === "3M" || !standaloneNumber(value));
}

// An employer can share its line with the dates: Harbor Payments, 2019 - 2022.
// Dates that come first describe the row above instead.
function datedEmployer(line: string) {
  const value = clean(line);
  if (bullet.test(line) || knownHeading(line) || !period.test(value) ||
      /^(?:[（(【[][^）)】\]]*)?$/.test(value.slice(0, value.search(period)))) return;
  const names = parts(withoutPeriod(value)).map(part => part.replace(/[,，]$/, "").trim())
    .filter(part => part && !metadataOnly(part));
  if (names.length === 1 && employerCandidate(names[0]) && !hasRole(line)) return names[0];
}

// Only treat a trailing Team label as metadata alongside an explicit role.
function teamName(part: string) {
  return zh.isTeam(part) || (/^\p{Lu}[\p{L}0-9 &/-]{0,55} Team$/u.test(part) && !isAction(part));
}

function datesRow(line = "") {
  return period.test(line) && !bullet.test(line) && metadataOnly(line) && !hasRole(line);
}

function teamRow(line = "") {
  return !/^\s*#/.test(line) && teamName(clean(line)) && !hasRole(line);
}

function nameRow(line = "") {
  return employerCandidate(clean(line)) && !hasRole(line) && !metadata(line) && !knownHeading(line);
}

// The title row of a heading that opens with a company, or with dates above it.
export function titleIndex(lines: string[], start: number): number | undefined {
  const line = lines[start] ?? "";
  if (datesRow(line)) {
    const below = lines[start + 1] ?? "";
    const { dates, employer } = describe(lines, start + 1);
    if (/^\s*#/.test(below) || metadataRow(below) || dates ||
        (hasRole(below) && employer !== describe([below]).employer)) return;
    return titleIndex(lines, start + 1) ?? (hasRole(below) ? start + 1 : undefined);
  }
  const depth = line.trim().match(/^#{1,6}(?=\s)/)?.[0].length;
  let index = start + 1;
  if (depth) while (lines[index]?.trim() === "") index++;
  // A team below a name is never the employer.
  if (teamRow(line) && nameRow(lines[datesRow(lines[start - 1]) ? start - 2 : start - 1])) return;
  // One dates row and one team row can sit between the company and the title,
  // unless the title has its own dates.
  const top = index;
  let between = false, team = teamRow(line);
  for (;; index++) {
    if (!between && datesRow(lines[index])) between = true;
    else if (!team && teamRow(lines[index])) team = true;
    else break;
  }
  const next = lines[index] ?? "";
  const child = next.trim().match(/^#{1,6}(?=\s)/)?.[0].length;
  if (top > start + 1 && !child) return;
  // Only bridge a team heading inside a strictly nested company > team > title.
  if (depth && depth > 1 && child && child > depth && teamName(clean(next)) &&
      employerCandidate(clean(line)) && !hasRole(line) && !knownHeading(line) &&
      !metadata(line) && !teamName(clean(line))) return titleIndex(lines, index);
  if (
    depth !== 1 && !knownHeading(line) && !knownHeading(next) &&
    (!child || (depth !== undefined && child > depth)) &&
    (!between || !period.test(next) && !datesRow(lines[index + 1])) &&
    (datedEmployer(line) ? !between && !period.test(next) :
      nameRow(line)) &&
    hasRole(next) &&
    parts(withoutPeriod(next)).every(
      (part) => title.test(titleValue(part)) || metadataOnly(part) || teamName(part),
    )
  ) return index;
}

function startsNumber(value: string) {
  return /^(?:\p{Sc}\s*)?\p{Nd}/u.test(value) || percentage.test(value);
}

const compactAmount = /^\p{Nd}+\p{Lu}+[.,;!?]?$/u;

function standaloneNumber(value: string) {
  if (/^\p{Nd}+\p{L}+\s+\p{Ll}/u.test(value)) return true;
  if (/^\p{Nd}+\s+\p{Lu}\p{Ll}[\p{L}.-]*(?:\s+\p{Lu}[\p{L}.-]*)*$/u.test(value)) return false;
  return startsNumber(value) &&
    (!/^\p{Nd}+[-–]?\p{L}/u.test(value) ||
      /^\p{Nd}+[-–]\p{Ll}+\s+\p{L}/u.test(value) ||
      /^\p{Nd}+(?:[xX]|ns|[µμu]s|ms|s|secs?|mins?|hrs?|h)(?![\p{L}\p{Nd}])/u.test(value) ||
      /^\p{Nd}+[kKmMbBtT]\+?(?:[.,;!?]?$|\s+(?:\p{Ll}|\p{Lu}{2}))/u.test(value));
}

const connective = /and|or|from|to|for|with|using|by|across|through|throughout|within|in|into|on|at|over|between|among/;
const leadingConnective = new RegExp(String.raw`^\s*(?:${connective.source})\s+`);
const trailingConnective = new RegExp(String.raw`(?:,|\b(?:${connective.source}))\s*$`, "i");

function connects(previous: string, line: string, role = hasRole) {
  return leadingConnective.test(line) || trailingConnective.test(previous) ||
    /\b(?:that|which|who)\s*$/.test(previous) ||
    /^\s*\p{Ll}+ed\s+by\s+/u.test(line) ||
    (/\b(?:a|an|the)\s*$/i.test(previous) && role(line) && !period.test(line)) ||
    (compactAmount.test(line) && followsMeasurementVerb(previous, line));
}

function followsMeasurementVerb(previous: string, line: string) {
  if (/\b(?:processed|stored|transferred|saved|reduced|increased)\s*$/i.test(previous)) return true;
  if (!bullet.test(previous)) return false;
  const verb = previous.replace(bullet, "").trim();
  return /^\p{L}+$/u.test(verb) && isAction(verb + " " + line);
}

function continuationPhrase(value: string) {
  if (!/^\p{Lu}/u.test(value) || period.test(value) || parts(value).length !== 1) return false;
  if (/\s\p{Ll}[\p{Ll}'-]*[.,;!?]?$/u.test(value)) return true;
  const prefix = value.match(/^(.+\s\p{Ll}[\p{Ll}'-]*\s+\p{Ll}+)\s+\p{Lu}/u)?.[1];
  return !!prefix && trailingConnective.test(prefix);
}

// Short separate fields can be a heading without a full period.
const separateDate = new RegExp(String.raw`(?<![^\s·/(（-])${endpoint}起?(?![^\s·/)）-]|\s*年)`, "i");
function fieldHeading(value: string) {
  return !zh.prose(value) && !narrative(value) &&
    (zh.headingShape(value) || parts(value).length > 1 || separateDate.test(value) || legacyTitle.test(value));
}

// A Chinese passage runs on after an open phrase, into a hanging indent, or into
// plain text. A centered heading sits further in than a hanging indent.
function wraps(passage: string, line: string) {
  const alone = metadataOnly(line), dated = period.test(line);
  if (!line.trim() || bullet.test(line) || ((dated || /[|｜]/.test(line)) &&
      (alone ? passage.includes("\n") : !narrative(withoutPeriod(line))))) return false;
  if (sectionBoundary(line)) return zh.openPhrase(passage) && !/^\s*#/.test(line);
  if (zh.openPhrase(passage) || /[、，,]\s*$/.test(passage)) return true;
  const depth = line.search(/\S/) - passage.search(/\S/);
  const hanging = depth > 0 && depth <= 8;
  if (zh.finished.test(passage)) return hanging && !fieldHeading(clean(line));
  return hanging || !(alone || dated || fieldHeading(clean(line)));
}

export function continuesBullet(previous: string, line: string, legacy = false) {
  const role = legacy ? legacyRole : hasRole;
  if (!legacy && zh.present.test(previous + line)) return wraps(previous, line);
  if (!legacy && areaTail(previous, line)) return true;
  const value = clean(line);
  const connected = connects(clean(previous), value, role);
  const wrapped = connected || /^\s/.test(line);
  const afterAbbreviation =
    /\b(?:(?:[a-z]\.){2,}|(?:etc|vs|inc|corp|ltd)\.)\s*$/i.test(previous) &&
    /^\p{Ll}/u.test(value);
  const wrappedNumber = !period.test(value) &&
    (connected ? startsNumber(value) : standaloneNumber(value) || compactAmount.test(value));
  return (
    (!/[.!?]\s*$/.test(previous) || afterAbbreviation) &&
    (wrappedNumber || /^\p{Ll}/u.test(value) || (wrapped && /^\p{Lu}/u.test(value)) || continuationPhrase(value)) &&
    !bullet.test(line) && (legacy ? legacySafe(line) : !sectionBoundary(line)) &&
    (!metadataOnly(line) ||
      (connected && value.includes(",") && isPlace(value) && !cityState.test(value))) &&
    (!role(line) || (connected && !period.test(line) && parts(line).length === 1)) &&
    (connected || wrappedNumber || !isAction(value))
  );
}

function datedMetadata(line: string) {
  const [range, suffix, extra] = clean(line).split(/\s*\|\s*/);
  return extra === undefined && dateRange(range) &&
    !!suffix && /^[\p{Lu}][\p{L} .'’-]{0,60}$/u.test(suffix) &&
    safeLine(suffix) && !isAction(suffix) && !hasRole(suffix);
}

export function competingPeriods(header: string, first: string) {
  return period.test(withoutPeriod(header)) ||
    (period.test(header) && metadataRow(first) && period.test(first));
}

function metadataRow(line: string) {
  return !!line.trim() && !bullet.test(line) && (metadataOnly(line) || datedMetadata(line));
}

// A Chinese line directly below a bullet is the rest of it, the next job when it
// has its own dates or a company name, or in doubt.
export function belowBullet(lines: string[], start: number, index: number): "wrap" | "role" | "doubt" | undefined {
  const line = lines[index] ?? "";
  let from = index - 1;
  while (from > start && lines[from].trim() && !bullet.test(lines[from])) from--;
  const passage = lines.slice(from, index).join("\n");
  if (from < start || !line.trim() || bullet.test(line) || !bullet.test(passage) || !zh.present.test(passage + line)) return;
  const named = hasRole(line) || titleIndex(lines, index) !== undefined;
  const { dates, location, employer } = describe(lines, index);
  // A bare name can be the employer of the doubtful heading under it.
  if (wraps(passage, line) && !(named && (dates || location)))
    return !zh.openPhrase(passage) && isName(clean(line)) && clean(line).length <= 20 &&
      belowBullet(lines, start, index + 1) === "doubt" ? "doubt" : "wrap";
  return named && (zh.finished.test(passage) || dates || companySuffix.test(employer)) ? "role" : "doubt";
}

// Dates above a heading belong to the role above when it still has none.
export function strayDates(lines: string[], start: number, index: number) {
  const { count, dates } = describe(lines, start);
  return !dates && index >= start + count && leadingDates(lines, index);
}
export function leadingDates(lines: string[], index: number) {
  return datesRow(lines[index]) && titleIndex(lines, index) !== undefined;
}

// An undated title by area below an unfinished bullet is the rest of it.
function areaTail(previous: string, line: string) {
  return !zh.finished.test(previous) && ledArea.test(line.trim()) && !titlePattern.test(line.trim());
}
export function belowBulletArea(lines: string[], start: number, index: number) {
  let from = index - 1;
  while (from > start && lines[from].trim() && !bullet.test(lines[from])) from--;
  if (from < start || !bullet.test(lines[from]) || !areaTail(lines[index - 1], lines[index])) return false;
  const { dates, employer } = describe(lines, index);
  return !dates && !employer;
}

export function startsRole(lines: string[], start: number, index: number) {
  const line = lines[index].trim();
  if (bullet.test(line) || index <= (titleIndex(lines, start) ?? start)) return false;
  if (datesRow(line) || datesRow(lines[index + 1])) {
    const { count, dates } = describe(lines, start);
    const body = start + count;
    if (datesRow(line)) return index >= body && !!dates && (leadingDates(lines, index) || hasRole(lines[index + 1] ?? "")) &&
      !connects(clean(lines[index - 1]), clean(line));
    if (index + 1 < body) return false;
  }
  const below = belowBullet(lines, start, index);
  if (below) return below === "role";
  if (belowBulletArea(lines, start, index)) return false;
  const role = hasRole(line);
  const next = lines[index + 1] ?? "";
  if (role && (metadataRow(next) || (!period.test(line) && datedEmployer(next)))) return true;
  // A dated, separated heading is a boundary even if its title is unknown.
  if (/[|｜]/.test(line) && period.test(line) && !narrative(line) &&
      parts(withoutPeriod(line)).filter(part => !metadataOnly(part)).length > 1) return true;
  const employer = titleIndex(lines, index) !== undefined;
  const name = clean(line);
  const connected = connects(clean(lines[index - 1]), name);
  if (employer && !connected) {
    if ((startsNumber(name) && !standaloneNumber(name)) || corporateSuffix.test(name)) return true;
    const words = name.split(/\s+/);
    const last = words[words.length - 1];
    const properName = /^(?:AG|LLC|Inc|Corp|Ltd|Labs)$/.test(last) ||
      (/\p{Lu}/u.test(words[0]) && (/\p{Lu}/u.test(last) || !/\p{L}/u.test(last)));
    if ((zh.present.test(name) || properName && !continuationPhrase(name)) && describe(lines, index).dates) return true;
  }
  if (!role && !employer &&
      !(line.includes("|") && !metadata(line) && !narrative(line))) return false;
  for (let i = index; i > start && continuesBullet(lines[i - 1], lines[i]); i--)
    if (bullet.test(lines[i - 1]))
      return !connected &&
        !(employer && (/^\p{Ll}+\s/u.test(name) || continuationPhrase(name))) &&
        lines[index].search(/\S/) <= lines[i - 1].search(/\S/);
  return true;
}

// Only a plain list continues a tool list, and only an open phrase continues a
// role description. Work statements and other jobs stay apart.
export function continuesDetail(lines: string[], index: number, list: boolean) {
  const value = clean(lines[index]);
  const fields = value.split(/[、，,；;]/).map(field => field.trim()).filter(Boolean);
  if (period.test(value) || /[|｜]/.test(value) || titleIndex(lines, index) !== undefined || isAction(value) ||
      fields.some(field => hasRole(field) || (!/^\p{Ll}/u.test(field) && fieldHeading(field)) ||
        (!zh.present.test(field) && companySuffix.test(field)))) return false;
  if (list) return !narrative(value) && !/\p{Nd}\s*[%％]/u.test(value) && !fields.some(isAction) &&
    (fields.length > 1 || /[、，,]\s*$/.test(lines[index - 1]));
  if (/^\p{Ll}/u.test(value)) return true;
  const next = lines[index + 1] ?? "";
  const name = isName(value) && value.length <= 20 && !!next.trim() && !bullet.test(next) && !sectionBoundary(next);
  return !/\p{Nd}|^\p{Lu}/u.test(value) && !name;
}

export function legacySafe(line: string) {
  const text = clean(line).replace(bullet, "");
  return !/@|https?:|!\[[^\]]*\]\(|^\d+\s+.+\s+(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|blvd)\b|^(?:email|contact|phone|address|work authori[sz]ation|visa|references?|linkedin|github|portfolio)\b/i.test(text) &&
    !extractUrls(text).urls.length && phoneText(text).search(phoneCandidate) === -1;
}

export function legacyRole(line: string) {
  return line.length < 240 && !bullet.test(line) &&
    parts(line.replace(period, "")).some(part => legacyTitle.test(part) && nameField(part, legacySafe));
}

export function legacyHeader(lines: string[]) {
  const [first, second = ""] = lines;
  const company = (line: string) => nameField(clean(line), legacySafe) &&
    (clean(line) === "3M" || !standaloneNumber(clean(line))) && !legacyRole(line) && !metadata(line);
  const meta = (line: string) => !!line?.trim() && !bullet.test(line) && metadataOnly(line);
  let count = 1;
  if ((!/^#\s/.test(first.trim()) && company(first) && legacyRole(second) &&
      parts(second.replace(period, "")).every(part => legacyTitle.test(part) || metadataOnly(part))) ||
      (legacyRole(first) && parts(first).length === 1 && company(second) && meta(lines[2])))
    count++;
  while (count < 5 && meta(lines[count]) && !legacyRole(lines[count]) && legacySafe(lines[count])) count++;
  return count;
}

export function describe(source: string[], start = 0) {
  const child = titleIndex(source, start);
  const limit = 5 + (child === undefined ? 0 : child - start - 1);
  const lines = source.slice(start, start + limit);
  const head = lines[0] ?? "";
  const second = lines[1] ?? "";
  let count = 1;
  if (child !== undefined) count = child - start + 1;
  else if (
    hasRole(head) &&
    parts(head).length === 1 &&
    !sectionBoundary(second) && employerCandidate(clean(second)) &&
    !hasRole(second) &&
    !metadata(second) &&
    !sectionBoundary(lines[2] ?? "") && metadataRow(lines[2] ?? "")
  )
    count++;
  else if (hasRole(head) && !period.test(head) && parts(head).length === 1 && datedEmployer(second)) count++;
  let dates = lines.slice(0, count).map(row => row.match(period)?.[0]).find(Boolean) ?? "";
  while (count < lines.length) {
    let index = count;
    while (lines[index]?.trim() === "") index++;
    const row = lines[index];
    if (!row || sectionBoundary(row) || !metadataRow(row) || hasRole(row) || !safeRoleLine(row)) break;
    const range = row.match(period)?.[0];
    if (range && dates) break;
    dates ||= range ?? "";
    count = index + 1;
  }
  return describeHeading(lines.slice(0, count), dates, false);
}

export function describeHeading(lines: string[], dates: string, legacy: boolean) {
  const roleTitle = legacy ? legacyTitle : title;
  const safe = legacy ? legacySafe : safeLine;
  const role = legacy ? legacyRole : hasRole;
  let canInherit = true;
  let employer = "",
    job = "",
    location = "",
    team = "";
  for (const row of lines) {
    const date = row.match(period)?.[0];
    const split = legacy ? parts : headingParts;
    const dated = legacy ? undefined : datedEmployer(row);
    for (const field of split(!date ? row : legacy ? clean(row).replace(date, "") : withoutPeriod(clean(row)))) {
      const part = dated ? field.replace(/[,，]$/, "").trim() : field;
      const label = part.match(metadataLabel);
      const key = label && metadataKey(label[1]);
      const value = label ? part.slice(label[0].length) : part;
      if (!nameText.test(value)) continue;
      if (key === "team") team = value;
      else if (!legacy && teamName(part) && (job || employer || (/^#+\s/.test(row.trim()) && lines.some(hasRole)))) team = part;
      else if (key === "location") location = value;
      else if (key === "title") job = value;
      else if (singleDate.test(value)) dates ||= value;
      else if (isPlace(part)) location = part;
      else if (roleTitle.test(part) && nameField(part, safe)) job = part;
      else if (startsNumber(part) && part !== "3M") canInherit = false;
      else if (!employer && nameField(part, safe) && (!metadata(row) || role(row) || part === dated))
        employer = part;
    }
  }
  return { employer, canInherit, title: job, dates, location, team, count: lines.length };
}

function plainLabel(text: string) {
  return text.replace(/[*~`]/g, "").replace(/(?<=\p{L})_+(?=\p{L})/gu, " ").replace(/_/g, "").trim();
}

export function wrappedPrivateLabel(line: string, next: string) {
  const pair = plainLabel(clean(line)) + "\n" + plainLabel(clean(next));
  return [...pair.matchAll(privateToken)].some(match => match[0].includes("\n")) ||
    (!zh.privateLabel.test(line) && !!pair.match(zh.privateLabel)?.[0].includes("\n"));
}

export function emptyPrivateLabel(line: string) {
  const label = plainLabel(clean(line).replace(bullet, ""));
  if (/[:：=＝|·•▪●◦\p{Pd}]$/u.test(label)) return true;
  const chinese = label.match(zh.privateLabel);
  if (chinese && chinese.index! + chinese[0].length === label.length) return true;
  const start = label.search(privateToken);
  return start >= 0 && !/(?:[:：=＝|·•▪●◦]|\s\p{Pd}\s)\s*\S/u.test(label.slice(start));
}

const proseTail = /^(?: [\p{L}\p{N}]+)*(?:[.!?]?$|, \p{Ll}+ing\b| with [\w.+-]+@)/u;

export function safeLine(line: string) {
  return allowedLine(line, false);
}

export function historicalLine(line: string) {
  return allowedLine(line, true);
}

function allowedLine(line: string, historical: boolean) {
  if (zh.privateLabel.test(line)) return false;
  const text = clean(line).replace(bullet, "");
  const plain = plainLabel(text);
  const normalized = plain.replace(/\s+/g, " ");
  for (const match of plain.matchAll(privateToken)) {
    const before = plain.slice(0, match.index);
    const after = plain.slice(match.index + match[0].length);
    const predicate = before.replace(/^(?:i|we) /i, "");
    if (!/^(?:[\p{L}\p{N}]+ )+$/u.test(before)) return false;
    if (/^(?:github|linkedin)$/i.test(match[0]) && /^ (?:and|or|for|to|with) \p{L}/iu.test(after) &&
        (actionVerb.test(predicate) || /^used\b/i.test(predicate))) continue;
    if (!isAction(plain)) return false;
    if (!historical) {
      if (/^location-based\b/i.test(plain.slice(match.index)) && proseTail.test(after.slice("-based".length))) continue;
      if (!proseTail.test(after)) return false;
    }
    if (/^(?:email campaigns?|social media|phone support|contact cent(?:er|re))\b/.test(plain.slice(match.index))) continue;
    if (/\b(?:a|an|the|our|their) $/i.test(before) && /^(?:link|website|portfolio|name|location|address|phone|email)$/i.test(match[0])) continue;
    if (/\bto $/i.test(before) && match[0] === "address" && /^ \p{Ll}/u.test(after)) continue;
    return false;
  }
  return !privateLine.test(normalized) &&
    !privateLabel.test(historical ? plain : plain.replace(/\blocation-based\b/gi, "product")) && !qualifiedLabel.test(plain) &&
    !formattedLabel.test(text.replace(/\s+/g, " ")) &&
    !extractUrls(text).urls.length && phoneText(text).search(phoneCandidate) === -1;
}

export function safeRoleLine(line: string) {
  if (/location\s*:/i.test(line) && !bullet.test(line) && (metadataOnly(line) || hasRole(line)))
    return safeLine(line.replace(/(^|\|)\s*location\s*:/gi, "$1"));
  return safeLine(line);
}

// A named team in a structured position heading is not a contact label.
// Keep the stricter scan boundary for the entire original header.
export function localRoleHeading(line: string) {
  return safeRoleLine(line) ||
    (hasRole(line) && parts(line).every(part => teamName(part) || safeRoleLine(part)));
}

export function narrative(value: string) {
  const text = clean(value);
  return (
    isAction(text) ||
    (/[.!?。！？；]$/.test(text) && !corporateSuffix.test(text) && !isPlace(text))
  );
}

export function dateRange(line: string) {
  const value = clean(line);
  return value.match(period)?.[0] === value;
}

// Compare only explicitly supplied precision. A year-only endpoint spans
// its whole year. An open end is valid only inside another open stretch.
function monthIndex(value: string, end: boolean) {
  if (ongoing.includes(value.toLowerCase())) return Infinity;
  const year = value.match(/(?:19|20)\d{2}/)?.[0];
  if (!year) return NaN;
  const name = value.match(/^[a-z]{3}/i)?.[0].toLowerCase();
  const numeric = value.match(/^([0-9]{1,2})\//)?.[1] ?? value.match(/[-./]([0-9]{1,2})$/)?.[1];
  const chinese = value.match(/年\s*([0-9]{1,2})\s*月$/)?.[1];
  const month = chinese ? Number(chinese) : name ? "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(name) + 1
    : numeric ? Number(numeric) : end ? 12 : 1;
  return month >= 1 && month <= 12 ? Number(year) * 12 + month : NaN;
}

export function withinPeriod(parent: string, child: string) {
  const dates = clean(child);
  if (!dateRange(parent) || !dateRange(dates)) return false;
  const [, from, to] = parent.match(period)!;
  const [, began, ended] = dates.match(period)!;
  const start = monthIndex(began, false);
  const end = monthIndex(ended, true);
  return monthIndex(from, false) <= start && start <= end && end <= monthIndex(to, true);
}

export const companySuffix = new RegExp(
  String.raw`\b(?:Labs|Systems|Inc|LLC|Ltd|Corp|Company|Group|Technologies|GmbH|PLC|LLP|AG)\.?$|${zh.company.source}`, "iu");

const leadershipTitle = /\b(?:head|chief)\s+of\s+\p{L}/iu;

export function headingValue(label: string) {
  return clean(label).replace(/[:：]+$/, "").replace(/^([*_~`]{1,3})([^*_~`]+)\1$/, "$2").replace(/[:：]+$/, "").trim();
}

// A nested label can start a different job. Check each heading fragment
// without interpreting the title or company as a new structured field.
export function possibleJob(label: string, nested = false) {
  if (zh.present.test(label)) return zh.possibleJob(headingValue(label), parts);
  const value = headingValue(label);
  if (/^(?:distributed|embedded|operating) systems$/i.test(value)) return false;
  const heading = value !== label.trim();
  const action = isAction(value);
  const fields = parts(value).flatMap(field =>
    field.split(/[▪●◦◆‣►▸○■✓✔]|\s+\/|\/\s+/).map(clean).filter(Boolean));
  const fragments = fields.flatMap(field => field.split(/[,，()（）/:：]/).map(headingValue).filter(Boolean));
  const prose = /\b(?:with|for|from|by|a|an|the|our|their|your|my|using|not|never)\b/i;
  if (fragments.some((part, index) => {
    const subject = part.split(prose, 1)[0].trim();
    const role = subject.split(/\s+of\s+/i, 1)[0];
    if (!leadershipTitle.test(subject) && !title.test(role) && !title.test(subject)) return false;
    if (action && /^(?:mentored|hired)\s/i.test(part)) return false;
    if (fragments.length > 1) return fragments.some((other, i) => i !== index && isName(other));
    if (/[.!?]$/.test(part)) return false;
    if (!action || /^managed\s+services\s+/i.test(subject)) return true;
    return (heading || nested) && !/\b(?:as|to)\b/i.test(part);
  })) return true;
  if (action || (/^[a-z]+ed\s/i.test(value) && narrative(value))) return false;
  if (fields.length > 1 && fields.some(field => occupation.test(field))) return true;
  const projectPhase = fields.length === 1 && fragments.length === 2 &&
    /^project\s+.+[(（]\s*phase\s+[^()（）]+[)）]$/i.test(value);
  if (fragments.length > 1 && !projectPhase && !prose.test(value) &&
      (fields.length > 1 || /[,，()（）]/.test(value)) && fragments.every(isName)) return true;
  return fragments.some(fragment =>
    (occupation.test(fragment) && !prose.test(fragment) && isName(fragment)) ||
    (companySuffix.test(fragment) && /\p{Lu}\S*\s+\p{Lu}\S*$/u.test(fragment)));
}

export function contextJob(value: string) {
  return (occupation.test(value) || leadershipTitle.test(value)) && possibleJob(value);
}

export function nestedBullet(lines: string[], index: number) {
  let next = index + 1;
  while (lines[next]?.trim() === "") next++;
  const child = lines[next];
  if (child && bullet.test(child) && child.search(/\S/) > lines[index].search(/\S/)) return child;
}

export function roleInList(lines: string[], index: number) {
  const line = lines[index];
  return bullet.test(line) && possibleJob(line.split("\n")[0].replace(bullet, ""), !!nestedBullet(lines, index));
}
