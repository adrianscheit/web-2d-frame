import { describe, expect, test } from "bun:test";
import { analyzeProject } from "../analyze.ts";
import { SolverError } from "../errors.ts";
import {
  addMember,
  addNodalLoad,
  addNode,
  addSupport,
  addUdl,
  cantilever,
  makeProject,
  simplySupportedBeam,
} from "../../test/fixtures.ts";

const E = 210e9;
const A = 5.38e-3;
const Iz = 3.692e-5;
const EI = E * Iz;
const EA = E * A;

describe("analyzeProject — simply supported beam", () => {
  test("UDL: reactions, midspan moment and end rotation match analytical values", () => {
    const L = 4;
    const w = 10000; // N/m downward
    const p = simplySupportedBeam(L);
    addUdl(p, "m1", -w);

    const result = analyzeProject(p);
    const reactionByNode = new Map(result.reactions.map((r) => [r.nodeId, r]));

    expect(reactionByNode.get("n1")!.fy).toBeCloseTo((w * L) / 2, 3);
    expect(reactionByNode.get("n2")!.fy).toBeCloseTo((w * L) / 2, 3);
    expect(reactionByNode.get("n1")!.fx).toBeCloseTo(0, 6);

    const member = result.members[0]!;
    expect(member.maxAbsMoment).toBeCloseTo((w * L * L) / 8, 2);
    // End rotation θ = wL³ / (24 EI), clockwise at the left support.
    const expectedTheta = (w * L ** 3) / (24 * EI);
    const d1 = result.displacements.find((d) => d.nodeId === "n1")!;
    const d2 = result.displacements.find((d) => d.nodeId === "n2")!;
    expect(Math.abs(d1.rz)).toBeCloseTo(expectedTheta, 6);
    expect(Math.abs(d2.rz)).toBeCloseTo(expectedTheta, 6);
    expect(Math.sign(d1.rz)).toBe(-Math.sign(d2.rz));
  });

  test("point load at midspan: reactions and moment match P·L/4", () => {
    const L = 4;
    const P = 1000;
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", L / 2, 0);
    addNode(p, "n3", L, 0);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addSupport(p, "n1", "pin");
    addSupport(p, "n3", "roller");
    addNodalLoad(p, "n2", 0, -P);

    const result = analyzeProject(p);
    const reactionByNode = new Map(result.reactions.map((r) => [r.nodeId, r]));
    expect(reactionByNode.get("n1")!.fy).toBeCloseTo(P / 2, 6);
    expect(reactionByNode.get("n3")!.fy).toBeCloseTo(P / 2, 6);

    const maxMoment = Math.max(...result.members.map((m) => m.maxAbsMoment));
    expect(maxMoment).toBeCloseTo((P * L) / 4, 4);
    // Midspan deflection PL³/(48EI)
    const mid = result.displacements.find((d) => d.nodeId === "n2")!;
    expect(mid.uy).toBeCloseTo(-(P * L ** 3) / (48 * EI), 6);
  });
});

describe("analyzeProject — cantilever", () => {
  test("tip point load: deflection, rotation, reactions and moment", () => {
    const L = 3;
    const P = 1000;
    const p = cantilever(L);
    addNodalLoad(p, "n2", 0, -P);

    const result = analyzeProject(p);
    const tip = result.displacements.find((d) => d.nodeId === "n2")!;
    expect(tip.uy).toBeCloseTo(-(P * L ** 3) / (3 * EI), 6);
    expect(tip.rz).toBeCloseTo(-(P * L ** 2) / (2 * EI), 6);

    const reaction = result.reactions.find((r) => r.nodeId === "n1")!;
    expect(reaction.fy).toBeCloseTo(P, 6);
    expect(reaction.mz).toBeCloseTo(P * L, 4);

    const member = result.members[0]!;
    expect(member.maxAbsMoment).toBeCloseTo(P * L, 4);
    expect(member.maxAbsShear).toBeCloseTo(P, 6);
  });

  test("UDL: tip deflection and fixed-end moment", () => {
    const L = 2;
    const w = 5000;
    const p = cantilever(L);
    addUdl(p, "m1", -w);

    const result = analyzeProject(p);
    const tip = result.displacements.find((d) => d.nodeId === "n2")!;
    expect(tip.uy).toBeCloseTo(-(w * L ** 4) / (8 * EI), 6);

    const reaction = result.reactions.find((r) => r.nodeId === "n1")!;
    expect(reaction.fy).toBeCloseTo(w * L, 4);
    expect(reaction.mz).toBeCloseTo((w * L ** 2) / 2, 3);
    expect(result.members[0]!.maxAbsMoment).toBeCloseTo((w * L ** 2) / 2, 3);
  });
});

