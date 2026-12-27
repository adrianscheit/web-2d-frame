/**
 * Families and materials takeoff (quantities).
 *
 * Pure, UI-free calculation: sums member lengths (SI: m) and masses
 * (density kg/m³ × area m² × length m, SI: kg) grouped per family and per
 * material. Display-unit conversion happens only in the UI layer.
 */
import type { Project } from "./types.ts";
import { mergeMaterials } from "../materials/library.ts";
import { mergeSectionTypes } from "../sections/library.ts";
import { familyLabel } from "./families.ts";

export interface FamilyQuantityRow {
  familyId: string;
  /** Optional custom family name (undefined for the unnamed default family). */
  customName?: string;
  /** Family label: custom name (when present) plus material and section. */
  familyLabel: string;
  /** Dark display colour of the family. */
  color: string;
  materialId: string;
  materialName: string;
  sectionTypeId: string;
  sectionName: string;
  /** Number of members using this family. */
  memberCount: number;
  /** Summed member length, SI: m */
  totalLength: number;
  /**
   * Summed mass, SI: kg. `null` when the family, its material or its section
   * definition is missing from both the built-in and project libraries.
   */
  totalMass: number | null;
}

export interface MaterialQuantitySummary {
  materialId: string;
  materialName: string;
  /** Number of members using this material (across all families). */
  memberCount: number;
  /**
   * Summed mass, SI: kg. `null` when the material or any section used by its
   * members is missing from both the built-in and project libraries.
   */
  totalMass: number | null;
}

export interface QuantitySummary {
  /** Families sorted by label. */
  families: FamilyQuantityRow[];
  /** Materials sorted by name (member count + total mass only). */
  materials: MaterialQuantitySummary[];
  /** Total member count across the project. */
  memberCount: number;
  /** Total member length, SI: m */
  totalLength: number;
  /** Total mass, SI: kg (`null` if any family row is unknown). */
  totalMass: number | null;
}

export function computeQuantitySummary(project: Project): QuantitySummary {
  const materials = new Map(mergeMaterials(project.materials).map((m) => [m.id, m]));
  const sections = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s]));
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const families = new Map(project.families.map((f) => [f.id, f]));

  const familyAccumulators = new Map<
    string,
    { row: FamilyQuantityRow; massKnown: boolean }
  >();
  const materialAccumulators = new Map<
    string,
    { summary: MaterialQuantitySummary; massKnown: boolean }
  >();

  let memberCount = 0;
  for (const member of project.members) {
    memberCount += 1;
    const nodeI = nodes.get(member.nodeI);
    const nodeJ = nodes.get(member.nodeJ);
    const length = nodeI && nodeJ ? Math.hypot(nodeJ.x - nodeI.x, nodeJ.y - nodeI.y) : 0;
    const family = families.get(member.familyId);
    const material = family ? materials.get(family.materialId) : undefined;
    const section = family ? sections.get(family.sectionTypeId) : undefined;
    const materialKey = family?.materialId ?? member.familyId;
    const materialName = material?.name ?? materialKey;
    const sectionName = section?.name ?? family?.sectionTypeId ?? "Unknown section";
    const mass = material && section ? material.density * section.A * length : null;

    let familyAcc = familyAccumulators.get(member.familyId);
    if (!familyAcc) {
      familyAcc = {
        row: {
          familyId: member.familyId,
          ...(family?.name ? { customName: family.name } : {}),
          familyLabel: family
            ? familyLabel(family, materialName, sectionName)
            : `Unknown family (${member.familyId})`,
          color: family?.color ?? "#1e293b",
          materialId: family?.materialId ?? "",
          materialName,
          sectionTypeId: family?.sectionTypeId ?? "",
          sectionName,
          memberCount: 0,
          totalLength: 0,
          totalMass: null,
        },
        massKnown: true,
      };
      familyAccumulators.set(member.familyId, familyAcc);
    }
    familyAcc.row.memberCount += 1;
    familyAcc.row.totalLength += length;
    if (mass === null) familyAcc.massKnown = false;
    else familyAcc.row.totalMass = (familyAcc.row.totalMass ?? 0) + mass;

    let materialAcc = materialAccumulators.get(materialKey);
    if (!materialAcc) {
      materialAcc = {
        summary: {
          materialId: materialKey,
          materialName,
          memberCount: 0,
          totalMass: null,
        },
        massKnown: true,
      };
      materialAccumulators.set(materialKey, materialAcc);
    }
    materialAcc.summary.memberCount += 1;
    if (mass === null) materialAcc.massKnown = false;
    else materialAcc.summary.totalMass = (materialAcc.summary.totalMass ?? 0) + mass;
  }

  const resultFamilies = [...familyAccumulators.values()]
    .map(({ row, massKnown }) => ({
      ...row,
      totalMass: massKnown ? row.totalMass : null,
    }))
    .sort((a, b) => a.familyLabel.localeCompare(b.familyLabel));

  let totalLength = 0;
  let totalMass: number | null = 0;
  for (const row of resultFamilies) {
    totalLength += row.totalLength;
    totalMass = totalMass === null || row.totalMass === null ? null : totalMass + row.totalMass;
  }

  const materialsResult = [...materialAccumulators.values()]
    .map(({ summary, massKnown }) => ({
      ...summary,
      totalMass: massKnown ? summary.totalMass : null,
    }))
    .sort((a, b) => a.materialName.localeCompare(b.materialName));

  return {
    families: resultFamilies,
    materials: materialsResult,
    memberCount,
    totalLength,
    totalMass,
  };
}
