/**
 * Orientation-independent member diagram helpers (pure domain).
 *
 * Solver results are stored in each member's local frame (node I → node J).
 * When a member is drawn in the opposite direction, local axes and the
 * associated sign conventions flip even though the physical frame forces do
 * not. Presentation therefore normalizes every member to a canonical axis:
 * horizontal-ish members run left → right, vertical members run bottom → top.
 */
import type { DiagramPoint, MemberResult } from "./results.ts";
import { memberTransverseDisplacement } from "./deformation.ts";

export type MemberDiagramKind = "axial" | "shear" | "moment" | "displacement";

/** Member endpoints needed to resolve the member's local axes. */
export interface MemberAxis {
  nodeI: { x: number; y: number };
  nodeJ: { x: number; y: number };
}

export interface CanonicalMemberAxis extends MemberAxis {
  /** True when the stored node I → node J direction is opposite to the canonical one. */
  reversed: boolean;
}

const CANONICAL_EPSILON = 1e-9;

/**
 * Canonical presentation axis of a member: members run left → right
 * (increasing X), or bottom → top (increasing Y) when vertical.
 */
export function canonicalMemberAxis(axis: MemberAxis): CanonicalMemberAxis {
  const { nodeI, nodeJ } = axis;
  const dx = nodeJ.x - nodeI.x;
  const dy = nodeJ.y - nodeI.y;
  const reversed =
    dx < -CANONICAL_EPSILON || (Math.abs(dx) <= CANONICAL_EPSILON && dy < -CANONICAL_EPSILON);
  return reversed
    ? { nodeI: nodeJ, nodeJ: nodeI, reversed: true }
    : { nodeI, nodeJ, reversed: false };
}

function memberLength(axis: MemberAxis, member: MemberResult): number {
  if (member.length > 0) return member.length;
  return Math.hypot(axis.nodeJ.x - axis.nodeI.x, axis.nodeJ.y - axis.nodeI.y);
}

/** Remap sampled points stored from I → J onto the canonical axis. */
function remapPoints(
  points: readonly DiagramPoint[],
  length: number,
  reversed: boolean,
  valueSign: number,
): DiagramPoint[] {
  if (!reversed) return points.map((point) => ({ s: point.s, value: point.value }));
  // Reverse the sample order so `s` stays ascending from the canonical start.
  return points
    .slice()
    .reverse()
    .map((point) => ({ s: length - point.s, value: valueSign * point.value }));
}

/**
 * Diagram points in the canonical member orientation.
 *
 * Values keep their physical meaning: axial force (tension positive) and shear
 * are invariant along the member, while the bending moment sign is flipped for
 * reversed members so sagging stays positive. Displacement values are the
 * signed transverse deflection relative to the canonical normal, which keeps
 * the diagram on the side the member actually deflects toward.
 */
export function canonicalMemberDiagramPoints(
  kind: MemberDiagramKind,
  member: MemberResult,
  axis: MemberAxis,
): DiagramPoint[] {
  const canonical = canonicalMemberAxis(axis);
  const length = memberLength(axis, member);
  if (kind === "displacement") {
    const points = (member.displacement ?? []).map((point) => ({
      s: canonical.reversed ? length - point.s : point.s,
      value: memberTransverseDisplacement(
        canonical.nodeI,
        canonical.nodeJ,
        point.ux,
        point.uy,
      ),
    }));
    return canonical.reversed ? points.reverse() : points;
  }
  const source = kind === "axial" ? member.axial : kind === "shear" ? member.shear : member.moment;
  const valueSign = kind === "moment" && canonical.reversed ? -1 : 1;
  return remapPoints(source, length, canonical.reversed, valueSign);
}
