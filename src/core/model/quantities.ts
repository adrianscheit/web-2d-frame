/**
 * Materials and sections takeoff (quantities).
 *
 * Pure, UI-free calculation: sums member lengths (SI: m) and masses
 * (density kg/m³ × area m² × length m, SI: kg) grouped by section type and
 * material. Display-unit conversion happens only in the UI layer.
 */
import type { Project } from "./types.ts";
import { mergeMaterials } from "../materials/library.ts";
import { mergeSectionTypes } from "../sections/library.ts";

export interface QuantityRow {
  sectionTypeId: string;
  sectionName: string;
  materialId: string;
  materialName: string;
  /** Number of members using this section + material combination. */
  memberCount: number;
  /** Summed member length, SI: m */
  totalLength: number;
  /**
   * Summed mass, SI: kg. `null` when the material or section definition is
   * missing from both the built-in and project libraries.
   */
  totalMass: number | null;
}

export interface SectionQuantitySummary {
  sectionTypeId: string;
  sectionName: string;
  memberCount: number;
  /** Summed member length for this section, SI: m */
  totalLength: number;
  /** Summed mass for this section, SI: kg (`null` if any row is unknown). */
  totalMass: number | null;
  /** One row per material used with this section, sorted by material name. */
  rows: QuantityRow[];
}

export interface MaterialQuantitySummary {
  materialId: string;
  materialName: string;
  /** Number of members using this material (across all sections). */
  memberCount: number;
  /**
   * Summed mass, SI: kg. `null` when the material or any section used by its
   * members is missing from both the built-in and project libraries.
   */
  totalMass: number | null;
}

export interface QuantitySummary {
  /** Sections sorted by name, each with materials sorted by name. */
  sections: SectionQuantitySummary[];
  /** Materials sorted by name (member count + total mass only). */
  materials: MaterialQuantitySummary[];
  /** Total member count across the project. */
  memberCount: number;
  /** Total member length, SI: m */
  totalLength: number;
  /** Total mass, SI: kg (`null` if any section row is unknown). */
  totalMass: number | null;
}

export function computeQuantitySummary(project: Project): QuantitySummary {
  const materials = new Map(mergeMaterials(project.materials).map((m) => [m.id, m]));
  const sections = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s]));
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));

  const sectionAccumulators = new Map<string, SectionQuantitySummary>();
  const rowAccumulators = new Map<string, Map<string, QuantityRow>>();
  // A row's mass is `null` when any of its members has a missing material/section.
  const rowMassKnown = new Map<string, Map<string, boolean>>();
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
    const section = sections.get(member.sectionTypeId);
    const material = materials.get(member.materialId);
    const mass = material && section ? material.density * section.A * length : null;

    let sectionSummary = sectionAccumulators.get(member.sectionTypeId);
    if (!sectionSummary) {
      sectionSummary = {
        sectionTypeId: member.sectionTypeId,
        sectionName: section?.name ?? member.sectionTypeId,
        memberCount: 0,
        totalLength: 0,
        totalMass: null,
        rows: [],
      };
      sectionAccumulators.set(member.sectionTypeId, sectionSummary);
      rowAccumulators.set(member.sectionTypeId, new Map());
      rowMassKnown.set(member.sectionTypeId, new Map());
    }
    sectionSummary.memberCount += 1;
    sectionSummary.totalLength += length;

    const rows = rowAccumulators.get(member.sectionTypeId)!;
    const massKnown = rowMassKnown.get(member.sectionTypeId)!;
    let row = rows.get(member.materialId);
    if (!row) {
      row = {
        sectionTypeId: member.sectionTypeId,
        sectionName: sectionSummary.sectionName,
        materialId: member.materialId,
        materialName: material?.name ?? member.materialId,
        memberCount: 0,
        totalLength: 0,
        totalMass: null,
      };
      rows.set(member.materialId, row);
      massKnown.set(member.materialId, true);
    }
    row.memberCount += 1;
    row.totalLength += length;
    if (mass === null) {
      massKnown.set(member.materialId, false);
    } else if (row.totalMass !== null) {
      row.totalMass += mass;
    } else if (massKnown.get(member.materialId)) {
      // First known mass for this row.
      row.totalMass = mass;
    }

    let materialAcc = materialAccumulators.get(member.materialId);
    if (!materialAcc) {
      materialAcc = {
        summary: {
          materialId: member.materialId,
          materialName: material?.name ?? member.materialId,
          memberCount: 0,
          totalMass: null,
        },
        massKnown: true,
      };
      materialAccumulators.set(member.materialId, materialAcc);
    }
    materialAcc.summary.memberCount += 1;
    if (mass === null) {
      materialAcc.massKnown = false;
    } else {
      materialAcc.summary.totalMass = (materialAcc.summary.totalMass ?? 0) + mass;
    }
  }

  let totalLength = 0;
  let totalMass: number | null = 0;
  const resultSections: SectionQuantitySummary[] = [];

  for (const sectionSummary of sectionAccumulators.values()) {
    const rows = [...rowAccumulators.get(sectionSummary.sectionTypeId)!.values()].sort((a, b) =>
      a.materialName.localeCompare(b.materialName),
    );
    const massKnown = rowMassKnown.get(sectionSummary.sectionTypeId)!;
    for (const row of rows) {
      if (!massKnown.get(row.materialId)) row.totalMass = null;
    }
    let sectionMass: number | null = 0;
    for (const row of rows) {
      sectionMass =
        sectionMass === null || row.totalMass === null ? null : sectionMass + row.totalMass;
    }
    sectionSummary.rows = rows;
    sectionSummary.totalMass = sectionMass;
    resultSections.push(sectionSummary);
    totalLength += sectionSummary.totalLength;
    totalMass = totalMass === null || sectionMass === null ? null : totalMass + sectionMass;
  }

  resultSections.sort((a, b) => a.sectionName.localeCompare(b.sectionName));

  const materialsResult = [...materialAccumulators.values()]
    .map(({ summary, massKnown }) => ({
      ...summary,
      totalMass: massKnown ? summary.totalMass : null,
    }))
    .sort((a, b) => a.materialName.localeCompare(b.materialName));

  return {
    sections: resultSections,
    materials: materialsResult,
    memberCount,
    totalLength,
    totalMass,
  };
}
