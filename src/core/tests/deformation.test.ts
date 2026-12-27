import { describe, expect, test } from "bun:test";
import {
  maxInterpolatedDisplacement,
  memberTransverseDisplacement,
  sampleMemberDeformation,
} from "../model/deformation.ts";
import { analyzeProject } from "../../solver/analyze.ts";
import { addUdl, cantilever, simplySupportedBeam } from "../../test/fixtures.ts";

describe("deformed shape interpolation", () => {
  test("simply supported beam under UDL bends between zero-translation nodes", () => {
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -10000);
    const result = analyzeProject(p);
    const member = p.members[0]!;
    const points = sampleMemberDeformation(p, result, member, 1)!;

    expect(points).toHaveLength(21);
    // End points coincide with the supported nodes (zero translation).
    expect(points[0]!.y).toBeCloseTo(0, 9);
    expect(points[points.length - 1]!.y).toBeCloseTo(0, 9);
    // Midspan sags downward even though both nodal translations are zero.
    expect(points[10]!.y).toBeLessThan(0);
    expect(points[10]!.uy).toBeCloseTo(points[10]!.y, 9);
    expect(maxInterpolatedDisplacement(p, result)).toBeGreaterThan(0);
  });

  test("cantilever deflection grows from zero at the fixed support to the tip", () => {
    const p = cantilever(3);
    addUdl(p, "m1", -5000);
    const result = analyzeProject(p);
    const points = sampleMemberDeformation(p, result, p.members[0]!, 1)!;
    const tip = points[points.length - 1]!;

    expect(points[0]!.uy).toBeCloseTo(0, 9);
    // Near the clamped end the deflection is negligible compared with the tip.
    expect(Math.abs(points[1]!.uy)).toBeLessThan(Math.abs(tip.uy) / 100);
    expect(tip.uy).toBeLessThan(0);
  });

  test("inclined member rotates local deflection back into global axes", () => {
    const p = cantilever(5);
    // Reuse the cantilever fixture but place its tip on a 3-4-5 incline.
    p.nodes[1]!.x = 3;
    p.nodes[1]!.y = 4;
    addUdl(p, "m1", -5000);
    const result = analyzeProject(p);
    const points = sampleMemberDeformation(p, result, p.members[0]!, 1)!;
    const tip = points[points.length - 1]!;

    // Zero at the fixed end and non-zero at the tip.
    expect(points[0]!.ux).toBeCloseTo(0, 9);
    expect(points[0]!.uy).toBeCloseTo(0, 9);
    expect(Math.hypot(tip.ux, tip.uy)).toBeGreaterThan(0);
    // The deformed tip x/y contain the original geometry plus displacement.
    expect(tip.x).toBeCloseTo(3 + tip.ux, 9);
    expect(tip.y).toBeCloseTo(4 + tip.uy, 9);
  });

  test("uses the stored exact displacement field when available", () => {
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -10000);
    const result = analyzeProject(p);
    const E = 210e9;
    const Iz = 3.692e-5;
    const exactMidspan = -(5 * 10000 * 4 ** 4) / (384 * E * Iz);
    const points = sampleMemberDeformation(p, result, p.members[0]!, 1)!;
    expect(points[10]!.uy).toBeCloseTo(exactMidspan, 9);
  });

  test("falls back to Hermite interpolation for older saved results", () => {
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -10000);
    const result = analyzeProject(p);
    for (const member of result.members) delete member.displacement;
    const points = sampleMemberDeformation(p, result, p.members[0]!, 1)!;
    expect(points).toHaveLength(21);
    expect(points[10]!.uy).toBeLessThan(0);
    // The fallback cubic is exact at the supports.
    expect(points[0]!.uy).toBeCloseTo(0, 9);
    expect(points[20]!.uy).toBeCloseTo(0, 9);
  });

  test("deformationScale scales positions but not reported displacements", () => {
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -10000);
    const result = analyzeProject(p);
    const unit = sampleMemberDeformation(p, result, p.members[0]!, 1)!;
    const scaled = sampleMemberDeformation(p, result, p.members[0]!, 50)!;

    expect(scaled[10]!.y).toBeCloseTo(unit[10]!.y * 50, 9);
    expect(scaled[10]!.uy).toBeCloseTo(unit[10]!.uy, 12);
  });

  test("signed transverse displacement follows the member normal", () => {
    const i = { x: 0, y: 0 };
    const j = { x: 4, y: 0 };
    // Left normal of a horizontal I→J member points up (+Y).
    expect(memberTransverseDisplacement(i, j, 0, -0.01)).toBeCloseTo(-0.01, 12);
    expect(memberTransverseDisplacement(i, j, 0, 0.01)).toBeCloseTo(0.01, 12);
    // Pure axial displacement does not contribute to the transverse component.
    expect(memberTransverseDisplacement(i, j, 0.02, 0)).toBeCloseTo(0, 12);
    // Inclined 3-4-5 member: normal = (-4/5, 3/5).
    const inclinedJ = { x: 3, y: 4 };
    expect(memberTransverseDisplacement(i, inclinedJ, -0.8 * 0.01, 0.6 * 0.01)).toBeCloseTo(
      0.01,
      12,
    );
    // Coincident nodes give zero instead of NaN.
    expect(memberTransverseDisplacement(i, i, 0.01, 0.01)).toBe(0);
  });
});