describe("analyzeProject — non-uniform distributed loads", () => {
  test("triangular-start load: moment diagram integrates the varying load exactly", () => {
    const L = 4;
    const q0 = 10000; // N/m at node I, tapering to 0 at node J
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", L, 0);
    addMember(p, "m1", "n1", "n2");
    addSupport(p, "n1", "fixed");
    p.members.find((m) => m.id === "m1")!.load = {
      q: q0,
      angle: -90,
      distribution: "triangular-start",
    };

    const result = analyzeProject(p);
    const member = result.members[0]!;
    const momentAt = (s: number): number => {
      const point = member.moment.find((pt) => Math.abs(pt.s - s) < 1e-9)!;
      return point.value;
    };

    // Fixed end: -q0·L²/6, free end: 0, midspan: -q0·L²/48.
    expect(momentAt(0)).toBeCloseTo(-(q0 * L * L) / 6, 2);
    expect(momentAt(L / 2)).toBeCloseTo(-(q0 * L * L) / 48, 2);
    expect(momentAt(L)).toBeCloseTo(0, 4);

    const shearAtEnd = member.shear[member.shear.length - 1]!.value;
    expect(shearAtEnd).toBeCloseTo(0, 4);
    expect(result.reactions[0]!.fy).toBeCloseTo((q0 * L) / 2, 3);
  });
});

describe("analyzeProject — axial behaviour", () => {
  test("axial bar elongates PL/(EA) and carries axial force P", () => {
    const L = 2;
    const P = 100000;
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", L, 0);
    addMember(p, "m1", "n1", "n2");
    addSupport(p, "n1", "fixed");
    addNodalLoad(p, "n2", P, 0);

    const result = analyzeProject(p);
    const tip = result.displacements.find((d) => d.nodeId === "n2")!;
    expect(tip.ux).toBeCloseTo((P * L) / EA, 9);

    const reaction = result.reactions.find((r) => r.nodeId === "n1")!;
    expect(reaction.fx).toBeCloseTo(-P, 4);

    const member = result.members[0]!;
    expect(member.maxAbsAxial).toBeCloseTo(P, 3);
    expect(member.axial[0]!.value).toBeCloseTo(P, 3);
  });
});

