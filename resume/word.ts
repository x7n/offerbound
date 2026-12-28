import { Document, Packer, Paragraph, TextRun } from "docx";
import type { Paragraphs } from "./formatted";

export function word(lines: Paragraphs) {
  const children = lines.map(({ text, size, bold, color, before }, index) =>
    new Paragraph({
      keepNext: bold && index < lines.length - 1,
      keepLines: bold,
      spacing: { before: before * 20, after: 0, line: 280 },
      children: text.split("\n").map((value, i) => new TextRun({
        text: value, font: "Arial", size: size * 2, bold, color, break: i ? 1 : 0,
      })),
    }),
  );
  const margin = 960;
  return Packer.toBlob(new Document({
    creator: "Offerbound",
    sections: [{
      properties: { page: {
        size: { width: 12240, height: 15840 },
        margin: { top: margin, right: margin, bottom: margin, left: margin },
      } },
      children,
    }],
  }));
}
