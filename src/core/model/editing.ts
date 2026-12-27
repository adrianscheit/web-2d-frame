/**
 * Pure model-editing operations (no UI/WebGL dependencies).
 *
 * Implements domain rules from AGENTS.md §4: automatic member splitting when
 * connecting mid-span, orphan-node cleanup, and rigid connection groups.
 */
import type {
  Family,
  Material,
  Member,
  MemberLoad,
  MemberLoadDistribution,
  Node,
  Project,
  SectionType,
} from "./types.ts";
import { DEFAULT_LOAD_ANGLE_DEG } from "./types.ts";
import { angleToDirection } from "./angles.ts";
import { findMaterial } from "../materials/library.ts";
import { findSectionType } from "../sections/library.ts";
import { findFamilyConflict, normalizeFamilyName } from "./families.ts";

export interface Point {
  x: number;
  y: number;
}

export function nextId(prefix: string, existing: Iterable<string>): string {
  const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\d+)$`);
  let max = 0;
  for (const id of existing) {
    const match = pattern.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${max + 1}`;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Node coordinates are kept clean to 1 nm in model units (SI metres). */
const COORDINATE_DECIMALS = 9;

/** Round a computed coordinate to a clean value (1e-9 m by default, normalizing -0). */
export function cleanCoordinate(value: number, decimals = COORDINATE_DECIMALS): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Snap `value` to the nearest multiple of `step` with clean decimal output
 * (e.g. 0.30000000000000004 → 0.3 for step 0.1). Grid steps below 1 follow a
 * 1 / 2 / 5 × 10ⁿ sequence, so they have exact integer reciprocals and snapping
 * as integer index / factor avoids both float noise and half-step mis-rounding.
 */
export function snapToStep(value: number, step: number): number {
  if (!(step > 0) || !Number.isFinite(step)) return value;
  if (step >= 1) {
    const snapped = Math.round(value / step) * step;
    return snapped === 0 ? 0 : snapped;
  }
  const factor = Math.round(1 / step);
  if (!Number.isFinite(factor) || factor <= 0) {
    const snapped = Math.round(value / step) * step;
    return snapped === 0 ? 0 : snapped;
  }
  const snapped = Math.round(value * factor) / factor;
  return snapped === 0 ? 0 : snapped;
}

export function projectPointOnSegment(
  p: Point,
  a: Point,
  b: Point,
): { t: number; point: Point; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return { t: 0, point: { x: a.x, y: a.y }, distance: distance(p, a) };
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point = { x: a.x + t * dx, y: a.y + t * dy };
  return { t, point, distance: distance(p, point) };
}

export function findNodeNear(
  project: Project,
  point: Point,
  tolerance: number,
  excludeNodeId?: string,
): Node | null {
  let best: Node | null = null;
  let bestDist = tolerance;
  for (const node of project.nodes) {
    if (node.id === excludeNodeId) continue;
    const d = distance(node, point);
    if (d <= bestDist) {
      best = node;
      bestDist = d;
    }
  }
  return best;
}

export type SnapTarget = "node" | "grid";

export interface SnapResult {
  point: Point;
  target: SnapTarget;
  node: Node | null;
}

/**
 * Resolve an edit/snap target: existing nodes always take priority over the
 * adaptive grid, so a node carrying floating-point noise (e.g. 0.09999999999999998)
 * wins over a grid point at 0.1. `excludeNodeId` skips a node being dragged/moved.
 */
export function snapPointForEdit(
  project: Project,
  point: Point,
  nodeTolerance: number,
  gridStep: number,
  excludeNodeId?: string,
): SnapResult {
  const node = findNodeNear(project, point, nodeTolerance, excludeNodeId);
  if (node) return { point: { x: node.x, y: node.y }, target: "node", node };
  return {
    point: { x: snapToStep(point.x, gridStep), y: snapToStep(point.y, gridStep) },
    target: "grid",
    node: null,
  };
}

export interface MemberHit {
  member: Member;
  t: number;
  point: Point;
  distance: number;
}

export function findMemberNear(project: Project, point: Point, tolerance: number): MemberHit | null {
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  let best: MemberHit | null = null;
  for (const member of project.members) {
    const a = nodeById.get(member.nodeI);
    const b = nodeById.get(member.nodeJ);
    if (!a || !b) continue;
    const hit = projectPointOnSegment(point, a, b);
    if (hit.distance <= tolerance && (!best || hit.distance < best.distance)) {
      best = { member, t: hit.t, point: hit.point, distance: hit.distance };
    }
  }
  return best;
}

export function incidentMembers(project: Project, nodeId: string): Member[] {
  return project.members.filter((m) => m.nodeI === nodeId || m.nodeJ === nodeId);
}

