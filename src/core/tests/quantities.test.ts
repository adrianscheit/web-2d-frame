import { describe, expect, test } from "bun:test";
import { computeQuantitySummary } from "../model/quantities.ts";
import { addMember, addNode, makeProject } from "../../test/fixtures.ts";

describe("computeQuantitySummary", () => {
  test("returns empty totals for a project without members", () => {
    const summary = computeQuantitySummary(makeProject());
    expect(summary.sections).toHaveLength(0);
    expect(summary.materials).toHaveLength(0);
    expect(summary.memberCount).toBe(0);
    expect(summary.totalLength).toBe(0);
    expect(summary.totalMass).toBe(0);
  });

  test("sums length and mass per section for repeated members", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 0);
    addNode(p, "n3", 3, 4);
    addMember(p, "m1", "n1", "n2"); // 3 m, S235 + HEA200
    addMember(p, "m2", "n2", "n3"); // 4 m, S235 + HEA200

    const summary = computeQuantitySummary(p);
    expect(summary.memberCount).toBe(2);
    expect(summary.sections).toHaveLength(1);
    const section = summary.sections[0]!;
    expect(section.sectionName).toBe("HEA 200");
    expect(section.memberCount).toBe(2);
    expect(section.totalLength).toBeCloseTo(7, 12);
    // 7850 kg/m³ × 5.38e-3 m² × 7 m = 295.631 kg
    expect(section.totalMass).toBeCloseTo(295.631, 3);
    expect(section.rows).toHaveLength(1);
    expect(section.rows[0]!.materialName).toBe("S235");
    expect(summary.totalLength).toBeCloseTo(7, 12);
    expect(summary.totalMass).toBeCloseTo(295.631, 3);
    expect(summary.materials).toHaveLength(1);
    expect(summary.materials[0]!.materialName).toBe("S235");
    expect(summary.materials[0]!.memberCount).toBe(2);
    expect(summary.materials[0]!.totalMass).toBeCloseTo(295.631, 3);
  });

  test("groups rows per material inside a section and subtotals each section", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 2, 0);
    addNode(p, "n3", 0, 3);
    addNode(p, "n4", 4, 0);
    addMember(p, "m1", "n1", "n2", "steel-S235", "HEA200"); // 2 m steel
    addMember(p, "m2", "n1", "n3", "concrete-C25/30", "HEA200"); // 3 m concrete
    addMember(p, "m3", "n2", "n4", "steel-S235", "IPE200"); // 2 m steel, other section

    const summary = computeQuantitySummary(p);
    expect(summary.memberCount).toBe(3);
    expect(summary.sections.map((s) => s.sectionName)).toEqual(["HEA 200", "IPE 200"]);

    const hea = summary.sections[0]!;
    expect(hea.rows.map((r) => r.materialName)).toEqual(["C25/30", "S235"]);
    expect(hea.totalLength).toBeCloseTo(5, 12);
    const concrete = hea.rows.find((r) => r.materialId === "concrete-C25/30")!;
    const steel = hea.rows.find((r) => r.materialId === "steel-S235")!;
    // 2500 × 5.38e-3 × 3 = 40.35 kg; 7850 × 5.38e-3 × 2 = 84.466 kg
    expect(concrete.totalMass).toBeCloseTo(40.35, 2);
    expect(steel.totalMass).toBeCloseTo(84.466, 3);
    expect(hea.totalMass).toBeCloseTo(124.816, 3);

    const ipe = summary.sections[1]!;
    expect(ipe.totalLength).toBeCloseTo(2, 12);
    // 7850 × 2.85e-3 × 2 = 44.745 kg
    expect(ipe.totalMass).toBeCloseTo(44.745, 3);

    expect(summary.totalLength).toBeCloseTo(7, 12);
    expect(summary.totalMass).toBeCloseTo(169.561, 2);

    // Per-material breakdown spans all sections that use the material.
    expect(summary.materials.map((m) => m.materialName)).toEqual(["C25/30", "S235"]);
    const concreteMaterial = summary.materials[0]!;
    const steelMaterial = summary.materials[1]!;
    expect(concreteMaterial.memberCount).toBe(1);
    expect(concreteMaterial.totalMass).toBeCloseTo(40.35, 2);
    expect(steelMaterial.memberCount).toBe(2); // HEA 2 m + IPE 2 m
    expect(steelMaterial.totalMass).toBeCloseTo(129.211, 3); // 84.466 + 44.745
  });

  test("marks mass as unknown when a material or section is missing", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2", "unknown-material", "HEA200");

    const summary = computeQuantitySummary(p);
    expect(summary.totalLength).toBeCloseTo(4, 12);
    expect(summary.totalMass).toBeNull();
    expect(summary.sections[0]!.totalMass).toBeNull();
    expect(summary.sections[0]!.rows[0]!.totalMass).toBeNull();
    expect(summary.materials[0]!.totalMass).toBeNull();
    expect(summary.materials[0]!.memberCount).toBe(1);
  });
});
