type Element = {
  type: string; value?: string; children?: Element[];
  numbering?: { isOrdered: boolean; level: string | number } | null;
};

// Word stores list markers outside the text, so raw extraction loses them.
// Restore one per list paragraph to keep each bullet separate in its role.
export function wordText(element: Element): string {
  if (element.type === "text") return element.value ?? "";
  if (element.type === "tab") return "\t";
  if (element.type === "break") return "\n";
  const text = (element.children ?? []).map(wordText).join("");
  if (element.type !== "paragraph") return text;
  const marker = element.numbering && text.trim() ? "  ".repeat(Number(element.numbering.level) || 0) + "- " : "";
  return marker + text + "\n";
}
