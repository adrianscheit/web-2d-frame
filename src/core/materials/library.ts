/**
 * Built-in material library (strict SI: Pa, kg/m³).
 *
 * Values are typical textbook/standard values for educational use only.
 */
import type { Material } from "../model/types.ts";

export const BUILTIN_MATERIALS: readonly Material[] = [
  // Structural steel (EN 10025-2)
  {
    id: "steel-S235",
    name: "S235",
    standard: "EN 10025-2",
    E: 210e9,
    fy: 235e6,
    density: 7850,
  },
  {
    id: "steel-S275",
    name: "S275",
    standard: "EN 10025-2",
    E: 210e9,
    fy: 275e6,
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
    id: "steel-S420",
    name: "S420",
    standard: "EN 10025-2",
    E: 210e9,
    fy: 420e6,
    density: 7850,
  },
  // Concrete (EN 1992-1-1)
  {
    id: "concrete-C20/25",
    name: "C20/25",
    standard: "EN 1992-1-1",
    E: 30e9,
    fck: 20e6,
    density: 2500,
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
  {
    id: "concrete-C35/45",
    name: "C35/45",
    standard: "EN 1992-1-1",
    E: 34e9,
    fck: 35e6,
    density: 2500,
  },
  {
    id: "concrete-C40/50",
    name: "C40/50",
    standard: "EN 1992-1-1",
    E: 35e9,
    fck: 40e6,
    density: 2500,
  },
  // Glulam / timber (EN 14080 / EN 338)
  {
    id: "timber-GL24h",
    name: "GL24h",
    standard: "EN 14080",
    E: 11.5e9,
    fy: 24e6,
    density: 410,
  },
  {
    id: "timber-GL28c",
    name: "GL28c",
    standard: "EN 14080",
    E: 12.6e9,
    fy: 28e6,
    density: 460,
  },
  {
    id: "timber-C24",
    name: "C24",
    standard: "EN 338",
    E: 11e9,
    fy: 24e6,
    density: 420,
  },
  // Aluminium (EN 755-2)
  {
    id: "aluminium-6061-T6",
    name: "6061-T6",
    standard: "EN 755-2",
    E: 70e9,
    fy: 240e6,
    density: 2700,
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
