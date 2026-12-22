import { describe, expect, test } from "bun:test";
import { Camera } from "../camera.ts";
import { memberLabelLayout } from "../scene.ts";

function testCamera(): Camera {
  const camera = new Camera();
  camera.width = 800;
  camera.height = 600;
  camera.scale = 80;
  return camera;
}

describe("memberLabelLayout", () => {
  test("horizontal member: label is above it and rotation is zero", () => {
    const camera = testCamera();
    const layout = memberLabelLayout({ x: 0, y: 0 }, { x: 4, y: 0 }, camera);
    expect(layout.rotation).toBeCloseTo(0, 12);
    expect(layout.position.x).toBeCloseTo(2, 12);
    // Screen Y decreases upward → world Y increases upward.
    expect(layout.position.y).toBeGreaterThan(0);
    const screenMid = camera.worldToScreen({ x: 2, y: 0 });
    const labelScreen = camera.worldToScreen(layout.position);
    expect(labelScreen.y).toBeCloseTo(screenMid.y - 12, 6);
  });

  test("reversed member endpoints stay readable (never upside-down)", () => {
    const camera = testCamera();
    const forward = memberLabelLayout({ x: 0, y: 0 }, { x: 4, y: 0 }, camera);
    const reversed = memberLabelLayout({ x: 4, y: 0 }, { x: 0, y: 0 }, camera);
    expect(reversed.rotation).toBeCloseTo(0, 12);
    expect(reversed.position.y).toBeCloseTo(forward.position.y, 12);
  });

  test("inclined member: rotation follows the member and label sits above it", () => {
    const camera = testCamera();
    const a = { x: 0, y: 0 };
    const b = { x: 4, y: 3 };
    const layout = memberLabelLayout(a, b, camera);
    // Screen direction is (4, -3) → angle -atan(3/4).
    expect(layout.rotation).toBeCloseTo(-Math.atan2(3, 4), 12);
    expect(layout.rotation).toBeGreaterThanOrEqual(-Math.PI / 2);
    expect(layout.rotation).toBeLessThanOrEqual(Math.PI / 2);
    const labelScreen = camera.worldToScreen(layout.position);
    const midScreen = camera.worldToScreen({ x: 2, y: 1.5 });
    // Offset is perpendicular to the member on its upper side.
    expect(labelScreen.y).toBeLessThan(midScreen.y);
  });

  test("vertical member: rotation is ±90° and the label is offset sideways", () => {
    const camera = testCamera();
    const layout = memberLabelLayout({ x: 0, y: 0 }, { x: 0, y: 3 }, camera);
    expect(Math.abs(layout.rotation)).toBeCloseTo(Math.PI / 2, 12);
    expect(layout.position.x).not.toBeCloseTo(0, 6);
  });
});
