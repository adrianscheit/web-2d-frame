/**
 * Pure model-editing operations (no UI/WebGL dependencies).
 *
 * Implements domain rules from AGENTIC.md §4: automatic member splitting when
 * connecting mid-span, orphan-node cleanup, and rigid connection groups.
 */
import type { Member, Node, Project } from "./types.ts";
import { BUILTIN_MATERIALS } from "../materials/library.ts";
import { BUILTIN_FAMILIES, BUILTIN_SECTION_TYPES } from "../families/library.ts";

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

export function findNodeNear(project: Project, point: Point, tolerance: number): Node | null {
  let best: Node | null = null;
  let bestDist = tolerance;
  for (const node of project.nodes) {
    const d = distance(node, point);
    if (d <= bestDist) {
      best = node;
      bestDist = d;
    }
  }
  return best;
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
    x: hit.point.x,
    y: hit.point.y,
  };
  project.nodes.push(newNode);

  const newMember: Member = {
    id: nextId("M", project.members.map((m) => m.id)),
    nodeI: newNode.id,
    nodeJ: member.nodeJ,
    materialId: member.materialId,
    sectionTypeId: member.sectionTypeId,
  };
  project.members.push(newMember);

  // Original member now spans nodeI -> newNode.
  member.nodeJ = newNode.id;

  // Duplicate member UDLs onto the new segment (same qy conserves total load).
  const udls = project.loads.filter((l) => l.kind === "member-udl" && l.memberId === memberId);
  for (const load of udls) {
    if (load.kind === "member-udl") {
      project.loads.push({ kind: "member-udl", memberId: newMember.id, qy: load.qy });
    }
  }

  // Rigid groups at the original J node must now reference the new member.
  for (const rg of project.rigidGroups) {
    if (rg.nodeId !== nodeJ.id) continue;
    rg.groups = rg.groups.map((group) =>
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
    x: point.x,
    y: point.y,
  };
  project.nodes.push(node);
  return node;
}

function attachMemberToNodeGroups(project: Project, nodeId: string, memberId: string): void {
  const entry = project.rigidGroups.find((rg) => rg.nodeId === nodeId);
  if (entry && entry.groups.length > 0) {
    entry.groups[0]!.push(memberId);
  }
}

/** Create a member between two points, splitting existing members as needed. */
export function addMemberBetween(
  project: Project,
  a: Point,
  b: Point,
  materialId: string,
  sectionTypeId: string,
  tolerance: number,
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
    materialId,
    sectionTypeId,
  };
  project.members.push(member);
  attachMemberToNodeGroups(project, nodeA.id, member.id);
  attachMemberToNodeGroups(project, nodeB.id, member.id);
  return member;
}

export function removeOrphanNodes(project: Project): void {
  const keep = new Set<string>();
  for (const member of project.members) {
    keep.add(member.nodeI);
    keep.add(member.nodeJ);
  }
  for (const support of project.supports) keep.add(support.nodeId);
  for (const load of project.loads) {
    if (load.kind === "nodal") keep.add(load.nodeId);
  }
  for (const rg of project.rigidGroups) keep.add(rg.nodeId);
  project.nodes = project.nodes.filter((n) => keep.has(n.id));
}

export function removeMember(project: Project, memberId: string): void {
  project.members = project.members.filter((m) => m.id !== memberId);
  project.loads = project.loads.filter(
    (l) => !(l.kind === "member-udl" && l.memberId === memberId),
  );
  for (const rg of project.rigidGroups) {
    rg.groups = rg.groups
      .map((group) => group.filter((id) => id !== memberId))
      .filter((group) => group.length > 0);
  }
  project.rigidGroups = project.rigidGroups.filter((rg) => rg.groups.length > 0);
  removeOrphanNodes(project);
}

export function removeNode(project: Project, nodeId: string): void {
  const attached = incidentMembers(project, nodeId).map((m) => m.id);
  for (const memberId of attached) removeMember(project, memberId);
  project.supports = project.supports.filter((s) => s.nodeId !== nodeId);
  project.loads = project.loads.filter((l) => !(l.kind === "nodal" && l.nodeId === nodeId));
  project.rigidGroups = project.rigidGroups.filter((rg) => rg.nodeId !== nodeId);
  project.nodes = project.nodes.filter((n) => n.id !== nodeId);
}

/** Resolved rigid groups at a node (explicit or the default single group). */
export function resolvedGroups(project: Project, nodeId: string): string[][] {
  const incident = incidentMembers(project, nodeId).map((m) => m.id);
  if (incident.length === 0) return [];
  const entry = project.rigidGroups.find((rg) => rg.nodeId === nodeId);
  if (!entry) return [incident];
  const incidentSet = new Set(incident);
  const assigned = new Set<string>();
  const groups: string[][] = [];
  for (const group of entry.groups) {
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
  project.rigidGroups = project.rigidGroups.filter((rg) => rg.nodeId !== nodeId);
  if (!isDefault) {
    project.rigidGroups.push({ nodeId, groups: cleaned });
  }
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

/** Remove a member from its rigid group (becomes its own group / hinge). */
export function detachFromRigidGroup(project: Project, nodeId: string, memberId: string): void {
  const groups = resolvedGroups(project, nodeId);
  const updated = groups.map((group) => group.filter((id) => id !== memberId));
  updated.push([memberId]);
  normalizeGroups(project, nodeId, updated);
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

export function moveNode(project: Project, nodeId: string, x: number, y: number): void {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (node) {
    node.x = x;
    node.y = y;
  }
}

/** Set or replace the uniform load on a member (qy in global Y, SI N/m). */
export function setMemberUdl(project: Project, memberId: string, qy: number): void {
  project.loads = project.loads.filter(
    (l) => !(l.kind === "member-udl" && l.memberId === memberId),
  );
  if (qy !== 0) project.loads.push({ kind: "member-udl", memberId, qy });
}

/** Embed all used built-in materials/families/section types into the project. */
export function embedUsedLibrary(project: Project): void {
  const materialIds = new Set(project.materials.map((m) => m.id));
  const sectionIds = new Set(project.sectionTypes.map((s) => s.id));
  const familyIds = new Set(project.families.map((f) => f.id));

  for (const member of project.members) {
    if (!materialIds.has(member.materialId)) {
      const material = BUILTIN_MATERIALS.find((m) => m.id === member.materialId);
      if (material) {
        project.materials.push({ ...material });
        materialIds.add(material.id);
      }
    }
    if (!sectionIds.has(member.sectionTypeId)) {
      const section = BUILTIN_SECTION_TYPES.find((s) => s.id === member.sectionTypeId);
      if (section) {
        project.sectionTypes.push({ ...section, dimensions: { ...section.dimensions } });
        sectionIds.add(section.id);
      }
    }
    const section = project.sectionTypes.find((s) => s.id === member.sectionTypeId);
    if (section && !familyIds.has(section.familyId)) {
      const family = BUILTIN_FAMILIES.find((f) => f.id === section.familyId);
      if (family) {
        project.families.push({ ...family });
        familyIds.add(family.id);
      }
    }
  }
}


