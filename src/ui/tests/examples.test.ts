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

function orient(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
): number {
  return (p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x);
}

/** Proper geometric crossing of two segments (shared end nodes excluded). */
function segmentsCross(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < -1e-12 && o3 * o4 < -1e-12;
}

/** Pairs of members that cross geometrically or duplicate the same two nodes. */
function memberPairProblems(project: Project): string[] {
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const problems: string[] = [];
  for (let i = 0; i < project.members.length; i++) {
    for (let j = i + 1; j < project.members.length; j++) {
      const mi = project.members[i]!;
      const mj = project.members[j]!;
      const share = [mi.nodeI, mi.nodeJ].some((id) => id === mj.nodeI || id === mj.nodeJ);
      if (share) continue;
      if ((mi.nodeI === mj.nodeJ && mi.nodeJ === mj.nodeI) || (mi.nodeI === mj.nodeI && mi.nodeJ === mj.nodeJ)) {
        problems.push(`duplicate ${mi.id}/${mj.id}`);
        continue;
      }
      const a = nodeById.get(mi.nodeI)!;
      const b = nodeById.get(mi.nodeJ)!;
      const c = nodeById.get(mj.nodeI)!;
      const d = nodeById.get(mj.nodeJ)!;
      if (segmentsCross(a, b, c, d)) problems.push(`crossing ${mi.id}/${mj.id}`);
    }
  }
  return problems;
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

describe("deck truss bridge example (bottom chord only)", () => {
  const project = deckBridgeExample.create();
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const familyById = new Map(project.families.map((f) => [f.id, f] as const));
  const byId = new Map(project.members.map((m) => [m.id, m]));
  const sectionOf = (id: string) =>
    findSectionType(familyById.get(byId.get(id)!.familyId)!.sectionTypeId)!;

  test("is simplified: 24 nodes, 47 members, exactly 2 supports", () => {
    expect(project.nodes).toHaveLength(24);
    expect(project.members).toHaveLength(47);
    expect(new Set(project.nodes.map((n) => n.id)).size).toBe(project.nodes.length);
    expect(new Set(project.members.map((m) => m.id)).size).toBe(project.members.length);

    const supportedNodes = project.nodes.filter((n) => n.support);
    expect(supportedNodes.map((n) => n.support)).toEqual(["pin", "roller"]);
    for (const node of supportedNodes) {
      expect(node.y).toBe(0);
    }
  });

  test("has a road at y = 0 and a curved bottom chord below it — nothing above the road", () => {
    const road = project.members.filter((m) => m.id.startsWith("MR"));
    const bottom = project.members.filter((m) => m.id.startsWith("MB"));

    expect(road).toHaveLength(12);
    expect(bottom).toHaveLength(12);
    expect(road[0]!.nodeI).toBe("S0");
    expect(road[road.length - 1]!.nodeJ).toBe("S12");
    expect(bottom[0]!.nodeI).toBe("S0");
    expect(bottom[bottom.length - 1]!.nodeJ).toBe("S12");
    for (const chain of [road, bottom]) {
      for (let i = 0; i < chain.length - 1; i++) {
        expect(chain[i]!.nodeJ).toBe(chain[i + 1]!.nodeI);
      }
    }

    // Road is straight and flat at y = 0.
    for (const member of road) {
      expect(nodeById.get(member.nodeI)!.y).toBe(0);
      expect(nodeById.get(member.nodeJ)!.y).toBe(0);
    }

    // Bottom chord hangs below the road and is quasi-curved.
    const interiorBottomY = bottom.slice(0, -1).map((m) => nodeById.get(m.nodeJ)!.y);
    expect(Math.max(...interiorBottomY)).toBeLessThan(0);
    expect(new Set(interiorBottomY).size).toBeGreaterThan(2);

    // Bottom chord only: no node and no chord above the road deck.
    expect(Math.max(...project.nodes.map((n) => n.y))).toBe(0);
    expect(project.members.filter((m) => /^MT|^MM/.test(m.id))).toHaveLength(0);
  });

  test("has a standard frame of verticals and non-crossing diagonals between road and bottom chord", () => {
    const verticals = project.members.filter((m) => /^V\d+$/.test(m.id));
    const diagonals = project.members.filter((m) => /^D\d+$/.test(m.id));

    expect(verticals).toHaveLength(11);
    expect(diagonals).toHaveLength(12);

    for (const member of verticals) {
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      // Verticals connect a road node (y = 0) to a bottom chord node (y < 0).
      expect(a.x).toBe(b.x);
      expect(a.y).toBe(0);
      expect(b.y).toBeLessThan(0);
    }
    for (const member of diagonals) {
      const ys = [nodeById.get(member.nodeI)!.y, nodeById.get(member.nodeJ)!.y];
      expect(Math.max(...ys)).toBe(0);
      expect(Math.min(...ys)).toBeLessThan(0);
    }

    // No crossing and no overlapping members anywhere in the model.
    expect(memberPairProblems(project)).toEqual([]);
  });


  test("uses biggest bottom chord, medium road and smaller web sections (all S355)", () => {
    const bottomChord = sectionOf("MB0");
    const road = sectionOf("MR0");
    const vertical = sectionOf("V1");
    const diagonal = sectionOf("D0");

    expect(bottomChord.id).toBe("HEB300");
    expect(road.id).toBe("HEB200");
    expect(vertical.id).toBe("HEA100");
    expect(diagonal.shape).toBe("RHS");

    expect(bottomChord.shape).toBe("I");
    expect(bottomChord.A).toBeGreaterThan(road.A);
    expect(vertical.A).toBeLessThan(road.A);
    expect(diagonal.A).toBeLessThan(bottomChord.A);

    const bottomFamily = familyById.get(byId.get("MB0")!.familyId)!;
    expect(bottomFamily.name).toBe("Bottom chord");
    expect(bottomFamily.materialId).toBe("steel-S355");
    expect(
      project.members.every((m) => familyById.get(m.familyId)?.materialId === "steel-S355"),
    ).toBe(true);
  });

  test("carries an 8 kN/m road load and a hanging midspan load on the bottom chord", () => {
    const roadMembers = project.members.filter((m) => m.id.startsWith("MR"));
    const roadLoads = project.members.filter((m) => m.load);
    const nodalLoads = project.nodes.filter((n) => n.load);

    expect(roadLoads).toHaveLength(roadMembers.length);
    expect(nodalLoads).toHaveLength(1);

    for (const member of roadLoads) {
      const load = member.load!;
      expect(load.q).toBe(8000);
      expect(load.angle).toBe(-90);
      expect(load.distribution).toBe("uniform");
      expect(member.id.startsWith("MR")).toBe(true);
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      expect(a.y).toBe(0);
      expect(b.y).toBe(0);
    }

    const bottomNode = nodalLoads[0]!;
    expect(bottomNode.id).toBe("B6");
    expect(bottomNode.x).toBe(12);
    expect(bottomNode.y).toBeLessThan(0);
    expect(bottomNode.load!.fx).toBe(0);
    expect(bottomNode.load!.mz).toBe(0);
    expect(bottomNode.load!.fy).toBe(-30000);
  });

  test("passes the live validator, solves in equilibrium and passes all indicative checks", () => {
    const report = validateProject(project);
    expect(report.errors).toEqual([]);
    expect(report.isValid).toBe(true);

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


describe("through truss bridge example (intermediate + top chord)", () => {
  const project = trussBridgeExample.create();
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const familyById = new Map(project.families.map((f) => [f.id, f] as const));
  const byId = new Map(project.members.map((m) => [m.id, m]));
  const sectionOf = (id: string) =>
    findSectionType(familyById.get(byId.get(id)!.familyId)!.sectionTypeId)!;

  test("is simplified: 35 nodes, 82 members, exactly 2 supports", () => {
    expect(project.nodes).toHaveLength(35);
    expect(project.members).toHaveLength(82);
    expect(new Set(project.nodes.map((n) => n.id)).size).toBe(project.nodes.length);
    expect(new Set(project.members.map((m) => m.id)).size).toBe(project.members.length);

    const supportedNodes = project.nodes.filter((n) => n.support);
    expect(supportedNodes.map((n) => n.support)).toEqual(["pin", "roller"]);
    for (const node of supportedNodes) {
      expect(node.y).toBe(0);
    }
  });

  test("has a flat road and two curved chords above it: intermediate and top", () => {
    const road = project.members.filter((m) => m.id.startsWith("MR"));
    const middle = project.members.filter((m) => m.id.startsWith("MM"));
    const top = project.members.filter((m) => m.id.startsWith("MT"));

    expect(road).toHaveLength(12);
    expect(middle).toHaveLength(12);
    expect(top).toHaveLength(12);

    // All three lines run end-to-end from S0 to S12.
    for (const chain of [road, middle, top]) {
      expect(chain[0]!.nodeI).toBe("S0");
      expect(chain[chain.length - 1]!.nodeJ).toBe("S12");
      for (let i = 0; i < chain.length - 1; i++) {
        expect(chain[i]!.nodeJ).toBe(chain[i + 1]!.nodeI);
      }
    }

    // The road is straight and flat at y = 0.
    for (const member of road) {
      expect(nodeById.get(member.nodeI)!.y).toBe(0);
      expect(nodeById.get(member.nodeJ)!.y).toBe(0);
    }

    // Intermediate chord sits between the road and the top chord at every
    // interior station; both chords are quasi-curved above the road.
    const middleHeights: number[] = [];
    for (let i = 1; i < 12; i++) {
      const m = nodeById.get(`M${i}`)!;
      const t = nodeById.get(`T${i}`)!;
      expect(m.y).toBeGreaterThan(0);
      expect(t.y).toBeGreaterThan(m.y);
      middleHeights.push(m.y);
    }
    expect(new Set(middleHeights).size).toBeGreaterThan(2);
  });

  test("has frames between road and intermediate chord, and between intermediate chord and top chord, without crossings", () => {
    const verticalsLow = project.members.filter((m) => /^VR\d+$/.test(m.id));
    const verticalsHigh = project.members.filter((m) => /^VT\d+$/.test(m.id));
    const diagonalsLow = project.members.filter((m) => /^DR\d+$/.test(m.id));
    const diagonalsHigh = project.members.filter((m) => /^DT\d+$/.test(m.id));

    // A vertical at every interior station in both tiers.
    expect(verticalsLow).toHaveLength(11);
    expect(verticalsHigh).toHaveLength(11);
    // One alternating diagonal per panel in each tier.
    expect(diagonalsLow).toHaveLength(12);
    expect(diagonalsHigh).toHaveLength(12);

    // Node level: "S" = support, "R" = road, "M" = intermediate, "T" = top.
    const level = (id: string) => id[0]!;
    const levelSet = (member: { nodeI: string; nodeJ: string }) =>
      [level(member.nodeI), level(member.nodeJ)].sort().join("");

    for (const member of verticalsLow) {
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      // Same station, road (y = 0) below intermediate chord.
      expect(a.x).toBe(b.x);
      expect(levelSet(member)).toBe("MR");
      expect(Math.min(a.y, b.y)).toBe(0);
    }
    for (const member of verticalsHigh) {
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      // Same station, intermediate chord below top chord.
      expect(a.x).toBe(b.x);
      expect(levelSet(member)).toBe("MT");
      expect(Math.min(a.y, b.y)).toBeGreaterThan(0);
    }
    for (const member of diagonalsLow) {
      // Road (or support) to intermediate chord.
      const levels = levelSet(member);
      expect(levels === "MR" || levels === "MS").toBe(true);
      expect(Math.min(nodeById.get(member.nodeI)!.y, nodeById.get(member.nodeJ)!.y)).toBe(0);
    }
    for (const member of diagonalsHigh) {
      // Intermediate chord (or support) to top chord.
      const levels = levelSet(member);
      expect(levels === "MT" || levels === "ST").toBe(true);
      expect(Math.max(nodeById.get(member.nodeI)!.y, nodeById.get(member.nodeJ)!.y)).toBeGreaterThan(
        0,
      );
    }

    // No crossing and no overlapping members anywhere in the model.
    expect(memberPairProblems(project)).toEqual([]);
  });


  test("uses biggest top chord, intermediate chord, medium road and smaller web sections (all S355)", () => {
    const topChord = sectionOf("MT0");
    const intermediate = sectionOf("MM0");
    const road = sectionOf("MR0");
    const vertical = sectionOf("VR1");
    const diagonal = sectionOf("DR0");

    expect(topChord.id).toBe("HEB300");
    expect(intermediate.id).toBe("HEA240");
    expect(road.id).toBe("HEB200");
    expect(vertical.id).toBe("HEA100");
    expect(diagonal.shape).toBe("RHS");

    expect(topChord.shape).toBe("I");
    expect(topChord.A).toBeGreaterThan(intermediate.A);
    expect(intermediate.A).toBeGreaterThan(vertical.A);
    expect(vertical.A).toBeLessThan(road.A);
    expect(diagonal.A).toBeLessThan(topChord.A);

    const topFamily = familyById.get(byId.get("MT0")!.familyId)!;
    const midFamily = familyById.get(byId.get("MM0")!.familyId)!;
    expect(topFamily.name).toBe("Top chord");
    expect(midFamily.name).toBe("Intermediate chord");
    expect(
      project.members.every((m) => familyById.get(m.familyId)?.materialId === "steel-S355"),
    ).toBe(true);
  });

  test("carries an 8 kN/m road load and a midspan point load on the top chord", () => {
    const roadMembers = project.members.filter((m) => m.id.startsWith("MR"));
    const roadLoads = project.members.filter((m) => m.load);
    const nodalLoads = project.nodes.filter((n) => n.load);

    expect(roadLoads).toHaveLength(roadMembers.length);
    expect(nodalLoads).toHaveLength(1);

    for (const member of roadLoads) {
      const load = member.load!;
      expect(load.q).toBe(8000);
      expect(load.angle).toBe(-90);
      expect(load.distribution).toBe("uniform");
      expect(member.id.startsWith("MR")).toBe(true);
      const a = nodeById.get(member.nodeI)!;
      const b = nodeById.get(member.nodeJ)!;
      expect(a.y).toBe(0);
      expect(b.y).toBe(0);
    }

    const topNode = nodalLoads[0]!;
    expect(topNode.id).toBe("T6");
    expect(topNode.x).toBe(12);
    expect(topNode.y).toBeGreaterThan(0);
    expect(topNode.load!.fx).toBe(0);
    expect(topNode.load!.mz).toBe(0);
    expect(topNode.load!.fy).toBe(-20000);
  });

  test("passes the live validator, solves in equilibrium and passes all indicative checks", () => {
    const report = validateProject(project);
    expect(report.errors).toEqual([]);
    expect(report.isValid).toBe(true);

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

