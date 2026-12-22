import { describe, expect, test } from "bun:test";
import {
  elementGeometry,
  globalElementStiffness,
  globalToLocalVector,
  localToGlobalVector,
} from "../transformation.ts";
import { localElementStiffness } from "../element-stiffness.ts";
import {
  udlLocalComponents,
  localEquivalentLoads,
  selfWeightQy,
  distributionCumulatives,
} from "../loads.ts";
import { distributionFactor } from "../../core/model/types.ts";
import { solveLinearSystem, SingularMatrixError } from "../linear-system.ts";

describe("elementGeometry", () => {
  test("horizontal member: c=1, s=0, L=dx", () => {
    const g = elementGeometry(0, 0, 4, 0);
    expect(g.L).toBeCloseTo(4, 12);
    expect(g.c).toBeCloseTo(1, 12);
    expect(g.s).toBeCloseTo(0, 12);
  });

  test("vertical member: c=0, s=1", () => {
    const g = elementGeometry(0, 0, 0, 5);
    expect(g.L).toBeCloseTo(5, 12);
    expect(g.c).toBeCloseTo(0, 12);
    expect(g.s).toBeCloseTo(1, 12);
  });

  test("3-4-5 inclined member", () => {
    const g = elementGeometry(0, 0, 3, 4);
    expect(g.L).toBeCloseTo(5, 12);
    expect(g.c).toBeCloseTo(0.6, 12);
    expect(g.s).toBeCloseTo(0.8, 12);
  });

  test("rejects zero length", () => {
    expect(() => elementGeometry(1, 1, 1, 1)).toThrow();
  });
});

describe("transformation vectors", () => {
  test("local↔global round-trip preserves the vector", () => {
    const g = elementGeometry(0, 0, 3, 4);
    const global = [1, 2, 3, 4, 5, 6];
    const local = globalToLocalVector(global, g.T);
    const back = localToGlobalVector(local, g.T);
    for (let i = 0; i < 6; i++) expect(back[i]!).toBeCloseTo(global[i]!, 12);
  });

  test("horizontal member global stiffness equals local stiffness", () => {
    const kLocal = localElementStiffness({ E: 210e9, A: 0.01, Iz: 1e-4, L: 3 });
    const g = elementGeometry(0, 0, 3, 0);
    const kGlobal = globalElementStiffness(kLocal, g.T);
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        expect(kGlobal[i]![j]!).toBeCloseTo(kLocal[i]![j]!, 3);
      }
    }
  });

  test("global stiffness stays symmetric for an inclined member", () => {
    const kLocal = localElementStiffness({ E: 210e9, A: 0.01, Iz: 1e-4, L: 5 });
    const g = elementGeometry(0, 0, 3, 4);
    const kGlobal = globalElementStiffness(kLocal, g.T);
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        expect(kGlobal[i]![j]!).toBeCloseTo(kGlobal[j]![i]!, 3);
      }
    }
  });
});

describe("loads", () => {
  test("vertical global load on horizontal member is purely transverse", () => {
    const { qx, qy } = udlLocalComponents(-1000, 1, 0);
    expect(qx).toBeCloseTo(0, 12);
    expect(qy).toBeCloseTo(-1000, 12);
  });

  test("vertical global load on vertical member is purely axial", () => {
    const { qx, qy } = udlLocalComponents(-1000, 0, 1);
    expect(qx).toBeCloseTo(-1000, 12);
    expect(qy).toBeCloseTo(0, 12);
  });

  test("consistent nodal loads for transverse UDL", () => {
    const f = localEquivalentLoads(0, -w(), 4);
    expect(f[1]).toBeCloseTo((-w() * 4) / 2, 9);
    expect(f[2]).toBeCloseTo((-w() * 16) / 12, 9);
    expect(f[4]).toBeCloseTo((-w() * 4) / 2, 9);
    expect(f[5]).toBeCloseTo((w() * 16) / 12, 9);
  });

  test("self-weight is downward", () => {
    expect(selfWeightQy(7850, 0.01, 9.81)).toBeCloseTo(-7850 * 0.01 * 9.81, 9);
  });
});

describe("distributionFactor", () => {
  test("uniform is constant along the member", () => {
    expect(distributionFactor("uniform", 0)).toBe(1);
    expect(distributionFactor("uniform", 0.5)).toBe(1);
    expect(distributionFactor("uniform", 1)).toBe(1);
  });

  test("single-side triangular decays from start to end", () => {
    expect(distributionFactor("triangular-start", 0)).toBe(1);
    expect(distributionFactor("triangular-start", 0.5)).toBeCloseTo(0.5, 12);
    expect(distributionFactor("triangular-start", 1)).toBe(0);
  });

  test("reversed single-side triangular grows to end", () => {
    expect(distributionFactor("triangular-end", 0)).toBe(0);
    expect(distributionFactor("triangular-end", 0.5)).toBeCloseTo(0.5, 12);
    expect(distributionFactor("triangular-end", 1)).toBe(1);
  });

  test("symmetric triangular peaks at mid-span", () => {
    expect(distributionFactor("triangular-symmetric", 0)).toBeCloseTo(0, 12);
    expect(distributionFactor("triangular-symmetric", 0.25)).toBeCloseTo(0.5, 12);
    expect(distributionFactor("triangular-symmetric", 0.5)).toBe(1);
    expect(distributionFactor("triangular-symmetric", 0.75)).toBeCloseTo(0.5, 12);
    expect(distributionFactor("triangular-symmetric", 1)).toBeCloseTo(0, 12);
  });
});

