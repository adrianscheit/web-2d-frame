/**
 * Project JSON schema validation and migration.
 *
 * All project data is untrusted input (loaded from user files), so validation
 * is strict and bounded (see AGENTIC.md §1 data ownership and security notes).
 */
import {
  DEFAULT_PROJECT_OPTIONS,
  DEFAULT_SOLVER_SETTINGS,
  type Load,
  type Material,
  type Member,
  type MemberLoadDistribution,
  type Node,
  type Project,
  type ProjectOptions,
  type RigidGroup,
  type SectionShape,
  type SectionType,
  type SolverSettings,
  type Support,
} from "../model/types.ts";
import type { SolverResult } from "../model/results.ts";

export const SCHEMA_VERSION = 2;

/** Defensive limits to keep malformed/hostile files from freezing the browser. */
export const LIMITS = {
  maxNodes: 5000,
  maxMembers: 10000,
  maxLoads: 10000,
  maxSupports: 5000,
  maxRigidGroups: 5000,
  maxMaterials: 500,
  maxSectionTypes: 2000,
  maxStringLength: 200,
} as const;

export class ProjectValidationError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(`${path}: ${message}`);
    this.name = "ProjectValidationError";
  }
}

type Json = unknown;

function fail(path: string, message: string): never {
  throw new ProjectValidationError(message, path);
}

function isRecord(value: Json): value is Record<string, Json> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: Json, path: string): Record<string, Json> {
  if (!isRecord(value)) fail(path, "expected an object");
  return value;
}

function array(value: Json, path: string, max: number): Json[] {
  if (!Array.isArray(value)) fail(path, "expected an array");
  if (value.length > max) fail(path, `too many entries (max ${max})`);
  return value;
}

function string(value: Json, path: string): string {
  if (typeof value !== "string") fail(path, "expected a string");
  if (value.length > LIMITS.maxStringLength) fail(path, "string too long");
  return value;
}

function nonEmptyString(value: Json, path: string): string {
  const s = string(value, path);
  if (s.trim().length === 0) fail(path, "must not be empty");
  return s;
}

function number(value: Json, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(path, "expected a finite number");
  }
  return value;
}

function positiveNumber(value: Json, path: string): number {
  const n = number(value, path);
  if (!(n > 0)) fail(path, "must be positive");
  return n;
}

function nonNegativeNumber(value: Json, path: string): number {
  const n = number(value, path);
  if (n < 0) fail(path, "must not be negative");
  return n;
}

function oneOf<T extends string>(value: Json, path: string, allowed: readonly T[]): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    fail(path, `expected one of ${allowed.join(", ")}`);
  }
  return value as T;
}

function optionalString(value: Json, path: string): string | undefined {
  return value === undefined || value === null ? undefined : string(value, path);
}

function parseOptions(value: Json, path: string): ProjectOptions {
  if (value === undefined || value === null) return { ...DEFAULT_PROJECT_OPTIONS };
  const obj = record(value, path);
  return {
    lengthUnit: oneOf(obj.lengthUnit ?? DEFAULT_PROJECT_OPTIONS.lengthUnit, `${path}.lengthUnit`, [
      "m",
      "mm",
      "in",
    ]),
    forceUnit: oneOf(obj.forceUnit ?? DEFAULT_PROJECT_OPTIONS.forceUnit, `${path}.forceUnit`, [
      "N",
      "kN",
    ]),
    stressUnit: oneOf(obj.stressUnit ?? DEFAULT_PROJECT_OPTIONS.stressUnit, `${path}.stressUnit`, [
      "Pa",
      "MPa",
    ]),
  };
}

function parseSolverSettings(value: Json, path: string): SolverSettings {
  if (value === undefined || value === null) return { ...DEFAULT_SOLVER_SETTINGS };
  const obj = record(value, path);
  const g = obj.g === undefined ? DEFAULT_SOLVER_SETTINGS.g : positiveNumber(obj.g, `${path}.g`);
  const includeSelfWeight =
    obj.includeSelfWeight === undefined
      ? DEFAULT_SOLVER_SETTINGS.includeSelfWeight
      : Boolean(obj.includeSelfWeight);
  return { g, includeSelfWeight };
}

function parseNodes(value: Json, path: string): Node[] {
  return array(value, path, LIMITS.maxNodes).map((raw, i) => {
    const p = `${path}[${i}]`;
    const obj = record(raw, p);
    return {
      id: nonEmptyString(obj.id, `${p}.id`),
      x: number(obj.x, `${p}.x`),
      y: number(obj.y, `${p}.y`),
    };
  });
}

