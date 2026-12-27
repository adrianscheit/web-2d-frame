/**
 * Frame2D domain model.
 *
 * STRICT SI RULE (see AGENTS.md §2): the domain model, project JSON and solver
 * always use SI base units:
 *   length m, force N, moment N·m, stress/modulus Pa, area m²,
 *   second moment of area m⁴, gravity g in m/s², density kg/m³.
 * Display-unit conversion happens ONLY in the UI presentation layer.
 */

export type NodeId = string;
export type MemberId = string;
export type MaterialId = string;
export type SectionTypeId = string;
export type FamilyId = string;

export type SupportKind = "pin" | "roller" | "fixed";

/**
 * Nodal load on a node (strict SI).
 * Angles and sign conventions follow the project-wide conventions.
 */
export interface NodalLoad {
  /** SI: N (global X) */
  fx: number;
  /** SI: N (global Y) */
  fy: number;
  /** SI: N·m */
  mz: number;
}

export interface Node {
  id: NodeId;
  /** SI: metres */
  x: number;
  y: number;
  /** Nodal support attached to this node (absent = unsupported). */
  support?: SupportKind;
  /** Nodal load attached to this node (absent = no load). */
  load?: NodalLoad;
  /**
   * Rigid connection groups at this node.
   *
   * Each inner array groups incident member ends that share the same rotational
   * degree of freedom, e.g. `[[memberA, memberB], [memberC]]`.
   */
  rigidGroups?: MemberId[][];
}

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

export interface MemberLoad {
  /** Load magnitude, SI: N/m. */
  q: number;
  /**
   * Direction in degrees CCW from +X: 0° = right, 90° = up, 180° = left,
   * 270°/−90° = down. Default -90° (downward from top).
   */
  angle?: number;
  /** Distribution along the member from node I to node J (default uniform). */
  distribution?: MemberLoadDistribution;
}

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

/**
 * A member family couples a material, a section type and a dark display colour.
 * The optional custom name distinguishes families sharing material + section.
 */
export interface Family {
  id: FamilyId;
  materialId: MaterialId;
  sectionTypeId: SectionTypeId;
  /** Dark hex colour from the limited family palette (see `families.ts`). */
  color: string;
  /** Optional custom name (unique across the project when present). */
  name?: string;
}

export interface Member {
  id: MemberId;
  nodeI: NodeId;
  nodeJ: NodeId;
  familyId: FamilyId;
  /** Distributed load attached to this member (absent = no load). */
  load?: MemberLoad;
}

export interface SolverSettings {
  /** Gravity constant for self-weight, SI: m/s² */
  g: number;
  /** Include member self-weight (density × A × g) in the analysis */
  includeSelfWeight: boolean;
}

export interface DisplayUnits {
  /** Display units for UI presentation only. */
  lengthUnit: "m" | "cm" | "mm" | "in";
  forceUnit: "N" | "kN";
  stressUnit: "Pa" | "MPa";
}

export const DEFAULT_DISPLAY_UNITS: DisplayUnits = {
  lengthUnit: "cm",
  forceUnit: "kN",
  stressUnit: "MPa",
};

export interface SolverSettings {
  /** Gravity constant for self-weight, SI: m/s² */
  g: number;
  /** Include member self-weight (density × A × g) in the analysis */
  includeSelfWeight: boolean;
}

export const DEFAULT_SOLVER_SETTINGS: SolverSettings = { g: 9.81, includeSelfWeight: true };

/** Results-view diagram selector modes. */
export type DiagramMode = "deformed" | "displacement" | "axial" | "shear" | "moment" | "checks";

/** All valid results-view diagram modes (used for schema validation). */
export const DIAGRAM_MODES: readonly DiagramMode[] = [
  "deformed",
  "displacement",
  "axial",
  "shear",
  "moment",
  "checks",
];

/** Project-level editor defaults saved in project JSON (`options.defaults`). */
export interface ProjectDefaults {
  /** Family preselected for newly drawn members (null when no families exist). */
  defaultFamilyId: string | null;
  /** New members are rigidly connected at both ends (false = hinged at both ends). */
  memberRigidBothEnds: boolean;
  /** Last results view mode (diagram selector), preserved between solver runs. */
  diagramMode: DiagramMode;
  /**
   * Last deformed-shape scale chosen by the user, preserved between solver
   * runs. `null` means "auto-fit after each solve".
   */
  deformationScale: number | null;
}

export const DEFAULT_PROJECT_DEFAULTS: ProjectDefaults = {
  defaultFamilyId: null,
  memberRigidBothEnds: true,
  diagramMode: "deformed",
  deformationScale: null,
};

export interface ProjectOptions {
  units: DisplayUnits;
  solver: SolverSettings;
  defaults: ProjectDefaults;
}

export const DEFAULT_PROJECT_OPTIONS: ProjectOptions = {
  units: { ...DEFAULT_DISPLAY_UNITS },
  solver: { ...DEFAULT_SOLVER_SETTINGS },
  defaults: { ...DEFAULT_PROJECT_DEFAULTS },
};

export interface Project {
  schemaVersion: number;
  name: string;
  options: ProjectOptions;
  nodes: Node[];
  members: Member[];
  /** Member families defined or used in this project. */
  families: Family[];
  materials: Material[];
  sectionTypes: SectionType[];
  /** Optional embedded solver results (present in `*_solved_*.json` files). */
  results?: import("./results.ts").SolverResult;
}
