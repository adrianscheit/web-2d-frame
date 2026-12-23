import { expect, test } from "@playwright/test";

test("loading screen is removed once the app is ready", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("#boot-screen")).toHaveCount(0);
  await expect(page.locator(".modal")).toContainText("Welcome to Frame2D");
});

test("shows an error screen when WebGL2 is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type === "webgl2") return null;
      return (original as unknown as (...a: unknown[]) => unknown).call(this, type, ...args);
    } as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  await page.goto("/");

  const screen = page.locator("#boot-screen.boot-screen--error");
  await expect(screen).toBeVisible();
  await expect(screen).toContainText("WebGL2 is required");
  await expect(screen).toContainText(/WebGL2/i);
  await expect(screen.locator(".boot-screen__detail")).toContainText("WebGL2 is unavailable");
  await expect(screen.getByRole("button", { name: "Reload page" })).toBeVisible();

  const state = await page.evaluate(() => window.__frame2d);
  expect(state?.webgl2).toBe(false);
  await expect(page.locator("#worker-status")).toHaveText("WebGL2 unavailable");
});

test("shows an error screen when the solver worker fails to load", async ({ page }) => {
  await page.route("**/solver-worker.js", (route) => route.abort());

  await page.goto("/");

  const screen = page.locator("#boot-screen.boot-screen--error");
  await expect(screen).toBeVisible();
  await expect(screen).toContainText(/Solver worker/i);
  await expect(screen.getByRole("button", { name: "Reload page" })).toBeVisible();
});

test("shows a no-JavaScript screen when scripting is disabled", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");

  const screen = page.locator(".noscript-screen");
  await expect(screen).toBeVisible();
  await expect(screen).toContainText("JavaScript is required");
  await expect(page.locator("#boot-screen")).toBeHidden();

  await context.close();
});