/** Split a member at the projection of `point` onto it. Returns the new node. */
export function splitMember(project: Project, memberId: string, point: Point): Node {
  const member = project.members.find((m) => m.id === memberId);
  if (!member) throw new Error(`Member ${memberId} not found`);
  const nodeI = project.nodes.find((n) => n.id === member.nodeI);
  const nodeJ = project.nodes.find((n) => n.id === member.nodeJ);
  if (!nodeI || !nodeJ) throw new Error(`Member ${memberId} has missing nodes`);

  const hit = projectPointOnSegment(point, nodeI, nodeJ);
  if (hit.t <= 0.001) return nodeI;
  if (hit.t >= 0.999) return nodeJ;

  const newNode: Node = {
    id: nextId("N", project.nodes.map((n) => n.id)),
    x: cleanCoordinate(hit.point.x),
    y: cleanCoordinate(hit.point.y),
  };
  project.nodes.push(newNode);

  const newMember: Member = {
    id: nextId("M", project.members.map((m) => m.id)),
    nodeI: newNode.id,
    nodeJ: member.nodeJ,
    familyId: member.familyId,
  };
  project.members.push(newMember);

  // Original member now spans nodeI -> newNode.
  member.nodeJ = newNode.id;

  // Duplicate the member load onto the new segment (same intensity conserves load).
  if (member.load) {
    newMember.load = { ...member.load };
  }

  // Rigid groups at the original J node must now reference the new member.
  if (nodeJ.rigidGroups) {
    nodeJ.rigidGroups = nodeJ.rigidGroups.map((group) =>
      group.map((id) => (id === memberId ? newMember.id : id)),
    );
  }

  return newNode;
}

/**
 * Return the node at `point`, reusing an existing node or splitting a member
 * if the point lies mid-span; otherwise create a new node.
 */
export function ensureNodeAt(project: Project, point: Point, tolerance: number): Node {
  const existing = findNodeNear(project, point, tolerance);
  if (existing) return existing;
  const hit = findMemberNear(project, point, tolerance);
  if (hit && hit.t > 0.001 && hit.t < 0.999) {
    return splitMember(project, hit.member.id, hit.point);
  }
  const node: Node = {
    id: nextId("N", project.nodes.map((n) => n.id)),
    x: cleanCoordinate(point.x),
    y: cleanCoordinate(point.y),
  };
  project.nodes.push(node);
  return node;
}

function attachMemberToNodeGroups(
  project: Project,
  nodeId: string,
  memberId: string,
  rigid: boolean,
): void {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  const others = incidentMembers(project, nodeId)
    .map((m) => m.id)
    .filter((id) => id !== memberId);
  if (others.length === 0) return;
  if (rigid) {
    const groups = node.rigidGroups;
    if (groups && groups.length > 0) groups[0]!.push(memberId);
    // Otherwise all incident ends share the default single rigid group.
    return;
  }
  // Hinged end: keep the new member end in its own rotational group.
  const groups = resolvedGroups(project, nodeId)
    .map((group) => group.filter((id) => id !== memberId))
    .filter((group) => group.length > 0);
  groups.push([memberId]);
  normalizeGroups(project, nodeId, groups);
}

/**
 * Create a member between two points, splitting existing members as needed.
 * `rigidBothEnds` controls whether the new member ends are rigidly connected to
 * the other members at their nodes (default) or hinged (own rotational group).
 */
export function addMemberBetween(
  project: Project,
  a: Point,
  b: Point,
  familyId: string,
  tolerance: number,
  rigidBothEnds = true,
): Member | null {
  const nodeA = ensureNodeAt(project, a, tolerance);
  const nodeB = ensureNodeAt(project, b, tolerance);
  if (nodeA.id === nodeB.id) return null;

  const existing = project.members.find(
    (m) =>
      (m.nodeI === nodeA.id && m.nodeJ === nodeB.id) ||
      (m.nodeI === nodeB.id && m.nodeJ === nodeA.id),
  );
  if (existing) return existing;

  const member: Member = {
    id: nextId("M", project.members.map((m) => m.id)),
    nodeI: nodeA.id,
    nodeJ: nodeB.id,
    familyId,
  };
  project.members.push(member);
  attachMemberToNodeGroups(project, nodeA.id, member.id, rigidBothEnds);
  attachMemberToNodeGroups(project, nodeB.id, member.id, rigidBothEnds);
  return member;
}

export function removeOrphanNodes(project: Project): void {
  const keep = new Set<string>();
  for (const member of project.members) {
    keep.add(member.nodeI);
    keep.add(member.nodeJ);
  }
  for (const node of project.nodes) {
    if (node.support || node.load || (node.rigidGroups && node.rigidGroups.length > 0)) {
      keep.add(node.id);
    }
  }
  project.nodes = project.nodes.filter((n) => keep.has(n.id));
}

