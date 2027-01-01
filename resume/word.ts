import { AlignmentType, Document, LevelFormat, Packer, Paragraph, TextRun } from "docx";
import type { Paragraphs } from "./formatted";

export function word(lines: Paragraphs) {
  const children = lines.map(({ text, size, bold, color, before, bullet }, index) =>
    new Paragraph({
      numbering: bullet ? { reference: "stories", level: 0 } : undefined,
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
    numbering: { config: [{ reference: "stories", levels: [{
      level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 240, hanging: 240 } } },
    }] }] },
    sections: [{
      properties: { page: {
        size: { width: 12240, height: 15840 },
        margin: { top: margin, right: margin, bottom: margin, left: margin },
      } },
      children,
    }],
  }));
}
