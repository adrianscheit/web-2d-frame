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
    expect(parsed.options.lengthUnit).toBe("m");
    expect(parsed.solver).toEqual(DEFAULT_SOLVER_SETTINGS);
    expect(parsed.solver.includeSelfWeight).toBe(true);
    expect(parsed.name).toBe("Untitled");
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
    p.supports.push({ nodeId: "n1", kind: "spring" as never });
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

  test("migrates schema v1 sections without the removed families concept", () => {
    const parsed = parseProject({
      schemaVersion: 1,
      families: [{ id: "family-HEA", name: "HEA", shape: "I" }],
      sectionTypes: [
        {
          id: "HEA200",
          familyId: "family-HEA",
          name: "HEA 200",
          A: 5.38e-3,
          Iz: 3.692e-5,
          Wz: 3.886e-4,
          dimensions: { h: 0.19 },
        },
      ],
    });
    expect((parsed as unknown as { families?: unknown }).families).toBeUndefined();
    expect(parsed.sectionTypes[0]?.shape).toBe("I");
  });

  test("migrates legacy member load distribution names", () => {
    const parsed = parseProject({
      loads: [
        { kind: "member-udl", memberId: "M1", qy: -1000, q: 1000, angle: -90, distribution: "linear" },
        { kind: "member-udl", memberId: "M2", qy: -1000, q: 1000, angle: -90, distribution: "triangular" },
        {
          kind: "member-udl",
          memberId: "M3",
          qy: -1000,
          q: 1000,
          angle: -90,
          distribution: "triangular-symmetric",
        },
      ],
    });
    const distributions = parsed.loads.map((load) =>
      load.kind === "member-udl" ? load.distribution : null,
    );
    expect(distributions).toEqual(["triangular-start", "triangular-end", "triangular-symmetric"]);
  });
});