/** Rewrite a node's rigid groups with a custom member-id filter/remapper. */
function mapNodeRigidGroups(node: Node, mapId: (id: string) => string | null): void {
  if (!node.rigidGroups) return;
  const groups = node.rigidGroups
    .map((group) =>
      Array.from(
        new Set(
          group
            .map(mapId)
            .filter((id): id is string => id !== null),
        ),
      ),
    )
    .filter((group) => group.length > 0);
  if (groups.length > 0) node.rigidGroups = groups;
  else delete node.rigidGroups;
}

export function removeMember(project: Project, memberId: string): void {
  project.members = project.members.filter((m) => m.id !== memberId);
  for (const node of project.nodes) {
    mapNodeRigidGroups(node, (id) => (id === memberId ? null : id));
  }
  removeOrphanNodes(project);
}

function collinearThroughNode(node: Node, a: Node, b: Node): boolean {
  const v1 = { x: a.x - node.x, y: a.y - node.y };
  const v2 = { x: b.x - node.x, y: b.y - node.y };
  const len1 = Math.hypot(v1.x, v1.y);
  const len2 = Math.hypot(v2.x, v2.y);
  if (len1 === 0 || len2 === 0) return false;
  const cross = Math.abs(v1.x * v2.y - v1.y * v2.x) / (len1 * len2);
  const dot = v1.x * v2.x + v1.y * v2.y;
  return cross < 1e-6 && dot < 0;
}

/**
 * Remove a node.
 *
 * Any pair of incident members that form a straight line through the node and
 * use the same material and section are merged into one member. Every
 * unpaired incident member (does not form such a line) is removed. Supports
 * and nodal loads at the removed node go away.
 */
export function removeNode(project: Project, nodeId: string): void {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  const attached = incidentMembers(project, nodeId);

  const used = new Set<string>();
  const pairs: {
    m1: Member;
    m2: Member;
    n1: Node;
    n2: Node;
  }[] = [];
  for (let i = 0; i < attached.length; i++) {
    const m1 = attached[i]!;
    if (used.has(m1.id)) continue;
    const otherId1 = m1.nodeI === nodeId ? m1.nodeJ : m1.nodeI;
    const n1 = project.nodes.find((n) => n.id === otherId1);
    if (!n1) continue;
    for (let j = i + 1; j < attached.length; j++) {
      const m2 = attached[j]!;
      if (used.has(m2.id)) continue;
      if (m1.familyId !== m2.familyId) continue;
      const otherId2 = m2.nodeI === nodeId ? m2.nodeJ : m2.nodeI;
      if (otherId1 === otherId2) continue;
      const n2 = project.nodes.find((n) => n.id === otherId2);
      if (!n2 || !collinearThroughNode(node, n1, n2)) continue;
      used.add(m1.id);
      used.add(m2.id);
      pairs.push({ m1, m2, n1, n2 });
      break;
    }
  }

  const removedIds = new Set<string>();
  const replacedBy = new Map<string, string>();

  // Remove every incident member that does not participate in a collinear pair.
  for (const member of attached) {
    if (used.has(member.id)) continue;
    removedIds.add(member.id);
    project.members = project.members.filter((m) => m.id !== member.id);
  }

  // Merge each collinear matching pair into a single member.
  for (const { m1, m2, n1, n2 } of pairs) {
    const preservedLoad = m1.load ?? m2.load;
    project.members = project.members.filter((m) => m.id !== m1.id && m.id !== m2.id);
    const newId = nextId("M", project.members.map((m) => m.id));
    project.members.push({
      id: newId,
      nodeI: n1.id,
      nodeJ: n2.id,
      familyId: m1.familyId,
      ...(preservedLoad ? { load: { ...preservedLoad } } : {}),
    });
    removedIds.add(m1.id);
    removedIds.add(m2.id);
    replacedBy.set(m1.id, newId);
    replacedBy.set(m2.id, newId);
  }

  // The removed node disappears together with its support, load and rigid groups.
  project.nodes = project.nodes.filter((n) => n.id !== nodeId);
  for (const remaining of project.nodes) {
    mapNodeRigidGroups(remaining, (id) => {
      if (removedIds.has(id)) return null;
      return replacedBy.get(id) ?? id;
    });
  }
  removeOrphanNodes(project);
}

/**
 * Whether rigid-group membership at a node can affect the analysis.
 *
 * A fixed support constrains every rotational DOF at the node, so grouping
 * member ends into rigid groups is meaningless there (the solver ignores the
 * distinctions). Pin and roller supports leave rotation free, so rigid groups
 * remain effective. The stored data is never deleted: changing the support back
 * to pin/roller makes existing groups effective again.
 */
export function rigidGroupsEffective(node: Pick<Node, "support">): boolean {
  return node.support !== "fixed";
}

