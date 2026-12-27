import { describe, expect, test } from "bun:test";
import type { MemberResult } from "../../core/model/results.ts";
import {
  buildDiagramChartGeometry,
  memberDiagramPoints,
} from "../result-diagrams.ts";

describe("result diagrams geometry", () => {
  test("returns null for empty series", () => {
    expect(buildDiagramChartGeometry([])).toBeNull();
  });

  test("maps sampled points around the zero baseline and finds the peak", () => {
    const geometry = buildDiagramChartGeometry(
      [
        { s: 0, value: 0 },
        { s: 2, value: -100 },
        { s: 4, value: 0 },
      ],
      240,
      72,
      { left: 10, right: 10, top: 20, bottom: 20 },
    );
    expect(geometry).not.toBeNull();
    if (!geometry) return;
    expect(geometry.plotLeft).toBe(10);
    expect(geometry.plotRight).toBe(230);
    expect(geometry.plotTop).toBe(20);
    expect(geometry.plotBottom).toBe(52);
    expect(geometry.zeroY).toBeCloseTo(36);
    expect(geometry.points[0]).toMatchObject({ x: 10, y: 36, s: 0, value: 0 });
    expect(geometry.points[1]!.x).toBeCloseTo(120);
    expect(geometry.points[1]!.y).toBeCloseTo(52);
    expect(geometry.points[2]!.x).toBeCloseTo(230);
    expect(geometry.peakValue).toBe(-100);
    expect(geometry.peakS).toBe(2);
    expect(geometry.minValue).toBe(-100);
    expect(geometry.maxValue).toBe(0);
    expect(geometry.minPoint.s).toBe(2);
    expect(geometry.maxPoint.value).toBe(0);
    expect(geometry.linePath.startsWith("M 10.00 36.00")).toBe(true);
    expect(geometry.areaPath.endsWith("Z")).toBe(true);
  });

  test("default insets leave room for labels above and below the plot", () => {
    const geometry = buildDiagramChartGeometry([
      { s: 0, value: 0 },
      { s: 1, value: 50 },
    ]);
    expect(geometry).not.toBeNull();
    if (!geometry) return;
    expect(geometry.plotTop).toBeGreaterThanOrEqual(20);
    expect(geometry.plotBottom).toBeLessThanOrEqual(116);
    // Highest point stays away from the top edge so its label is not clipped.
    expect(Math.min(...geometry.points.map((p) => p.y))).toBeGreaterThanOrEqual(geometry.plotTop);
    expect(geometry.maxPoint.y).toBe(geometry.plotTop);
  });

  test("handles a zero-valued series without NaN coordinates", () => {
    const geometry = buildDiagramChartGeometry([
      { s: 0, value: 0 },
      { s: 1, value: 0 },
    ]);
    expect(geometry).not.toBeNull();
    if (!geometry) return;
    expect(Number.isFinite(geometry.points[0]!.x)).toBe(true);
    expect(geometry.points.every((p) => Number.isFinite(p.y))).toBe(true);
    expect(geometry.peakValue).toBe(0);
  });

  test("derives displacement diagram values from signed transverse deflection", () => {
    const member: MemberResult = {
      memberId: "M1",
      length: 2,
      axial: [],
      shear: [],
      moment: [],
      maxAbsAxial: 0,
      maxAbsShear: 0,
      maxAbsMoment: 0,
      endForces: [0, 0, 0, 0, 0, 0],
      displacement: [
        { s: 0, ux: 0, uy: 0, rz: 0 },
        { s: 1, ux: 0.003, uy: -0.004, rz: 0.001 },
      ],
    };
    const axis = { nodeI: { x: 0, y: 0 }, nodeJ: { x: 2, y: 0 } };
    const points = memberDiagramPoints("displacement", member, axis);
    expect(points).toHaveLength(2);
    // Horizontal member: downward deflection is negative transverse displacement.
    expect(points[1]!.value).toBeCloseTo(-0.004);
    // Without an axis the displacement magnitude is used as a fallback.
    expect(memberDiagramPoints("displacement", member)[1]!.value).toBeCloseTo(0.005);
    expect(memberDiagramPoints("moment", member)).toEqual([]);
  });
});
