import { expect, test } from "@playwright/test";

test("app shell loads, WebGL2 initializes and the solver worker responds", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Frame2D/);

  // The welcome dialog opens on startup with New, Open and Load example.
  const welcome = page.locator(".modal");
  await expect(welcome).toBeVisible();
  await expect(welcome).toContainText("Welcome to Frame2D");
  await expect(welcome.locator('[data-action="welcome-new"]')).toBeVisible();
  await expect(welcome.locator('[data-action="welcome-open"]')).toBeVisible();
  await expect(welcome.locator('[data-action="welcome-example"]')).toBeVisible();
  await welcome.getByRole("button", { name: "Close dialog" }).click();
  await expect(welcome).toBeHidden();

  await expect(page.getByRole("heading", { name: /Frame2D/i })).toBeVisible();
  await expect(page.locator("#viewport")).toBeVisible();

  await expect(page.locator("#worker-status")).toHaveText(/Solver worker v.+ ready/, {
    timeout: 10_000,
  });

  // The right-aligned technical readout labels WebGL2 support as Hardware acceleration.
  await expect(page.locator("#status-tech")).toContainText("Hardware acceleration");
  await expect(page.locator("#status-tech")).toContainText("ms");

  const state = await page.evaluate(() => window.__frame2d);
  expect(state?.webgl2).toBe(true);
  expect(state?.solverVersion).toBeTruthy();
});
