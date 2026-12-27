import { describe, expect, test } from "bun:test";
import { Camera } from "../camera.ts";

describe("Camera", () => {
  test("world↔screen round-trip", () => {
    const camera = new Camera();
    camera.width = 800;
    camera.height = 600;
    camera.centerX = 1;
    camera.centerY = 2;
    camera.scale = 80;
    const screen = camera.worldToScreen({ x: 3, y: 4 });
    const world = camera.screenToWorld(screen);
    expect(world.x).toBeCloseTo(3, 9);
    expect(world.y).toBeCloseTo(4, 9);
  });

  test("grid step gets finer as zoom increases", () => {
    const camera = new Camera();
    camera.scale = 40;
    const coarse = camera.gridStep();
    camera.scale = 80;
    const medium = camera.gridStep();
    camera.scale = 400;
    const fine = camera.gridStep();
    expect(medium).toBeLessThan(coarse);
    expect(fine).toBeLessThan(medium);
    expect(medium).toBe(0.2);
    expect(fine).toBe(0.05);
  });

  test("grid step keeps getting finer beyond 1 cm when zooming in", () => {
    const camera = new Camera();
    camera.scale = 4000;
    const at1cm = camera.gridStep();
    camera.scale = 40000;
    const deeper = camera.gridStep();
    camera.scale = 100000;
    const deepest = camera.gridStep();
    expect(at1cm).toBeLessThan(0.01);
    expect(deeper).toBeLessThan(at1cm);
    expect(deepest).toBeLessThan(deeper);
    expect(deepest).toBeCloseTo(1e-4, 12);
  });

  test("grid cells always stay at least MIN_GRID_PIXELS wide", () => {
    const camera = new Camera();
    for (const scale of [1, 7, 40, 80, 400, 5000, 50000, 100000]) {
      camera.scale = scale;
      expect(camera.gridStep() * scale).toBeGreaterThanOrEqual(10 - 1e-9);
    }
  });

  test("zoomAt keeps the world point under the cursor fixed", () => {
    const camera = new Camera();
    camera.width = 800;
    camera.height = 600;
    const cursor = { x: 600, y: 200 };
    const before = camera.screenToWorld(cursor);
    camera.zoomAt(cursor, 2);
    const after = camera.screenToWorld(cursor);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });
});
