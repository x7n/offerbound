import { describe, hasRole, knownHeading } from "./roles";

type Element = {
  type: string; value?: string; children?: Element[]; styleName?: string | null;
  numbering?: { isOrdered: boolean; level: string | number } | null;
};

// Word stores list markers outside the text, so raw extraction loses them.
// Restore one per list paragraph to keep each bullet separate in its role.
export function wordText(element: Element, siblings: Element[] = [], index = 0): string {
  if (element.type === "text") return element.value ?? "";
  if (element.type === "tab") return "\t";
  if (element.type === "break") return "\n";
  const text = (element.children ?? []).map((child, i, all) => wordText(child, all, i)).join("");
  if (element.type !== "paragraph") return text;
  const level = Number(element.numbering?.level) || 0;
  if (!element.numbering || !text.trim() || isHeading()) return text + "\n";
  return "  ".repeat(level) + "- " + text + "\n";

  // Word can number section and job headings too. Those are not bullets.
  function isHeading() {
    if (/^(?:heading|title)\b/i.test(element.styleName ?? "") || (!level && knownHeading(text))) return true;
    if (!hasRole(text)) return false;
    const below = siblings.slice(index + 1).find(row => wordText(row).trim());
    return !!describe([text]).dates || Number(below?.numbering?.level ?? 0) > level;
  }
}
