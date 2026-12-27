import { bullet, clean, describe, employerBeforeTitle, hasRole, isAction, metadataOnly, phoneText, safeLine, startsRole } from "./roles";
import { z } from "zod";

const pair = z.object({ label: z.string(), value: z.string() });
export const template = z.object({
  name: z.string(),
  email: z.string(),
  phone: z.string(),
  location: z.string(),
  authorization: z.string(),
  links: z.array(pair),
  custom: z.array(pair),
  summary: z.string(),
  skills: z.array(pair),
  education: z.string(),
  sections: z.array(pair),
});
export type Template = z.infer<typeof template>;

const experienceHeading =
  /^(?:(?:work|professional|relevant|career|employment|industry) )?(?:experience|employment|work history|history|work|career highlights)$/i;
function knownHeading(line: string) {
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

function markdownHeading(line: string) {
  if (/^#{1,6}\s/.test(line.trim())) return clean(line).replace(/:$/, "").trim();
}

export function heading(line: string) {
  return knownHeading(line) ?? markdownHeading(line);
}

function classify(line: string, next: string, section: string, first: boolean) {
  const title = knownHeading(line);
  if (title) return { title, job: false, employer: false };
  if (first && /^# .*@/.test(line)) return { job: false, employer: false };
  if (first && /^# (?:[\p{L}.'-]+ ){1,4}[\p{L}.'-]+$/u.test(line))
    return { name: line.slice(2), job: false, employer: false };
  const job = hasRole(line);
  const employer = employerBeforeTitle(line, next);
  const roleHeading =
    section === "experience" &&
    (job || (employer && line.startsWith("### ")));
  return { title: roleHeading ? undefined : markdownHeading(line), job, employer };
}

export function emptyTemplate(): Template {
  return {
    name: "",
    email: "",
    phone: "",
    location: "",
    authorization: "",
    links: [],
    custom: [],
    summary: "",
    skills: [],
    education: "",
    sections: [],
  };
}
const profileKeys = new Map<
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
]);

// Parse each header fragment independently. A URL scheme in one fragment
// must not turn the entire row into a custom "label: value" field.
function readContact(result: Template, line: string, first: boolean) {
  const label = clean(line).replace(/^[-*]\s+/, "").replace(/^\*\*([^*]+?)\*\*(:?)/, "$1$2")
    .match(/^([^:@[|·•▪●◦\t]{1,48}):\s*(?!\/\/)(.+)$/)?.[1];
  const preserve = label && !/^(?:full name|name|email|phone|location|linkedin|github|portfolio|website|social|link)$/i.test(label.trim());
  const bits = preserve ? [line] : clean(line).split(/\s*[|·•▪●◦]\s*|\t+|\s+[-–]\s+(?=\S+@|https?:|\[|\+\d)/i);
  for (const [index, raw] of bits.entries()) {
    const bit = clean(raw).replace(/^[-*]\s+/, "").replace(/^\*\*([^*]+?)\*\*(:?)/, "$1$2");
    const link = bit.match(/^\[([^\]]+)\]\((https?:\/\/\S+)\)$/i);
    if (link || /^(?:https?:\/\/|www\.|(?:linkedin|github)\.com\/)\S+$/i.test(bit)) {
      result.links.push({ label: link?.[1] ?? "Website", value: link?.[2] ?? bit });
      continue;
    }
    const match = bit.match(/^([^:]{1,48}):\s*(?!\/\/)(.+)$/);
    if (match && !match[1].includes("@") && !match[1].includes("[")) {
      const [, label, value] = match;
      const field = profileKeys.get(label.trim().toLowerCase());
      if (field && !result[field]) result[field] = value;
      else if (/^(linkedin|github|portfolio|website|social|link)$/i.test(label))
        result.links.push({ label, value });
      else result.custom.push({ label, value });
      continue;
    }
    const url = bit.match(/(?:^|\s)(https?:\/\/\S+)/i)?.[1];
    if (url) result.links.push({ label: "Website", value: url });
    const plain = url ? bit.replace(url, "") : bit;
    const email = plain.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)?.[0];
    const phone = phoneText(plain).match(/(?:\+|\()?\d[ ().-]{0,4}(?:\d[ ().-]{0,4}){8,14}\d/)?.[0];
    if (email) result.email ||= email;
    if (phone) result.phone ||= phone;
    if (!result.location && /^[\p{L} .'-]+,\s*[A-Z]{2}$/u.test(bit))
      result.location = bit;
    else if (first && !index && !hasRole(bit) && /^[\p{L}.'-]+(?: +[\p{L}.'-]+)+$/u.test(bit))
      result.name = bit;
  }
}

// Only copy explicit values. Unrecognized text stays in the immutable source.
export function readTemplate(text: string) {
  const result = emptyTemplate();
  const workStart = experienceRanges(text)[0]?.start;
  let section = "profile";
  let content: string[] = [];
  function flush() {
    const value = content.join("\n").trim();
    content = [];
    if (!value || section === "experience") return;
    if (/^(professional )?summary$/i.test(section) && !result.summary)
      result.summary = value;
    else if (/^education$/i.test(section) && !result.education)
      result.education = value;
    else if (/^(technical )?skills$/i.test(section)) {
      for (const row of value.split("\n").filter((s) => s.trim())) {
        const match = row.match(/^([^:]{1,60}):\s*(.+)$/);
        result.skills.push({
          label: match?.[1] ?? "",
          value: match?.[2] ?? row,
        });
      }
    } else result.sections.push({ label: section, value });
  }
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((line) => line.trim());
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (index === workStart) {
      section = "experience";
      continue;
    }
    const { title, name } = classify(line, lines[index + 1]?.trim() ?? "", section, index === first);
    if (name) {
      result.name = name;
      continue;
    }
    if (title) {
      flush();
      section = title;
      continue;
    }
    if (!/^(profile|contact)$/i.test(section)) {
      if (section !== "experience") content.push(raw);
      continue;
    }
    if (!line) continue;
    readContact(result, line, index === first);
  }
  flush();
  return result;
}

// Segment on explicit section boundaries and repeated role headings. Preserve
// the exact selected text for preview, validation and source inspection.
export function experienceBlocks(source: string) {
  return experienceRanges(source).map((block) => block.text);
}

export function experienceRanges(source: string) {
  const lines = source.split("\n");
  const first = lines.findIndex((line) => line.trim());
  let section = "";
  let start: number | undefined;
  const blocks: { text: string; start: number; end: number }[] = [];
  function flush(end: number) {
    if (start === undefined) return;
    const text = lines.slice(start, end).join("\n").trim();
    const rows = text.split("\n");
    const body = rows.slice(describe(rows).count);
    if (
      body.some((row) => !metadataOnly(row) && !hasRole(row)) &&
      rows.every(safeLine)
    )
      blocks.push({ text, start, end });
    start = undefined;
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(),
      next = lines[i + 1]?.trim() ?? "";
    const { title: h, job, employer } = classify(line, next, section, i === first);
    if (h) {
      flush(i);
      section = h;
      continue;
    }
    if (!line || !safeLine(line)) {
      flush(i);
      continue;
    }
    // An isolated title is often the candidate headline. Never reinterpret
    // an explicit profile, contact, summary or other named section as work.
    if (!section && (job || employer)) {
      const rows = lines.slice(i, i + 6);
      const { count, employer: company, dates } = describe(rows);
      const after = (rows[count] ?? "").trim().replace(bullet, "").trim();
      const corroborated =
        (company || dates) &&
        safeLine(after) &&
        !heading(after) &&
        !hasRole(after) &&
        !metadataOnly(after) &&
        isAction(clean(after));
      if (
        corroborated &&
        (job ||
          i > first ||
          /\b(?:Labs|Systems|Inc|LLC|Ltd|Corp|Company|Group|Technologies)\.?$/i.test(
            line,
          ))
      )
        section = "experience";
    }
    if (section !== "experience") continue;
    if (start !== undefined && startsRole(lines, start, i)) flush(i);
    start ??= i;
  }
  flush(lines.length);
  return blocks;
}