/** Resolved rigid groups at a node (explicit or the default single group). */
export function resolvedGroups(project: Project, nodeId: string): string[][] {
  const incident = incidentMembers(project, nodeId).map((m) => m.id);
  if (incident.length === 0) return [];
  const node = project.nodes.find((n) => n.id === nodeId);
  const explicit = node?.rigidGroups;
  if (!explicit) return [incident];
  const incidentSet = new Set(incident);
  const assigned = new Set<string>();
  const groups: string[][] = [];
  for (const group of explicit) {
    const filtered: string[] = [];
    for (const id of group) {
      if (incidentSet.has(id) && !assigned.has(id)) {
        assigned.add(id);
        filtered.push(id);
      }
    }
    if (filtered.length > 0) groups.push(filtered);
  }
  for (const id of incident) {
    if (!assigned.has(id)) groups.push([id]);
  }
  return groups;
}

function normalizeGroups(project: Project, nodeId: string, groups: string[][]): void {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  const incident = incidentMembers(project, nodeId).map((m) => m.id);
  const incidentSet = new Set(incident);
  const seen = new Set<string>();
  const cleaned: string[][] = [];
  for (const group of groups) {
    const filtered: string[] = [];
    for (const id of group) {
      if (incidentSet.has(id) && !seen.has(id)) {
        seen.add(id);
        filtered.push(id);
      }
    }
    if (filtered.length > 0) cleaned.push(filtered);
  }
  for (const id of incident) {
    if (!seen.has(id)) cleaned.push([id]);
  }
  const isDefault = cleaned.length <= 1;
  if (isDefault) delete node.rigidGroups;
  else node.rigidGroups = cleaned;
}

/** Drag member A onto member B at a node: create a new rigid group {A, B}. */
export function createRigidGroup(project: Project, nodeId: string, memberA: string, memberB: string): void {
  if (memberA === memberB) return;
  const groups = resolvedGroups(project, nodeId).map((group) =>
    group.filter((id) => id !== memberA && id !== memberB),
  );
  const remaining = groups.filter((group) => group.length > 0);
  remaining.push([memberA, memberB]);
  normalizeGroups(project, nodeId, remaining);
}

/** Drag a member onto an existing rigid-group arc: add it to that group. */
export function addToRigidGroup(project: Project, nodeId: string, groupIndex: number, memberId: string): void {
  const groups = resolvedGroups(project, nodeId);
  if (groupIndex < 0 || groupIndex >= groups.length) return;
  const target = groups[groupIndex]!;
  if (target.includes(memberId)) return;
  const updated = groups.map((group, index) =>
    index === groupIndex ? [...group, memberId] : group.filter((id) => id !== memberId),
  );
  normalizeGroups(project, nodeId, updated);
}

/**
 * Remove a member from a specific rigid group at a node (moving only that
 * member into its own group / hinge). Other members of the group stay together.
 */
export function removeFromRigidGroup(
  project: Project,
  nodeId: string,
  groupIndex: number,
  memberId: string,
): void {
  const groups = resolvedGroups(project, nodeId);
  const target = groups[groupIndex];
  if (!target || !target.includes(memberId) || target.length <= 1) return;
  const updated = groups
    .map((group, index) =>
      index === groupIndex ? group.filter((id) => id !== memberId) : group,
    )
    .filter((group) => group.length > 0);
  updated.push([memberId]);
  normalizeGroups(project, nodeId, updated);
}

/**
 * Remove a member end from every rigid group at a node. Groups left with fewer
 * than 2 members are dropped completely (they cease to be rigid groups), so the
 * removed member and its former partners hinge independently.
 */
export function removeMemberFromRigidGroups(
  project: Project,
  nodeId: string,
  memberId: string,
): void {
  const groups = resolvedGroups(project, nodeId);
  const updated: string[][] = [];
  for (const group of groups) {
    if (group.length < 2) continue;
    const filtered = group.filter((id) => id !== memberId);
    if (filtered.length >= 2) updated.push(filtered);
  }
  normalizeGroups(project, nodeId, updated);
}

/** Connect all incident member ends at a node into a single rigid group. */
export function connectAllRigidGroups(project: Project, nodeId: string): void {
  const incident = incidentMembers(project, nodeId).map((m) => m.id);
  if (incident.length === 0) return;
  normalizeGroups(project, nodeId, [incident]);
}

/**
 * Create one rigid group from the given currently non-rigid member ends at a
 * node. Members already in a rigid group are left untouched, so every member
 * end belongs to at most one rigid group at a node.
 */
