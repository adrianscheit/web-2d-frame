/**
 * Global DOF mapping, including rigid connection groups.
 *
 * Each node has two translational DOFs (u, v). Rotational DOFs are assigned
 * per rigid group of incident member ends: member ends in the same group share
 * one rotational DOF (rigidly connected), while separate groups rotate
 * independently (a hinge between groups).
 *
 * If a node has no explicit `rigidGroups`, all incident member ends share one
 * rotational DOF (rigid connection by default).
 */
import type { Project } from "../core/model/types.ts";

export type MemberEnd = "i" | "j";

export function memberEndKey(memberId: string, end: MemberEnd): string {
  return `${memberId}|${end}`;
}

export interface NodeTranslationalDofs {
  ux: number;
  uy: number;
}

export interface DofMap {
  ndof: number;
  nodeDofs: Map<string, NodeTranslationalDofs>;
  /** Rotational DOF for each member end, keyed by `memberEndKey`. */
  rotDofByEnd: Map<string, number>;
  /** Rotational DOFs belonging to each node (one per rigid group). */
  rotDofsByNode: Map<string, number[]>;
  /** Resolved rigid groups per node (arrays of member-end keys). */
  groupsByNode: Map<string, string[][]>;
  constrained: Set<number>;
  freeDofs: number[];
  freeIndex: Map<number, number>;
}

interface IncidentEnd {
  memberId: string;
  end: MemberEnd;
  key: string;
}

export function buildDofMap(project: Project): DofMap {
  const nodeDofs = new Map<string, NodeTranslationalDofs>();
  let nextDof = 0;
  for (const node of project.nodes) {
    nodeDofs.set(node.id, { ux: nextDof++, uy: nextDof++ });
  }

  const incidentByNode = new Map<string, IncidentEnd[]>();
  const pushIncident = (nodeId: string, entry: IncidentEnd) => {
    const list = incidentByNode.get(nodeId);
    if (list) list.push(entry);
    else incidentByNode.set(nodeId, [entry]);
  };
  for (const member of project.members) {
    pushIncident(member.nodeI, {
      memberId: member.id,
      end: "i",
      key: memberEndKey(member.id, "i"),
    });
    pushIncident(member.nodeJ, {
      memberId: member.id,
      end: "j",
      key: memberEndKey(member.id, "j"),
    });
  }

  const rigidGroupByNode = new Map<string, string[][]>();
  for (const node of project.nodes) {
    if (node.rigidGroups) rigidGroupByNode.set(node.id, node.rigidGroups);
  }

  const rotDofByEnd = new Map<string, number>();
  const rotDofsByNode = new Map<string, number[]>();
  const groupsByNode = new Map<string, string[][]>();

  for (const node of project.nodes) {
    const ends = incidentByNode.get(node.id) ?? [];
    if (ends.length === 0) {
      rotDofsByNode.set(node.id, []);
      groupsByNode.set(node.id, []);
      continue;
    }

    const endByMember = new Map<string, IncidentEnd>();
    for (const e of ends) endByMember.set(e.memberId, e);

    const resolved: string[][] = [];
    const assigned = new Set<string>();
    const explicit = rigidGroupByNode.get(node.id);

    if (explicit) {
      for (const group of explicit) {
        const keys: string[] = [];
        for (const memberId of group) {
          const e = endByMember.get(memberId);
          if (!e || assigned.has(e.key)) continue;
          assigned.add(e.key);
          keys.push(e.key);
        }
        if (keys.length > 0) resolved.push(keys);
      }
      // Any incident end not listed in an explicit group gets its own DOF.
      for (const e of ends) {
        if (!assigned.has(e.key)) {
          assigned.add(e.key);
          resolved.push([e.key]);
        }
      }
    } else {
      resolved.push(ends.map((e) => e.key));
    }

    const nodeRotDofs: number[] = [];
    for (const group of resolved) {
      const dof = nextDof++;
      nodeRotDofs.push(dof);
      for (const key of group) rotDofByEnd.set(key, dof);
    }
    rotDofsByNode.set(node.id, nodeRotDofs);
    groupsByNode.set(node.id, resolved);
  }

  const constrained = new Set<number>();
  for (const node of project.nodes) {
    const support = node.support;
    if (!support) continue;
    const dofs = nodeDofs.get(node.id);
    if (!dofs) continue;
    if (support === "pin" || support === "fixed") {
      constrained.add(dofs.ux);
      constrained.add(dofs.uy);
    } else if (support === "roller") {
      constrained.add(dofs.uy);
    }
    if (support === "fixed") {
      for (const rot of rotDofsByNode.get(node.id) ?? []) constrained.add(rot);
    }
  }

  const freeDofs: number[] = [];
  const freeIndex = new Map<number, number>();
  for (let dof = 0; dof < nextDof; dof++) {
    if (!constrained.has(dof)) {
      freeIndex.set(dof, freeDofs.length);
      freeDofs.push(dof);
    }
  }

  return {
    ndof: nextDof,
    nodeDofs,
    rotDofByEnd,
    rotDofsByNode,
    groupsByNode,
    constrained,
    freeDofs,
    freeIndex,
  };
}
