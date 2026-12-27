/**
 * Deformed-shape interpolation for 2D frame members (pure domain helper).
 *
 * Member interior displacements are interpolated with the Euler–Bernoulli
 * cubic Hermite shape functions from the member's local end translations and
 * rotations. This makes bending visible even when both end nodes have zero
 * translation (e.g. a simply supported beam under a uniform load).
 */
import type { Member, Project } from "./types.ts";
import type { MemberDisplacementPoint, SolverResult } from "./results.ts";

export interface DeformedPoint {
  /** Parameter along the member, t ∈ [0, 1] from node I to node J. */
  t: number;
  /** Deformed global X coordinate (includes `deformationScale`). SI: m. */
  x: number;
  /** Deformed global Y coordinate (includes `deformationScale`). SI: m. */
  y: number;
  /** Unscaled global X displacement at this point. SI: m. */
  ux: number;
  /** Unscaled global Y displacement at this point. SI: m. */
  uy: number;
}

/** Default number of samples per member for drawing / hit-testing. */
export const DEFORMATION_SAMPLES = 21;

function resolveLocalEndDisplacements(
  project: Project,
  result: SolverResult,
  member: Member,
): number[] | null {
  const memberResult = result.members.find((m) => m.memberId === member.id);
  if (memberResult?.localEndDisplacements && memberResult.localEndDisplacements.length === 6) {
    return memberResult.localEndDisplacements;
  }
  // Fallback for older saved results without per-member local displacements.
  const nodeI = project.nodes.find((n) => n.id === member.nodeI);
  const nodeJ = project.nodes.find((n) => n.id === member.nodeJ);
  if (!nodeI || !nodeJ) return null;
  const dx = nodeJ.x - nodeI.x;
  const dy = nodeJ.y - nodeI.y;
  const L = Math.hypot(dx, dy);
  if (!(L > 0)) return null;
  const c = dx / L;
  const s = dy / L;
  const dI = result.displacements.find((d) => d.nodeId === member.nodeI);
  const dJ = result.displacements.find((d) => d.nodeId === member.nodeJ);
  const uxi = dI?.ux ?? 0;
  const uyi = dI?.uy ?? 0;
  const rzi = dI?.rz ?? 0;
  const uxj = dJ?.ux ?? 0;
  const uyj = dJ?.uy ?? 0;
  const rzj = dJ?.rz ?? 0;
  return [
    c * uxi + s * uyi,
    -s * uxi + c * uyi,
    rzi,
    c * uxj + s * uyj,
    -s * uxj + c * uyj,
    rzj,
  ];
}

/**
 * Resample the stored exact displacement field of a member to `samples` points.
 * Falls back to `null` for older saved results without sampled displacements.
 */
function resolveStoredDisplacement(
  result: SolverResult,
  member: Member,
  samples: number,
): MemberDisplacementPoint[] | null {
  const stored = result.members.find((m) => m.memberId === member.id)?.displacement;
  if (!stored || stored.length < 2) return null;
  if (stored.length === samples) return stored;
  const count = Math.max(2, Math.floor(samples));
  const maxIndex = stored.length - 1;
  const resampled: MemberDisplacementPoint[] = [];
  for (let i = 0; i < count; i++) {
    const pos = (i / (count - 1)) * maxIndex;
    const i0 = Math.min(maxIndex - 1, Math.floor(pos));
    const frac = pos - i0;
    const a = stored[i0]!;
    const b = stored[i0 + 1]!;
    resampled.push({
      s: a.s + (b.s - a.s) * frac,
      ux: a.ux + (b.ux - a.ux) * frac,
      uy: a.uy + (b.uy - a.uy) * frac,
      rz: a.rz + (b.rz - a.rz) * frac,
    });
  }
  return resampled;
}

