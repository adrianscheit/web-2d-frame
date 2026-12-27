/**
 * Live model validator (pure TypeScript, no UI/WebGL).
 *
 * Surfaces geometric/topological issues directly in the editor:
 * dangling member ends, missing supports, unsupported islands, bad references.
 * Mechanism detection from the stiffness matrix is reported by the solver.
 */
import type { Project } from "../model/types.ts";
import { mergeMaterials } from "../materials/library.ts";
import { mergeSectionTypes } from "../sections/library.ts";
import { findFamilyConflict } from "../model/families.ts";

export type IssueSeverity = "error" | "warning";

export interface ValidationIssue {
  severity: IssueSeverity;
  code: string;
  message: string;
  nodeId?: string;
  memberId?: string;
}

export interface ValidationReport {
  issues: ValidationIssue[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  isValid: boolean;
}

export function validateProject(project: Project): ValidationReport {
  const issues: ValidationIssue[] = [];
  const add = (issue: ValidationIssue) => issues.push(issue);

  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const materialIds = new Set(mergeMaterials(project.materials).map((m) => m.id));
  const sectionIds = new Set(mergeSectionTypes(project.sectionTypes).map((s) => s.id));
  const familyById = new Map(project.families.map((f) => [f.id, f] as const));

  // --- families ------------------------------------------------------------
  const seenFamilies = new Set<string>();
  for (const family of project.families) {
    if (seenFamilies.has(family.id)) {
      add({
        severity: "error",
        code: "duplicate-family",
        message: `Duplicate family id ${family.id}`,
      });
    }
    seenFamilies.add(family.id);
    const conflict = findFamilyConflict(project.families, family, family.id);
    if (conflict) {
      add({
        severity: "error",
        code: "family-identity-conflict",
        message: `Family ${family.id} conflicts with family ${conflict.id}: family names and unnamed material/section pairs must be unique`,
      });
    }
    if (!materialIds.has(family.materialId)) {
      add({
        severity: "error",
        code: "family-missing-material",
        message: `Family ${family.id} references unknown material ${family.materialId}`,
      });
    }
    if (!sectionIds.has(family.sectionTypeId)) {
      add({
        severity: "error",
        code: "family-missing-section",
        message: `Family ${family.id} references unknown section ${family.sectionTypeId}`,
      });
    }
  }

  // --- duplicate ids -------------------------------------------------------
  const seenNodes = new Set<string>();
  for (const node of project.nodes) {
    if (seenNodes.has(node.id)) {
      add({ severity: "error", code: "duplicate-node", message: `Duplicate node id ${node.id}`, nodeId: node.id });
    }
    seenNodes.add(node.id);
  }
  const seenMembers = new Set<string>();
  for (const member of project.members) {
    if (seenMembers.has(member.id)) {
      add({
        severity: "error",
        code: "duplicate-member",
        message: `Duplicate member id ${member.id}`,
        memberId: member.id,
      });
    }
    seenMembers.add(member.id);
  }

  // --- member references & geometry ---------------------------------------
  const incident = new Map<string, string[]>();
  for (const member of project.members) {
    const a = nodeById.get(member.nodeI);
    const b = nodeById.get(member.nodeJ);
    if (!a || !b) {
      add({
        severity: "error",
        code: "member-missing-node",
        message: `Member ${member.id} references a missing node`,
        memberId: member.id,
      });
      continue;
    }
    if (a.id === b.id || Math.hypot(b.x - a.x, b.y - a.y) < 1e-9) {
      add({
        severity: "error",
        code: "zero-length-member",
        message: `Member ${member.id} has zero length`,
        memberId: member.id,
      });
    }
    if (!familyById.has(member.familyId)) {
      add({
        severity: "error",
        code: "member-missing-family",
        message: `Member ${member.id} references unknown family ${member.familyId}`,
        memberId: member.id,
      });
    }
    incident.set(a.id, [...(incident.get(a.id) ?? []), member.id]);
    incident.set(b.id, [...(incident.get(b.id) ?? []), member.id]);
  }

  // --- supports ------------------------------------------------------------
  const supportedNodes = new Set<string>();
  for (const node of project.nodes) {
    if (node.support) supportedNodes.add(node.id);
  }

  // --- rigid groups --------------------------------------------------------
  for (const node of project.nodes) {
    if (!node.rigidGroups) continue;
    if (node.support === "fixed" && node.rigidGroups.some((group) => group.length >= 2)) {
      add({
        severity: "warning",
        code: "rigid-group-ignored",
        message: `Rigid groups at fixed-support node ${node.id} have no effect (rotations are fully constrained)`,
        nodeId: node.id,
      });
    }
    const incidentMembers = new Set(incident.get(node.id) ?? []);
    for (const group of node.rigidGroups) {
      for (const memberId of group) {
        if (!incidentMembers.has(memberId)) {
          add({
            severity: "warning",
            code: "rigid-group-non-incident",
            message: `Rigid group at ${node.id} lists non-incident member ${memberId}`,
            nodeId: node.id,
            memberId,
          });
        }
      }
    }
  }

  // --- dangling ends -------------------------------------------------------
  for (const node of project.nodes) {
    const members = incident.get(node.id) ?? [];
    if (members.length === 1 && !supportedNodes.has(node.id)) {
      add({
        severity: "warning",
        code: "dangling-end",
        message: `Node ${node.id} is a free (dangling) member end`,
        nodeId: node.id,
      });
    }
  }

  // --- supports / unsupported islands -------------------------------------
  if (project.members.length > 0 && supportedNodes.size === 0) {
    add({
      severity: "error",
      code: "no-supports",
      message: "The structure has no supports (mechanism)",
    });
  }

  // Connected components over nodes linked by members.
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== undefined && parent.get(root) !== root) root = parent.get(root)!;
    let cur = id;
    while (parent.get(cur) !== undefined && parent.get(cur) !== root) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const node of project.nodes) parent.set(node.id, node.id);
  for (const member of project.members) {
    if (nodeById.has(member.nodeI) && nodeById.has(member.nodeJ)) {
      union(member.nodeI, member.nodeJ);
    }
  }
  const componentHasSupport = new Map<string, boolean>();
  for (const node of project.nodes) {
    const root = find(node.id);
    if (supportedNodes.has(node.id)) componentHasSupport.set(root, true);
  }
  const reportedComponents = new Set<string>();
  for (const node of project.nodes) {
    const root = find(node.id);
    if (!componentHasSupport.get(root) && !reportedComponents.has(root)) {
      reportedComponents.add(root);
      add({
        severity: "error",
        code: "unsupported-island",
        message: "A connected part of the structure has no support (mechanism)",
        nodeId: node.id,
      });
    }
  }

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return { issues, errors, warnings, isValid: errors.length === 0 };
}