describe("distributionCumulatives", () => {
  test("uniform integrates to u, u²/2, u³/6 and u⁴/8", () => {
    const c = distributionCumulatives("uniform", 0.5);
    expect(c.i0).toBeCloseTo(0.5, 12);
    expect(c.i1).toBeCloseTo(0.125, 12);
    expect(c.i2).toBeCloseTo(1 / 48, 12);
    expect(c.i3).toBeCloseTo(1 / 128, 12);
  });

  test("triangular-start (f = 1 − t)", () => {
    const half = distributionCumulatives("triangular-start", 0.5);
    expect(half.i0).toBeCloseTo(0.375, 12);
    expect(half.i1).toBeCloseTo(0.125 - 0.125 / 6, 12);
    expect(half.i2).toBeCloseTo(0.125 / 6 - 0.0625 / 24, 12);
    expect(half.i3).toBeCloseTo(0.0625 / 8 - 0.03125 / 30, 12);
    const full = distributionCumulatives("triangular-start", 1);
    expect(full.i0).toBeCloseTo(0.5, 12);
    expect(full.i1).toBeCloseTo(1 / 3, 12);
    expect(full.i2).toBeCloseTo(1 / 8, 12);
    expect(full.i3).toBeCloseTo(11 / 120, 12);
  });

  test("triangular-end (f = t)", () => {
    const c = distributionCumulatives("triangular-end", 0.5);
    expect(c.i0).toBeCloseTo(0.125, 12);
    expect(c.i1).toBeCloseTo(1 / 48, 12);
    expect(c.i2).toBeCloseTo(1 / 384, 12);
    expect(c.i3).toBeCloseTo(1 / 960, 12);
    const full = distributionCumulatives("triangular-end", 1);
    expect(full.i0).toBeCloseTo(0.5, 12);
    expect(full.i1).toBeCloseTo(1 / 6, 12);
    expect(full.i2).toBeCloseTo(1 / 24, 12);
    expect(full.i3).toBeCloseTo(1 / 30, 12);
  });

  test("triangular-symmetric (peak at mid-span) is continuous at u = 0.5", () => {
    const below = distributionCumulatives("triangular-symmetric", 0.5);
    const above = distributionCumulatives("triangular-symmetric", 0.5000001);
    expect(below.i0).toBeCloseTo(0.25, 12);
    expect(below.i1).toBeCloseTo(1 / 24, 12);
    expect(below.i2).toBeCloseTo(1 / 192, 12);
    expect(below.i3).toBeCloseTo(1 / 480, 12);
    expect(above.i0).toBeCloseTo(below.i0, 5);
    expect(above.i1).toBeCloseTo(below.i1, 5);
    expect(above.i2).toBeCloseTo(below.i2, 5);
    expect(above.i3).toBeCloseTo(below.i3, 5);
    const full = distributionCumulatives("triangular-symmetric", 1);
    expect(full.i0).toBeCloseTo(0.5, 12);
    expect(full.i1).toBeCloseTo(0.25, 12);
    expect(full.i2).toBeCloseTo(7 / 96, 12);
    expect(full.i3).toBeCloseTo(11 / 192, 12);
  });
});

function w(): number {
  return 1000;
}

describe("solveLinearSystem", () => {
  test("solves a 2×2 system", () => {
    const x = solveLinearSystem(
      [
        [2, 1],
        [1, 3],
      ],
      [5, 10],
    );
    expect(x[0]!).toBeCloseTo(1, 12);
    expect(x[1]!).toBeCloseTo(3, 12);
  });

  test("solves a 3×3 system with pivoting", () => {
    const x = solveLinearSystem(
      [
        [0, 2, 1],
        [1, 1, 1],
        [2, 1, 0],
      ],
      [5, 6, 5],
    );
    expect(x[0]!).toBeCloseTo(2, 10);
    expect(x[1]!).toBeCloseTo(1, 10);
    expect(x[2]!).toBeCloseTo(3, 10);
  });

  test("throws SingularMatrixError on a singular matrix", () => {
    expect(() =>
      solveLinearSystem(
        [
          [1, 2],
          [2, 4],
        ],
        [1, 2],
      ),
    ).toThrow(SingularMatrixError);
  });

  test("throws on non-finite entries", () => {
    expect(() =>
      solveLinearSystem(
        [
          [Number.NaN, 0],
          [0, 1],
        ],
        [1, 1],
      ),
    ).toThrow(SingularMatrixError);
  });

  test("handles an empty system", () => {
    expect(solveLinearSystem([], [])).toEqual([]);
  });
});
