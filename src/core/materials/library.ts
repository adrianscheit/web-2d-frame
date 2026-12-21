/**
 * Built-in material library (strict SI: Pa, kg/m³).
 *
 * Values are typical textbook/standard values for educational use only.
 */
import type { Material } from "../model/types.ts";

export const BUILTIN_MATERIALS: readonly Material[] = [
  {
    id: "steel-S235",
    name: "S235",
    standard: "EN 10025-2",
    E: 210e9,
    fy: 235e6,
    density: 7850,
  },
  {
    id: "steel-S355",
    name: "S355",
    standard: "EN 10025-2",
    E: 210e9,
    fy: 355e6,
    density: 7850,
  },
  {
    id: "concrete-C25/30",
    name: "C25/30",
    standard: "EN 1992-1-1",
    E: 31e9,
    fck: 25e6,
    density: 2500,
  },
  {
    id: "concrete-C30/37",
    name: "C30/37",
    standard: "EN 1992-1-1",
    E: 33e9,
    fck: 30e6,
    density: 2500,
  },
];

export function findMaterial(id: string): Material | undefined {
  return BUILTIN_MATERIALS.find((m) => m.id === id);
}

/** Merge built-in materials with project-embedded ones (project wins on id). */
export function mergeMaterials(projectMaterials: readonly Material[]): Material[] {
  const byId = new Map<string, Material>();
  for (const m of BUILTIN_MATERIALS) byId.set(m.id, m);
  for (const m of projectMaterials) byId.set(m.id, m);
  return [...byId.values()];
}
