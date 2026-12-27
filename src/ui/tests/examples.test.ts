import { describe, expect, test } from "bun:test";
import { findMaterial } from "../../core/materials/library.ts";
import { findSectionType } from "../../core/sections/library.ts";
import { computeIndicativeChecks } from "../../core/checks/indicative.ts";
import { validateProject } from "../../core/validator/validator.ts";
import { analyzeProject } from "../../solver/analyze.ts";
import type { Project } from "../../core/model/types.ts";
import { EXAMPLES } from "../examples.ts";

const deckBridgeExample = EXAMPLES.find((e) => e.id === "deck-bridge")!;
const trussBridgeExample = EXAMPLES.find((e) => e.id === "through-truss-bridge")!;

/** Sum of the applied vertical loads and self-weight, for equilibrium checks. */
function totalAppliedVerticalLoad(project: Project): number {
  const memberLoad = project.members.reduce((sum, member) => {
    if (!member.load) return sum;
    const a = project.nodes.find((n) => n.id === member.nodeI)!;
    const b = project.nodes.find((n) => n.id === member.nodeJ)!;
    return sum + (member.load.q ?? 0) * Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
  const nodalLoad = project.nodes.reduce((sum, node) => {
    if (!node.load) return sum;
    return sum + Math.abs(node.load.fy);
  }, 0);
  const density = findMaterial("steel-S355")!.density;
  const familyById = new Map(project.families.map((f) => [f.id, f] as const));
  const selfWeight = project.members.reduce((sum, member) => {
    const a = project.nodes.find((n) => n.id === member.nodeI)!;
    const b = project.nodes.find((n) => n.id === member.nodeJ)!;
    const family = familyById.get(member.familyId)!;
    const section = findSectionType(family.sectionTypeId)!;
    return sum + section.A * Math.hypot(b.x - a.x, b.y - a.y) * density * project.options.solver.g;
  }, 0);
  return memberLoad + nodalLoad + selfWeight;
}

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

  test("every example defaults to centimetre display units", () => {
    for (const example of EXAMPLES) {
      expect(example.create().options.units.lengthUnit).toBe("cm");
    }
  });
});

describe("deck bridge example (bottom chord only)", () => {
  const project = deckBridgeExample.create();

  test("has a flat road deck only: 41 nodes, 40 members, 9 supports", () => {
    expect(project.nodes).toHaveLength(41);
    expect(project.members).toHaveLength(40);
    expect(new Set(project.nodes.map((n) => n.id)).size).toBe(project.nodes.length);
    expect(new Set(project.members.map((m) => m.id)).size).toBe(project.members.length);

    const supportedNodes = project.nodes.filter((n) => n.support);
    expect(supportedNodes).toHaveLength(9);
    expect(supportedNodes.map((n) => n.support)).toEqual(["pin", ...Array(8).fill("roller")]);
    for (const node of supportedNodes) {
      expect(node.y).toBe(0);
    }
  });

  test("is a single straight chain at y = 0 from S0 to S40 with no top chord", () => {
    for (const node of project.nodes) {
      expect(node.y).toBe(0);
    }
    const deck = project.members.filter((m) => m.id.startsWith("MD"));
    expect(deck).toHaveLength(40);
    expect(deck[0]!.nodeI).toBe("S0");
    expect(deck[deck.length - 1]!.nodeJ).toBe("S40");
    for (let i = 0; i < deck.length - 1; i++) {
      expect(deck[i]!.nodeJ).toBe(deck[i + 1]!.nodeI);
    }
    // Bottom chord only: every member is a horizontal road member.
    expect(project.members.every((m) => m.id.startsWith("MD"))).toBe(true);
  });

  test("uses one S355 HEB300 bottom chord family and an 8 kN/m downward load", () => {
    const familyById = new Map(project.families.map((f) => [f.id, f] as const));
    const family = familyById.get(project.members[0]!.familyId)!;
    expect(family.materialId).toBe("steel-S355");
    expect(family.sectionTypeId).toBe("HEB300");
    expect(family.name).toBe("Bottom chord");
    expect(project.members.every((m) => m.familyId === family.id)).toBe(true);

    expect(project.members.every((m) => m.load?.q === 8000)).toBe(true);
    for (const member of project.members) {
      const load = member.load!;
      expect(load.angle).toBe(-90);
      expect(load.distribution).toBe("uniform");
    }
  });

  test("passes the live validator and solves in equilibrium with passing checks", () => {
    const report = validateProject(project);
    expect(report.errors).toEqual([]);
    expect(report.isValid).toBe(true);

    const result = analyzeProject(project);
    expect(result.reactions).toHaveLength(9);
    expect(result.displacements).toHaveLength(project.nodes.length);
    expect(Number.isFinite(result.maxDisplacement)).toBe(true);
    for (const reaction of result.reactions) {
      expect(Number.isFinite(reaction.fx)).toBe(true);
      expect(Number.isFinite(reaction.fy)).toBe(true);
    }
    const totalVertical = result.reactions.reduce((sum, r) => sum + r.fy, 0);
    expect(totalVertical).toBeCloseTo(totalAppliedVerticalLoad(project), 1);

    const checks = computeIndicativeChecks(project, result);
    expect(checks.allStressOk).toBe(true);
    expect(checks.allDeflectionOk).toBe(true);
    expect(checks.maxUtilization).toBeLessThan(1);
  });
});

