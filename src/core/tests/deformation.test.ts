import { describe, expect, test } from "bun:test";
import {
  maxInterpolatedDisplacement,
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

  test("deformationScale scales positions but not reported displacements", () => {
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -10000);
    const result = analyzeProject(p);
    const unit = sampleMemberDeformation(p, result, p.members[0]!, 1)!;
    const scaled = sampleMemberDeformation(p, result, p.members[0]!, 50)!;

    expect(scaled[10]!.y).toBeCloseTo(unit[10]!.y * 50, 9);
    expect(scaled[10]!.uy).toBeCloseTo(unit[10]!.uy, 12);
  });
});
