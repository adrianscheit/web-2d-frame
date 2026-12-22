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
}

/**
 * Exact cumulative integrals of the normalized load distribution factor
 * f(t) for t ∈ [0, 1]. Used to integrate shear/moment diagrams for
 * non-uniform distributed loads. `u` is clamped to [0, 1].
 */
export function distributionCumulatives(
  distribution: MemberLoadDistribution,
  u: number,
): DistributionCumulatives {
  const x = Math.max(0, Math.min(1, u));
  switch (distribution) {
    case "triangular-start":
      // f(t) = 1 − t
      return { i0: x - (x * x) / 2, i1: (x * x) / 2 - (x * x * x) / 6 };
    case "triangular-end":
      // f(t) = t
      return { i0: (x * x) / 2, i1: (x * x * x) / 6 };
    case "triangular-symmetric": {
      // f(t) = 2t for t ≤ 0.5, 2(1 − t) for t ≥ 0.5
      if (x <= 0.5) {
        return { i0: x * x, i1: (x * x * x) / 3 };
      }
      const i0 = 0.5 - (1 - x) * (1 - x);
      // J(x) = ∫₀ˣ t f(t) dt; I1 = x · I0 − J.
      const j = -1 / 12 + x * x - (2 / 3) * x * x * x;
      return { i0, i1: x * i0 - j };
    }
    default:
      // uniform: f(t) = 1
      return { i0: x, i1: (x * x) / 2 };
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
