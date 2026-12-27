/**
 * Member families.
 *
 * A family couples a material, a section type and a dark display colour for
 * members. Families are project-owned (there is no built-in family library),
 * so they are always stored in the project JSON `families` array.
 *
 * Uniqueness rules:
 * - A custom family name must be unique (case-insensitive, trimmed).
 * - An unnamed family must have a unique (material, section) pair.
 * - Therefore two families with the same material and section are only allowed
 *   when each has its own unique custom name (e.g. bridge top/bottom chords).
 */
import type { Family, Material, SectionType } from "./types.ts";

export interface FamilyColor {
  id: string;
  name: string;
  /** Dark hex colour suitable for member lines on the light canvas. */
  hex: string;
}

/** Limited palette of always-dark member colours. */
export const FAMILY_COLORS = [
  { id: "slate", name: "Slate", hex: "#1e293b" },
  { id: "blue", name: "Blue", hex: "#1d4ed8" },
  { id: "emerald", name: "Emerald", hex: "#065f46" },
  { id: "teal", name: "Teal", hex: "#115e59" },
  { id: "violet", name: "Violet", hex: "#6d28d9" },
  { id: "rose", name: "Rose", hex: "#9f1239" },
  { id: "red", name: "Red", hex: "#b91c1c" },
  { id: "amber", name: "Amber", hex: "#92400e" },
  { id: "olive", name: "Olive", hex: "#365314" },
  { id: "brown", name: "Brown", hex: "#78350f" },
] as const satisfies readonly FamilyColor[];

export const FAMILY_COLOR_HEXES: readonly string[] = FAMILY_COLORS.map((color) => color.hex);

export const DEFAULT_FAMILY_COLOR: string = FAMILY_COLORS[0].hex;

export const DEFAULT_FAMILY_ID = "family-1";
export const DEFAULT_FAMILY_MATERIAL_ID = "steel-S235";
export const DEFAULT_FAMILY_SECTION_ID = "HEA200";

/** Default unnamed family created for a fresh project. */
export function createDefaultFamily(id: string = DEFAULT_FAMILY_ID): Family {
  return {
    id,
    materialId: DEFAULT_FAMILY_MATERIAL_ID,
    sectionTypeId: DEFAULT_FAMILY_SECTION_ID,
    color: DEFAULT_FAMILY_COLOR,
  };
}

/** Pick the first palette colour not yet used by any family (cycling fallback). */
export function nextFamilyColor(families: readonly Family[]): string {
  const used = new Set(families.map((family) => family.color));
  const unused = FAMILY_COLORS.find((color) => !used.has(color.hex));
  if (unused) return unused.hex;
  return FAMILY_COLORS[families.length % FAMILY_COLORS.length]!.hex;
}

export function normalizeFamilyName(name: string | undefined): string {
  return (name ?? "").trim();
}

/** Human-readable family label: optional custom name plus material and section. */
export function familyLabel(
  family: Pick<Family, "name"> | undefined | null,
  materialName: string,
  sectionName: string,
): string {
  const base = `${materialName} · ${sectionName}`;
  const name = normalizeFamilyName(family?.name);
  return name ? `${name} · ${base}` : base;
}

/**
 * Find a family that would break the uniqueness rules for `candidate`.
 * Pass `ignoreId` when editing an existing family so it does not conflict with
 * itself. Returns the conflicting family, if any.
 */
export function findFamilyConflict(
  families: readonly Family[],
  candidate: Pick<Family, "name" | "materialId" | "sectionTypeId">,
  ignoreId?: string,
): Family | undefined {
  const candidateName = normalizeFamilyName(candidate.name).toLowerCase();
  for (const family of families) {
    if (ignoreId !== undefined && family.id === ignoreId) continue;
    const familyName = normalizeFamilyName(family.name).toLowerCase();
    if (candidateName.length === 0) {
      // Unnamed families must be unique per material + section.
      if (
        family.materialId === candidate.materialId &&
        family.sectionTypeId === candidate.sectionTypeId
      ) {
        return family;
      }
    } else if (familyName === candidateName) {
      // Custom names are unique across all families.
      return family;
    }
  }
  return undefined;
}

export interface ResolvedFamily {
  family: Family;
  material?: Material;
  section?: SectionType;
}

/** Resolve a family and its material/section from merged maps. */
export function resolveFamily(
  familyId: string,
  families: readonly Family[],
  materials: Map<string, Material>,
  sections: Map<string, SectionType>,
): ResolvedFamily | null {
  const family = families.find((item) => item.id === familyId);
  if (!family) return null;
  return {
    family,
    material: materials.get(family.materialId),
    section: sections.get(family.sectionTypeId),
  };
}

/** Convert a `#rrggbb` (or `#rgb`) hex colour to RGB components in 0..1. */
// (Kept pure so both the renderer and unit tests can use it.)
export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  const expanded =
    clean.length === 3
      ? clean
          .split("")
          .map((char) => char + char)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(expanded)) return [0.16, 0.22, 0.31];
  const value = Number.parseInt(expanded, 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}
