declare module "pdfjs-dist/build/pdf.worker.mjs";
declare module "pdfkit/output" {
  export function toBlob(document: PDFKit.PDFDocument): Promise<Blob>;
}
