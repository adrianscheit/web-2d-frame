/** Hit testing in world coordinates (nodes, members, supports, loads, arcs). */
import type { Member, Node, Project, SupportKind } from "../core/model/types.ts";
import { findMemberNear, findNodeNear, type MemberHit, type Point } from "../core/model/editing.ts";
import { buildDofMap } from "../solver/dof-map.ts";
import { angleOf, distPointToSegment, rigidGroupArcs } from "../renderer/geometry.ts";
import type { Camera } from "../renderer/camera.ts";

export interface RigidArcHit {
  nodeId: string;
  groupIndex: number;
}

export function hitNode(project: Project, point: Point, camera: Camera, tolerancePx = 12): Node | null {
  return findNodeNear(project, point, tolerancePx / camera.scale);
}

export function hitMember(project: Project, point: Point, camera: Camera, tolerancePx = 8): MemberHit | null {
  return findMemberNear(project, point, tolerancePx / camera.scale);
}

export function nearestNodeDistance(project: Project, point: Point): number | null {
  let best: number | null = null;
  for (const node of project.nodes) {
    const d = Math.hypot(node.x - point.x, node.y - point.y);
    if (best === null || d < best) best = d;
  }
  return best;
}

function angleWithinSweep(angle: number, start: number, end: number): boolean {
  const twoPi = Math.PI * 2;
  const sweep = end - start;
  if (sweep >= 0) {
    let d = (angle - start) % twoPi;
    if (d < 0) d += twoPi;
    return d <= sweep + 1e-9;
  }
  let d = (start - angle) % twoPi;
  if (d < 0) d += twoPi;
  return d <= -sweep + 1e-9;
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
      if (!a || !b || load.qy === 0) continue;
      const dir = load.qy > 0 ? 1 : -1;
      const offsetVec = { x: 0, y: -dir * offset };
      const rectangle = [
        a,
        b,
        { x: b.x + offsetVec.x, y: b.y + offsetVec.y },
        { x: a.x + offsetVec.x, y: a.y + offsetVec.y },
      ];
      if (pointInPolygon(point, rectangle)) {
        best = { index, kind: "member-udl" };
        bestDistance = 0;
        continue;
      }
      for (let i = 0; i < 5; i++) {
        const t = (i + 0.5) / 5;
        const x = a.x + (b.x - a.x) * t;
        const y = a.y + (b.y - a.y) * t;
        const from = { x, y: y - dir * offset };
        const distance = distPointToSegment(point, from, { x, y });
        if (distance <= bestDistance) {
          bestDistance = distance;
          best = { index, kind: "member-udl" };
        }
      }
    }
  }
  return best;
}

/** Hit test the rigid-group arcs drawn around nodes (radius 17 px). */
export function hitRigidArc(
  project: Project,
  point: Point,
  camera: Camera,
  tolerancePx = 6,
): RigidArcHit | null {
  const dofMap = buildDofMap(project);
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const memberById = new Map(project.members.map((m) => [m.id, m]));
  const radius = 17 / camera.scale;
  const tolerance = tolerancePx / camera.scale;
  let best: RigidArcHit | null = null;
  let bestDistance = tolerance;

  for (const [nodeId, groups] of dofMap.groupsByNode) {
    const node = nodeById.get(nodeId);
    if (!node) continue;
    for (let gi = 0; gi < groups.length; gi++) {
      const group = groups[gi]!;
      if (group.length < 2) continue;
      const angles: number[] = [];
      for (const key of group) {
        const [memberId, end] = key.split("|") as [string, "i" | "j"];
        const member: Member | undefined = memberById.get(memberId);
        if (!member) continue;
        const other = nodeById.get(end === "i" ? member.nodeJ : member.nodeI);
        if (!other) continue;
        angles.push(angleOf(node, other));
      }
      for (const arc of rigidGroupArcs(angles)) {
        const dx = point.x - node.x;
        const dy = point.y - node.y;
        const distance = Math.hypot(dx, dy);
        const radial = Math.abs(distance - radius);
        if (radial > bestDistance) continue;
        const angle = Math.atan2(dy, dx);
        if (!angleWithinSweep(angle, arc.startAngle, arc.endAngle)) continue;
        best = { nodeId, groupIndex: gi };
        bestDistance = radial;
      }
    }
  }
  return best;
}