export function createRigidGroupFromMembers(
  project: Project,
  nodeId: string,
  memberIds: string[],
): void {
  const incident = new Set(incidentMembers(project, nodeId).map((m) => m.id));
  const groups = resolvedGroups(project, nodeId);
  const rigidIds = new Set<string>();
  const kept: string[][] = [];
  for (const group of groups) {
    if (group.length < 2) continue;
    const filtered = [...new Set(group)].filter((id) => incident.has(id));
    if (filtered.length < 2) continue;
    kept.push(filtered);
    for (const id of filtered) rigidIds.add(id);
  }
  const candidates = Array.from(new Set(memberIds)).filter(
    (id) => incident.has(id) && !rigidIds.has(id),
  );
  if (candidates.length < 2) return;
  kept.push(candidates);
  normalizeGroups(project, nodeId, kept);
}

/** Replace the rigid grouping at a node, normalizing membership. */
export function setRigidGroups(project: Project, nodeId: string, groups: string[][]): void {
  normalizeGroups(project, nodeId, groups);
}

/** Break a rigid group at a node: every incident member becomes its own group. */
export function breakRigidGroup(project: Project, nodeId: string): void {
  const incident = incidentMembers(project, nodeId).map((m) => m.id);
  if (incident.length < 2) return;
  normalizeGroups(
    project,
    nodeId,
    incident.map((id) => [id]),
  );
}

/**
 * Add two member ends at a shared node to the same rigid group. If either end
 * already belongs to a rigid group, that group is extended/merged.
 */
export function addPairToRigidGroup(project: Project, nodeId: string, a: string, b: string): void {
  if (a === b) return;
  const groups = resolvedGroups(project, nodeId);
  const groupA = groups.find((group) => group.includes(a));
  const groupB = groups.find((group) => group.includes(b));
  if (groupA && groupA === groupB) return;
  const merged = new Set<string>([...(groupA ?? [a]), ...(groupB ?? [b]), a, b]);
  const remaining = groups
    .filter((group) => group !== groupA && group !== groupB)
    .map((group) => group.filter((id) => !merged.has(id)))
    .filter((group) => group.length > 0);
  remaining.push([...merged]);
  normalizeGroups(project, nodeId, remaining);
}

/** Remove two member ends at a shared node from rigid groups (each becomes hinged). */
export function removePairFromRigidGroup(project: Project, nodeId: string, a: string, b: string): void {
  const groups = resolvedGroups(project, nodeId);
  const updated = groups
    .map((group) => group.filter((id) => id !== a && id !== b))
    .filter((group) => group.length > 0);
  updated.push([a]);
  if (b !== a) updated.push([b]);
  normalizeGroups(project, nodeId, updated);
}

/** Rotate the member's other end around `nodeId`, preserving its length. */
export function setMemberAngleAtNode(
  project: Project,
  nodeId: string,
  memberId: string,
  angleDeg: number,
): void {
  if (!Number.isFinite(angleDeg)) return;
  const node = project.nodes.find((n) => n.id === nodeId);
  const member = project.members.find((m) => m.id === memberId);
  if (!node || !member) return;
  if (member.nodeI !== nodeId && member.nodeJ !== nodeId) return;
  const otherId = member.nodeI === nodeId ? member.nodeJ : member.nodeI;
  const other = project.nodes.find((n) => n.id === otherId);
  if (!other) return;
  const length = Math.hypot(other.x - node.x, other.y - node.y);
  if (length === 0) return;
  const dir = angleToDirection(angleDeg);
  other.x = cleanCoordinate(node.x + length * dir.x);
  other.y = cleanCoordinate(node.y + length * dir.y);
}

/** Resize a member by moving its other end along its direction around `nodeId`. */
export function setMemberLengthAtNode(
  project: Project,
  nodeId: string,
  memberId: string,
  length: number,
): void {
  if (!Number.isFinite(length) || !(length > 0)) return;
  const node = project.nodes.find((n) => n.id === nodeId);
  const member = project.members.find((m) => m.id === memberId);
  if (!node || !member) return;
  if (member.nodeI !== nodeId && member.nodeJ !== nodeId) return;
  const otherId = member.nodeI === nodeId ? member.nodeJ : member.nodeI;
  const other = project.nodes.find((n) => n.id === otherId);
  if (!other) return;
  const currentLength = Math.hypot(other.x - node.x, other.y - node.y);
  if (currentLength === 0) return;
  const dirX = (other.x - node.x) / currentLength;
  const dirY = (other.y - node.y) / currentLength;
  other.x = cleanCoordinate(node.x + length * dirX);
  other.y = cleanCoordinate(node.y + length * dirY);
}

/** Set a node position without merging coincident nodes (used during drags). */
export function setNodePosition(project: Project, nodeId: string, x: number, y: number): void {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (node) {
    node.x = x;
    node.y = y;
  }
}

/**
 * Merge `removeId` into `keepId`: every reference to the removed node is
 * remapped to the kept node, duplicate members are dropped and supports / nodal
 * loads are combined.
 */
