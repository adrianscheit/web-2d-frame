/**
 * Consistent nodal loads for member distributed loads (strict SI).
 *
 * A uniform load is given in global +Y (`qyGlobal`, N/m). It is decomposed
 * into local axial/transverse components and converted to the consistent
 * 6-DOF nodal load vector for an Euler–Bernoulli frame element.
 */
import { distributionFactor, type MemberLoadDistribution } from "../core/model/types.ts";

/** Decompose a global-Y uniform load into local (axial, transverse) components. */
export function udlLocalComponents(
  qyGlobal: number,
  c: number,
  s: number,
): { qx: number; qy: number } {
  return { qx: qyGlobal * s, qy: qyGlobal * c };
}

/**
 * Consistent local nodal load vector for uniform local loads.
 * DOF order: [u_i, v_i, θ_i, u_j, v_j, θ_j].
 */
export function localEquivalentLoads(qx: number, qy: number, L: number): number[] {
  const ql = qy * L * L;
  return [
    (qx * L) / 2,
    (qy * L) / 2,
    ql / 12,
    (qx * L) / 2,
    (qy * L) / 2,
    -ql / 12,
  ];
}

/** Self-weight uniform load in global Y (N/m, negative = downward). */
export function selfWeightQy(density: number, area: number, g: number): number {
  return -density * area * g;
}

/** Mean shape factor used for approximate diagram totals. */
export function distributionAverage(distribution: MemberLoadDistribution): number {
  return distribution === "uniform" ? 1 : 0.5;
}

export interface DistributionCumulatives {
  /** ∫₀ᵘ f(t) dt */
  i0: number;
  /** ∫₀ᵘ (u − t) f(t) dt */
  i1: number;
  /** ∫₀ᵘ i1(x) dx (double integral, used for the exact deflection field) */
  i2: number;
  /** ∫₀ᵘ x · i1(x) dx (weighted double integral, used for the exact deflection field) */
  i3: number;
}

/**
 * Exact cumulative integrals of the normalized load distribution factor
 * f(t) for t ∈ [0, 1]. Used to integrate shear/moment diagrams and the exact
 * Euler–Bernoulli deflection field for non-uniform distributed loads. `u` is
 * clamped to [0, 1].
 */
export function distributionCumulatives(
  distribution: MemberLoadDistribution,
  u: number,
): DistributionCumulatives {
  const x = Math.max(0, Math.min(1, u));
  const x2 = x * x;
  const x3 = x2 * x;
  const x4 = x3 * x;
  const x5 = x4 * x;
  switch (distribution) {
    case "triangular-start":
      // f(t) = 1 − t
      return {
        i0: x - x2 / 2,
        i1: x2 / 2 - x3 / 6,
        i2: x3 / 6 - x4 / 24,
        i3: x4 / 8 - x5 / 30,
      };
    case "triangular-end":
      // f(t) = t
      return {
        i0: x2 / 2,
        i1: x3 / 6,
        i2: x4 / 24,
        i3: x5 / 30,
      };
    case "triangular-symmetric": {
      // f(t) = 2t for t ≤ 0.5, 2(1 − t) for t ≥ 0.5
      if (x <= 0.5) {
        return {
          i0: x2,
          i1: x3 / 3,
          i2: x4 / 12,
          i3: x5 / 15,
        };
      }
      const i0 = 0.5 - (1 - x) * (1 - x);
      // J(x) = ∫₀ˣ t f(t) dt; I1 = x · I0 − J.
      const j = -1 / 12 + x2 - (2 / 3) * x3;
      // Antiderivatives of i1 and x·i1 on [0.5, 1], continued from u = 0.5.
      const i2 = x / 12 - x2 / 4 + x3 / 3 - x4 / 12 - 1 / 96;
      const i3 = x2 / 24 - x3 / 6 + x4 / 4 - x5 / 15 - 1 / 960;
      return { i0, i1: x * i0 - j, i2, i3 };
    }
    default:
      // uniform: f(t) = 1
      return {
        i0: x,
        i1: x2 / 2,
        i2: x3 / 6,
        i3: x4 / 8,
      };
  }
}

/** Decompose general global distributed components into local axial/transverse. */
export function distributedLocalComponents(
  qxGlobal: number,
  qyGlobal: number,
  c: number,
  s: number,
): { qx: number; qy: number } {
  return {
    qx: qxGlobal * c + qyGlobal * s,
    qy: -qxGlobal * s + qyGlobal * c,
  };
}

/**
 * Consistent local nodal loads for a linearly varying distributed load.
 * Uses Simpson integration of the Euler–Bernoulli shape functions.
 */
export function localEquivalentLoadsVariable(
  qxAt: (t: number) => number,
  qyAt: (t: number) => number,
  L: number,
): number[] {
  const result = [0, 0, 0, 0, 0, 0];
  const intervals = 20;
  const dt = 1 / intervals;
  const integrand = (t: number): number[] => {
    const qx = qxAt(t);
    const qy = qyAt(t);
    const n1 = 1 - t;
    const n2 = 1 - 3 * t * t + 2 * t * t * t;
    const n3 = L * (t - 2 * t * t + t * t * t);
    const n4 = t;
    const n5 = 3 * t * t - 2 * t * t * t;
    const n6 = L * (-t * t + t * t * t);
    return [qx * n1, qy * n2, qy * n3, qx * n4, qy * n5, qy * n6];
  };
  for (let i = 0; i <= intervals; i++) {
    const t = i * dt;
    const weight = i === 0 || i === intervals ? 1 : i % 2 === 1 ? 4 : 2;
    const f = integrand(t);
    for (let k = 0; k < 6; k++) result[k]! += weight * f[k]!;
  }
  const factor = (L * dt) / 3;
  return result.map((value) => value * factor);
}

export function localEquivalentLoadsForDistribution(
  qx: number,
  qy: number,
  L: number,
  distribution: MemberLoadDistribution,
): number[] {
  if (distribution === "uniform") return localEquivalentLoads(qx, qy, L);
  return localEquivalentLoadsVariable(
    (t) => qx * distributionFactor(distribution, t),
    (t) => qy * distributionFactor(distribution, t),
    L,
  );
}
