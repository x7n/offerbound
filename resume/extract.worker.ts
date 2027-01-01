import { localCompanies } from "./store";
import { readTemplate, segmentExperience } from "./template";
import { pageText } from "./pdfText";
import { wordText } from "./wordText";
// Keep parsing away from the editor so a slow import can be terminated.
async function extract(file: File) {
  const bytes = await file.arrayBuffer();
  if (/\.(txt|md|markdown)$/i.test(file.name))
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/\.docx$/i.test(file.name)) {
    const mammoth = await import("mammoth");
    // One line per Word paragraph. Empty paragraphs stay as boundaries
    // between experience blocks.
    let text = "";
    await mammoth.default.convertToHtml({ arrayBuffer: bytes }, {
      convertImage: mammoth.default.images.imgElement(async () => ({ src: "" })),
      transformDocument(document) {
        text = wordText(document);
        return document;
      },
    });
    return text;
  }
  const pdf = await import("pdfjs-dist");
  // Run PDF.js inside this disposable worker with no CDN or external assets.
  await import("pdfjs-dist/build/pdf.worker.mjs");
  const document = await pdf.getDocument({ data: bytes, stopAtErrors: true })
    .promise;
  if (document.numPages > 50) throw new Error();
  const pages: string[] = [];
  for (let n = 1; n <= document.numPages; n++) {
    const page = await document.getPage(n);
    const content = await page.getTextContent();
    const text = pageText(
      content.items.filter((item) => "str" in item),
      page.getViewport({ scale: 1 }).width,
    );
    if (!text.trim()) throw new Error();
    pages.push(text);
  }
  return pages.join("\n\n");
}

// One disposable worker per file. The UI requests the next pass after
// rendering the previous result, so even a slow pass leaves a readable draft.
let text = "";
self.onmessage = async ({
  data,
}: MessageEvent<File | "profile" | "experience">) => {
  try {
    if (data === "profile") {
      const segment = segmentExperience(text, "", true);
      return self.postMessage({
        template: readTemplate(text, segment),
        hasWork: !!(segment.blocks.length || segment.tables.length || segment.assignments.length),
      });
    }
    if (data === "experience")
      return self.postMessage({ companies: localCompanies(text) });
    text = (await extract(data)).replace(/\r\n?/g, "\n");
    self.postMessage(
      text.trim() && !text.includes("\0") && text.length <= 100000
        ? { text }
        : null,
    );
  } catch {
    self.postMessage(null);
  }
};
