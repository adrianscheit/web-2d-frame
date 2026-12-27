import { describe, expect, test } from "bun:test";
import {
  DEFAULT_FAMILY_COLOR,
  FAMILY_COLOR_HEXES,
  FAMILY_COLORS,
  createDefaultFamily,
  familyLabel,
  findFamilyConflict,
  hexToRgb,
  nextFamilyColor,
} from "../model/families.ts";

describe("family helpers", () => {
  test("default family couples S235 steel, HEA200 and a dark palette colour", () => {
    const family = createDefaultFamily();
    expect(family).toMatchObject({
      materialId: "steel-S235",
      sectionTypeId: "HEA200",
      color: DEFAULT_FAMILY_COLOR,
    });
    expect(family.name).toBeUndefined();
  });

  test("label combines the optional custom name with material and section", () => {
    expect(familyLabel(undefined, "S235", "HEA 200")).toBe("S235 · HEA 200");
    expect(familyLabel({ name: "  " }, "S235", "HEA 200")).toBe("S235 · HEA 200");
    expect(familyLabel({ name: "Top chord" }, "S355", "HEB 300")).toBe(
      "Top chord · S355 · HEB 300",
    );
  });

  test("uniqueness rules allow named families sharing material and section", () => {
    const families = [
      { id: "f1", materialId: "steel-S355", sectionTypeId: "HEB300", color: "#1d4ed8", name: "Top chord" },
      { id: "f2", materialId: "steel-S355", sectionTypeId: "HEB300", color: "#047857", name: "Bottom chord" },
    ];
    expect(findFamilyConflict(families, { name: "Top chord", materialId: "steel-S235", sectionTypeId: "HEA200" })).toBeDefined();
    expect(findFamilyConflict(families, { name: "Third chord", materialId: "steel-S355", sectionTypeId: "HEB300" })).toBeUndefined();
    expect(findFamilyConflict(families, { materialId: "steel-S355", sectionTypeId: "HEB300" })).toBeDefined();
    // Editing a family never conflicts with itself.
    expect(findFamilyConflict(families, families[0]!, "f1")).toBeUndefined();
  });

  test("unnamed family conflicts with an existing unnamed pair but not with a named one", () => {
    const unnamed = [{ id: "f1", materialId: "steel-S235", sectionTypeId: "HEA200", color: DEFAULT_FAMILY_COLOR }];
    expect(findFamilyConflict(unnamed, { materialId: "steel-S235", sectionTypeId: "HEA200" })).toBeDefined();
    expect(findFamilyConflict(unnamed, { name: "Main", materialId: "steel-S235", sectionTypeId: "HEA200" })).toBeUndefined();

    const named = [{ id: "f1", materialId: "steel-S235", sectionTypeId: "HEA200", color: DEFAULT_FAMILY_COLOR, name: "Main" }];
    expect(findFamilyConflict(named, { materialId: "steel-S235", sectionTypeId: "HEA200" })).toBeDefined();
  });

  test("palette colours are all dark and nextFamilyColor avoids used colours", () => {
    for (const color of FAMILY_COLORS) {
      const [r, g, b] = hexToRgb(color.hex);
      // Perceptual luminance is kept low so member lines stay readable.
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      expect(luminance).toBeLessThan(0.35);
    }
    const used = FAMILY_COLORS.slice(0, 2).map((color, index) => ({
      id: `f${index}`,
      materialId: "steel-S235",
      sectionTypeId: "HEA200",
      color: color.hex,
    }));
    expect(nextFamilyColor(used)).toBe(FAMILY_COLORS[2]!.hex);
    expect(FAMILY_COLOR_HEXES).toContain(nextFamilyColor(used));
  });

  test("hexToRgb converts hex colours and falls back on invalid input", () => {
    expect(hexToRgb("#1e293b")).toEqual([0x1e / 255, 0x29 / 255, 0x3b / 255]);
    expect(hexToRgb("#fff")).toEqual([1, 1, 1]);
    expect(hexToRgb("nope")).toEqual([0.16, 0.22, 0.31]);
  });
});
