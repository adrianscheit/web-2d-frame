import { describe, expect, test } from "bun:test";
import { localElementStiffness } from "../element-stiffness.ts";

describe("localElementStiffness", () => {
  // A steel IPE-ish member in strict SI:
  // E = 210 GPa, A = 50 cm², Iz = 8000 cm⁴, L = 4 m
  const props = { E: 210e9, A: 50e-4, Iz: 8000e-8, L: 4 };

  test("matches analytical axial terms EA/L", () => {
    const k = localElementStiffness(props);
    const eaOverL = (props.E * props.A) / props.L;

    expect(k[0][0]).toBeCloseTo(eaOverL, 6);
    expect(k[0][3]).toBeCloseTo(-eaOverL, 6);
    expect(k[3][3]).toBeCloseTo(eaOverL, 6);
  });

  test("matches analytical bending terms 12EI/L³, 6EI/L², 4EI/L, 2EI/L", () => {
    const k = localElementStiffness(props);
    const ei = props.E * props.Iz;

    expect(k[1][1]).toBeCloseTo((12 * ei) / props.L ** 3, 6);
    expect(k[1][2]).toBeCloseTo((6 * ei) / props.L ** 2, 6);
    expect(k[2][2]).toBeCloseTo((4 * ei) / props.L, 6);
    expect(k[2][5]).toBeCloseTo((2 * ei) / props.L, 6);
  });

  test("is symmetric", () => {
    const k = localElementStiffness(props);
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        expect(k[i]![j]!).toBeCloseTo(k[j]![i]!, 6);
      }
    }
  });

  test("rejects non-positive length", () => {
    expect(() => localElementStiffness({ ...props, L: 0 })).toThrow();
  });
});