describe("analyzeProject — rigid connection groups", () => {
  function twoSpanBeam(withHinge: boolean) {
    const L = 4;
    const w = 10000;
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", L, 0);
    addNode(p, "n3", 2 * L, 0);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addSupport(p, "n1", "pin");
    addSupport(p, "n2", "pin");
    addSupport(p, "n3", "roller");
    addUdl(p, "m1", -w);
    addUdl(p, "m2", -w);
    if (withHinge) {
      p.nodes.find((n) => n.id === "n2")!.rigidGroups = [["m1"], ["m2"]];
    }
    return { p, L, w };
  }

  test("continuous beam (default rigid group) has hogging moment at middle support", () => {
    const { p, L, w } = twoSpanBeam(false);
    const result = analyzeProject(p);
    const reactionByNode = new Map(result.reactions.map((r) => [r.nodeId, r]));
    expect(reactionByNode.get("n1")!.fy).toBeCloseTo((3 / 8) * w * L, 2);
    expect(reactionByNode.get("n2")!.fy).toBeCloseTo((10 / 8) * w * L, 2);
    expect(reactionByNode.get("n3")!.fy).toBeCloseTo((3 / 8) * w * L, 2);

    const m1 = result.members.find((m) => m.memberId === "m1")!;
    expect(m1.moment[m1.moment.length - 1]!.value).toBeCloseTo(-(w * L * L) / 8, 1);
  });

  test("hinge at middle support splits rotation into independent groups", () => {
    const { p, L, w } = twoSpanBeam(true);
    const result = analyzeProject(p);
    const reactionByNode = new Map(result.reactions.map((r) => [r.nodeId, r]));
    expect(reactionByNode.get("n1")!.fy).toBeCloseTo((w * L) / 2, 2);
    expect(reactionByNode.get("n2")!.fy).toBeCloseTo(w * L, 2);
    expect(reactionByNode.get("n3")!.fy).toBeCloseTo((w * L) / 2, 2);

    const m1 = result.members.find((m) => m.memberId === "m1")!;
    // Hinge: zero moment at the middle support.
    expect(m1.moment[m1.moment.length - 1]!.value).toBeCloseTo(0, 3);
    expect(m1.maxAbsMoment).toBeCloseTo((w * L * L) / 8, 2);
  });
});

describe("analyzeProject — self-weight", () => {
  test("self-weight adds density·A·g and is split equally by symmetric supports", () => {
    const L = 4;
    const p = simplySupportedBeam(L);
    p.options.solver.includeSelfWeight = true;
    p.options.solver.g = 9.81;

    const result = analyzeProject(p);
    const density = 7850;
    const totalWeight = density * A * 9.81 * L;
    const reactionByNode = new Map(result.reactions.map((r) => [r.nodeId, r]));
    expect(reactionByNode.get("n1")!.fy).toBeCloseTo(totalWeight / 2, 4);
    expect(reactionByNode.get("n2")!.fy).toBeCloseTo(totalWeight / 2, 4);
  });

  test("self-weight is omitted when disabled", () => {
    const p = simplySupportedBeam(4);
    p.options.solver.includeSelfWeight = false;
    const result = analyzeProject(p);
    for (const r of result.reactions) expect(r.fy).toBeCloseTo(0, 9);
  });
});

describe("analyzeProject — inclined member & equilibrium", () => {
  test("fixed inclined member reactions balance the applied tip load", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 4);
    addMember(p, "m1", "n1", "n2");
    addSupport(p, "n1", "fixed");
    addNodalLoad(p, "n2", 3000, -4000);

    const result = analyzeProject(p);
    const reaction = result.reactions.find((r) => r.nodeId === "n1")!;
    expect(reaction.fx).toBeCloseTo(-3000, 4);
    expect(reaction.fy).toBeCloseTo(4000, 4);
    // Moment about n1: -(r × F) = -(3·(-4000) - 4·3000) = 24000
    expect(reaction.mz).toBeCloseTo(24000, 2);
    expect(result.members[0]!.length).toBeCloseTo(5, 9);
  });
});

