/**
 * Indicative, Eurocode-inspired checks (educational only — NOT a design check).
 *
 * - Elastic stress utilization: (|N|/A + |M|/Wz) / strength
 * - Simple deflection check: span / 250
 */
import type { Project } from "../model/types.ts";
import type { SolverResult } from "../model/results.ts";
import { mergeMaterials } from "../materials/library.ts";
import { mergeSectionTypes } from "../sections/library.ts";

export interface MemberCheck {
  memberId: string;
  /** SI: Pa */
  axialStress: number;
  /** SI: Pa */
  bendingStress: number;
  /** SI: Pa */
  strength: number;
  /** Dimensionless utilization (1.0 = at strength) */
  utilization: number;
  /** SI: m */
  maxDeflection: number;
  /** SI: m */
  deflectionLimit: number;
  deflectionOk: boolean;
  stressOk: boolean;
}

export interface IndicativeChecks {
  members: MemberCheck[];
  maxUtilization: number;
  allStressOk: boolean;
  allDeflectionOk: boolean;
}

const DEFLECTION_RATIO = 250;

export function computeIndicativeChecks(project: Project, result: SolverResult): IndicativeChecks {
  const materials = new Map(mergeMaterials(project.materials).map((m) => [m.id, m]));
  const sections = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s]));
  const displacementByNode = new Map(
    result.displacements.map((d) => [d.nodeId, Math.hypot(d.ux, d.uy)]),
  );
  const memberResultById = new Map(result.members.map((m) => [m.memberId, m]));

  const checks: MemberCheck[] = [];
  for (const member of project.members) {
    const material = materials.get(member.materialId);
    const section = sections.get(member.sectionTypeId);
    const mr = memberResultById.get(member.id);
    if (!material || !section || !mr) continue;

    const strength = material.fy ?? material.fck ?? 0;
    const axialStress = mr.maxAbsAxial / section.A;
    const bendingStress = mr.maxAbsMoment / section.Wz;
    const utilization = strength > 0 ? (axialStress + bendingStress) / strength : 0;

    const maxDeflection = Math.max(
      displacementByNode.get(member.nodeI) ?? 0,
      displacementByNode.get(member.nodeJ) ?? 0,
    );
    const deflectionLimit = mr.length / DEFLECTION_RATIO;

    checks.push({
      memberId: member.id,
      axialStress,
      bendingStress,
      strength,
      utilization,
      maxDeflection,
      deflectionLimit,
      deflectionOk: maxDeflection <= deflectionLimit,
      stressOk: utilization <= 1,
    });
  }

  return {
    members: checks,
    maxUtilization: checks.reduce((max, c) => Math.max(max, c.utilization), 0),
    allStressOk: checks.every((c) => c.stressOk),
    allDeflectionOk: checks.every((c) => c.deflectionOk),
  };
}