export function mergeNodes(project: Project, keepId: string, removeId: string): void {
  if (keepId === removeId) return;
  const keep = project.nodes.find((n) => n.id === keepId);
  const remove = project.nodes.find((n) => n.id === removeId);
  if (!keep || !remove) return;

  for (const member of project.members) {
    if (member.nodeI === removeId) member.nodeI = keepId;
    if (member.nodeJ === removeId) member.nodeJ = keepId;
  }

  // Remove self-loops and duplicate members created by the merge.
  const seenPairs = new Set<string>();
  const droppedMemberIds = new Set<string>();
  project.members = project.members.filter((member) => {
    if (member.nodeI === member.nodeJ) {
      droppedMemberIds.add(member.id);
      return false;
    }
    const key = [member.nodeI, member.nodeJ].sort().join("|");
    if (seenPairs.has(key)) {
      droppedMemberIds.add(member.id);
      return false;
    }
    seenPairs.add(key);
    return true;
  });
  if (droppedMemberIds.size > 0) {
    for (const node of project.nodes) {
      mapNodeRigidGroups(node, (id) => (droppedMemberIds.has(id) ? null : id));
    }
  }

  // Combine supports (keep the kept node's kind when present).
  if (!keep.support && remove.support) keep.support = remove.support;

  // Combine nodal loads by summing force/moment components.
  if (remove.load) {
    if (keep.load) {
      keep.load.fx += remove.load.fx;
      keep.load.fy += remove.load.fy;
      keep.load.mz += remove.load.mz;
    } else {
      keep.load = { ...remove.load };
    }
  }

  // Merge rigid-group membership at the kept node.
  const mergedGroups = [
    ...(keep.rigidGroups ?? []),
    ...(remove.rigidGroups ?? []).map((group) => [...group]),
  ];
  if (mergedGroups.length > 0) {
    keep.rigidGroups = mergedGroups;
    // Re-normalize so a member end never appears in more than one rigid group.
    normalizeGroups(project, keepId, mergedGroups);
  }

  project.nodes = project.nodes.filter((n) => n.id !== removeId);
}

/** Merge any nodes that share the same position (within `epsilon`). */
export function mergeCoincidentNodes(project: Project, epsilon = 1e-6): void {
  for (let i = 0; i < project.nodes.length; i++) {
    const keep = project.nodes[i]!;
    for (let j = project.nodes.length - 1; j > i; j--) {
      const other = project.nodes[j]!;
      if (distance(keep, other) <= epsilon) mergeNodes(project, keep.id, other.id);
    }
  }
}

/**
 * Merge every other node coincident with `nodeId` (within `epsilon`) into
 * `nodeId` itself. The moved/dragged node survives, absorbing supports, loads,
 * members and rigid groups from the merged node(s).
 */
export function mergeNodeIntoCoincident(
  project: Project,
  nodeId: string,
  epsilon = 1e-6,
): void {
  const keep = project.nodes.find((n) => n.id === nodeId);
  if (!keep) return;
  keep.x = cleanCoordinate(keep.x);
  keep.y = cleanCoordinate(keep.y);
  const mergeIds = project.nodes
    .filter((n) => n.id !== nodeId && distance(keep, n) <= epsilon)
    .map((n) => n.id);
  for (const id of mergeIds) mergeNodes(project, nodeId, id);
}

/**
 * Move a node. If one or more other nodes already sit at the target position,
 * they are merged into the moved node so there can never be two nodes at the
 * same position.
 */
export function moveNode(project: Project, nodeId: string, x: number, y: number): string {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) return nodeId;
  node.x = cleanCoordinate(x);
  node.y = cleanCoordinate(y);
  mergeNodeIntoCoincident(project, nodeId);
  return nodeId;
}

export interface MemberLoadValues {
  /** SI: N/m */
  magnitude: number;
  /**
   * Direction in degrees CCW from +X: 0° = right, 90° = up, 180° = left,
   * 270°/−90° = down. Default -90° (downward from top).
   */
  angle: number;
  distribution: MemberLoadDistribution;
}

/** Read the load model (magnitude / angle / distribution) for a member load. */
export function memberLoadValues(load: MemberLoad | null | undefined): MemberLoadValues | null {
  if (!load) return null;
  return {
    magnitude: load.q,
    angle: load.angle ?? DEFAULT_LOAD_ANGLE_DEG,
    distribution: load.distribution ?? "uniform",
  };
}

/** Set or replace the load model on a member. */
export function setMemberLoad(
  project: Project,
  memberId: string,
  load: MemberLoadValues | null,
): void {
  const member = project.members.find((m) => m.id === memberId);
  if (!member) return;
  if (!load || load.magnitude === 0) {
    delete member.load;
    return;
  }
  member.load = {
    q: load.magnitude,
    angle: load.angle,
    distribution: load.distribution,
  };
}

