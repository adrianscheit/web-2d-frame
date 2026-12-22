/**
 * Solver result types (strict SI units, see AGENTIC.md §2).
 *
 * These types live in `core/model` so the project JSON schema can embed
 * results (solved project files) without `core` depending on `solver`.
 */
import type { MemberId, NodeId } from "./types.ts";

export interface NodeDisplacement {
  nodeId: NodeId;
  /** SI: m */
  ux: number;
  /** SI: m */
  uy: number;
  /** SI: rad */
  rz: number;
}

export interface Reaction {
  nodeId: NodeId;
  /** SI: N */
  fx: number;
  /** SI: N */
  fy: number;
  /** SI: N·m */
  mz: number;
}

/** A sampled point along a member diagram. `s` is distance from node I in m. */
export interface DiagramPoint {
  /** SI: m */
  s: number;
  /** SI: N (axial/shear) or N·m (moment) */
  value: number;
}

/**
 * A sampled point along a member's exact Euler–Bernoulli elastic curve
 * (axial + bending deflection including distributed-load effects).
 */
export interface MemberDisplacementPoint {
  /** SI: m, distance from node I */
  s: number;
  /** Global X displacement, SI: m */
  ux: number;
  /** Global Y displacement, SI: m */
  uy: number;
  /** Rotation, SI: rad */
  rz: number;
}

export interface MemberResult {
  memberId: MemberId;
  /** SI: m */
  length: number;
  /** Axial force diagram (N, tension positive) */
  axial: DiagramPoint[];
  /** Shear force diagram (N) */
  shear: DiagramPoint[];
  /** Bending moment diagram (N·m) */
  moment: DiagramPoint[];
  maxAbsAxial: number;
  maxAbsShear: number;
  maxAbsMoment: number;
  /** Local end forces [N_i, V_i, M_i, N_j, V_j, M_j] in SI */
  endForces: number[];
  /**
   * Local end displacements [u_i, v_i, θ_i, u_j, v_j, θ_j] in SI
   * (m, m, rad, m, m, rad). Optional for backward compatibility with older
   * saved results; when absent, the deformed shape falls back to nodal
   * translations and the first nodal rotation.
   */
  localEndDisplacements?: number[];
  /**
   * Sampled elastic-curve displacements along the member (global SI).
   * Optional for backward compatibility with older saved results; when absent,
   * deformation sampling falls back to cubic Hermite interpolation.
   */
  displacement?: MemberDisplacementPoint[];
}

export interface SolverResult {
  solverVersion: string;
  /** ISO timestamp of when the solve completed */
  solvedAt: string;
  displacements: NodeDisplacement[];
  reactions: Reaction[];
  members: MemberResult[];
  /** SI: m, largest nodal translation magnitude */
  maxDisplacement: number;
  warnings: string[];
}
