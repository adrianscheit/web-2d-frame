import { describe, expect, test } from "bun:test";
import { bucklingReduction, computeIndicativeChecks } from "../checks/indicative.ts";
import { analyzeProject } from "../../solver/analyze.ts";
import {
  addMember,
  addNode,
  addNodalLoad,
  addSupport,
  addUdl,
  cantilever,
  makeProject,
  simplySupportedBeam,
  STEEL,
} from "../../test/fixtures.ts";

describe("computeIndicativeChecks", () => {
  test("computes positive utilization for a loaded cantilever", () => {
    const p = cantilever(3);
    addNodalLoad(p, "n2", 0, -1000);
    const result = analyzeProject(p);
    const checks = computeIndicativeChecks(p, result);

    expect(checks.members).toHaveLength(1);
    const check = checks.members[0]!;
    expect(check.utilization).toBeGreaterThan(0);
    expect(check.axialStress).toBeGreaterThanOrEqual(0);
    expect(check.bendingStress).toBeGreaterThan(0);
    expect(check.strength).toBeCloseTo(235e6, 0);
    expect(checks.maxUtilization).toBeCloseTo(check.utilization, 12);
  });

  test("deflection check uses L/250", () => {
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -1000);
    const result = analyzeProject(p);
    const checks = computeIndicativeChecks(p, result);
    const check = checks.members[0]!;
    expect(check.deflectionLimit).toBeCloseTo(4 / 250, 12);
    // End nodes have zero translation, but the member bends in between, so the
    // interpolated maximum deflection is non-zero and still below L/250.
    expect(check.maxDeflection).toBeGreaterThan(0);
    expect(check.deflectionOk).toBe(true);
  });

  test("flags excessive deflection when a node moves beyond L/250", () => {
    const p = cantilever(3);
    // Very large load on a slender member -> large tip deflection.
    addNodalLoad(p, "n2", 0, -1e7);
    const result = analyzeProject(p);
    const checks = computeIndicativeChecks(p, result);
    expect(checks.members[0]!.deflectionOk).toBe(false);
    expect(checks.allDeflectionOk).toBe(false);
  });

  test("applies an EC3 buckling reduction to a slender compression column", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 0, 5);
    addMember(p, "m1", "n1", "n2", STEEL, "HEA100");
    addSupport(p, "n1", "fixed");
    addNodalLoad(p, "n2", 0, -50000);
    const result = analyzeProject(p);
    const check = computeIndicativeChecks(p, result).members[0]!;

    // HEA100: A = 2.12e-3 m², Iz = 3.49e-6 m⁴, E = 210 GPa, fy = 235 MPa, L = 5 m.
    const radius = Math.sqrt(3.49e-6 / 2.12e-3);
    const lambdaBar = 5 / radius / (Math.PI * Math.sqrt(210e9 / 235e6));
    expect(check.bucklingChi).toBeDefined();
    expect(check.bucklingChi!).toBeLessThan(0.6);
    expect(check.bucklingChi!).toBeCloseTo(bucklingReduction(lambdaBar, 0.21), 10);
    expect(check.bucklingUtilization!).toBeGreaterThan(check.stressUtilization);
    expect(check.utilization).toBeCloseTo(check.bucklingUtilization!, 12);
  });

  test("does not reduce stocky compression members and ignores tension members", () => {
    // Stocky column: chi clamps to 1.
    const stocky = makeProject();
    addNode(stocky, "n1", 0, 0);
    addNode(stocky, "n2", 0, 0.5);
    addMember(stocky, "m1", "n1", "n2", STEEL, "HEA200");
    addSupport(stocky, "n1", "fixed");
    addNodalLoad(stocky, "n2", 0, -50000);
    const stockyCheck = computeIndicativeChecks(stocky, analyzeProject(stocky)).members[0]!;
    expect(stockyCheck.bucklingChi).toBeCloseTo(1, 10);
    expect(stockyCheck.utilization).toBeCloseTo(stockyCheck.stressUtilization, 12);

    // Tension member: buckling does not apply.
    const tension = cantilever(2);
    addNodalLoad(tension, "n2", 10000, 0);
    const tensionCheck = computeIndicativeChecks(tension, analyzeProject(tension)).members[0]!;
    expect(tensionCheck.bucklingChi).toBeUndefined();
    expect(tensionCheck.bucklingUtilization).toBeUndefined();
    expect(tensionCheck.utilization).toBeCloseTo(tensionCheck.stressUtilization, 12);
  });
});
