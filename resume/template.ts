import { narrative, dateRange, knownHeading, profileKeys, linkLabels, localRoleHeading, safeRoleLine, contextJob, possibleJob, roleInList, nestedBullet, headingValue, continuesBullet, companySuffix, withinPeriod, bullet, cityState, clean, describe, titleIndex, hasRole, actionVerb, isAction, metadataOnly, phoneText, extractUrls, markdownLink, safeLine, wrappedPrivateLabel, emptyPrivateLabel, technologySkill, startsRole, belowBullet, belowBulletArea, leadingDates, strayDates, startsJob } from "./roles.ts";
import { dutyLabel, isPersonName, heading as chineseHeading, finished, isPlace, labelKey, roleSummaryLabel, sectionKind, spacedProfile, toolLabel } from "./chinese.ts";
import { z } from "zod";

const pair = z.object({ label: z.string(), value: z.string() });
export const orderedParts = z.enum(["summary", "skills", "experience", "education", "sections"]);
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
  schools: z.array(z.object({
    school: z.string(), degree: z.string(), subject: z.string(),
    dates: z.string(), location: z.string(), details: z.string(),
  })).optional(),
  sections: z.array(pair),
  // Source order and headings. The nth "sections" entry places sections[n].
  // Resumes saved without it keep the standard order.
  layout: z.array(z.object({ part: orderedParts, title: z.string() })).optional(),
});
export type Template = z.infer<typeof template>;

const standardParts = ["summary", "skills", "experience", "education"] as const;
export type Placement = { part: z.infer<typeof orderedParts>; title: string; index: number };

// Resolve the saved order against current content. A part added later takes its
// standard place, and a new custom section goes last.
export function placements({ layout = [], sections }: Pick<Template, "layout" | "sections">): Placement[] {
  const rows: Placement[] = [];
  let index = 0;
  for (const { part, title } of layout) {
    if (part === "sections") {
      if (index < sections.length) rows.push({ part, title: "", index: index++ });
    } else if (!rows.some(row => row.part === part)) rows.push({ part, title, index: 0 });
  }
  standardParts.forEach((part, i) => {
    if (rows.some(row => row.part === part)) return;
    const before = rows.findLastIndex(row => (standardParts.slice(0, i) as string[]).includes(row.part));
    rows.splice(before + 1, 0, { part, title: "", index: 0 });
  });
  while (index < sections.length) rows.push({ part: "sections", title: "", index: index++ });
  return rows;
}

// Keep the remaining sections in place when one is removed.
export function removeSection(template: Template, index: number) {
  template.sections.splice(index, 1);
  let seen = 0;
  const at = template.layout?.findIndex(row => row.part === "sections" && seen++ === index) ?? -1;
  if (at >= 0) template.layout!.splice(at, 1);
}

