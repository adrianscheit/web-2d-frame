import { expect, test } from "@playwright/test";

test("app shell loads, WebGL2 initializes and the solver worker responds", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Frame2D/);
  await expect(page.getByRole("heading", { name: /Frame2D/i })).toBeVisible();
  await expect(page.locator("#viewport")).toBeVisible();

  await expect(page.locator("#worker-status")).toHaveText(/Solver worker v.+ ready/, {
    timeout: 10_000,
  });

  const state = await page.evaluate(() => window.__frame2d);
  expect(state?.webgl2).toBe(true);
  expect(state?.solverVersion).toBeTruthy();
});