/** Set or replace a legacy uniform global-Y load on a member (SI N/m). */
export function setMemberUdl(project: Project, memberId: string, qy: number): void {
  if (qy === 0) {
    setMemberLoad(project, memberId, null);
    return;
  }
  setMemberLoad(project, memberId, {
    magnitude: Math.abs(qy),
    angle: qy < 0 ? DEFAULT_LOAD_ANGLE_DEG : 90,
    distribution: "uniform",
  });
}

/** Where a library entry comes from relative to the built-in base library. */
export type LibraryOrigin = "builtin" | "customized" | "custom";

function closeEnough(a: number | undefined, b: number | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  const scale = Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= 1e-9 * scale;
}

function materialsEqual(a: Material, b: Material): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    (a.standard ?? "") === (b.standard ?? "") &&
    closeEnough(a.E, b.E) &&
    closeEnough(a.fy, b.fy) &&
    closeEnough(a.fck, b.fck) &&
    closeEnough(a.density, b.density)
  );
}

function dimensionsEqual(a: Record<string, number>, b: Record<string, number>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => closeEnough(a[key], b[key]));
}

function sectionsEqual(a: SectionType, b: SectionType): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.shape === b.shape &&
    closeEnough(a.A, b.A) &&
    closeEnough(a.Iz, b.Iz) &&
    closeEnough(a.Wz, b.Wz) &&
    dimensionsEqual(a.dimensions, b.dimensions)
  );
}

/**
 * Built-in base entries are `"builtin"`; a project entry with a built-in id but
 * different values is a `"customized"` override; any other id is `"custom"`.
 */
export function materialOrigin(material: Material): LibraryOrigin {
  const builtin = findMaterial(material.id);
  if (!builtin) return "custom";
  return materialsEqual(material, builtin) ? "builtin" : "customized";
}

/** Section counterpart of {@link materialOrigin}. */
export function sectionOrigin(section: SectionType): LibraryOrigin {
  const builtin = findSectionType(section.id);
  if (!builtin) return "custom";
  return sectionsEqual(section, builtin) ? "builtin" : "customized";
}

/** Family ids referenced by at least one member. */
export function usedFamilyIds(project: Pick<Project, "members">): Set<string> {
  return new Set(project.members.map((m) => m.familyId));
}

/** Material ids referenced by families used by at least one member. */
export function usedMaterialIds(
  project: Pick<Project, "members" | "families">,
): Set<string> {
  const usedFamilies = usedFamilyIds(project);
  return new Set(
    project.families
      .filter((family) => usedFamilies.has(family.id))
      .map((family) => family.materialId),
  );
}

/** Section type ids referenced by families used by at least one member. */
export function usedSectionTypeIds(
  project: Pick<Project, "members" | "families">,
): Set<string> {
  const usedFamilies = usedFamilyIds(project);
  return new Set(
    project.families
      .filter((family) => usedFamilies.has(family.id))
      .map((family) => family.sectionTypeId),
  );
}

/**
 * Delete a family. Members using it are removed as well (with the usual orphan
 * node cleanup), so no dangling family references remain.
 */
export function removeFamily(project: Project, familyId: string): void {
  const memberIds = project.members
    .filter((member) => member.familyId === familyId)
    .map((member) => member.id);
  for (const memberId of memberIds) removeMember(project, memberId);
  project.families = project.families.filter((family) => family.id !== familyId);
}

function cloneMaterial(material: Material): Material {
  return { ...material };
}

function cloneSection(section: SectionType): SectionType {
  return { ...section, dimensions: { ...section.dimensions } };
}

function cloneFamily(family: Family): Family {
  const copy: Family = {
    id: family.id,
    materialId: family.materialId,
    sectionTypeId: family.sectionTypeId,
    color: family.color,
  };
  const name = normalizeFamilyName(family.name);
  if (name.length > 0) copy.name = name;
  return copy;
}

function familiesEqual(a: Family, b: Family): boolean {
  return (
    a.id === b.id &&
    a.materialId === b.materialId &&
    a.sectionTypeId === b.sectionTypeId &&
    a.color === b.color &&
    normalizeFamilyName(a.name) === normalizeFamilyName(b.name)
  );
}

/** Project-defined library entries (custom or customized) imported from a file. */
export interface ImportedLibrary {
  materials: Material[];
  sectionTypes: SectionType[];
  families: Family[];
}

export interface LibraryMergeResult {
  addedMaterials: number;
  updatedMaterials: number;
  addedSections: number;
  updatedSections: number;
  addedFamilies: number;
  updatedFamilies: number;
}

