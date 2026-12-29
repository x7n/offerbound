import { LineBreaker } from "linebreak";
import PDFDocument from "pdfkit";
import { toBlob } from "pdfkit/output";
import { create } from "fontkit";
import type { Paragraphs } from "./formatted";

async function loadFont(family: string, bold: boolean) {
  const weight = bold ? "700Bold" : "400Regular";
  const response = await fetch(`/resume-fonts/${family}_${weight}.ttf`, {
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("Local font unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const font = create(bytes);
  if (!("hasGlyphForCodePoint" in font)) throw new Error("Invalid font");
  return {
    bytes,
    supports: (c: string) => font.hasGlyphForCodePoint(c.codePointAt(0)!),
  };
}

export async function pdf(lines: Paragraphs) {
  const margin = 48;
  // Keep asset requests independent of the candidate's text and scripts.
  const [regular, strong, regularSC, strongSC] = await Promise.all([
    loadFont("NotoSans", false), loadFont("NotoSans", true),
    loadFont("NotoSansSC", false), loadFont("NotoSansSC", true),
  ]);
  const doc = new PDFDocument({ size: "LETTER", margin, font: "" });
  const blob = toBlob(doc);
  const width = doc.page.width - 2 * margin;
  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const rows = lines.flatMap(line => line.text.split(/[\n\u0085\u2028\u2029]/u).map((text, index) => ({
    ...line, text: text || " ", before: index === 0 ? line.before : 0,
  }))).flatMap(({ text, size, bold, before, color }) => {
    const primary = bold ? strong : regular;
    const fallback = bold ? strongSC : regularSC;
    doc.fontSize(size);
    type Run = { bytes: Uint8Array; text: string };
    const groups: Run[][] = [];
    let runs: Run[] = [];

    function append(token: string, preferred: typeof primary): boolean {
      const candidate = runs.slice();
      for (const c of token) {
        const font = preferred.supports(c) ? preferred : primary;
        if (!font.supports(c)) throw new Error("Unsupported character");
        const previous = candidate.at(-1);
        if (previous?.bytes === font.bytes)
          candidate[candidate.length - 1] = { bytes: font.bytes, text: previous.text + c };
        else candidate.push({ bytes: font.bytes, text: c });
      }
      const advance = candidate.reduce((sum, run) =>
        sum + doc.font(run.bytes).widthOfString(run.text), 0);
      if (advance > width) {
        if (!runs.length) return false;
        groups.push(runs);
        runs = [];
        return append(token, preferred);
      }
      runs = candidate;
      return true;
    }

    for (const { substring } of new LineBreaker(text)) {
      const preferred = Array.from(substring).every(primary.supports) ? primary : fallback;
      if (append(substring, preferred)) continue;
      for (const { segment } of graphemes.segment(substring)) {
        if (!append(segment, preferred)) throw new Error("Glyph exceeds page width");
      }
    }
    if (runs.length) groups.push(runs);
    return groups.map((runs, index) => {
      const spacing = index === 0 ? before : 0;
      const height = Math.max(...runs.map(run => doc.font(run.bytes).currentLineHeight(true)));
      return { runs, size, color, bold, height, before: spacing, required: spacing + height };
    });
  });

  // Keep consecutive headings with the first line below when they fit.
  const available = doc.page.height - 2 * margin;
  for (let i = rows.length - 2; i >= 0; i--) {
    const row = rows[i];
    const together = row.required + rows[i + 1].required;
    if (row.bold && together <= available) row.required = together;
  }
  for (const { runs, size, color, height, before, required } of rows) {
    if (doc.y > margin && doc.y + required > doc.page.height - margin)
      doc.addPage();
    if (doc.y > margin) doc.y += before;
    doc.fontSize(size).fillColor("#" + color);
    for (const { bytes, text } of runs)
      doc.font(bytes).text(text, { lineBreak: false });
    doc.x = margin;
    doc.y += height;
  }
  doc.end();
  return blob;
}
