import { describe, expect, test } from "bun:test";
import {
  angleToDirection,
  degreesToRadians,
  directionToAngle,
  normalizeAngle,
  radiansToDegrees,
} from "../model/angles.ts";

describe("angle convention", () => {
  test("cardinal directions: 0° right, 90° up, 180° left, 270°/−90° down", () => {
    const right = angleToDirection(0);
    expect(right.x).toBeCloseTo(1, 12);
    expect(right.y).toBeCloseTo(0, 12);

    const up = angleToDirection(90);
    expect(up.x).toBeCloseTo(0, 12);
    expect(up.y).toBeCloseTo(1, 12);

    const left = angleToDirection(180);
    expect(left.x).toBeCloseTo(-1, 12);
    expect(left.y).toBeCloseTo(0, 12);

    const down = angleToDirection(270);
    expect(down.x).toBeCloseTo(0, 12);
    expect(down.y).toBeCloseTo(-1, 12);

    const downNegative = angleToDirection(-90);
    expect(downNegative.x).toBeCloseTo(0, 12);
    expect(downNegative.y).toBeCloseTo(-1, 12);
  });

  test("directionToAngle maps vectors back to the same convention", () => {
    expect(directionToAngle(1, 0)).toBeCloseTo(0, 12);
    expect(directionToAngle(0, 1)).toBeCloseTo(90, 12);
    expect(directionToAngle(-1, 0)).toBeCloseTo(180, 12);
    expect(directionToAngle(0, -1)).toBeCloseTo(-90, 12);
  });

  test("angleToDirection and directionToAngle round-trip modulo 360°", () => {
    for (const angle of [-45, 30, 135, 210, 315]) {
      const dir = angleToDirection(angle);
      expect(normalizeAngle(directionToAngle(dir.x, dir.y))).toBeCloseTo(normalizeAngle(angle), 10);
    }
  });

  test("radian helpers round-trip", () => {
    expect(degreesToRadians(180)).toBeCloseTo(Math.PI, 12);
    expect(radiansToDegrees(Math.PI / 2)).toBeCloseTo(90, 12);
  });

  test("normalizeAngle maps into [0, 360)", () => {
    expect(normalizeAngle(-90)).toBeCloseTo(270, 12);
    expect(normalizeAngle(270)).toBeCloseTo(270, 12);
    expect(normalizeAngle(360)).toBe(0);
    expect(normalizeAngle(-450)).toBeCloseTo(270, 12);
  });
});
