import { expect, test, type Page } from "@playwright/test";

/** Dismiss the startup welcome dialog with its close button. */
async function dismissWelcome(page: Page): Promise<void> {
  const welcome = page.locator(".modal");
  await expect(welcome).toBeVisible();
  await welcome.getByRole("button", { name: "Close dialog" }).click();
  await expect(welcome).toBeHidden();
}

test("viewport meta prevents browser pinch zoom of the app", async ({ page }) => {
  await page.goto("/");
  const content = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(content).toContain("user-scalable=no");
  expect(content).toContain("maximum-scale=1.0");
});

test("two-finger pinch zooms the editor canvas, not the page", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  const gridJump = page.locator("#grid-jump");
  await expect(gridJump).toHaveAttribute("data-grid-step", /.+/);
  const before = Number(await gridJump.getAttribute("data-grid-step"));

  const dispatch = (type: string, pointerId: number, x: number, y: number) =>
    page.evaluate(
      ({ type, pointerId, x, y }) => {
        const canvas = document.getElementById("viewport");
        canvas?.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId,
            pointerType: "touch",
            isPrimary: pointerId === 1,
            clientX: x,
            clientY: y,
            button: 0,
            buttons: type === "pointerup" ? 0 : 1,
          }),
        );
      },
      { type, pointerId, x, y },
    );

  // Place two fingers 80 px apart, then spread them to 160 px (2× zoom in).
  await dispatch("pointerdown", 1, cx - 40, cy);
  await dispatch("pointerdown", 2, cx + 40, cy);
  for (let step = 1; step <= 4; step++) {
    const spread = 40 + step * 10;
    await dispatch("pointermove", 1, cx - spread, cy);
    await dispatch("pointermove", 2, cx + spread, cy);
  }
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const after = Number(await gridJump.getAttribute("data-grid-step"));
  // Zooming in halves the adaptive grid step (0.2 m → 0.1 m at the default scale).
  expect(after).toBeLessThan(before);

  // Pinching must not select, clear or open the properties panel.
  await expect(page.locator("#properties-panel")).toBeHidden();
  // The browser page itself stays at scale 1.
  const pageScale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
  expect(pageScale).toBeCloseTo(1, 3);

  await dispatch("pointerup", 1, cx - 80, cy);
  await dispatch("pointerup", 2, cx + 80, cy);
});