/**
 * Select the entries that extend or customize the built-in library. Unmodified
 * built-in copies are skipped because every project already has the base library.
 */
export function extractProjectLibrary(
  source: Pick<Project, "materials" | "sectionTypes" | "families">,
): ImportedLibrary {
  return {
    materials: source.materials
      .filter((m) => materialOrigin(m) !== "builtin")
      .map(cloneMaterial),
    sectionTypes: source.sectionTypes
      .filter((s) => sectionOrigin(s) !== "builtin")
      .map(cloneSection),
    families: source.families.map(cloneFamily),
  };
}

/** Count imported entries that would replace a differently defined project entry. */
export function countLibraryConflicts(
  target: Pick<Project, "materials" | "sectionTypes" | "families">,
  library: ImportedLibrary,
): number {
  let count = 0;
  for (const material of library.materials) {
    const existing = target.materials.find((m) => m.id === material.id);
    if (existing && !materialsEqual(existing, material)) count++;
  }
  for (const section of library.sectionTypes) {
    const existing = target.sectionTypes.find((s) => s.id === section.id);
    if (existing && !sectionsEqual(existing, section)) count++;
  }
  for (const family of library.families) {
    const byId = target.families.find((item) => item.id === family.id);
    if (byId) {
      if (!familiesEqual(byId, family)) count++;
      continue;
    }
    const conflict = findFamilyConflict(target.families, family);
    if (conflict && !familiesEqual(conflict, family)) count++;
  }
  return count;
}

/** Merge imported project library entries into `target` (imported wins on id). */
export function mergeProjectLibrary(target: Project, library: ImportedLibrary): LibraryMergeResult {
  const result: LibraryMergeResult = {
    addedMaterials: 0,
    updatedMaterials: 0,
    addedSections: 0,
    updatedSections: 0,
    addedFamilies: 0,
    updatedFamilies: 0,
  };
  for (const material of library.materials) {
    const incoming = cloneMaterial(material);
    const index = target.materials.findIndex((m) => m.id === incoming.id);
    if (index < 0) {
      target.materials.push(incoming);
      result.addedMaterials++;
    } else if (!materialsEqual(target.materials[index]!, incoming)) {
      target.materials[index] = incoming;
      result.updatedMaterials++;
    }
  }
  for (const section of library.sectionTypes) {
    const incoming = cloneSection(section);
    const index = target.sectionTypes.findIndex((s) => s.id === incoming.id);
    if (index < 0) {
      target.sectionTypes.push(incoming);
      result.addedSections++;
    } else if (!sectionsEqual(target.sectionTypes[index]!, incoming)) {
      target.sectionTypes[index] = incoming;
      result.updatedSections++;
    }
  }
  for (const family of library.families) {
    const incoming = cloneFamily(family);
    const byIdIndex = target.families.findIndex((item) => item.id === incoming.id);
    if (byIdIndex >= 0) {
      if (!familiesEqual(target.families[byIdIndex]!, incoming)) {
        target.families[byIdIndex] = incoming;
        result.updatedFamilies++;
      }
      continue;
    }
    // A family with the same identity but another id: keep the existing family
    // (and its id) and just sync the colour if it differs.
    const identity = findFamilyConflict(target.families, incoming);
    if (identity) {
      if (identity.color !== incoming.color) {
        identity.color = incoming.color;
        result.updatedFamilies++;
      }
      continue;
    }
    target.families.push(incoming);
    result.addedFamilies++;
  }
  return result;
}

/**
 * Prepare the embedded project library before saving:
 * - keep project items (custom entries and customized built-in overrides) so
 *   they persist and remain the project default,
 * - embed built-in items used by members so the file is self-contained,
 * - drop unused, unmodified built-in copies.
 */
export function embedUsedLibrary(project: Project): void {
  const usedMaterials = new Set(project.families.map((family) => family.materialId));
  const usedSections = new Set(project.families.map((family) => family.sectionTypeId));

  project.materials = project.materials.filter(
    (m) => usedMaterials.has(m.id) || materialOrigin(m) !== "builtin",
  );
  project.sectionTypes = project.sectionTypes.filter(
    (s) => usedSections.has(s.id) || sectionOrigin(s) !== "builtin",
  );

  const materialIds = new Set(project.materials.map((m) => m.id));
  const sectionIds = new Set(project.sectionTypes.map((s) => s.id));
  for (const id of usedMaterials) {
    if (materialIds.has(id)) continue;
    const material = findMaterial(id);
    if (material) {
      project.materials.push(cloneMaterial(material));
      materialIds.add(id);
    }
  }
  for (const id of usedSections) {
    if (sectionIds.has(id)) continue;
    const section = findSectionType(id);
    if (section) {
      project.sectionTypes.push(cloneSection(section));
      sectionIds.add(id);
    }
  }
}



