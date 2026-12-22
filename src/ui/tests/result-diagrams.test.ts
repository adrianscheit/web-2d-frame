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
      8,
    );
    expect(geometry).not.toBeNull();
    if (!geometry) return;
    expect(geometry.zeroY).toBeCloseTo(36);
    expect(geometry.points[0]).toEqual({ x: 8, y: 36 });
    expect(geometry.points[1]!.x).toBeCloseTo(120);
    expect(geometry.points[1]!.y).toBeCloseTo(64);
    expect(geometry.points[2]!.x).toBeCloseTo(232);
    expect(geometry.peakValue).toBe(-100);
    expect(geometry.peakS).toBe(2);
    expect(geometry.minValue).toBe(-100);
    expect(geometry.maxValue).toBe(0);
    expect(geometry.linePath.startsWith("M 8.00 36.00")).toBe(true);
    expect(geometry.areaPath.endsWith("Z")).toBe(true);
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

  test("derives displacement diagram values from nodal displacement magnitude", () => {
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
        { s: 1, ux: 0.003, uy: 0.004, rz: 0.001 },
      ],
    };
    const points = memberDiagramPoints("displacement", member);
    expect(points).toHaveLength(2);
    expect(points[1]!.value).toBeCloseTo(0.005);
    expect(memberDiagramPoints("moment", member)).toEqual([]);
  });
});
