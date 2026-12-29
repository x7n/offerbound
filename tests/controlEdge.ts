import { expect, type Locator } from "@playwright/test";

export async function expectControlEdge(control: Locator) {
  await expect(control).toBeVisible();
  const edge = await control.evaluate((element) => {
    const style = getComputedStyle(element);
    const panel = element.closest(".panel, .drop")!;
    return {
      width: parseFloat(style.borderTopWidth),
      color: style.borderTopColor,
      fill: style.backgroundColor,
      boundary: getComputedStyle(panel).borderTopColor,
    };
  });
  expect(edge.width).toBeGreaterThan(0);
  expect(["rgba(0, 0, 0, 0)", edge.fill, edge.boundary]).not.toContain(edge.color);
}
