/**
 * Indicative, Eurocode-inspired checks (educational only — NOT a design check).
 *
 * - Elastic stress utilization: (|N|/A + |M|/Wz) / strength
 * - Simplified EC3 §6.3.1 in-plane flexural buckling reduction (compression only)
 * - Simple deflection check: member length / 250
 */
import type { MemberId, Project, SectionShape } from "../model/types.ts";
import type { SolverResult } from "../model/results.ts";
import { mergeMaterials } from "../materials/library.ts";
import { mergeSectionTypes } from "../sections/library.ts";
import { maxMemberDisplacement } from "../model/deformation.ts";

export interface MemberCheck {
  memberId: MemberId;
  /** SI: Pa */
  axialStress: number;
  /** SI: Pa */
  bendingStress: number;
  /** SI: Pa */
  strength: number;
  /** Dimensionless elastic stress utilization (σN + σM) / strength */
  stressUtilization: number;
  /** Dimensionless governing utilization: max(stress, buckling) */
  utilization: number;
  /** EC3 §6.3.1 reduction factor χ; undefined when no compression or no fy */
  bucklingChi?: number;
  /** Dimensionless buckling utilization N_c / (χ·A·fy) */
  bucklingUtilization?: number;
  /** SI: m */
  maxDeflection: number;
  /** SI: m */
  deflectionLimit: number;
  deflectionOk: boolean;
  /** Governing strength check (elastic stress and, where applicable, buckling) */
  stressOk: boolean;
}

export interface IndicativeChecks {
  members: MemberCheck[];
  maxUtilization: number;
  allStressOk: boolean;
  allDeflectionOk: boolean;
}

const DEFLECTION_RATIO = 250;

/** Indicative EC3 §6.3.1 imperfection factor α_imp by section shape (curve a / curve c). */
const BUCKLING_ALPHA: Record<SectionShape, number> = {
  I: 0.21,
  RHS: 0.49,
  RECT: 0.49,
};

/** EC3 §6.3.1 flexural buckling reduction factor χ (≤ 1). */
export function bucklingReduction(lambdaBar: number, alphaImp: number): number {
  const phi = 0.5 * (1 + alphaImp * (lambdaBar - 0.2) + lambdaBar * lambdaBar);
  const root = Math.sqrt(Math.max(0, phi * phi - lambdaBar * lambdaBar));
  return Math.min(1, 1 / (phi + root));
}

export function computeIndicativeChecks(project: Project, result: SolverResult): IndicativeChecks {
  const materials = new Map(mergeMaterials(project.materials).map((m) => [m.id, m]));
  const sections = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s]));
  const memberResultById = new Map(result.members.map((m) => [m.memberId, m]));

  const families = new Map(project.families.map((f) => [f.id, f] as const));

  const checks: MemberCheck[] = [];
  for (const member of project.members) {
    const family = families.get(member.familyId);
    const material = family ? materials.get(family.materialId) : undefined;
    const section = family ? sections.get(family.sectionTypeId) : undefined;
    const mr = memberResultById.get(member.id);
    if (!material || !section || !mr) continue;

    const strength = material.fy ?? material.fck ?? 0;
    const axialStress = mr.maxAbsAxial / section.A;
    const bendingStress = mr.maxAbsMoment / section.Wz;
    const stressUtilization = strength > 0 ? (axialStress + bendingStress) / strength : 0;

    // Simplified EC3 §6.3.1 in-plane buckling: compression members with fy only,
    // effective length L_cr = L (conservative) and one imperfection factor per shape.
    let bucklingChi: number | undefined;
    let bucklingUtilization: number | undefined;
    const maxCompression = mr.axial.reduce((max, point) => Math.max(max, -point.value), 0);
    const fy = material.fy;
    if (
      maxCompression > 0 &&
      fy !== undefined &&
      fy > 0 &&
      material.E > 0 &&
      section.A > 0 &&
      section.Iz > 0
    ) {
      const radius = Math.sqrt(section.Iz / section.A);
      const lambdaBar = (mr.length / radius) / (Math.PI * Math.sqrt(material.E / fy));
      bucklingChi = bucklingReduction(lambdaBar, BUCKLING_ALPHA[section.shape]);
      bucklingUtilization = maxCompression / (bucklingChi * section.A * fy);
    }

    const utilization = Math.max(stressUtilization, bucklingUtilization ?? 0);
    const maxDeflection = maxMemberDisplacement(project, result, member);
    const deflectionLimit = mr.length / DEFLECTION_RATIO;

    checks.push({
      memberId: member.id,
      axialStress,
      bendingStress,
      strength,
      stressUtilization,
      utilization,
      bucklingChi,
      bucklingUtilization,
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
