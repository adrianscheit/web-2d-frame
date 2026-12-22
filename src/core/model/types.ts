/**
 * Frame2D domain model.
 *
 * STRICT SI RULE (see AGENTIC.md §2): the domain model, project JSON and solver
 * always use SI base units:
 *   length m, force N, moment N·m, stress/modulus Pa, area m²,
 *   second moment of area m⁴, gravity g in m/s², density kg/m³.
 * Display-unit conversion happens ONLY in the UI presentation layer.
 */

export type NodeId = string;
export type MemberId = string;
export type MaterialId = string;
export type SectionTypeId = string;

export interface Node {
  id: NodeId;
  /** SI: metres */
  x: number;
  y: number;
}

export type SupportKind = "pin" | "roller" | "fixed";

export interface Support {
  nodeId: NodeId;
  kind: SupportKind;
}

/**
 * Rigid connection groups per node.
 *
 * Each inner array groups incident member ends that share the same rotational
 * degree of freedom. Groups are independent of each other.
 */
export interface RigidGroup {
  nodeId: NodeId;
  /** E.g. `[[memberA, memberB], [memberC]]` */
  groups: MemberId[][];
}

export type LoadKind = "nodal" | "member-udl" | "self-weight";

export type MemberLoadDistribution =
  | "uniform"
  | "triangular-start"
  | "triangular-end"
  | "triangular-symmetric";

/** Distribution shape factor along t ∈ [0, 1] from node I to node J. */
export function distributionFactor(distribution: MemberLoadDistribution, t: number): number {
  switch (distribution) {
    case "triangular-start":
      return 1 - t;
    case "triangular-end":
      return t;
    case "triangular-symmetric":
      return 1 - Math.abs(2 * t - 1);
    default:
      return 1;
  }
}

/**
 * Default load direction: downward from the top.
 * Angles are degrees CCW from +X: 0° = right, 90° = up, 180° = left,
 * 270° = down (equivalent to -90°). See `angles.ts`.
 */
export const DEFAULT_LOAD_ANGLE_DEG = -90;

export interface NodalLoad {
  kind: "nodal";
  nodeId: NodeId;
  /** SI: N (global X) */
  fx: number;
  /** SI: N (global Y) */
  fy: number;
  /** SI: N·m */
  mz: number;
}

export interface MemberUdl {
  kind: "member-udl";
  memberId: MemberId;
  /** Legacy global-Y uniform component, SI: N/m (kept for backward compatibility). */
  qy: number;
  /** Preferred load magnitude, SI: N/m. When present, `qy` is kept in sync. */
  q?: number;
  /**
   * Direction in degrees CCW from +X: 0° = right, 90° = up, 180° = left,
   * 270°/−90° = down. Default -90° (downward from top).
   */
  angle?: number;
  /** Distribution along the member from node I to node J (default uniform). */
  distribution?: MemberLoadDistribution;
}

export type Load = NodalLoad | MemberUdl;

export interface Material {
  id: MaterialId;
  name: string;
  standard?: string;
  /** Young's modulus, SI: Pa */
  E: number;
  /** Yield strength or characteristic strength, SI: Pa */
  fy?: number;
  /** Characteristic compressive strength (concrete), SI: Pa */
  fck?: number;
  /** Density, SI: kg/m³ */
  density: number;
}

export type SectionShape = "I" | "RHS" | "RECT";

export interface SectionType {
  id: SectionTypeId;
  name: string;
  /** Cross-section shape category used by the section library / editors. */
  shape: SectionShape;
  /** Cross-sectional area, SI: m² */
  A: number;
  /** Second moment of area about z, SI: m⁴ */
  Iz: number;
  /** Elastic section modulus about z, SI: m³ */
  Wz: number;
  /** Section dimensions, SI: m */
  dimensions: Record<string, number>;
}

export interface Member {
  id: MemberId;
  nodeI: NodeId;
  nodeJ: NodeId;
  materialId: MaterialId;
  sectionTypeId: SectionTypeId;
}

export interface ProjectOptions {
  /** Display units for UI presentation only. */
  lengthUnit: "m" | "mm" | "in";
  forceUnit: "N" | "kN";
  stressUnit: "Pa" | "MPa";
}

export interface SolverSettings {
  /** Gravity constant for self-weight, SI: m/s² */
  g: number;
  /** Include member self-weight (density × A × g) in the analysis */
  includeSelfWeight: boolean;
}

export interface Project {
  schemaVersion: number;
  name: string;
  options: ProjectOptions;
  solver: SolverSettings;
  nodes: Node[];
  members: Member[];
  supports: Support[];
  rigidGroups: RigidGroup[];
  loads: Load[];
  materials: Material[];
  sectionTypes: SectionType[];
  /** Optional embedded solver results (present in `*_solved_*.json` files). */
  results?: import("./results.ts").SolverResult;
}

export const DEFAULT_SOLVER_SETTINGS: SolverSettings = { g: 9.81, includeSelfWeight: true };

export const DEFAULT_PROJECT_OPTIONS: ProjectOptions = {
  lengthUnit: "m",
  forceUnit: "kN",
  stressUnit: "MPa",
};
