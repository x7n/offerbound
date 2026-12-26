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

export const experienceHeading =
  /^(?:(?:work|professional|relevant) )?(?:experience|employment|work history)$/i;
export function heading(line: string) {
  const title = line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/:$/, "")
    .trim();
  if (experienceHeading.test(title)) return "experience";
  if (/^(?:personal |professional )?(?:references?|referees?)\b/i.test(title))
    return "References";
  if (/^(?:contact|personal|basic) (?:details|information|info)$/i.test(title))
    return "contact";
  if (
    /^(?:summary|professional summary|skills|technical skills|education|certifications|awards|projects|languages|community|references|referees|volunteering|interests|custom|contact|profile|additional information)$/i.test(
      title,
    ) ||
    /^#{1,6}\s/.test(line.trim())
  )
    return title;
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
  for (const [index, raw] of text.trim().split(/\r?\n/).entries()) {
    const line = raw.trim();
    const title = heading(line);
    if (
      index === 0 &&
      /^# (?:[\p{L}.'-]+ ){1,4}[\p{L}.'-]+$/u.test(line) &&
      !experienceHeading.test(title ?? "") &&
      !/^(professional summary|technical skills|additional information|references|contact)$/i.test(
        title ?? "",
      )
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
