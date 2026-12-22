/** Hit testing in world coordinates (nodes, members, supports, loads, arcs). */
import { distributionFactor, type Node, type Project, type SupportKind } from "../core/model/types.ts";
import type { SolverResult } from "../core/model/results.ts";
import { angleToDirection } from "../core/model/angles.ts";
import {
  findMemberNear,
  findNodeNear,
  memberLoadValues,
  projectPointOnSegment,
  type MemberHit,
  type Point,
} from "../core/model/editing.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import { sampleMemberDeformation } from "../core/model/deformation.ts";
import { buildDofMap } from "../solver/dof-map.ts";
import { distPointToSegment, rigidRingRadiusPx } from "../renderer/geometry.ts";
import { memberLabelLayout, memberLabelText, wrapLabelLine } from "../renderer/scene.ts";
import type { Camera } from "../renderer/camera.ts";

export interface RigidArcHit {
  nodeId: string;
  groupIndex: number;
}

export function hitNode(project: Project, point: Point, camera: Camera, tolerancePx = 12): Node | null {
  return findNodeNear(project, point, tolerancePx / camera.scale);
}

export function hitMember(project: Project, point: Point, camera: Camera, tolerancePx = 8): MemberHit | null {
  const direct = findMemberNear(project, point, tolerancePx / camera.scale);
  if (direct) return direct;
  // Member labels (material · section) are selectable together with the member.
  const nodeById = new Map(project.nodes.map((n) => [n.id, n] as const));
  const materialById = new Map(mergeMaterials(project.materials).map((m) => [m.id, m] as const));
  const sectionById = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s] as const));
  const screenPoint = camera.worldToScreen(point);
  let best: MemberHit | null = null;
  let bestDistance = Infinity;
  for (const member of project.members) {
    const a = nodeById.get(member.nodeI);
    const b = nodeById.get(member.nodeJ);
    if (!a || !b) continue;
    const labelLayout = memberLabelLayout(a, b, camera);
    const labelWorld = labelLayout.position;
    const labelScreen = camera.worldToScreen(labelWorld);
    const text = memberLabelText(member, materialById, sectionById);
    const lines = wrapLabelLine(text);
    const maxLineLength = Math.max(...lines.map((line) => line.length));
    const halfWidth = Math.max(24, maxLineLength * 3.3);
    // Labels are anchored by their bottom edge near the member and grow upward
    // (local negative Y) across multiple lines.
    const blockHeight = lines.length * 10 * 1.25;
    // Transform the screen delta into the rotated label's local axes.
    const dxRaw = screenPoint.x - labelScreen.x;
    const dyRaw = screenPoint.y - labelScreen.y;
    const cos = Math.cos(labelLayout.rotation);
    const sin = Math.sin(labelLayout.rotation);
    const dx = dxRaw * cos + dyRaw * sin;
    const dy = -dxRaw * sin + dyRaw * cos;
    if (Math.abs(dx) <= halfWidth && dy >= -(blockHeight + 4) && dy <= 4) {
      const distance = Math.hypot(dxRaw, dyRaw);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { member, t: 0.5, point: labelWorld, distance: 0 };
      }
    }
  }
  return best;
}

/** Hit test the exaggerated deformed-shape member lines in results view. */
export function hitDeformedMember(
  project: Project,
  results: SolverResult,
  deformationScale: number,
  point: Point,
  camera: Camera,
  tolerancePx = 10,
): MemberHit | null {
  const nodeById = new Map(project.nodes.map((n) => [n.id, n] as const));
  const dispByNode = new Map(results.displacements.map((d) => [d.nodeId, d] as const));
  const deformed = (nodeId: string): Point | null => {
    const node = nodeById.get(nodeId);
    if (!node) return null;
    const d = dispByNode.get(nodeId);
    if (!d) return node;
    return {
      x: node.x + d.ux * deformationScale,
      y: node.y + d.uy * deformationScale,
    };
  };
  const tolerance = tolerancePx / camera.scale;
  let best: MemberHit | null = null;
  for (const member of project.members) {
    const points = sampleMemberDeformation(project, results, member, deformationScale);
    if (points && points.length >= 2) {
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i]!;
        const b = points[i + 1]!;
        const hit = projectPointOnSegment(point, a, b);
        if (hit.distance <= tolerance && (!best || hit.distance < best.distance)) {
          const t = (i + hit.t) / (points.length - 1);
          best = { member, t, point: hit.point, distance: hit.distance };
        }
      }
      continue;
    }
    const a = deformed(member.nodeI);
    const b = deformed(member.nodeJ);
    if (!a || !b) continue;
    const hit = projectPointOnSegment(point, a, b);
    if (hit.distance <= tolerance && (!best || hit.distance < best.distance)) {
      best = { member, t: hit.t, point: hit.point, distance: hit.distance };
    }
  }
  return best;
}

export function nearestNodeDistance(project: Project, point: Point): number | null {
  let best: number | null = null;
  for (const node of project.nodes) {
    const d = Math.hypot(node.x - point.x, node.y - point.y);
    if (best === null || d < best) best = d;
  }
  return best;
}

export interface SupportHit {
  nodeId: string;
  kind: SupportKind;
}

/** Hit test support symbols, which are drawn below their node (world -Y). */
export function hitSupport(
  project: Project,
  point: Point,
  camera: Camera,
  tolerancePx = 16,
): SupportHit | null {
  const supportByNode = new Map(project.supports.map((s) => [s.nodeId, s]));
  const tolerance = tolerancePx / camera.scale;
  let best: SupportHit | null = null;
  let bestDistance = Infinity;
  for (const node of project.nodes) {
    const support = supportByNode.get(node.id);
    if (!support) continue;
    const dx = point.x - node.x;
    const dy = point.y - node.y;
    if (Math.abs(dx) > tolerance) continue;
    if (dy > -tolerance * 0.1 || dy < -tolerance * 2.2) continue;
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { nodeId: node.id, kind: support.kind };
    }
  }
  return best;
}

