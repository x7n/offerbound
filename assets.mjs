import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const source = "node_modules/@excalidraw/excalidraw/dist/prod/fonts";
const target = "public/excalidraw/fonts";
// Only the reviewed Excalidraw 0.18.1 font families. See docs/asset-licenses.md.
const families = ["Assistant", "Cascadia", "ComicShanns", "Excalifont", "Lilita", "Nunito", "Virgil", "Xiaolai"];
rmSync(target, { recursive: true, force: true });
for (const family of families) cpSync(`${source}/${family}`, `${target}/${family}`, { recursive: true });

mkdirSync("public/licenses", { recursive: true });
copyFileSync("node_modules/lucide-react/LICENSE", "public/licenses/Lucide.txt");
copyFileSync("node_modules/pdfkit/LICENSE", "public/licenses/PDFKit.txt");

const pdfjs = "node_modules/pdfjs-dist";
const worker = readFileSync(`${pdfjs}/build/pdf.worker.mjs`, "utf8");
// Next's production minifier strips this notice from the JavaScript chunk.
const header = worker.match(/^\/\*\*[\s\S]*?@licstart[\s\S]*?@licend[\s\S]*?\*\//)?.[0];
if (!header) throw new Error("PDF.js worker license header missing");
const pdfjsNotices = [
  header,
  readFileSync(`${pdfjs}/LICENSE`, "utf8"),
];
for (const decoder of ["JBIG2", "OPENJPEG", "QCMS"]) {
  for (const suffix of [decoder, `PDFJS_${decoder}`]) {
    pdfjsNotices.push(readFileSync(`${pdfjs}/wasm/LICENSE_${suffix}`, "utf8"));
  }
}
writeFileSync("public/licenses/PDF.js.txt", pdfjsNotices.join("\n\n"));
