/**
 * Exact Euler–Bernoulli elastic-curve sampling for a 2D frame member.
 *
 * Unlike cubic Hermite interpolation of the nodal DOFs (which is only a cubic
 * approximation of the true deflection and misses the quartic interior term of
 * a uniform load), this integrates the exact curvature `κ = M(s) / EI` and axial
 * strain `ε = N(s) / EA` along the member. The exact internal force diagrams
 * (including non-uniform distributed loads via `distributionCumulatives`) are
 * already known in post-processing, so the resulting samples satisfy
 * `EI·v'''' = qy` exactly in the interior.
 *
 * Local DOF order: [u_i, v_i, θ_i, u_j, v_j, θ_j] (strict SI).
 */
import type { MemberDisplacementPoint } from "../core/model/results.ts";
import type { MemberLoadDistribution } from "../core/model/types.ts";
import { distributionCumulatives } from "./loads.ts";

/** Default number of displacement samples per member (matches N/T/M diagrams). */
export const MEMBER_DISPLACEMENT_SAMPLES = 21;

export interface MemberDisplacementLoad {
  /** Local axial load magnitude, SI: N/m */
  qx: number;
  /** Local transverse load magnitude, SI: N/m */
  qy: number;
  distribution: MemberLoadDistribution;
}

export interface MemberDisplacementInput {
  /** Member length, SI: m */
  L: number;
  /** Direction cosine of the member axis (local x in global X), dimensionless */
  c: number;
  /** Direction sine of the member axis (local x in global Y), dimensionless */
  s: number;
  /** Axial rigidity E·A, SI: N */
  EA: number;
  /** Flexural rigidity E·Iz, SI: N·m² */
  EI: number;
  /** Local end forces [N_i, V_i, M_i, N_j, V_j, M_j], SI */
  endForces: readonly number[];
  /** Local end displacements [u_i, v_i, θ_i, u_j, v_j, θ_j], SI (m, m, rad) */
  localEndDisplacements: readonly number[];
  distributedLoads: readonly MemberDisplacementLoad[];
  samples?: number;
}

export function sampleMemberDisplacement(input: MemberDisplacementInput): MemberDisplacementPoint[] {
  const { L, EA, EI, endForces: p, localEndDisplacements: d, distributedLoads } = input;
  const cos = input.c;
  const sin = input.s;
  if (!(L > 0) || !(EA > 0) || !(EI > 0)) {
    throw new Error("Member displacement sampling requires positive L, EA and EI.");
  }

  const ui = d[0]!;
  const vi = d[1]!;
  const ti = d[2]!;
  const uj = d[3]!;
  const vj = d[4]!;
  const tj = d[5]!;
  const L2 = L * L;
  const L3 = L2 * L;
  const L4 = L3 * L;
  const count = Math.max(2, Math.floor(input.samples ?? MEMBER_DISPLACEMENT_SAMPLES));

  // u(s) = u_i + (1/EA) ∫₀ˢ N(ξ) dξ
  // Note: ∫₀ᵘ i0(x) dx = i1(u), so the axial integral reuses `i1`.
  const axialAt = (sDist: number): number => {
    const u = sDist / L;
    let integral = -p[0]! * sDist;
    for (const load of distributedLoads) {
      integral -= load.qx * L2 * distributionCumulatives(load.distribution, u).i1;
    }
    return ui + integral / EA;
  };

  // θ(s) = θ_i + (1/EI) ∫₀ˢ M(ξ) dξ
  // v(s) = v_i + θ_i·s + (1/EI) ∫₀ˢ (s − ξ) M(ξ) dξ
  const transverseAt = (sDist: number): { v: number; theta: number } => {
    const u = sDist / L;
    const s2 = sDist * sDist;
    let j0 = -p[2]! * sDist + (p[1]! * s2) / 2;
    let j1 = (-p[2]! * s2) / 2 + (p[1]! * s2 * sDist) / 3;
    for (const load of distributedLoads) {
      const cum = distributionCumulatives(load.distribution, u);
      j0 += load.qy * L3 * cum.i2;
      j1 += load.qy * L4 * cum.i3;
    }
    return {
      v: vi + ti * sDist + (sDist * j0 - j1) / EI,
      theta: ti + j0 / EI,
    };
  };

  // Enforce exact continuity with the nodal FE DOFs at both ends. For exact
  // uniform-load solutions the residuals are ~1e-15; for non-uniform loads the
  // consistent equivalent loads are integrated numerically, leaving a tiny
  // residual that these homogeneous corrections absorb.
  const axialCorrection = (uj - axialAt(L)) / L;
  const end = transverseAt(L);
  const deltaTheta = tj - end.theta;
  const deltaV = vj - end.v;
  const alpha = (3 * deltaV) / L2 - deltaTheta / L;
  const beta = (deltaTheta - (2 * deltaV) / L) / L2;

  const points: MemberDisplacementPoint[] = [];
  for (let i = 0; i < count; i++) {
    const sDist = (L * i) / (count - 1);
    const localU = axialAt(sDist) + axialCorrection * sDist;
    const { v, theta } = transverseAt(sDist);
    const s2 = sDist * sDist;
    const localV = v + alpha * s2 + beta * s2 * sDist;
    const rotation = theta + 2 * alpha * sDist + 3 * beta * s2;
    // Local → global: local x = (c, s), local y = (−s, c).
    const ux = cos * localU - sin * localV;
    const uy = sin * localU + cos * localV;
    points.push({ s: sDist, ux, uy, rz: rotation });
  }
  return points;
}
