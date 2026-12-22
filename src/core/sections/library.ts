/**
 * Built-in section library (strict SI: m, m², m⁴, m³).
 *
 * Values are nominal textbook values for educational use only.
 */
import type { SectionType } from "../model/types.ts";

/** Solid rectangle section (b = width, h = depth), values in strict SI. */
function rectSection(id: string, name: string, b: number, h: number): SectionType {
  const Iz = (b * h ** 3) / 12;
  return {
    id,
    shape: "RECT",
    name,
    A: b * h,
    Iz,
    Wz: Iz / (h / 2),
    dimensions: { b, h },
  };
}

/** Hollow rectangular/square section with sharp corners, values in strict SI. */
function hollowSection(
  id: string,
  name: string,
  h: number,
  b: number,
  t: number,
): SectionType {
  const hi = h - 2 * t;
  const bi = b - 2 * t;
  const Iz = (b * h ** 3 - bi * hi ** 3) / 12;
  return {
    id,
    shape: "RHS",
    name,
    A: b * h - bi * hi,
    Iz,
    Wz: Iz / (h / 2),
    dimensions: { h, b, t },
  };
}

export const BUILTIN_SECTION_TYPES: readonly SectionType[] = [
  // HEA (I-shape)
  {
    id: "HEA100",
    shape: "I",
    name: "HEA 100",
    A: 2.12e-3,
    Iz: 3.49e-6,
    Wz: 7.27e-5,
    dimensions: { h: 0.096, b: 0.1, tw: 0.005, tf: 0.008 },
  },
  {
    id: "HEA120",
    shape: "I",
    name: "HEA 120",
    A: 2.53e-3,
    Iz: 6.06e-6,
    Wz: 1.01e-4,
    dimensions: { h: 0.114, b: 0.12, tw: 0.005, tf: 0.008 },
  },
  {
    id: "HEA140",
    shape: "I",
    name: "HEA 140",
    A: 3.14e-3,
    Iz: 1.033e-5,
    Wz: 1.55e-4,
    dimensions: { h: 0.133, b: 0.14, tw: 0.0055, tf: 0.0085 },
  },
  {
    id: "HEA160",
    shape: "I",
    name: "HEA 160",
    A: 3.88e-3,
    Iz: 1.673e-5,
    Wz: 2.20e-4,
    dimensions: { h: 0.152, b: 0.16, tw: 0.006, tf: 0.009 },
  },
  {
    id: "HEA180",
    shape: "I",
    name: "HEA 180",
    A: 4.53e-3,
    Iz: 2.51e-5,
    Wz: 2.94e-4,
    dimensions: { h: 0.171, b: 0.18, tw: 0.006, tf: 0.0095 },
  },
  {
    id: "HEA200",
    shape: "I",
    name: "HEA 200",
    A: 5.38e-3,
    Iz: 3.692e-5,
    Wz: 3.886e-4,
    dimensions: { h: 0.19, b: 0.2, tw: 0.0065, tf: 0.01 },
  },
  {
    id: "HEA220",
    shape: "I",
    name: "HEA 220",
    A: 6.43e-3,
    Iz: 5.41e-5,
    Wz: 5.15e-4,
    dimensions: { h: 0.21, b: 0.22, tw: 0.007, tf: 0.011 },
  },
  {
    id: "HEA240",
    shape: "I",
    name: "HEA 240",
    A: 7.68e-3,
    Iz: 7.763e-5,
    Wz: 6.75e-4,
    dimensions: { h: 0.23, b: 0.24, tw: 0.0075, tf: 0.012 },
  },
  {
    id: "HEA260",
    shape: "I",
    name: "HEA 260",
    A: 8.68e-3,
    Iz: 1.045e-4,
    Wz: 8.36e-4,
    dimensions: { h: 0.25, b: 0.26, tw: 0.0075, tf: 0.0125 },
  },
  {
    id: "HEA280",
    shape: "I",
    name: "HEA 280",
    A: 9.73e-3,
    Iz: 1.367e-4,
    Wz: 1.01e-3,
    dimensions: { h: 0.27, b: 0.28, tw: 0.008, tf: 0.013 },
  },
  {
    id: "HEA300",
    shape: "I",
    name: "HEA 300",
    A: 1.125e-2,
    Iz: 1.826e-4,
    Wz: 1.26e-3,
    dimensions: { h: 0.29, b: 0.3, tw: 0.0085, tf: 0.014 },
  },
  // HEB (heavy I-shape)
  {
    id: "HEB100",
    shape: "I",
    name: "HEB 100",
    A: 2.6e-3,
    Iz: 4.5e-6,
    Wz: 9.0e-5,
    dimensions: { h: 0.1, b: 0.1, tw: 0.006, tf: 0.01 },
  },
  {
    id: "HEB140",
    shape: "I",
    name: "HEB 140",
    A: 4.3e-3,
    Iz: 1.509e-5,
    Wz: 2.16e-4,
    dimensions: { h: 0.14, b: 0.14, tw: 0.007, tf: 0.012 },
  },
  {
    id: "HEB160",
    shape: "I",
    name: "HEB 160",
    A: 5.43e-3,
    Iz: 2.492e-5,
    Wz: 3.12e-4,
    dimensions: { h: 0.16, b: 0.16, tw: 0.008, tf: 0.013 },
  },
  {
    id: "HEB200",
    shape: "I",
    name: "HEB 200",
    A: 7.81e-3,
    Iz: 5.696e-5,
    Wz: 5.70e-4,
    dimensions: { h: 0.2, b: 0.2, tw: 0.009, tf: 0.015 },
  },
  {
    id: "HEB240",
    shape: "I",
    name: "HEB 240",
    A: 1.06e-2,
    Iz: 1.126e-4,
    Wz: 9.38e-4,
    dimensions: { h: 0.24, b: 0.24, tw: 0.01, tf: 0.017 },
  },
  {
    id: "HEB300",
    shape: "I",
    name: "HEB 300",
    A: 1.49e-2,
    Iz: 2.517e-4,
    Wz: 1.678e-3,
    dimensions: { h: 0.3, b: 0.3, tw: 0.011, tf: 0.019 },
  },
  // IPE (I-shape)
  {
    id: "IPE80",
    shape: "I",
    name: "IPE 80",
    A: 7.64e-4,
    Iz: 8.01e-7,
    Wz: 2.00e-5,
    dimensions: { h: 0.08, b: 0.046, tw: 0.0038, tf: 0.0052 },
  },
  {
    id: "IPE100",
    shape: "I",
    name: "IPE 100",
    A: 1.03e-3,
    Iz: 1.71e-6,
    Wz: 3.42e-5,
    dimensions: { h: 0.1, b: 0.055, tw: 0.0041, tf: 0.0057 },
  },
  {
    id: "IPE120",
    shape: "I",
    name: "IPE 120",
    A: 1.32e-3,
    Iz: 3.18e-6,
    Wz: 5.30e-5,
    dimensions: { h: 0.12, b: 0.064, tw: 0.0044, tf: 0.0063 },
  },
  {
    id: "IPE140",
    shape: "I",
    name: "IPE 140",
    A: 1.64e-3,
    Iz: 5.41e-6,
    Wz: 7.73e-5,
    dimensions: { h: 0.14, b: 0.073, tw: 0.0047, tf: 0.0069 },
  },
  {
    id: "IPE160",
    shape: "I",
    name: "IPE 160",
    A: 2.01e-3,
    Iz: 8.69e-6,
    Wz: 1.09e-4,
    dimensions: { h: 0.16, b: 0.082, tw: 0.005, tf: 0.0074 },
  },
  {
    id: "IPE180",
    shape: "I",
    name: "IPE 180",
    A: 2.39e-3,
    Iz: 1.317e-5,
    Wz: 1.46e-4,
    dimensions: { h: 0.18, b: 0.091, tw: 0.0053, tf: 0.008 },
  },
  {
    id: "IPE200",
    shape: "I",
    name: "IPE 200",
    A: 2.85e-3,
    Iz: 1.943e-5,
    Wz: 1.94e-4,
    dimensions: { h: 0.2, b: 0.1, tw: 0.0056, tf: 0.0085 },
  },
  {
    id: "IPE220",
    shape: "I",
    name: "IPE 220",
    A: 3.34e-3,
    Iz: 2.772e-5,
    Wz: 2.52e-4,
    dimensions: { h: 0.22, b: 0.11, tw: 0.0059, tf: 0.0092 },
  },
  {
    id: "IPE240",
    shape: "I",
    name: "IPE 240",
    A: 3.91e-3,
    Iz: 3.892e-5,
    Wz: 3.24e-4,
    dimensions: { h: 0.24, b: 0.12, tw: 0.0062, tf: 0.0098 },
  },
  {
    id: "IPE270",
    shape: "I",
    name: "IPE 270",
    A: 4.59e-3,
    Iz: 5.79e-5,
    Wz: 4.29e-4,
    dimensions: { h: 0.27, b: 0.135, tw: 0.0066, tf: 0.0102 },
  },
  {
    id: "IPE300",
    shape: "I",
    name: "IPE 300",
    A: 5.38e-3,
    Iz: 8.356e-5,
    Wz: 5.57e-4,
    dimensions: { h: 0.3, b: 0.15, tw: 0.0071, tf: 0.0107 },
  },
  // RHS (rectangular hollow section)
  {
    id: "RHS100x100x5",
    shape: "RHS",
    name: "RHS 100×100×5",
    A: 1.87e-3,
    Iz: 2.79e-6,
    Wz: 5.58e-5,
    dimensions: { h: 0.1, b: 0.1, t: 0.005 },
  },
  {
    id: "RHS200x100x6",
    shape: "RHS",
    name: "RHS 200×100×6",
    A: 3.35e-3,
    Iz: 1.72e-5,
    Wz: 1.72e-4,
    dimensions: { h: 0.2, b: 0.1, t: 0.006 },
  },
  hollowSection("RHS150x100x5", "RHS 150×100×5", 0.15, 0.1, 0.005),
  hollowSection("RHS250x150x8", "RHS 250×150×8", 0.25, 0.15, 0.008),
  // SHS (square hollow section)
  hollowSection("SHS80x80x4", "SHS 80×80×4", 0.08, 0.08, 0.004),
  hollowSection("SHS100x100x5", "SHS 100×100×5", 0.1, 0.1, 0.005),
  hollowSection("SHS150x150x6", "SHS 150×150×6", 0.15, 0.15, 0.006),
  hollowSection("SHS200x200x8", "SHS 200×200×8", 0.2, 0.2, 0.008),
  // RECT (solid concrete rectangle, b = width, h = depth)
  {
    id: "RECT200x400",
    shape: "RECT",
    name: "RECT 200×400",
    A: 0.08,
    Iz: 1.0667e-3,
    Wz: 5.3333e-3,
    dimensions: { b: 0.2, h: 0.4 },
  },
  {
    id: "RECT300x500",
    shape: "RECT",
    name: "RECT 300×500",
    A: 0.15,
    Iz: 3.125e-3,
    Wz: 1.25e-2,
    dimensions: { b: 0.3, h: 0.5 },
  },
  rectSection("RECT200x300", "RECT 200×300", 0.2, 0.3),
  rectSection("RECT250x500", "RECT 250×500", 0.25, 0.5),
  rectSection("RECT300x600", "RECT 300×600", 0.3, 0.6),
  rectSection("RECT400x600", "RECT 400×600", 0.4, 0.6),
];

export function findSectionType(id: string): SectionType | undefined {
  return BUILTIN_SECTION_TYPES.find((s) => s.id === id);
}

/** Merge built-in section types with project-embedded ones (project wins on id). */
export function mergeSectionTypes(projectTypes: readonly SectionType[]): SectionType[] {
  const byId = new Map<string, SectionType>();
  for (const s of BUILTIN_SECTION_TYPES) byId.set(s.id, s);
  for (const s of projectTypes) byId.set(s.id, s);
  return [...byId.values()];
}
