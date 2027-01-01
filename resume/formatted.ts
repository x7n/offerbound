import { resumeSections, type ResumeLine } from "./VersionText";
import type { ResumeVersion } from "./store";

const styles = {
  name:    { size: 21, before: 0, color: "162D40" },
  section: { size: 13, before: 10, color: "116660" },
  company: { size: 12, before: 6, color: "162D40" },
  role:    { size: 11, before: 4, color: "263F55" },
  story:   { size: 10.5, before: 3, color: "253544" },
  bullet:  { size: 10.5, before: 2, color: "253544" },
  body:    { size: 10.5, before: 2, color: "253544" },
};

export function paragraphs(version: ResumeVersion) {
  const lines: ResumeLine[] = [];
  for (const { title, groups } of resumeSections(version)) {
    // The contact block leads the page without a redundant Profile heading.
    if (title.trim() && !(title === "Profile" && groups[0][0].kind === "name"))
      lines.push({ text: title, kind: "section" });
    lines.push(...groups.flat());
  }
  const result = lines.map(({ text, kind }) => {
    if (/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text))
      throw new Error("Invalid document text");
    return {
      ...styles[kind], bold: kind !== "body" && kind !== "bullet", bullet: kind === "bullet",
      text: text.replace(/\r\n?|[\u0085\u2028\u2029]/gu, "\n").replaceAll("\t", "    "),
    };
  }).filter(line => line.text.trim());
  const last = result.at(-1);
  if (last) last.text = last.text.trimEnd();
  return result;
}

export type Paragraphs = ReturnType<typeof paragraphs>;
