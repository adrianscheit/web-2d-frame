import { describe, expect, test } from "bun:test";
import {
  cleanDisplayNumber,
  formatForce,
  formatLength,
  formatMass,
  formatMoment,
  fromDisplayForce,
  fromDisplayLength,
  fromDisplayMoment,
  toDisplayForce,
  toDisplayLength,
  toDisplayMoment,
  toDisplayStress,
} from "../units.ts";

describe("units (presentation layer)", () => {
  test("length conversions round-trip", () => {
    expect(toDisplayLength(1, "m")).toBeCloseTo(1, 12);
    expect(toDisplayLength(1, "cm")).toBeCloseTo(100, 12);
    expect(toDisplayLength(1, "mm")).toBeCloseTo(1000, 9);
    expect(toDisplayLength(0.0254, "in")).toBeCloseTo(1, 12);
    for (const unit of ["m", "cm", "mm", "in"] as const) {
      expect(fromDisplayLength(toDisplayLength(2.5, unit), unit)).toBeCloseTo(2.5, 12);
    }
  });

  test("force and moment conversions", () => {
    expect(toDisplayForce(1500, "kN")).toBeCloseTo(1.5, 12);
    expect(fromDisplayForce(1.5, "kN")).toBeCloseTo(1500, 9);
    expect(toDisplayMoment(20000, "kN")).toBeCloseTo(20, 12);
    expect(fromDisplayMoment(20, "kN")).toBeCloseTo(20000, 9);
  });

  test("stress conversion", () => {
    expect(toDisplayStress(235e6, "MPa")).toBeCloseTo(235, 9);
  });

  test("cleanDisplayNumber strips floating-point noise", () => {
    expect(cleanDisplayNumber(0.30000000000000004)).toBe(0.3);
    expect(cleanDisplayNumber(0.09999999999999998)).toBe(0.1);
    expect(cleanDisplayNumber(-1e-12)).toBe(0);
    expect(Object.is(cleanDisplayNumber(-1e-12), 0)).toBe(true);
    expect(cleanDisplayNumber(300.00000000000006)).toBe(300);
  });

  test("formatters include units", () => {
    expect(formatLength(1, "cm")).toBe("100.000 cm");
    expect(formatLength(1, "mm")).toBe("1000.000 mm");
    expect(formatForce(1500, "kN")).toBe("1.50 kN");
    expect(formatMoment(20000, "kN")).toBe("20.00 kN·m");
    expect(formatMass(135.405)).toBe("135.41 kg");
  });
});
