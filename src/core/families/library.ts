/**
 * Built-in "Families" library: Family → Section Type (strict SI: m, m², m⁴, m³).
 *
 * Values are nominal textbook values for educational use only.
 */
import type { SectionFamily, SectionType } from "../model/types.ts";

export const BUILTIN_FAMILIES: readonly SectionFamily[] = [
  { id: "family-HEA", name: "HEA", shape: "I" },
  { id: "family-RHS", name: "RHS", shape: "RHS" },
  { id: "family-RECT", name: "RECT", shape: "RECT" },
];

export const BUILTIN_SECTION_TYPES: readonly SectionType[] = [
  // HEA (I-shape)
  {
    id: "HEA100",
    familyId: "family-HEA",
    name: "HEA 100",
    A: 2.12e-3,
    Iz: 3.49e-6,
    Wz: 7.27e-5,
    dimensions: { h: 0.096, b: 0.1, tw: 0.005, tf: 0.008 },
  },
  {
    id: "HEA200",
    familyId: "family-HEA",
    name: "HEA 200",
    A: 5.38e-3,
    Iz: 3.692e-5,
    Wz: 3.886e-4,
    dimensions: { h: 0.19, b: 0.2, tw: 0.0065, tf: 0.01 },
  },
  {
    id: "HEA300",
    familyId: "family-HEA",
    name: "HEA 300",
    A: 1.125e-2,
    Iz: 1.826e-4,
    Wz: 1.26e-3,
    dimensions: { h: 0.29, b: 0.3, tw: 0.0085, tf: 0.014 },
  },
  // RHS (rectangular hollow section)
  {
    id: "RHS100x100x5",
    familyId: "family-RHS",
    name: "RHS 100×100×5",
    A: 1.87e-3,
    Iz: 2.79e-6,
    Wz: 5.58e-5,
    dimensions: { h: 0.1, b: 0.1, t: 0.005 },
  },
  {
    id: "RHS200x100x6",
    familyId: "family-RHS",
    name: "RHS 200×100×6",
    A: 3.35e-3,
    Iz: 1.72e-5,
    Wz: 1.72e-4,
    dimensions: { h: 0.2, b: 0.1, t: 0.006 },
  },
  // RECT (solid concrete rectangle, b = width, h = depth)
  {
    id: "RECT200x400",
    familyId: "family-RECT",
    name: "RECT 200×400",
    A: 0.08,
    Iz: 1.0667e-3,
    Wz: 5.3333e-3,
    dimensions: { b: 0.2, h: 0.4 },
  },
  {
    id: "RECT300x500",
    familyId: "family-RECT",
    name: "RECT 300×500",
    A: 0.15,
    Iz: 3.125e-3,
    Wz: 1.25e-2,
    dimensions: { b: 0.3, h: 0.5 },
  },
];

export function findFamily(id: string): SectionFamily | undefined {
  return BUILTIN_FAMILIES.find((f) => f.id === id);
}

export function findSectionType(id: string): SectionType | undefined {
  return BUILTIN_SECTION_TYPES.find((s) => s.id === id);
}

/** Merge built-in families with project-embedded ones (project wins on id). */
export function mergeFamilies(projectFamilies: readonly SectionFamily[]): SectionFamily[] {
  const byId = new Map<string, SectionFamily>();
  for (const f of BUILTIN_FAMILIES) byId.set(f.id, f);
  for (const f of projectFamilies) byId.set(f.id, f);
  return [...byId.values()];
}

/** Merge built-in section types with project-embedded ones (project wins on id). */
export function mergeSectionTypes(projectTypes: readonly SectionType[]): SectionType[] {
  const byId = new Map<string, SectionType>();
  for (const s of BUILTIN_SECTION_TYPES) byId.set(s.id, s);
  for (const s of projectTypes) byId.set(s.id, s);
  return [...byId.values()];
}