function parseMembers(value: Json, path: string): Member[] {
  return array(value, path, LIMITS.maxMembers).map((raw, i) => {
    const p = `${path}[${i}]`;
    const obj = record(raw, p);
    return {
      id: nonEmptyString(obj.id, `${p}.id`),
      nodeI: nonEmptyString(obj.nodeI, `${p}.nodeI`),
      nodeJ: nonEmptyString(obj.nodeJ, `${p}.nodeJ`),
      materialId: nonEmptyString(obj.materialId, `${p}.materialId`),
      sectionTypeId: nonEmptyString(obj.sectionTypeId, `${p}.sectionTypeId`),
    };
  });
}

function parseSupports(value: Json, path: string): Support[] {
  return array(value, path, LIMITS.maxSupports).map((raw, i) => {
    const p = `${path}[${i}]`;
    const obj = record(raw, p);
    return {
      nodeId: nonEmptyString(obj.nodeId, `${p}.nodeId`),
      kind: oneOf(obj.kind, `${p}.kind`, ["pin", "roller", "fixed"] as const),
    };
  });
}

function parseRigidGroups(value: Json, path: string): RigidGroup[] {
  return array(value, path, LIMITS.maxRigidGroups).map((raw, i) => {
    const p = `${path}[${i}]`;
    const obj = record(raw, p);
    const groups = array(obj.groups, `${p}.groups`, LIMITS.maxMembers).map((g, gi) =>
      array(g, `${p}.groups[${gi}]`, LIMITS.maxMembers).map((id, mi) =>
        nonEmptyString(id, `${p}.groups[${gi}][${mi}]`),
      ),
    );
    return { nodeId: nonEmptyString(obj.nodeId, `${p}.nodeId`), groups };
  });
}

const MEMBER_LOAD_DISTRIBUTIONS = [
  "uniform",
  "triangular-start",
  "triangular-end",
  "triangular-symmetric",
] as const;

/** Parse a load distribution, mapping legacy names ("linear" / "triangular"). */
function parseDistribution(value: Json, path: string): MemberLoadDistribution {
  if (value === "linear") return "triangular-start";
  if (value === "triangular") return "triangular-end";
  return oneOf(value, path, MEMBER_LOAD_DISTRIBUTIONS);
}

function parseLoads(value: Json, path: string): Load[] {
  return array(value, path, LIMITS.maxLoads).map((raw, i) => {
    const p = `${path}[${i}]`;
    const obj = record(raw, p);
    const kind = oneOf(obj.kind, `${p}.kind`, ["nodal", "member-udl"] as const);
    if (kind === "nodal") {
      return {
        kind: "nodal",
        nodeId: nonEmptyString(obj.nodeId, `${p}.nodeId`),
        fx: number(obj.fx ?? 0, `${p}.fx`),
        fy: number(obj.fy ?? 0, `${p}.fy`),
        mz: number(obj.mz ?? 0, `${p}.mz`),
      };
    }
    const udl: Load = {
      kind: "member-udl",
      memberId: nonEmptyString(obj.memberId, `${p}.memberId`),
      qy: number(obj.qy ?? 0, `${p}.qy`),
    };
    if (obj.q !== undefined && obj.q !== null) udl.q = number(obj.q, `${p}.q`);
    if (obj.angle !== undefined && obj.angle !== null) udl.angle = number(obj.angle, `${p}.angle`);
    if (obj.distribution !== undefined && obj.distribution !== null) {
      udl.distribution = parseDistribution(obj.distribution, `${p}.distribution`);
    }
    return udl;
  });
}

function parseMaterials(value: Json, path: string): Material[] {
  return array(value, path, LIMITS.maxMaterials).map((raw, i) => {
    const p = `${path}[${i}]`;
    const obj = record(raw, p);
    const material: Material = {
      id: nonEmptyString(obj.id, `${p}.id`),
      name: nonEmptyString(obj.name, `${p}.name`),
      E: positiveNumber(obj.E, `${p}.E`),
      density: nonNegativeNumber(obj.density, `${p}.density`),
    };
    const standard = optionalString(obj.standard, `${p}.standard`);
    if (standard !== undefined) material.standard = standard;
    if (obj.fy !== undefined && obj.fy !== null) material.fy = positiveNumber(obj.fy, `${p}.fy`);
    if (obj.fck !== undefined && obj.fck !== null) material.fck = positiveNumber(obj.fck, `${p}.fck`);
    return material;
  });
}