/**
 * Signed transverse component (local v) of a global displacement `(ux, uy)`
 * for a member from node I to node J. The member's local y axis in world
 * coordinates is its left normal `n = (−dy/L, dx/L)`, so the result is the
 * component along `n`.
 *
 * Displacement diagrams plot this ordinate along the member normal so the
 * diagram appears on the side the member actually deflects toward, matching
 * the deformed shape.
 */
export function memberTransverseDisplacement(
  nodeI: { x: number; y: number },
  nodeJ: { x: number; y: number },
  ux: number,
  uy: number,
): number {
  const dx = nodeJ.x - nodeI.x;
  const dy = nodeJ.y - nodeI.y;
  const L = Math.hypot(dx, dy);
  if (!(L > 0)) return 0;
  return (-dy / L) * ux + (dx / L) * uy;
}

/**
 * Sample the deformed shape of a member in global coordinates.
 * Returns `null` if the member references missing or coincident nodes.
 */
export function sampleMemberDeformation(
  project: Project,
  result: SolverResult,
  member: Member,
  deformationScale = 1,
  samples = DEFORMATION_SAMPLES,
): DeformedPoint[] | null {
  const nodeI = project.nodes.find((n) => n.id === member.nodeI);
  const nodeJ = project.nodes.find((n) => n.id === member.nodeJ);
  if (!nodeI || !nodeJ) return null;
  const dx = nodeJ.x - nodeI.x;
  const dy = nodeJ.y - nodeI.y;
  const L = Math.hypot(dx, dy);
  if (!(L > 0)) return null;
  const c = dx / L;
  const s = dy / L;

  const count = Math.max(2, Math.floor(samples));
  const stored = resolveStoredDisplacement(result, member, count);
  if (stored) {
    return stored.map((point) => {
      const t = point.s / L;
      return {
        t,
        x: nodeI.x + dx * t + point.ux * deformationScale,
        y: nodeI.y + dy * t + point.uy * deformationScale,
        ux: point.ux,
        uy: point.uy,
      };
    });
  }

  const local = resolveLocalEndDisplacements(project, result, member) ?? [0, 0, 0, 0, 0, 0];
  const ui = local[0]!;
  const vi = local[1]!;
  const ti = local[2]!;
  const uj = local[3]!;
  const vj = local[4]!;
  const tj = local[5]!;

  const points: DeformedPoint[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const t2 = t * t;
    const t3 = t2 * t;
    // Axial linear shape functions and transverse Hermite cubics.
    const n1 = 1 - t;
    const n2 = 1 - 3 * t2 + 2 * t3;
    const n3 = L * (t - 2 * t2 + t3);
    const n4 = t;
    const n5 = 3 * t2 - 2 * t3;
    const n6 = L * (-t2 + t3);
    const localU = n1 * ui + n4 * uj;
    const localV = n2 * vi + n3 * ti + n5 * vj + n6 * tj;
    // Local → global displacement (local x = (c, s), local y = (−s, c)).
    const ux = c * localU - s * localV;
    const uy = s * localU + c * localV;
    points.push({
      t,
      x: nodeI.x + dx * t + ux * deformationScale,
      y: nodeI.y + dy * t + uy * deformationScale,
      ux,
      uy,
    });
  }
  return points;
}

/** Largest unscaled displacement magnitude along a member's deformed curve. */
export function maxMemberDisplacement(
  project: Project,
  result: SolverResult,
  member: Member,
  samples = DEFORMATION_SAMPLES,
): number {
  const points = sampleMemberDeformation(project, result, member, 1, samples);
  if (!points) return 0;
  let max = 0;
  for (const point of points) max = Math.max(max, Math.hypot(point.ux, point.uy));
  return max;
}

/** Largest unscaled displacement magnitude across all members. */
export function maxInterpolatedDisplacement(
  project: Project,
  result: SolverResult,
  samples = DEFORMATION_SAMPLES,
): number {
  let max = 0;
  for (const member of project.members) {
    max = Math.max(max, maxMemberDisplacement(project, result, member, samples));
  }
  return max;
}