describe("through truss bridge example (dense web, top chord)", () => {
  const project = trussBridgeExample.create();

  test("is simplified: 48 nodes, 117 members, exactly 2 supports", () => {
    expect(project.nodes).toHaveLength(48);
    expect(project.members).toHaveLength(117);
    expect(new Set(project.nodes.map((n) => n.id)).size).toBe(project.nodes.length);
    expect(new Set(project.members.map((m) => m.id)).size).toBe(project.members.length);
    expect(project.nodes.filter((n) => n.support)).toHaveLength(2);
  });

  test("has one pin support and one roller support at y = 0", () => {
    const supportedNodes = project.nodes.filter((n) => n.support);
    expect(supportedNodes.map((n) => n.support)).toEqual(["pin", "roller"]);
    for (const node of supportedNodes) {
      expect(node.y).toBe(0);
    }
  });

  test("top chord is curved and the road stays flat from support to support", () => {
    const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
    const top = project.members.filter((m) => m.id.startsWith("MT"));
    const road = project.members.filter((m) => m.id.startsWith("MR"));

    expect(top).toHaveLength(24);
    expect(road).toHaveLength(24);

    // Both lines run end-to-end from S0 to S24.
    for (const chain of [top, road]) {
      expect(chain[0]!.nodeI).toBe("S0");
      expect(chain[chain.length - 1]!.nodeJ).toBe("S24");
      for (let i = 0; i < chain.length - 1; i++) {
        expect(chain[i]!.nodeJ).toBe(chain[i + 1]!.nodeI);
      }
    }

    // The road is straight and flat at y = 0.
    for (const member of road) {
      expect(nodeById.get(member.nodeI)!.y).toBe(0);
      expect(nodeById.get(member.nodeJ)!.y).toBe(0);
    }

    // Top chord arches above the road and is quasi-curved.
    const interiorTopY = top.slice(0, -1).map((m) => nodeById.get(m.nodeJ)!.y);
    expect(Math.min(...interiorTopY)).toBeGreaterThan(0);
    expect(new Set(interiorTopY).size).toBeGreaterThan(2);
  });

  test("has a very dense web of small members between the road and the top chord", () => {
    const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
    const verticals = project.members.filter((m) => /^V\d+$/.test(m.id));
    const diagonals = project.members.filter((m) => /^D[AB]\d+$/.test(m.id));

    // One 1 m panel per road member, a vertical at every interior station and
    // X diagonals (both directions) in every interior panel.
    expect(verticals).toHaveLength(23);
    expect(diagonals).toHaveLength(46);

    for (const member of [...verticals, ...diagonals]) {
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      // Every web member ties a road node to a top chord node.
      const ys = [a.y, b.y];
      expect(Math.min(...ys)).toBe(0);
      expect(Math.max(...ys)).toBeGreaterThan(0);
    }
  });

  test("passes the live validator without errors", () => {
    const report = validateProject(project);
    expect(report.errors).toEqual([]);
    expect(report.isValid).toBe(true);
  });

  test("uses one S355 steel material for every member via families", () => {
    const material = findMaterial("steel-S355");
    expect(material).toBeDefined();
    const familyById = new Map(project.families.map((f) => [f.id, f] as const));
    expect(
      project.members.every((m) => familyById.get(m.familyId)?.materialId === "steel-S355"),
    ).toBe(true);
  });

  test("uses different section shapes with biggest top chord, medium road and smaller web", () => {
    const familyById = new Map(project.families.map((f) => [f.id, f] as const));
    const sectionOfMember = (member: (typeof project.members)[number]) =>
      findSectionType(familyById.get(member.familyId)!.sectionTypeId)!;
    const byId = new Map(project.members.map((m) => [m.id, m]));
    const sectionOf = (id: string) => sectionOfMember(byId.get(id)!);

    const shapes = new Set(project.members.map((m) => sectionOfMember(m).shape));
    expect(shapes.size).toBeGreaterThanOrEqual(2);
    expect(shapes.has("I")).toBe(true);
    expect(shapes.has("RHS")).toBe(true);

    const topChord = sectionOf("MT0");
    const road = sectionOf("MR0");
    const vertical = sectionOf("V1");
    const diagonal = sectionOf("DA0");

    expect(topChord.id).toBe("HEB300");
    expect(road.id).toBe("HEB200");
    expect(vertical.A).toBeLessThan(road.A);
    expect(vertical.A).toBeLessThan(topChord.A);
    expect(diagonal.shape).toBe("RHS");
    expect(diagonal.A).toBeLessThan(topChord.A);

    const topFamily = familyById.get(byId.get("MT0")!.familyId)!;
    expect(topFamily.name).toBe("Top chord");
  });

  test("carries a heavy flat road load and a midspan point load", () => {
    const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
    const roadMembers = project.members.filter((m) => m.id.startsWith("MR"));
    const roadLoads = project.members.filter((m) => m.load);
    const nodalLoads = project.nodes.filter((n) => n.load);

    expect(roadLoads).toHaveLength(roadMembers.length);
    expect(nodalLoads).toHaveLength(1);

    // The flat road load acts downwards.
    for (const member of roadLoads) {
      const load = member.load!;
      expect(load.q).toBe(8000);
      expect(load.angle).toBe(-90);
      expect(load.distribution).toBe("uniform");
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      // Flat road: both ends at y = 0.
      expect(a.y).toBe(0);
      expect(b.y).toBe(0);
    }

    // Point load sits at midspan on the top chord.
    const topNode = nodalLoads[0]!;
    expect(topNode.id).toBe("T12");
    expect(topNode.x).toBe(12);
    expect(topNode.y).toBeGreaterThan(0);
    expect(topNode.load!.fx).toBe(0);
    expect(topNode.load!.mz).toBe(0);
    expect(topNode.load!.fy).toBe(-20000);
  });

  test("is stable, solves in equilibrium and passes all indicative checks", () => {
    const result = analyzeProject(project);
    expect(result.reactions).toHaveLength(2);
    expect(result.displacements).toHaveLength(project.nodes.length);
    expect(Number.isFinite(result.maxDisplacement)).toBe(true);
    for (const reaction of result.reactions) {
      expect(Number.isFinite(reaction.fx)).toBe(true);
      expect(Number.isFinite(reaction.fy)).toBe(true);
    }

    const totalVertical = result.reactions.reduce((sum, r) => sum + r.fy, 0);
    expect(totalVertical).toBeCloseTo(totalAppliedVerticalLoad(project), 1);

    const checks = computeIndicativeChecks(project, result);
    expect(checks.allStressOk).toBe(true);
    expect(checks.allDeflectionOk).toBe(true);
    expect(checks.maxUtilization).toBeLessThan(1);
  });
});
