import { describe, expect, test } from "bun:test";
import { computeIndicativeChecks } from "../checks/indicative.ts";
import { analyzeProject } from "../../solver/analyze.ts";
import { addNodalLoad, cantilever, simplySupportedBeam, addUdl } from "../../test/fixtures.ts";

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
});
