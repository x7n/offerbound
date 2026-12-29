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
  const rows = lines.flatMap(line => line.text.split("\n").map((text, index) => ({
    ...line, text: text || " ", before: index === 0 ? line.before : 0,
  }))).flatMap(({ text, size, bold, before, color }) => {
    const primary = bold ? strong : regular;
    const fallback = bold ? strongSC : regularSC;
    const chars = Array.from(text);
    const preferred = chars.every(primary.supports) ? primary : fallback;
    const runs: { bytes: Uint8Array; text: string }[] = [];
    for (const c of chars) {
      const font = preferred.supports(c) ? preferred : primary;
      if (!font.supports(c)) throw new Error("Unsupported character");
      const previous = runs.at(-1);
      if (previous?.bytes === font.bytes) previous.text += c;
      else runs.push({ bytes: font.bytes, text: c });
    }
    doc.fontSize(size);
    const groups = [[runs[0]]];
    for (const run of runs.slice(1)) {
      const group = groups.at(-1)!;
      doc.font(run.bytes);
      let start = run.text.length;
      for (const { substring, position } of new LineBreaker(run.text)) {
        if (doc.widthOfString(substring) > width) {
          start = position - substring.length;
          break;
        }
      }
      if (start) group.push({ bytes: run.bytes, text: run.text.slice(0, start) });
      if (start < run.text.length)
        groups.push([{ bytes: run.bytes, text: run.text.slice(start) }]);
    }
    return groups.map((runs, index) => {
      const spacing = index === 0 ? before : 0;
      const font = runs.length === 1 ? runs[0].bytes : preferred.bytes;
      doc.font(font);
      const height = bold
        ? doc.heightOfString(runs.map(run => run.bytes === font
          ? run.text : "田".repeat(Array.from(run.text).length)).join(""))
        : doc.currentLineHeight(true);
      return { runs, size, color, bold, before: spacing, required: spacing + height };
    });
  });

  // Keep consecutive headings with the first line below when they fit.
  const available = doc.page.height - 2 * margin;
  for (let i = rows.length - 2; i >= 0; i--) {
    const row = rows[i];
    const together = row.required + rows[i + 1].required;
    if (row.bold && together <= available) row.required = together;
  }
  for (const { runs, size, color, before, required } of rows) {
    if (doc.y > margin && doc.y + required > doc.page.height - margin)
      doc.addPage();
    if (doc.y > margin) doc.y += before;
    doc.fontSize(size).fillColor("#" + color);
    runs.forEach(({ bytes, text }, i) => {
      doc.font(bytes).text(text, { continued: i + 1 < runs.length });
    });
  }
  doc.end();
  return blob;
}