function markdownHeading(line: string) {
  if (/^#{1,6}\s/.test(line.trim())) return clean(line).replace(/:$/, "").trim();
}

// The candidate name can follow a Chinese title such as 个人简历.
export function nameLine(lines: string[]) {
  return lines.findIndex((line) => line.trim() && chineseHeading(clean(line)) !== "contact");
}

export function heading(line: string, first = false) {
  return classify(line, false, "", first).title;
}

function classify(line: string, employer: boolean, section: string, first: boolean) {
  const title = knownHeading(line);
  if (title) return { title, job: false, employer: false };
  if (first && markdownHeading(line)) {
    const contact = emptyTemplate();
    readContact(contact, line, true);
    if (contact.email || contact.phone || contact.location || contact.links.length ||
        contact.authorization || cityState.test(clean(line)) || (contact.name && line.startsWith("# ")))
      return { job: false, employer: false };
  }
  const job = hasRole(line);
  const roleHeading =
    section === "experience" &&
    (job || (employer && /^#{2,6} /.test(line)));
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
function contactValues(bit: string) {
  const { urls, plain, hasImage } = extractUrls(bit);
  const emails = /(?<![a-z0-9._%+-])[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,63}(?![a-z0-9-])/gi;
  const email = plain.includes("@") ? plain.match(emails)?.[0] : undefined;
  const phone = phoneText(email ? plain.replace(emails, "|") : plain).match(/(?:\+|\()?\d[ ().-]{0,4}(?:\d[ ().-]{0,4}){8,14}\d/)?.[0];
  let rest = plain;
  if (email) rest = rest.replace(plain.includes("<" + email + ">") ? "<" + email + ">" : email, "\n");
  if (phone) rest = rest.replace(phone, "\n");
  const fragments = rest.split(/\n|[ \t]+[-–][ \t]+/)
    .map((part) => part.trim().replace(/^[,;]+|[,;]+$/g, "").trim())
    .filter((part) => part && !(urls.length && /^[\s,;.]*$/.test(part)));
  return { email, phone, urls, fragments, hasImage };
}

function contactPart(raw: string) {
  const bit = clean(raw).replace(/^[-*]\s+/, "").replace(/^\*\*([^*]+?)\*\*(:?)/, "$1$2");
  const match = bit.match(/^([^:：@[]{1,48})[:：]\s*(?!\/\/)(.+)$/) ?? bit.match(spacedProfile);
  const label = match?.[1].trim() ?? "";
  return {
    label, value: match?.[2] ?? bit, link: linkLabels.has(label.toLowerCase()),
    field: profileKeys.get(labelKey(label).toLowerCase()),
  };
}

function candidateName(value: string) {
  return isPersonName(value) || !hasRole(value) && /^[\p{L}.'-]+(?: +[\p{L}.'-]+)+$/u.test(value);
}

const separator = /\s*[|·•▪●◦]\s*|\t+|\s+[-–]\s+(?=\S+@|https?:|\[|\+\d)/i;
const tokens = new RegExp(markdownLink.source + "|" + separator.source, "gi");

function contactParts(line: string, first: boolean) {
  const text = clean(line);
  const bits: string[] = [];
  let start = 0;
  for (const token of text.matchAll(tokens)) {
    if (token[0].startsWith("[")) continue;
    bits.push(text.slice(start, token.index), token[0]);
    start = token.index + token[0].length;
  }
  bits.push(text.slice(start));
  const parts = [contactPart(bits[0])];
  for (let i = 2; i < bits.length; i += 2) {
    const part = contactPart(bits[i]);
    const previous = parts[parts.length - 1];
    if (previous.label && !previous.link && !part.label &&
        (!previous.field || previous.field === "authorization")) {
      const { email, phone, urls, hasImage } = contactValues(part.value);
      if (!hasImage && !email && !phone && !urls.length && !cityState.test(part.value)) {
        previous.value += bits[i - 1] + bits[i];
        continue;
      }
    }
    parts.push(part);
  }
  const fields = parts.filter((part) => part.value);
  const initial = fields[0];
  if (first && initial && !initial.label) {
    const gap = initial.value.match(/^(.+?)\s{2,}(.+)$/);
    if (gap && candidateName(gap[1]) && cityState.test(contactValues(gap[2]).fragments[0] ?? ""))
      fields.splice(0, 1, contactPart(gap[1]), contactPart(gap[2]));
  }
  return fields;
}

export function profileMatcher(line: string, first: boolean) {
  const parts = contactParts(line, first).map(({ label, value }) => ({
    value, contacts: label ? undefined : contactValues(value),
  }));
  return (profile: Set<string>) => parts.length > 0 && parts.every(({ value, contacts }) => {
    if (profile.has(value)) return true;
    if (!contacts || contacts.hasImage) return false;
    const { urls, email, phone, fragments } = contacts;
    return urls.every((url) => profile.has(url.value)) &&
      (!email || profile.has(email)) &&
      (!phone || profile.has(phone)) &&
      fragments.every((part) => profile.has(part));
  });
}

function readContact(result: Template, line: string, first: boolean) {
  for (const [index, { label, value: bit, field, link }] of contactParts(line, first).entries()) {
    if (label) {
      if (field && !result[field]) result[field] = bit;
      else if (link) result.links.push({ label, value: bit });
      else result.custom.push({ label, value: bit });
      continue;
    }
    const { email, phone, urls, fragments } = contactValues(bit);
    result.links.push(...urls);
    if (email) result.email ||= email;
    if (phone) result.phone ||= phone;
    for (const [position, part] of fragments.entries()) {
      const namePosition = first && !index && !position && bit.startsWith(part);
      const city = isPlace(part) ? part : part.match(cityState)?.[1];
      if (!result.location && city && (!namePosition || result.name || city.split(/\s+/).length <= 2))
        result.location = part;
      else if (namePosition && candidateName(part))
        result.name = part;
    }
  }
}

// Supporting sections that a scan or evaluation may include. Match on the
// kind so a section keeps the candidate's own label.
export function supportingKind(label: string) {
  return sectionKind(label) ?? (knownHeading(label) ?? label).toLowerCase();
}

const skillLabel = /\b(?:skills|technical|leadership|tools|technologies|languages|expertise|competencies|frameworks|stack)\b/i;

const formattedSkill = /^\*\*([^:*]+):\*\*\s+(.+)$/;

export function skillPair(row: string) {
  const value = row.replace(bullet, "").trim();
  const match = value.match(formattedSkill) ?? value.match(/^([^:：]{1,60})[:：]\s*(.+)$/);
  return { label: match?.[1] ?? "", value: match?.[2] ?? value };
}

// Only copy explicit values. Unrecognized text stays in the immutable source.
export function readTemplate(text: string, segment = segmentExperience(text, "", true)) {
  const result = emptyTemplate();
  const { blocks, assignments, tables } = segment;
  const ranges = [...blocks, ...assignments, ...tables];
  const work = new Map(ranges.map(({ start, end }) => [start, end]));
  let section = "profile";
  let sourceHeading = "";
  let content: string[] = [];
  const layout: NonNullable<Template["layout"]> = [];
  function place(part: z.infer<typeof orderedParts>, title = "") {
    if (part === "sections" || !layout.some(row => row.part === part)) layout.push({ part, title });
  }
  function flush() {
    const value = content.join("\n").trim();
    content = [];
    if (!value || section === "experience") return;
    if (/^(professional )?summary$/i.test(section) && !result.summary) {
      result.summary = value;
      place("summary", sourceHeading);
    } else if (/^education$/i.test(section) && !result.education) {
      result.education = value;
      place("education", sourceHeading);
    } else if (/^(technical )?skills$/i.test(section)) {
      for (const row of value.split("\n"))
        if (row.trim()) result.skills.push(skillPair(row));
      place("skills", sourceHeading);
    } else {
      result.sections.push({ label: sourceHeading, value });
      place("sections");
    }
  }
  const lines = text.split(/\r?\n/);
  const first = nameLine(lines);
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const line = raw.trim();
    const end = work.get(index);
    if (end !== undefined) {
      flush();
      place("experience", section === "experience" ? sourceHeading : "");
      index = end - 1;
      section = "experience";
      continue;
    }
    const { title } = classify(line, titleIndex(lines, index) !== undefined, section, index === first);
    const skills = /^(technical )?skills$/i.test(section);
    const summary = /^(professional )?summary$/i.test(section);
    const fieldRow = !title && (skills || summary) && !!line;
    const following = lines[index + 1];
    const wrapped = fieldRow && following && !markdownHeading(following) && wrappedPrivateLabel(line, following);
    if (fieldRow && (wrapped || !safeLine(line))) {
      const indent = raw.search(/\S/);
      const labelEnd = wrapped ? index + 1 : index;
      const empty = emptyPrivateLabel(wrapped ? line + " " + following.trim() : line);
      let end = labelEnd;
      for (let next = labelEnd + 1; next < lines.length; next++) {
        const child = lines[next];
        if (!child.trim()) continue;
        if (knownHeading(child) || markdownHeading(child) || work.has(next)) break;
        const depth = child.search(/\S/);
        if (depth <= indent) {
          if ((!empty && technologySkill.test(clean(child.replace(bullet, "")))) ||
              (end > labelEnd && depth < lines[end].search(/\S/)) ||
              (!safeLine(child) && emptyPrivateLabel(child))) break;
          const field = child.replace(bullet, "").match(/^([^:：=＝]+)[:：=＝]/);
          if (field && skillLabel.test(field[1])) break;
        }
        end = next;
      }
      if (end > index) {
        const group = lines.slice(index, end + 1).join("\n");
        if (skills) {
          flush();
          result.skills.push({ label: "", value: group.trim() });
          place("skills", sourceHeading);
        } else content.push(group);
        index = end;
        continue;
      }
    }
    const skill = summary && line.replace(bullet, "").match(formattedSkill);
    if (skill && skillLabel.test(skill[1])) {
      result.skills.push({ label: skill[1], value: skill[2] });
      place("summary", sourceHeading);
      place("skills");
      continue;
    }
    if (title) {
      flush();
      section = title;
      sourceHeading = clean(line).replace(/[:：]$/, "").trim();
      continue;
    }
    if (!/^(profile|contact)$/i.test(section)) {
      if (section !== "experience") content.push(raw);
      continue;
    }
    if (!line) continue;
    const emphasis = line.match(/^\*\*([^*]+)\*\*$/)?.[1];
    if (emphasis && !result.authorization &&
        /\b(permanent resident|citizen|authorized to work|work authorization)\b/i.test(emphasis) &&
        !/[|@]/.test(emphasis)) result.authorization = emphasis;
    else if (emphasis && result.name && emphasis.includes("|") && hasRole(emphasis) && safeLine(emphasis))
      result.custom.push({ label: "Headline", value: emphasis });
    else readContact(result, line, index === first);
  }
  flush();
  if (layout.length) result.layout = layout;
  return result;
}

// Recognize a list only under an explicit role. Keep the surrounding source
// intact, but never turn a project heading, date or tool list into a claim.
const contextLabel = /^(?:products?|domains?|projects?|tools|technologies|tech(?:nology)? stack)(?:\s*\/\s*(?:products?|domains?|projects?|tools|technologies))*$/i;

const dutyHeading = /^(?:(?:key|main|selected|core) )?(?:responsibilities|achievements|accomplishments|contributions|highlights)$/i;

function listContext(row: string) {
  const value = row.replace(bullet, "").trim();
  const prefix = value.match(/^[*_~`]{0,3}([^:：*_~`]+)[*_~`]{0,3}[:：][*_~`]{0,3}/);
  const label = prefix?.[1].trim() ?? headingValue(value);
  if (toolLabel.test(label)) return "tools";
  // Text after a duty label is a claim. Only a bare label is context.
  const bare = headingValue(value);
  if (dutyLabel.test(bare) || dutyHeading.test(bare)) return "context";
  if (!contextLabel.test(label)) return;
  if (prefix && contextJob(value.slice(prefix[0].length).trim())) return "job";
  return /\b(?:tools|technologies|tech(?:nology)? stack)\b/i.test(label) ? "tools" : "context";
}

function listLabel(row: string, tools: boolean, supportingAction = false) {
  const raw = row.replace(bullet, "").trim();
  const value = headingValue(raw);
  if (/\p{Sc}\s*\p{Nd}|\p{Nd}\s*[%％٪]/u.test(value)) return false;
  if (/\bfrom\s+\p{Nd}.*\bto\s+\p{Nd}|\bby\s+\p{Nd}/iu.test(value)) return false;
  if (tools && !supportingAction && /^(?:managed|automated)\s/i.test(value) &&
      /^\S+(?:\s+\p{Lu}[\p{L}\p{N}/+#-]*){1,2}$/u.test(value)) return true;
  if (/^(?:managed|automated)\s+(?:services|[\p{L}-]+ing)$/iu.test(value)) return true;
  if (actionVerb.test(value) || /^(?:automated|configured|consolidated|deployed|optimi[sz]ed|won|drove|sold|brought)\s+\S/i.test(value)) return false;
  if (/^integrated\s+.+\s+(?:with|into)\s+\S/i.test(value)) return false;
  if (/^(?:embedded|encrypted|distributed|integrated|unified|advanced|shared)\s+[\p{L}/-]+(?:\s+[\p{L}/-]+)?(?:\s+(?:for|with|on|in|of)\s+.+)?\.?$/iu.test(value)) return true;
  if (/^[a-z]{2,}ed\s+\S+\s+/i.test(value) &&
      (/\s\p{Ll}\S*[.!?]$/u.test(value) || /\s(?:across|using|from|into|by)\s+\S/i.test(value))) return false;
  return tools || !/[.!?]$/.test(value) && (/^project\s+/i.test(value) ||
    (raw !== value && /^\p{L}[\p{L}/-]*$/u.test(value)) ||
    /^\p{L}[\p{L}/-]*\s+\p{L}[\p{L}/-]*$/u.test(value) ||
    /^\p{Lu}[\p{L}/-]*(?:\s+(?:(?:for|with|on|in|of)\s+)?\p{Lu}[\p{L}/-]*)+$/u.test(value));
}

// Explicit role context is neither a contribution nor a resume-level section.
export function roleDetail(row: string) {
  const chinese = row.replace(bullet, "").trim().match(/^(?:\*\*)?([^:：*]{2,8})(?:\*\*)?[:：](?:\*\*)?\s*(\S.*)$/);
  if (chinese && safeLine(row)) {
    if (toolLabel.test(chinese[1])) return { field: "skills", value: chinese[2].trim() };
    if (roleSummaryLabel.test(chinese[1])) return { field: "summary", value: chinese[2].trim() };
  }
  const match = row.trim().match(/^(?:\*\*)?(role summary|skills used|role skills|tools|technologies|tech stack)(?:\*\*)?:(?:\*\*)?\s*(.+)$/i);
  if (!match || !match[2].replace(/\*/g, "").trim() || (!safeLine(row) && !/^role summary$/i.test(match[1])) || contextJob(match[2])) return;
  return { field: /^role summary$/i.test(match[1]) ? "summary" : "skills", value: match[2].trim() };
}

// A detail without final punctuation runs on to the next unmarked line.
function detailEnd(lines: string[], start: number, eligible?: (row: string) => boolean) {
  let end = start + 1;
  if (!roleDetail(lines[start])) return end;
  const indent = lines[start].search(/\S/);
  while (lines[end]?.trim() && !finished.test(lines[end - 1]) && !bullet.test(lines[end]) &&
      !knownHeading(lines[end]) && !markdownHeading(lines[end]) && !listContext(lines[end]) && !roleDetail(lines[end]) &&
      (lines[end].search(/\S/) <= indent || /[、，,]\s*$/.test(lines[end - 1])) && !startsJob(lines, end) && (!eligible || eligible(lines[end]))) end++;
  return end;
}

export function roleDetails(lines: string[]) {
  return lines.flatMap((line, i) => {
    const detail = roleDetail(line);
    if (!detail) return [];
    const rest = lines.slice(i + 1, detailEnd(lines, i)).map(row => row.trim());
    return { ...detail, value: [detail.value, ...rest].join("\n") };
  });
}

export function listedRole(lines: string[], start = 0, eligible?: (row: string) => boolean) {
  const { title, dates, count } = describe(lines, start);
  if (!title) return;
  const level = lines[start].trim().match(/^#+(?=\s)/)?.[0].length;
  const body: string[] = [];
  let end = start + count;
  let tools: { labelIndent: number; childIndent: number } | undefined;
  let structured = lines.slice(start, end).some(line => !line.trim());
  for (let i = end; i < lines.length; i++) {
    const row = lines[i];
    if (!row.trim()) continue;
    if (eligible && !eligible(row)) break;
    const depth = row.trim().match(/^#+(?=\s)/)?.[0].length;
    const context = listContext(row);
    const last = detailEnd(lines, i, eligible);
    if (!context && roleDetail(row)) {
      structured = true;
      end = last;
      i = last - 1;
      continue;
    }
    if (context === "job") break;
    if (!context && i === end && belowBullet(lines, start, i) === "wrap") {
      if (!tools) body.push(row);
      end = i + 1;
      continue;
    }
    const section = knownHeading(row);
    if (section && (depth || context !== "tools" || !/[:：]/.test(row))) break;
    if (depth) {
      if (!level || depth <= level || row.includes("|") || possibleJob(row)) break;
      tools = undefined;
      let date = i + 1;
      while (lines[date]?.trim() === "") date++;
      if (markdownHeading(lines[date] ?? "") || !withinPeriod(dates, lines[date] ?? "")) break;
      structured = true;
      i = date;
      continue;
    }
    const indent = row.search(/\S/);
    if (tools && indent < tools.childIndent) tools = undefined;
    if (context && (!tools || indent === tools.labelIndent)) {
      if (context === "tools") {
        const standalone = contextLabel.test(headingValue(row.replace(bullet, "")));
        let next = last;
        while (lines[next]?.trim() === "") next++;
        const child = lines[next];
        if (child && bullet.test(child)) {
          const childIndent = child.search(/\S/);
          if (childIndent > indent || (standalone && childIndent === indent)) {
            tools = { labelIndent: indent, childIndent };
          }
        } else if (section) break;
      } else tools = undefined;
      structured = true;
      end = last;
      i = last - 1;
      continue;
    }
    if (tools) {
      if (!bullet.test(row) && (i !== end || listContext(lines[i - 1]) ||
          !continuesBullet(lines[i - 1], row) || startsRole(lines, start, i))) break;
      const child = nestedBullet(lines, i);
      if (indent > tools.labelIndent || listLabel(row, true, !!child && !listLabel(child, true))) {
        const value = headingValue(row.replace(bullet, ""));
        if (value.split(/[,，]/).some(part => possibleJob(part, !!child))) break;
        end = i + 1;
        continue;
      }
      tools = undefined;
    }
    if (bullet.test(row)) {
      if (roleInList(lines, i)) break;
      if (nestedBullet(lines, i) && listLabel(row, false)) {
        structured = true;
        continue;
      }
      if (i > end) structured = true;
      body.push(row);
    } else if (i === end && body.at(-1) === lines[i - 1] && !belowBullet(lines, start, i) && continuesBullet(lines[i - 1], row) &&
        !startsRole(lines, start, i)) {
      body.push(row);
    } else break;
    end = i + 1;
  }
  if (structured && end > start + count) return { end, body };
}

// Segment on explicit section boundaries and repeated role headings. Preserve
// the exact selected text for preview, validation and source inspection.
export function experienceBlocks(source: string) {
  return experienceRanges(source).map((block) => block.text);
}

export function experienceRanges(source: string) {
  return segmentExperience(source).blocks;
}

// A dated Markdown assignment can carry its own domain, stack and bullets.
// Keep this local: the parent heading and a later assignment are not one
// contiguous provider block. Record physical lines instead of rebuilding prose.
function datedAssignments(lines: string[], start: number) {
  const heading = lines[start].trim().match(/^(#{2,4})\s+([^|]+)\|([^|]+)$/);
  if (!heading || !safeRoleLine(lines[start])) return;
  const { employer, title } = describe(lines, start);
  if (!employer || !title || clean(heading[2]) !== employer || clean(heading[3]) !== title) return;
  const next = (i: number) => {
    while (lines[i]?.trim() === "") i++;
    return i;
  };
  const period = next(start + 1);
  const [tenure, place = "", extra] = clean(lines[period] ?? "").split("|").map(v => v.trim());
  if (!dateRange(tenure) || extra !== undefined || !safeRoleLine(lines[period]) ||
      (place && (hasRole(place) || dateRange(place) || isAction(place)))) return;
  const first = next(period + 1);
  const child = heading[1] + "# ";
  const nested = !!lines[first]?.trim().startsWith(child);
  const roles = [];
  let localContext = false;
  let i = first;
  do {
    const metadata = [start, period];
    let team = "", dates = tenure;
    if (nested) {
      team = clean(lines[i]);
      const subperiod = next(i + 1);
      dates = clean(lines[subperiod] ?? "");
      if (!team || knownHeading(lines[i]) || contextJob(team) || companySuffix.test(team) || team.includes("|") || !safeLine(team) ||
          !withinPeriod(tenure, dates)) return;
      metadata.push(i, subperiod);
      i = next(subperiod + 1);
    }
    // Compact exports can omit either context row. Never consume the first
    // bullet or the next heading in place of an absent field.
    const summary = lines[i]?.trim().match(/^\*\*Product(?:\s*\/\s*Domain)?:\*\*\s+(.+)$/i)?.[1];
    if (summary) {
      if (contextJob(summary) && !narrative(summary)) return;
      metadata.push(i);
      i = next(i + 1);
    }
    const tools = lines[i]?.trim().match(/^\*\*Tech Stack:\*\*\s+(.+)$/i)?.[1];
    if (tools) {
      if (contextJob(tools)) return;
      metadata.push(i);
      i = next(i + 1);
    }
    localContext ||= !!summary || !!tools;
    const stories = [];
    while (i < lines.length && !/^#+\s/.test(lines[i].trim())) {
      const row = lines[i];
      if (!bullet.test(row)) break;
      const body = row.replace(bullet, "").trim();
      if (!body || listContext(row) || (roleInList(lines, i) && !narrative(body)) ||
          /^(?:email|phone|references?|address|contact|location|authorization)\s*:/i.test(body)) break;
      // A nested list heading can be a project or tool label. Only keep
      // complete sentences as parent stories, with each child cited separately.
      if (nestedBullet(lines, i) && (!narrative(body) || /[:：]$/.test(body))) return;
      if (!safeLine(row)) {
        if (!narrative(body) || /@|https?:/i.test(body)) break;
        localContext = true;
      }
      const from = i++;
      while (lines[i]?.trim() && !bullet.test(lines[i]) && !/^#+\s/.test(lines[i].trim()) &&
             (belowBullet(lines, from, i) === "wrap" || continuesBullet(lines[i - 1], lines[i]) && !startsRole(lines, from, i))) i++;
      const excerpt = lines.slice(from, i).join("\n");
      stories.push({ excerpt, sourceLine: from + 1, contribution: excerpt.replace(bullet, "").trim() });
      i = next(i);
    }
    if (!stories.length || stories.length > 80) return;
    roles.push({
      title, team, dates, location: place, stories,
      ...(summary && { summary }),
      ...(tools && { skills: tools.split(/[,;，•]/).map(value => value.trim()).filter(Boolean) }),
      assignment: { lines: metadata.map(index => index + 1), ...(nested && { tenure }) },
    });
  } while (nested && lines[i]?.trim().startsWith(child));
  // Bare dated project lists retain their existing single-role scope.
  if (!localContext && (roles.length < 2 || !lines[period].trim().startsWith("**"))) return;
  return { start, end: i, employer, roles };
}

// Keep physical rows intact. A missing cell must never shift ownership or
// inherit a value from the row above. Only explicit column names opt in.
function workTable(lines: string[], start: number) {
  const separator = lines[start].includes("|") ? "|" : "\t";
  if (!lines[start].includes(separator)) return;
  const cells = (line: string) => (separator === "|" ? line.trim().replace(/^\||\|$/g, "") : line)
    .split(separator).map(cell => cell.trim());
  const labels = cells(lines[start]).map(cell => clean(cell).toLowerCase());
  const aliases = [
    /^(company|employer)$/, /^(title|role|job title)$/, /^team$/, /^(period|dates)$/,
    /^((contribution|achievement|bullet|accomplishment)s?|stor(y|ies)|responsibilit(y|ies))$/,
  ];
  const columns = labels.map(label => aliases.findIndex(pattern => pattern.test(label)));
  if (columns.includes(-1) || new Set(columns).size !== columns.length ||
      ![0, 1, 4].every(index => columns.includes(index))) return;
  const rule = cells(lines[start + 1] ?? "");
  const divider = rule.length === labels.length && rule.every(cell => /^:?-{3,}:?$/.test(cell));
  const first = start + (divider ? 2 : 1);
  const rows = [];
  let end = first;
  while (end < lines.length && lines[end].includes(separator) && !/^#/.test(lines[end].trim())) {
    const row = lines[end];
    const values = cells(row);
    if (values.every((value, i) => clean(value).toLowerCase() === labels[i]) &&
        values.length === labels.length) break;
    if (!row.trim().startsWith("|") && hasRole(row) && (values.length !== labels.length || /\bTeam:/i.test(row))) break;
    end++;
    if (values.length !== labels.length || !safeLine(row) || row.includes("\\|")) continue;
    const [employer, title, team, dates, contribution] = aliases.map((_, i) => values[columns.indexOf(i)] ?? "");
    if (!employer || !title || !contribution || (dates && !dateRange(dates)) ||
        isAction(employer) || isAction(title) || hasRole(contribution)) continue;
    rows.push({ employer, title, team, dates, contribution, line: end, row });
  }
  if (end > first) return { start, first, end, rows };
}

// Local intake may recognize explicit work prose even when the scan adapter
// cannot share it. Header, section and competing role checks still apply.
export function localWorkLine(line: string) {
  if (localRoleHeading(line)) return true;
  if (roleDetail(line)?.field === "summary") return true;
  const body = line.replace(bullet, "").trim();
  return bullet.test(line) && narrative(body) &&
    !/^(?:contact|e-?mail|phone|address|location|authorization|references?|github|linkedin)\s*[:：=]/i.test(body);
}

export function segmentExperience(source: string, section = "", local = false) {
  const eligible = local ? localWorkLine : safeRoleLine;
  let partial = false;
  const headlineNames: string[] = [];
  const roleBoundaries = new Set<number>();
  const assignments: NonNullable<ReturnType<typeof datedAssignments>>[] = [];
  const tables: NonNullable<ReturnType<typeof workTable>>[] = [];
  let inferred = false;
  // An ambiguous subsection stops assignment until a sibling role appears.
  let roleDepth: number | undefined;
  const lines = source.split("\n");
  const hasWorkHeading = lines.some((line) => knownHeading(line) === "experience");
  const first = nameLine(lines);
  let start: number | undefined;
  // From a line that may not belong to the role above, up to the next heading.
  let doubtful = false;
  // The last role has no dates, so dates below it may be its own.
  let undated = false;
  const offsets = [0];
  for (const line of lines) offsets.push(offsets.at(-1)! + line.length + 1);
  const blocks: { text: string; scanText: string; start: number; end: number; offset: number }[] = [];
  function flush(end: number, unsafe = false) {
    if (start === undefined) return;
    const text = lines.slice(start, end).join("\n").trim();
    const rows = text.split("\n");
    const { count, employer, dates } = describe(rows);
    undated = !dates;
    if (doubtful) {
      doubtful = false;
      partial = true;
      start = undefined;
      return;
    }
    const body = rows.slice(count);
    if (
      body.some((row) => !metadataOnly(row) && !hasRole(row)) &&
      rows.every(eligible)
    ) {
      let scanText = text;
      let contextEnd = end;
      if (inferred && unsafe) {
        contextEnd++;
        while (
          lines[contextEnd]?.trim() &&
          !heading(lines[contextEnd]) &&
          !startsRole(lines, start, contextEnd)
        )
          contextEnd++;
      }
      if (
        inferred &&
        (hasWorkHeading ||
          lines.slice(start + count, contextEnd).some((line) =>
            /(?:^|[.!?]\s+)(?:I|my|myself|we|our)\b/i.test(clean(line.replace(bullet, ""))),
          ) ||
          (!bullet.test(body[0]) && !dates && candidateName(employer) &&
            !companySuffix.test(employer)))
      ) {
        if (employer && (hasWorkHeading || (!dates && !companySuffix.test(employer))))
          headlineNames.push(employer);
        scanText = "";
      } else if (unsafe && !bullet.test(lines[end]) && !listContext(lines[end])) {
        const last = body.findLastIndex((line) => bullet.test(line));
        scanText = last > 0 ? rows.slice(0, count + last).join("\n").trimEnd() : "";
      }
      const offset = offsets[start] + lines[start].search(/\S/);
      blocks.push({ text, scanText, start, end, offset });
    } else partial = true;
    start = undefined;
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const group = section === "experience" && datedAssignments(lines, i);
    if (group) {
      flush(i);
      assignments.push(group);
      partial = true;
      i = group.end - 1;
      continue;
    }
    const table = section === "experience" && workTable(lines, i);
    if (table) {
      flush(i);
      tables.push(table);
      partial = true; // Tables stay local. Never send flattened cells as role prose.
      i = table.end - 1;
      continue;
    }
    const hasTitle = titleIndex(lines, i) !== undefined;
    const depth = line.match(/^#+(?=\s)/)?.[0].length;
    if (roleDepth && depth && depth <= roleDepth) {
      if (depth === roleDepth && (hasRole(line) || hasTitle))
        section = "experience";
      roleDepth = undefined;
    }
    const { title: h, job, employer } = classify(line, hasTitle, section, i === first);
    if (h && !(start !== undefined && belowBullet(lines, start, i) === "wrap")) {
      flush(i);
      inferred = false;
      undated = false;
      if (knownHeading(line)) roleDepth = undefined;
      else if (roleDepth) partial = true;
      section = h;
      continue;
    }
    // An isolated title is often the candidate headline. Never reinterpret
    // an explicit profile, contact, summary or other named section as work.
    if (!section && (job || employer)) {
      const { count, employer: company, dates } = describe(lines, i);
      const body = lines[i + count] ?? "";
      const after = body.trim().replace(bullet, "").trim();
      if (!safeRoleLine(line) || !safeLine(after)) {
        if (bullet.test(body) || isAction(clean(after))) partial = true;
        continue;
      }
      const corroborated =
        (company || dates) &&
        !heading(after) &&
        !hasRole(after) &&
        !metadataOnly(after) &&
        isAction(clean(after));
      if (corroborated && (job || i > first || companySuffix.test(line))) {
        inferred = true;
        section = "experience";
      }
    }
    if (section !== "experience") continue;
    if (!line || !eligible(line)) {
      if (line) partial = true;
      flush(i, !!line);
      continue;
    }
    // Dates that may belong to the role above, or the rest of a bullet that
    // was left out, must not open a role.
    if (start === undefined ? (undated && leadingDates(lines, i)) || belowBulletArea(lines, 0, i) : strayDates(lines, start, i)) {
      flush(i);
      partial = true;
      continue;
    }
    if (roleInList(lines, i) || listContext(line) === "job") {
      flush(i);
      partial = true;
      continue;
    }
    if (!listContext(line) && !roleDetail(line) && belowBullet(lines, start ?? 0, i) === "doubt") {
      flush(i);
      start = i;
      doubtful = true;
      continue;
    }
    if (start !== undefined && startsRole(lines, start, i)) {
      if (job || employer) roleBoundaries.add(i);
      flush(i);
    }
    if (start === undefined && !inferred && (job || employer)) {
      roleDepth = depth;
      const list = listedRole(lines, i, local ? localWorkLine : safeLine);
      if (list) {
        start = i;
        i = list.end - 1;
        const following = lines[list.end];
        if (listContext(lines[i]) || (following?.trim() && safeRoleLine(following) &&
            !startsRole(lines, start, list.end))) flush(list.end);
        continue;
      }
    }
    start ??= i;
  }
  flush(lines.length);
  return { blocks, tables, assignments, partial, headlineNames, roleBoundaries };
}
