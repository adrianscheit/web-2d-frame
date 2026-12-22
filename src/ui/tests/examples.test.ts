import { describe, expect, test } from "bun:test";
import { findMaterial } from "../../core/materials/library.ts";
import { findSectionType } from "../../core/sections/library.ts";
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

  test("has at least 100 nodes, lots of members and exactly 2 supports", () => {
    expect(project.nodes.length).toBeGreaterThanOrEqual(100);
    expect(project.nodes).toHaveLength(105);
    expect(project.members).toHaveLength(264);
    expect(project.supports).toHaveLength(2);
    expect(new Set(project.nodes.map((n) => n.id)).size).toBe(project.nodes.length);
    expect(new Set(project.members.map((m) => m.id)).size).toBe(project.members.length);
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

    const chord = sectionOf("MT0");
    const road = sectionOf("MR0");
    const web = sectionOf("VT0");

    // Biggest sections for top and bottom chords.
    expect(chord.id).toBe("HEB300");
    expect(sectionOf("MB0").id).toBe("HEB300");
    // Medium section for the road.
    expect(road.id).toBe("HEB200");
    // Smaller sections for the structure in between.
    expect(web.A).toBeLessThan(road.A);
    expect(chord.A).toBeGreaterThan(road.A);
  });

  test("loads the flat road uniformly downwards", () => {
    const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
    const memberById = new Map(project.members.map((m) => [m.id, m]));
    const roadMembers = project.members.filter((m) => m.id.startsWith("MR"));

    expect(project.loads).toHaveLength(roadMembers.length);
    for (const load of project.loads) {
      expect(load.kind).toBe("member-udl");
      if (load.kind !== "member-udl") continue;
      const member = memberById.get(load.memberId)!;
      expect(member).toBeDefined();
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      // Flat road: both ends at y = 0.
      expect(a.y).toBe(0);
      expect(b.y).toBe(0);
      expect(load.q).toBeGreaterThan(0);
      expect(load.qy).toBeLessThan(0);
      expect(load.angle).toBe(-90);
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

    // Vertical equilibrium: reactions balance the road load plus self-weight.
    const roadLoad = project.loads.reduce((sum, load) => {
      if (load.kind !== "member-udl") return sum;
      const member = project.members.find((m) => m.id === load.memberId)!;
      const a = project.nodes.find((n) => n.id === member.nodeI)!;
      const b = project.nodes.find((n) => n.id === member.nodeJ)!;
      return sum + (load.q ?? 0) * Math.hypot(b.x - a.x, b.y - a.y);
    }, 0);
    const density = findMaterial("steel-S355")!.density;
    const selfWeight = project.members.reduce((sum, member) => {
      const a = project.nodes.find((n) => n.id === member.nodeI)!;
      const b = project.nodes.find((n) => n.id === member.nodeJ)!;
      const section = findSectionType(member.sectionTypeId)!;
      return sum + section.A * Math.hypot(b.x - a.x, b.y - a.y) * density * project.solver.g;
    }, 0);
    const totalVertical = result.reactions.reduce((sum, r) => sum + r.fy, 0);
    expect(totalVertical).toBeCloseTo(roadLoad + selfWeight, 1);
  });
});