function inferSectionShape(obj: Record<string, Json>): SectionShape {
  if (obj.shape !== undefined && obj.shape !== null) {
    return oneOf(obj.shape, "$.sectionTypes.shape", ["I", "RHS", "RECT"] as const);
  }
  // Backward compatibility with schema v1 files that did not have a shape field.
  const hint = [obj.id, obj.name]
    .filter((v): v is string => typeof v === "string")
    .join(" ")
    .toUpperCase();
  if (hint.includes("RECT")) return "RECT";
  if (hint.includes("RHS") || hint.includes("SHS") || hint.includes("CHS")) return "RHS";
  return "I";
}

function parseSectionTypes(value: Json, path: string): SectionType[] {
  return array(value, path, LIMITS.maxSectionTypes).map((raw, i) => {
    const p = `${path}[${i}]`;
    const obj = record(raw, p);
    const dimsRaw = record(obj.dimensions ?? {}, `${p}.dimensions`);
    const dimensions: Record<string, number> = {};
    for (const [key, val] of Object.entries(dimsRaw)) {
      if (key.length > 40) fail(`${p}.dimensions`, "dimension key too long");
      dimensions[key] = nonNegativeNumber(val, `${p}.dimensions.${key}`);
    }
    return {
      id: nonEmptyString(obj.id, `${p}.id`),
      name: nonEmptyString(obj.name, `${p}.name`),
      shape: inferSectionShape(obj),
      A: positiveNumber(obj.A, `${p}.A`),
      Iz: positiveNumber(obj.Iz, `${p}.Iz`),
      Wz: positiveNumber(obj.Wz, `${p}.Wz`),
      dimensions,
    };
  });
}

/**
 * Migrate older project files to the current schema version.
 * Currently only version 1 exists; missing versions are treated as 1.
 */
export function migrateProject(raw: Json): Record<string, Json> {
  const obj = record(raw, "$");
  const version = obj.schemaVersion === undefined ? 1 : number(obj.schemaVersion, "$.schemaVersion");
  if (!Number.isInteger(version) || version < 1) {
    fail("$.schemaVersion", "must be a positive integer");
  }
  if (version > SCHEMA_VERSION) {
    fail("$.schemaVersion", `unsupported future version ${version} (max ${SCHEMA_VERSION})`);
  }
  return { ...obj, schemaVersion: SCHEMA_VERSION };
}

/** Validate and normalize untrusted project JSON into a strict-SI `Project`. */
export function parseProject(raw: Json): Project {
  const obj = migrateProject(raw);
  const project: Project = {
    schemaVersion: SCHEMA_VERSION,
    name: obj.name === undefined ? "Untitled" : string(obj.name, "$.name"),
    options: parseOptions(obj.options, "$.options"),
    solver: parseSolverSettings(obj.solver, "$.solver"),
    nodes: parseNodes(obj.nodes ?? [], "$.nodes"),
    members: parseMembers(obj.members ?? [], "$.members"),
    supports: parseSupports(obj.supports ?? [], "$.supports"),
    rigidGroups: parseRigidGroups(obj.rigidGroups ?? [], "$.rigidGroups"),
    loads: parseLoads(obj.loads ?? [], "$.loads"),
    materials: parseMaterials(obj.materials ?? [], "$.materials"),
    sectionTypes: parseSectionTypes(obj.sectionTypes ?? [], "$.sectionTypes"),
  };
  if (obj.results !== undefined && obj.results !== null) {
    // Results are validated structurally but kept as-is (they are only displayed).
    const results = record(obj.results, "$.results");
    if (
      !Array.isArray(results.displacements) ||
      !Array.isArray(results.reactions) ||
      !Array.isArray(results.members)
    ) {
      fail("$.results", "expected displacements, reactions and members arrays");
    }
    project.results = results as unknown as SolverResult;
  }
  return project;
}

/** Parse a JSON string into a validated project. */
export function parseProjectJson(text: string): Project {
  let raw: Json;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ProjectValidationError(`invalid JSON (${(error as Error).message})`, "$");
  }
  return parseProject(raw);
}

/** Serialize a project to pretty JSON (strict SI values unchanged). */
export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2);
}

/** Create a fresh, empty project with default options and solver settings. */
export function createEmptyProject(name = "Untitled"): Project {
  return {
    schemaVersion: SCHEMA_VERSION,
    name,
    options: { ...DEFAULT_PROJECT_OPTIONS },
    solver: { ...DEFAULT_SOLVER_SETTINGS },
    nodes: [],
    members: [],
    supports: [],
    rigidGroups: [],
    loads: [],
    materials: [],
    sectionTypes: [],
  };
}

