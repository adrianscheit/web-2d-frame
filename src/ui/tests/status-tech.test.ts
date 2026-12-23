import { describe, expect, test } from "bun:test";
import { formatTechStatus } from "../status-tech.ts";

describe("status-tech formatting", () => {
  test("labels WebGL2 support as Hardware acceleration with a chip icon", () => {
    const items = formatTechStatus(true, null);
    expect(items).toHaveLength(1);
    expect(items[0]).toContain("🖥️ Hardware acceleration");
    expect(items[0]).toContain("✅");
  });

  test("shows inactive hardware acceleration when WebGL2 is unavailable", () => {
    const items = formatTechStatus(false, null);
    expect(items[0]).toContain("❌");
  });

  test("shows live render stats while rendering", () => {
    const items = formatTechStatus(true, {
      fps: 59.6,
      lastFrameMs: 2.34,
      width: 1280,
      height: 720.4,
      dpr: 2,
      scale: 63.456,
    });
    expect(items).toEqual([
      "🖥️ Hardware acceleration ✅",
      "⚡ 60 FPS",
      "⏱ 2.3 ms",
      "🖼 1280×720 @2x",
      "🔍 63.5 px/m",
    ]);
  });

  test("reports idle when no frames were rendered in the last second", () => {
    const items = formatTechStatus(true, {
      fps: null,
      lastFrameMs: 1.5,
      width: 800,
      height: 600,
      dpr: 1.5,
      scale: 100,
    });
    expect(items[1]).toBe("⚡ Idle");
    expect(items[3]).toBe("🖼 800×600 @1.5x");
  });
});