describe("analyzeProject — exact member displacements", () => {
  test("simply supported beam under UDL matches 5wL⁴/(384EI) at midspan", () => {
    const L = 4;
    const w = 10000;
    const p = simplySupportedBeam(L);
    addUdl(p, "m1", -w);
    const result = analyzeProject(p);
    const member = result.members[0]!;
    const displacement = member.displacement!;
    expect(displacement).toHaveLength(21);
    const mid = displacement[10]!;
    expect(mid.s).toBeCloseTo(L / 2, 12);
    expect(mid.uy).toBeCloseTo(-(5 * w * L ** 4) / (384 * EI), 9);
    expect(mid.ux).toBeCloseTo(0, 12);
    // Sampled end values/rotations match the nodal FE solution.
    const d1 = result.displacements.find((d) => d.nodeId === "n1")!;
    const d2 = result.displacements.find((d) => d.nodeId === "n2")!;
    expect(displacement[0]!.uy).toBeCloseTo(d1.uy, 12);
    expect(displacement[0]!.rz).toBeCloseTo(d1.rz, 9);
    expect(displacement[20]!.uy).toBeCloseTo(d2.uy, 12);
    expect(displacement[20]!.rz).toBeCloseTo(d2.rz, 9);
  });

  test("cantilever UDL matches analytical deflection at interior points", () => {
    const L = 2;
    const w = 5000;
    const p = cantilever(L);
    addUdl(p, "m1", -w);
    const result = analyzeProject(p);
    const displacement = result.members[0]!.displacement!;
    const x = displacement[5]!.s; // one quarter span (s = L/4)
    // v(x) = −w·x²·(6L² − 4Lx + x²) / (24EI)
    const expected = -(w * x * x * (6 * L * L - 4 * L * x + x * x)) / (24 * EI);
    expect(displacement[5]!.uy).toBeCloseTo(expected, 10);
    expect(displacement[20]!.uy).toBeCloseTo(-(w * L ** 4) / (8 * EI), 8);
  });

  test("triangular-start cantilever deflection matches analytical values", () => {
    const L = 4;
    const q0 = 10000;
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", L, 0);
    addMember(p, "m1", "n1", "n2");
    addSupport(p, "n1", "fixed");
    p.members.find((m) => m.id === "m1")!.load = {
      q: q0,
      angle: -90,
      distribution: "triangular-start",
    };
    const result = analyzeProject(p);
    const displacement = result.members[0]!.displacement!;
    // Tip deflection q0·L⁴/(30EI); midspan 49·q0·L⁴/(3840EI).
    // Precision is limited by the existing Simpson integration of the
    // consistent equivalent nodal loads for non-uniform distributions.
    expect(displacement[20]!.uy).toBeCloseTo(-(q0 * L ** 4) / (30 * EI), 6);
    expect(displacement[10]!.uy).toBeCloseTo(-(49 * q0 * L ** 4) / (3840 * EI), 6);
  });

  test("distributed axial load integrates to the exact bar elongation", () => {
    const L = 3;
    const q = 2000;
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", L, 0);
    addMember(p, "m1", "n1", "n2");
    addSupport(p, "n1", "fixed");
    p.members.find((m) => m.id === "m1")!.load = { q, angle: 0, distribution: "uniform" };
    const result = analyzeProject(p);
    const displacement = result.members[0]!.displacement!;
    expect(displacement[20]!.ux).toBeCloseTo((q * L * L) / (2 * EA), 10);
    expect(displacement[10]!.ux).toBeCloseTo((3 * q * L * L) / (8 * EA), 10);
    expect(displacement[20]!.uy).toBeCloseTo(0, 12);
  });
});

describe("analyzeProject — errors", () => {
  test("detects a mechanism (single pin support)", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2");
    addSupport(p, "n1", "pin");

    expect(() => analyzeProject(p)).toThrow(SolverError);
    try {
      analyzeProject(p);
    } catch (error) {
      expect((error as SolverError).code).toBe("MECHANISM");
    }
  });

  test("rejects a model with no members", () => {
    const p = makeProject();
    expect(() => analyzeProject(p)).toThrow(SolverError);
  });

  test("rejects unknown family references", () => {
    const p = simplySupportedBeam(4);
    p.members[0]!.familyId = "does-not-exist";
    expect(() => analyzeProject(p)).toThrow(SolverError);
  });

  test("rejects families with unknown material or section references", () => {
    const p = simplySupportedBeam(4);
    p.families[0]!.materialId = "does-not-exist";
    expect(() => analyzeProject(p)).toThrow(SolverError);

    const q = simplySupportedBeam(4);
    q.families[0]!.sectionTypeId = "does-not-exist";
    expect(() => analyzeProject(q)).toThrow(SolverError);
  });
});
