import { describe, expect, test } from "bun:test";
import { computeQuantitySummary } from "../model/quantities.ts";
import { addMember, addNode, ensureFamily, makeProject } from "../../test/fixtures.ts";

describe("computeQuantitySummary", () => {
  test("returns empty totals for a project without members", () => {
    const summary = computeQuantitySummary(makeProject());
    expect(summary.families).toHaveLength(0);
    expect(summary.materials).toHaveLength(0);
    expect(summary.memberCount).toBe(0);
    expect(summary.totalLength).toBe(0);
    expect(summary.totalMass).toBe(0);
  });

  test("sums length and mass per family for repeated members", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 0);
    addNode(p, "n3", 3, 4);
    addMember(p, "m1", "n1", "n2"); // 3 m, S235 + HEA200
    addMember(p, "m2", "n2", "n3"); // 4 m, S235 + HEA200

    const summary = computeQuantitySummary(p);
    expect(summary.memberCount).toBe(2);
    expect(summary.families).toHaveLength(1);
    const family = summary.families[0]!;
    expect(family.familyLabel).toBe("S235 · HEA 200");
    expect(family.materialName).toBe("S235");
    expect(family.sectionName).toBe("HEA 200");
    expect(family.color).toBe("#1e293b");
    expect(family.memberCount).toBe(2);
    expect(family.totalLength).toBeCloseTo(7, 12);
    // 7850 kg/m³ × 5.38e-3 m² × 7 m = 295.631 kg
    expect(family.totalMass).toBeCloseTo(295.631, 3);
    expect(summary.totalLength).toBeCloseTo(7, 12);
    expect(summary.totalMass).toBeCloseTo(295.631, 3);
    expect(summary.materials).toHaveLength(1);
    expect(summary.materials[0]!.materialName).toBe("S235");
    expect(summary.materials[0]!.memberCount).toBe(2);
    expect(summary.materials[0]!.totalMass).toBeCloseTo(295.631, 3);
  });

  test("groups rows per family and per material", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 2, 0);
    addNode(p, "n3", 0, 3);
    addNode(p, "n4", 4, 0);
    addMember(p, "m1", "n1", "n2", "steel-S235", "HEA200"); // 2 m steel
    addMember(p, "m2", "n1", "n3", "concrete-C25/30", "HEA200"); // 3 m concrete
    addMember(p, "m3", "n2", "n4", "steel-S235", "IPE200"); // 2 m steel, other family

    const summary = computeQuantitySummary(p);
    expect(summary.memberCount).toBe(3);
    expect(summary.families.map((f) => f.familyLabel)).toEqual([
      "C25/30 · HEA 200",
      "S235 · HEA 200",
      "S235 · IPE 200",
    ]);

    const concrete = summary.families.find((f) => f.materialId === "concrete-C25/30")!;
    const steelHea = summary.families.find(
      (f) => f.materialId === "steel-S235" && f.sectionTypeId === "HEA200",
    )!;
    const steelIpe = summary.families.find(
      (f) => f.materialId === "steel-S235" && f.sectionTypeId === "IPE200",
    )!;
    // 2500 × 5.38e-3 × 3 = 40.35 kg; 7850 × 5.38e-3 × 2 = 84.466 kg
    expect(concrete.totalMass).toBeCloseTo(40.35, 2);
    expect(steelHea.totalMass).toBeCloseTo(84.466, 3);
    expect(steelIpe.totalMass).toBeCloseTo(44.745, 3);

    expect(summary.totalLength).toBeCloseTo(7, 12);
    expect(summary.totalMass).toBeCloseTo(169.561, 2);

    // Per-material breakdown spans all families that use the material.
    expect(summary.materials.map((m) => m.materialName)).toEqual(["C25/30", "S235"]);
    const concreteMaterial = summary.materials[0]!;
    const steelMaterial = summary.materials[1]!;
    expect(concreteMaterial.memberCount).toBe(1);
    expect(concreteMaterial.totalMass).toBeCloseTo(40.35, 2);
    expect(steelMaterial.memberCount).toBe(2); // HEA 2 m + IPE 2 m
    expect(steelMaterial.totalMass).toBeCloseTo(129.211, 3); // 84.466 + 44.745
  });

  test("keeps named families with the same material and section separate", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 8, 0);
    const top = ensureFamily(p, "steel-S355", "HEB300", "Top chord");
    const bottom = ensureFamily(p, "steel-S355", "HEB300", "Bottom chord");
    p.members.push(
      { id: "m1", nodeI: "n1", nodeJ: "n2", familyId: top },
      { id: "m2", nodeI: "n2", nodeJ: "n3", familyId: bottom },
    );
    const summary = computeQuantitySummary(p);
    expect(summary.families).toHaveLength(2);
    expect(summary.families.map((f) => f.customName)).toEqual(["Bottom chord", "Top chord"]);
    expect(summary.families.every((f) => f.memberCount === 1)).toBe(true);
    expect(summary.materials).toHaveLength(1);
    expect(summary.materials[0]!.memberCount).toBe(2);
  });

  test("marks mass as unknown when a family material or section is missing", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2", "unknown-material", "HEA200");

    const summary = computeQuantitySummary(p);
    expect(summary.totalLength).toBeCloseTo(4, 12);
    expect(summary.totalMass).toBeNull();
    expect(summary.families[0]!.totalMass).toBeNull();
    expect(summary.materials[0]!.totalMass).toBeNull();
    expect(summary.materials[0]!.memberCount).toBe(1);
  });
});