export interface LoadHit {
  index: number;
  kind: "nodal" | "member-udl";
}

function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    const intersects =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Hit test loads (nodal arrows/moment arcs and member UDL arrows/rectangle). */
export function hitLoad(
  project: Project,
  point: Point,
  camera: Camera,
  tolerancePx = 8,
): LoadHit | null {
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const memberById = new Map(project.members.map((m) => [m.id, m]));
  const tolerance = tolerancePx / camera.scale;
  const arrowLen = 34 / camera.scale;
  const offset = 24 / camera.scale;
  let best: LoadHit | null = null;
  let bestDistance = tolerance;

  for (let index = 0; index < project.loads.length; index++) {
    const load = project.loads[index]!;
    if (load.kind === "nodal") {
      const node = nodeById.get(load.nodeId);
      if (!node) continue;
      const magnitude = Math.hypot(load.fx, load.fy);
      if (magnitude > 0) {
        const dirx = load.fx / magnitude;
        const diry = load.fy / magnitude;
        const from = { x: node.x - dirx * arrowLen, y: node.y - diry * arrowLen };
        const distance = distPointToSegment(point, from, node);
        if (distance <= bestDistance) {
          bestDistance = distance;
          best = { index, kind: "nodal" };
        }
      }
      if (load.mz !== 0) {
        const radius = 18 / camera.scale;
        const distance = Math.abs(Math.hypot(point.x - node.x, point.y - node.y) - radius);
        if (distance <= bestDistance) {
          bestDistance = distance;
          best = { index, kind: "nodal" };
        }
      }
    } else if (load.kind === "member-udl") {
      const member = memberById.get(load.memberId);
      if (!member) continue;
      const a = nodeById.get(member.nodeI);
      const b = nodeById.get(member.nodeJ);
      if (!a || !b) continue;
      const values = memberLoadValues(load);
      if (!values) continue;
      const { magnitude, angle: angleDeg, distribution } = values;
      if (magnitude === 0) continue;
      const dir = angleToDirection(angleDeg);
      const samples = 10;
      const base: Point[] = [];
      const tail: Point[] = [];
      for (let i = 0; i <= samples; i++) {
        const t = i / samples;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const factor = distributionFactor(distribution, t);
        base.push(p);
        tail.push({ x: p.x - dir.x * offset * factor, y: p.y - dir.y * offset * factor });
      }
      const polygon = [...base, ...tail.slice().reverse()];
      if (pointInPolygon(point, polygon)) {
        best = { index, kind: "member-udl" };
        bestDistance = 0;
        continue;
      }
      for (let i = 0; i < 5; i++) {
        const t = (i + 0.5) / 5;
        const factor = distributionFactor(distribution, t);
        if (factor <= 1e-6) continue;
        const basePt = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        const from = {
          x: basePt.x - dir.x * offset * factor,
          y: basePt.y - dir.y * offset * factor,
        };
        const distance = distPointToSegment(point, from, basePt);
        if (distance <= bestDistance) {
          bestDistance = distance;
          best = { index, kind: "member-udl" };
        }
      }
    }
  }
  return best;
}

/** Hit test the full concentric rigid-group circles drawn around nodes. */
export function hitRigidArc(
  project: Project,
  point: Point,
  camera: Camera,
  tolerancePx = 6,
): RigidArcHit | null {
  const dofMap = buildDofMap(project);
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const tolerance = tolerancePx / camera.scale;
  let best: RigidArcHit | null = null;
  let bestDistance = tolerance;

  for (const [nodeId, groups] of dofMap.groupsByNode) {
    const node = nodeById.get(nodeId);
    if (!node) continue;
    const distance = Math.hypot(point.x - node.x, point.y - node.y);
    const visibleGroups = groups.filter((group) => group.length >= 2);
    for (let gi = 0; gi < visibleGroups.length; gi++) {
      const radius = rigidRingRadiusPx(gi) / camera.scale;
      const radial = Math.abs(distance - radius);
      if (radial <= bestDistance) {
        best = { nodeId, groupIndex: gi };
        bestDistance = radial;
      }
    }
  }
  return best;
}

export interface ReactionHit {
  nodeId: string;
}

/** Hit test solver reaction arrows and reaction moment arcs. */
export function hitReaction(
  project: Project,
  results: SolverResult,
  point: Point,
  camera: Camera,
  tolerancePx = 8,
): ReactionHit | null {
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const tolerance = tolerancePx / camera.scale;
  const arrowLen = 34 / camera.scale;
  let best: ReactionHit | null = null;
  let bestDistance = tolerance;
  for (const reaction of results.reactions) {
    const node = nodeById.get(reaction.nodeId);
    if (!node) continue;
    const mag = Math.hypot(reaction.fx, reaction.fy);
    if (mag > 1e-6) {
      const to = {
        x: node.x + (reaction.fx / mag) * arrowLen,
        y: node.y + (reaction.fy / mag) * arrowLen,
      };
      const distance = distPointToSegment(point, node, to);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = { nodeId: reaction.nodeId };
      }
    }
    if (Math.abs(reaction.mz) > 1e-6) {
      const radius = 18 / camera.scale;
      const distance = Math.abs(Math.hypot(point.x - node.x, point.y - node.y) - radius);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = { nodeId: reaction.nodeId };
      }
    }
  }
  return best;
}
