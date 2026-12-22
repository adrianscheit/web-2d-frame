import { describe, expect, test } from "bun:test";
import { findMaterial } from "../../core/materials/library.ts";
import { findSectionType } from "../../core/sections/library.ts";
import { computeIndicativeChecks } from "../../core/checks/indicative.ts";
import { validateProject } from "../../core/validator/validator.ts";
import { analyzeProject } from "../../solver/analyze.ts";
import { EXAMPLES } from "../examples.ts";

const bridgeExample = EXAMPLES.find((e) => e.id === "steel-truss-bridge")!;

describe("built-in examples", () => {
  test("every example creates a fresh, independent project", () => {
    for (const example of EXAMPLES) {
      const a = example.create();
      const b = example.create();
      expect(a).not.toBe(b);
      expect(a.nodes).not.toBe(b.nodes);
      expect(a.members).not.toBe(b.members);
    }
  });
});

describe("steel truss bridge example", () => {
  const project = bridgeExample.create();

  test("is simplified: fewer nodes and members, exactly 2 supports", () => {
    expect(project.nodes).toHaveLength(59);
    expect(project.members).toHaveLength(134);
    expect(project.nodes.length).toBeLessThan(105);
    expect(project.members.length).toBeLessThan(264);
    expect(project.supports).toHaveLength(2);
    expect(new Set(project.nodes.map((n) => n.id)).size).toBe(project.nodes.length);
    expect(new Set(project.members.map((m) => m.id)).size).toBe(project.members.length);
  });

  test("has one pin support and one roller support", () => {
    expect(project.supports.map((s) => s.kind)).toEqual(["pin", "roller"]);
    const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
    for (const support of project.supports) {
      expect(nodeById.get(support.nodeId)!.y).toBe(0);
    }
  });

  test("top and bottom chords are curved and the road stays flat from support to support", () => {
    const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
    const top = project.members.filter((m) => m.id.startsWith("MT"));
    const bottom = project.members.filter((m) => m.id.startsWith("MB"));
    const road = project.members.filter((m) => m.id.startsWith("MR"));

    expect(top).toHaveLength(20);
    expect(bottom).toHaveLength(20);
    expect(road).toHaveLength(20);

    // All three lines run end-to-end from S0 to S20.
    for (const chain of [top, road, bottom]) {
      expect(chain[0]!.nodeI).toBe("S0");
      expect(chain[chain.length - 1]!.nodeJ).toBe("S20");
      for (let i = 0; i < chain.length - 1; i++) {
        expect(chain[i]!.nodeJ).toBe(chain[i + 1]!.nodeI);
      }
    }

    // The road is straight and flat at y = 0.
    for (const member of road) {
      expect(nodeById.get(member.nodeI)!.y).toBe(0);
      expect(nodeById.get(member.nodeJ)!.y).toBe(0);
    }

    // Top chord arches above the road; bottom chord arches below it.
    const interiorTopY = top.slice(0, -1).map((m) => nodeById.get(m.nodeJ)!.y);
    const interiorBottomY = bottom.slice(0, -1).map((m) => nodeById.get(m.nodeJ)!.y);
    expect(Math.max(...interiorTopY)).toBeGreaterThan(0);
    expect(Math.min(...interiorTopY)).toBeGreaterThan(0);
    expect(Math.min(...interiorBottomY)).toBeLessThan(0);
    expect(Math.max(...interiorBottomY)).toBeLessThan(0);

    // Quasi-curved: chord nodes do not all sit at one height.
    expect(new Set(interiorTopY).size).toBeGreaterThan(2);
    expect(new Set(interiorBottomY).size).toBeGreaterThan(2);
  });

  test("passes the live validator without errors", () => {
    const report = validateProject(project);
    expect(report.errors).toEqual([]);
    expect(report.isValid).toBe(true);
  });

  test("uses one S355 steel material for every member", () => {
    const material = findMaterial("steel-S355");
    expect(material).toBeDefined();
    expect(project.members.every((m) => m.materialId === "steel-S355")).toBe(true);
  });

  test("uses different section shapes with biggest chords, medium road and smaller web", () => {
    const byId = new Map(project.members.map((m) => [m.id, m]));
    const sectionOf = (id: string) => {
      const member = byId.get(id)!;
      return findSectionType(member.sectionTypeId)!;
    };

    const shapes = new Set(project.members.map((m) => findSectionType(m.sectionTypeId)!.shape));
    expect(shapes.size).toBeGreaterThanOrEqual(2);
    expect(shapes.has("I")).toBe(true);
    expect(shapes.has("RHS")).toBe(true);

    const topChord = sectionOf("MT0");
    const bottomChord = sectionOf("MB0");
    const road = sectionOf("MR0");
    const web = sectionOf("VT1");

    // Biggest sections for the top and bottom chords.
    expect(topChord.id).toBe("HEB300");
    expect(bottomChord.id).toBe("HEB300");
    // Medium section for the road.
    expect(road.id).toBe("HEB200");
    // Smaller sections for the web members.
    expect(web.A).toBeLessThan(road.A);
    expect(web.A).toBeLessThan(topChord.A);
  });

  test("carries a heavy flat road load and midspan point loads", () => {
    const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
    const memberById = new Map(project.members.map((m) => [m.id, m]));
    const roadMembers = project.members.filter((m) => m.id.startsWith("MR"));
    const roadLoads = project.loads.filter((load) => load.kind === "member-udl");
    const nodalLoads = project.loads.filter((load) => load.kind === "nodal");

    expect(roadLoads).toHaveLength(roadMembers.length);
    expect(nodalLoads).toHaveLength(2);

    // The flat road load acts downwards.
    for (const load of roadLoads) {
      if (load.kind !== "member-udl") continue;
      expect(load.q).toBe(8000);
      expect(load.qy).toBe(-8000);
      expect(load.angle).toBe(-90);
      const member = memberById.get(load.memberId)!;
      expect(member).toBeDefined();
      expect(member.id.startsWith("MR")).toBe(true);
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      // Flat road: both ends at y = 0.
      expect(a.y).toBe(0);
      expect(b.y).toBe(0);
    }

    // Point loads sit roughly at midspan on the top and bottom chords.
    const nodalIds = nodalLoads.map((load) => (load.kind === "nodal" ? load.nodeId : ""));
    expect(nodalIds.sort()).toEqual(["B10", "T10"]);
    const topNode = nodeById.get("T10")!;
    const bottomNode = nodeById.get("B10")!;
    expect(topNode.x).toBe(20);
    expect(bottomNode.x).toBe(20);
    expect(topNode.y).toBeGreaterThan(0);
    expect(bottomNode.y).toBeLessThan(0);
    for (const load of nodalLoads) {
      if (load.kind !== "nodal") continue;
      expect(load.fx).toBe(0);
      expect(load.mz).toBe(0);
      if (load.nodeId === "T10") expect(load.fy).toBe(-20000);
      if (load.nodeId === "B10") expect(load.fy).toBe(-30000);
    }
  });

  test("is stable and solves with finite results", () => {
    const result = analyzeProject(project);
    expect(result.reactions).toHaveLength(2);
    expect(result.displacements).toHaveLength(project.nodes.length);
    expect(Number.isFinite(result.maxDisplacement)).toBe(true);
    for (const reaction of result.reactions) {
      expect(Number.isFinite(reaction.fx)).toBe(true);
      expect(Number.isFinite(reaction.fy)).toBe(true);
    }

    // Vertical equilibrium: reactions balance the road load, point loads and
    // self-weight.
    const roadLoad = project.loads.reduce((sum, load) => {
      if (load.kind !== "member-udl") return sum;
      const member = project.members.find((m) => m.id === load.memberId)!;
      const a = project.nodes.find((n) => n.id === member.nodeI)!;
      const b = project.nodes.find((n) => n.id === member.nodeJ)!;
      return sum + (load.q ?? 0) * Math.hypot(b.x - a.x, b.y - a.y);
    }, 0);
    const nodalLoad = project.loads.reduce((sum, load) => {
      if (load.kind !== "nodal") return sum;
      return sum + Math.abs(load.fy);
    }, 0);
    const density = findMaterial("steel-S355")!.density;
    const selfWeight = project.members.reduce((sum, member) => {
      const a = project.nodes.find((n) => n.id === member.nodeI)!;
      const b = project.nodes.find((n) => n.id === member.nodeJ)!;
      const section = findSectionType(member.sectionTypeId)!;
      return sum + section.A * Math.hypot(b.x - a.x, b.y - a.y) * density * project.solver.g;
    }, 0);
    const totalVertical = result.reactions.reduce((sum, r) => sum + r.fy, 0);
    expect(totalVertical).toBeCloseTo(roadLoad + nodalLoad + selfWeight, 1);
  });

  test("passes all indicative checks (stress and deflection)", () => {
    const result = analyzeProject(project);
    const checks = computeIndicativeChecks(project, result);
    expect(checks.allStressOk).toBe(true);
    expect(checks.allDeflectionOk).toBe(true);
    expect(checks.maxUtilization).toBeLessThan(1);
  });
});
