import { bullet, clean, describe, hasRole, isAction, metadata, metadataOnly, narrative, safeLine } from "./roles";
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

function classify(line: string, next: string, section: string) {
  const title = knownHeading(line);
  if (title) return { title, job: false, employer: false };
  const job = hasRole(line);
  const employer =
    !!line &&
    !/^# /.test(line) &&
    !/[:@]/.test(line) &&
    !/[|]|\sat\s/i.test(next) &&
    !job &&
    !metadata(line) &&
    !bullet.test(line) &&
    !narrative(line) &&
    safeLine(line) &&
    hasRole(next);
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

// Only copy explicit values. Unrecognized text stays in the immutable source.
export function readTemplate(text: string) {
  const result = emptyTemplate();
  const firstBlock = experienceBlocks(text)[0];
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
  const lines = text.trim().split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    const { title } = classify(line, lines[index + 1]?.trim() ?? "", section);
    if (index === 0 && firstBlock?.startsWith(line + "\n") && !title) {
      section = "experience";
      continue;
    }
    if (
      index === 0 &&
      /^# (?:[\p{L}.'-]+ ){1,4}[\p{L}.'-]+$/u.test(line) &&
      !knownHeading(line)
    ) {
      result.name = line.slice(2);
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
    if (/^(?:profile|contact)$/i.test(section) && !/^\w[^:]*:/.test(line)) {
      const email = line.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)?.[0];
      const phone = line.match(
        /\+?\d[ ().-]{0,4}(?:\d[ ().-]{0,4}){8,14}\d/,
      )?.[0];
      if (email && !result.email) result.email = email;
      if (phone && !result.phone) result.phone = phone;
      if (email || phone) {
        for (const bit of line.split(/\s*[|·•]\s*/)) {
          if (/^https?:\/\//i.test(bit))
            result.links.push({ label: "Website", value: bit });
          if (!result.location && /^[\p{L} .'-]+,\s*[A-Z]{2}$/u.test(bit))
            result.location = bit;
        }
        continue;
      }
    }
    const fieldLine = line.replace(/^[-*]\s+/, "");
    const link = fieldLine.match(/^\[([^\]]+)\]\((https?:\/\/.+)\)$/i);
    if (link || /^https?:\/\//i.test(fieldLine)) {
      result.links.push({
        label: link?.[1] ?? "Website",
        value: link?.[2] ?? fieldLine,
      });
      continue;
    }
    const match = fieldLine
      .replace(/^\*\*([^*]+?)\*\*(:?)/, "$1$2")
      .match(/^([^:]{1,48}):\s*(.+)$/);
    if (match) {
      const [, label, value] = match;
      const field = profileKeys.get(label.trim().toLowerCase());
      if (field && !result[field]) result[field] = value;
      else if (/^(linkedin|github|portfolio|website|social|link)$/i.test(label))
        result.links.push({ label, value });
      else result.custom.push({ label, value });
    } else if (!result.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(line))
      result.email = line;
    else if (
      index === 0 &&
      /^(?:# )?[\p{L}.'-]+(?: +[\p{L}.'-]+)+$/u.test(line)
    )
      result.name = line.replace(/^# /, "");
  }
  flush();
  return result;
}

// Segment on explicit section boundaries and repeated role headings. Preserve
// the exact selected text for preview, validation and source inspection.
export function experienceBlocks(source: string) {
  const lines = source.trimStart().split("\n");
  let section = "",
    current: string[] = [];
  const blocks: string[] = [];
  function flush() {
    const text = current.join("\n").trim();
    current = [];
    const rows = text.split("\n");
    const body = rows.slice(describe(rows).count);
    if (
      body.some((row) => !metadataOnly(row) && !hasRole(row)) &&
      rows.every(safeLine)
    )
      blocks.push(text);
  }
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i],
      line = raw.trim(),
      next = lines[i + 1]?.trim() ?? "";
    const { title: h, job, employer } = classify(line, next, section);
    if (h) {
      flush();
      section = h;
      continue;
    }
    if (!line || !safeLine(line)) {
      flush();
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
        (isAction(clean(after)) || /^[+−－-]?\p{Nd}+[％%]/u.test(after));
      if (
        corroborated &&
        (job ||
          i > 0 ||
          /\b(?:Labs|Systems|Inc|LLC|Ltd|Corp|Company|Group|Technologies)\.?$/i.test(
            line,
          ))
      )
        section = "experience";
    }
    if (section !== "experience") continue;
    if (
      current.length &&
      (employer ||
        (job &&
          (current.length > 1 || hasRole(current[0]) || line.includes("|"))))
    )
      flush();
    current.push(raw);
  }
  flush();
  return blocks;
}
