import { expect, type Locator } from "@playwright/test";

export function luminance(rgb: number[]) {
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export async function expectControlEdge(control: Locator) {
  await expect(control).toBeVisible();
  const edges = await control.evaluate((element) => {
    const style = getComputedStyle(element);
    const panel = getComputedStyle(element.closest(".panel, .intake-panel")!);
    const context = document.createElement("canvas").getContext("2d")!;

    function paint(color: string) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data);
    }

    const surface = paint(panel.backgroundColor);
    const divider = paint(panel.borderTopColor);
    return ["top", "right", "bottom", "left"].map((side) => {
      paint(panel.backgroundColor);
      const fill = paint(style.backgroundColor);
      const color = paint(style.getPropertyValue(`border-${side}-color`));
      return {
        side,
        width: parseFloat(style.getPropertyValue(`border-${side}-width`)),
        surface,
        color, fill, divider,
      };
    });
  });
  for (const edge of edges) {
    expect(edge.width, edge.side).toBeGreaterThan(0);
    const surface = luminance(edge.surface);
    const border = luminance(edge.color);
    const contrast = (Math.max(border, surface) + 0.05) / (Math.min(border, surface) + 0.05);
    expect(contrast, edge.side).toBeGreaterThanOrEqual(3);
    expect([edge.fill, edge.divider], edge.side).not.toContainEqual(edge.color);
  }
}
