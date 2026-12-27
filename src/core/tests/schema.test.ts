import { describe, expect, test } from "bun:test";
import {
  LIMITS,
  ProjectValidationError,
  SCHEMA_VERSION,
  createEmptyProject,
  migrateProject,
  parseProject,
  parseProjectJson,
  serializeProject,
} from "../schema/schema.ts";
import { DEFAULT_SOLVER_SETTINGS } from "../model/types.ts";
import { addMember, addNode, addSupport, simplySupportedBeam } from "../../test/fixtures.ts";

describe("schema", () => {
  test("empty project round-trips through JSON", () => {
    const project = createEmptyProject("Demo");
    const parsed = parseProjectJson(serializeProject(project));
    expect(parsed).toEqual(project);
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
  });

  test("fills defaults for missing options and solver settings", () => {
    const parsed = parseProject({ nodes: [], members: [] });
    expect(parsed.options.units.lengthUnit).toBe("cm");
    expect(parsed.options.solver).toEqual(DEFAULT_SOLVER_SETTINGS);
    expect(parsed.options.solver.includeSelfWeight).toBe(true);
    expect(parsed.options.defaults).toEqual({
      defaultFamilyId: null,
      memberRigidBothEnds: true,
      diagramMode: "deformed",
      deformationScale: null,
    });
    expect(parsed.name).toBe("Untitled");
  });

  test("new empty projects start without any families", () => {
    const project = createEmptyProject("Fresh");
    expect(project.families).toEqual([]);
    expect(project.options.defaults.defaultFamilyId).toBeNull();
    expect(project.options.defaults.memberRigidBothEnds).toBe(true);
  });

  test("round-trips saved project defaults", () => {
    const project = createEmptyProject("Defaults");
    project.families.push({
      id: "family-7",
      materialId: "steel-S235",
      sectionTypeId: "HEA200",
      color: "#1d4ed8",
    });
    project.options.defaults = {
      defaultFamilyId: "family-7",
      memberRigidBothEnds: false,
      diagramMode: "moment",
      deformationScale: 25,
    };
    const parsed = parseProjectJson(serializeProject(project));
    expect(parsed.options.defaults).toEqual({
      defaultFamilyId: "family-7",
      memberRigidBothEnds: false,
      diagramMode: "moment",
      deformationScale: 25,
    });
  });

  test("rejects an invalid results-view default", () => {
    expect(() =>
      parseProject({ options: { defaults: { diagramMode: "none" } } }),
    ).toThrow(ProjectValidationError);
    expect(() =>
      parseProject({ options: { defaults: { deformationScale: 0 } } }),
    ).toThrow(ProjectValidationError);
  });

  test("rejects an empty default family id", () => {
    expect(() =>
      parseProject({ options: { defaults: { defaultFamilyId: "  " } } }),
    ).toThrow(ProjectValidationError);
  });

  test("migrateProject treats a missing schemaVersion as version 1", () => {
    const migrated = migrateProject({ nodes: [] });
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
  });

  test("rejects a future schema version", () => {
    expect(() => migrateProject({ schemaVersion: SCHEMA_VERSION + 1 })).toThrow(
      ProjectValidationError,
    );
  });

  test("rejects non-object input", () => {
    expect(() => parseProject(null)).toThrow(ProjectValidationError);
    expect(() => parseProject([])).toThrow(ProjectValidationError);
  });

  test("rejects invalid JSON text", () => {
    expect(() => parseProjectJson("{not json")).toThrow(ProjectValidationError);
  });

  test("rejects non-finite and negative physical values", () => {
    const base = createEmptyProject();
    base.materials.push({ id: "m", name: "M", E: -1, density: 0 });
    expect(() => parseProject(base)).toThrow(ProjectValidationError);

    const withNan = createEmptyProject();
    addNode(withNan, "n1", Number.NaN, 0);
    expect(() => parseProject(withNan)).toThrow(ProjectValidationError);
  });

  test("rejects unknown support kinds", () => {
    const p = createEmptyProject();
    addNode(p, "n1", 0, 0);
    p.nodes[0]!.support = "spring" as never;
    expect(() => parseProject(p)).toThrow(ProjectValidationError);
  });

  test("rejects oversized collections", () => {
    const p = createEmptyProject();
    for (let i = 0; i <= LIMITS.maxNodes; i++) addNode(p, `n${i}`, i, 0);
    expect(() => parseProject(p)).toThrow(ProjectValidationError);
  });

  test("preserves embedded results when structurally valid", () => {
    const p = simplySupportedBeam(4);
    addMember(p, "m2", "n1", "n2");
    addSupport(p, "n1", "pin");
    p.results = {
      solverVersion: "0.2.0",
      solvedAt: "2026-01-01T00:00:00.000Z",
      displacements: [],
      reactions: [],
      members: [],
      maxDisplacement: 0,
      warnings: [],
    };
    const parsed = parseProjectJson(serializeProject(p));
    expect(parsed.results?.solverVersion).toBe("0.2.0");
  });

  test("rejects malformed embedded results", () => {
    const p = createEmptyProject();
    p.results = { solverVersion: "0.2.0" } as never;
    expect(() => parseProject(p)).toThrow(ProjectValidationError);
  });

  test("parses families and ignores unknown legacy section fields", () => {
    const parsed = parseProject({
      schemaVersion: 1,
      families: [
        {
          id: "family-1",
          materialId: "steel-S235",
          sectionTypeId: "HEA200",
          color: "#1e293b",
        },
        { id: "family-2", materialId: "steel-S355", sectionTypeId: "HEB300", color: "#1d4ed8", name: " Top chord " },
      ],
      sectionTypes: [
        {
          id: "HEA200",
          familyId: "legacy-family-id",
          name: "HEA 200",
          A: 5.38e-3,
          Iz: 3.692e-5,
          Wz: 3.886e-4,
          dimensions: { h: 0.19 },
        },
      ],
    });
    expect(parsed.families).toHaveLength(2);
    expect(parsed.families[1]).toEqual({
      id: "family-2",
      materialId: "steel-S355",
      sectionTypeId: "HEB300",
      color: "#1d4ed8",
      name: "Top chord",
    });
    expect(parsed.sectionTypes[0]?.shape).toBe("I");
  });

  test("rejects families with an unknown colour", () => {
    expect(() =>
      parseProject({
        families: [
          {
            id: "family-1",
            materialId: "steel-S235",
            sectionTypeId: "HEA200",
            color: "#ffffff",
          },
        ],
      }),
    ).toThrow(ProjectValidationError);
  });

  test("migrates legacy member load distribution names", () => {
    const legacyLoad = (id: string, distribution: string) => ({
      id,
      nodeI: "N1",
      nodeJ: "N2",
      familyId: "family-1",
      load: { q: 1000, angle: -90, distribution },
    });
    const parsed = parseProject({
      members: [
        legacyLoad("M1", "linear"),
        legacyLoad("M2", "triangular"),
        legacyLoad("M3", "triangular-symmetric"),
      ],
    });
    const distributions = parsed.members.map((member) => member.load?.distribution ?? null);
    expect(distributions).toEqual(["triangular-start", "triangular-end", "triangular-symmetric"]);
  });

  test("parses node-owned support, load and rigid groups plus member-owned loads", () => {
    const parsed = parseProject({
      nodes: [
        {
          id: "N1",
          x: 0,
          y: 0,
          support: "pin",
          load: { fx: 100, fy: -200, mz: 50 },
          rigidGroups: [["M1"], ["M2"]],
        },
      ],
      members: [
        {
          id: "M1",
          nodeI: "N1",
          nodeJ: "N2",
          familyId: "family-1",
          load: { q: 500, angle: -90, distribution: "uniform" },
        },
      ],
    });
    expect(parsed.nodes[0]).toEqual({
      id: "N1",
      x: 0,
      y: 0,
      support: "pin",
      load: { fx: 100, fy: -200, mz: 50 },
      rigidGroups: [["M1"], ["M2"]],
    });
    expect(parsed.members[0]!.load).toEqual({
      q: 500,
      angle: -90,
      distribution: "uniform",
    });
    expect(parsed as unknown as Record<string, unknown>).not.toHaveProperty("supports");
    expect(parsed as unknown as Record<string, unknown>).not.toHaveProperty("loads");
    expect(parsed as unknown as Record<string, unknown>).not.toHaveProperty("rigidGroups");
    expect(parsed as unknown as Record<string, unknown>).not.toHaveProperty("solver");
  });
});
