/** Shared test fixtures for unit tests (strict SI). */
import { createEmptyProject } from "../core/schema/schema.ts";
import type { Project, SupportKind } from "../core/model/types.ts";

export const STEEL = "steel-S235";
export const HEA200 = "HEA200";

export function makeProject(): Project {
  const p = createEmptyProject("Test");
  // Analytical unit tests ignore self-weight unless a test enables it explicitly.
  p.solver.includeSelfWeight = false;
  return p;
}

export function addNode(project: Project, id: string, x: number, y: number): void {
  project.nodes.push({ id, x, y });
}

export function addMember(
  project: Project,
  id: string,
  nodeI: string,
  nodeJ: string,
  materialId = STEEL,
  sectionTypeId = HEA200,
): void {
  project.members.push({ id, nodeI, nodeJ, materialId, sectionTypeId });
}

export function addSupport(project: Project, nodeId: string, kind: SupportKind): void {
  project.supports.push({ nodeId, kind });
}

export function addNodalLoad(
  project: Project,
  nodeId: string,
  fx: number,
  fy: number,
  mz = 0,
): void {
  project.loads.push({ kind: "nodal", nodeId, fx, fy, mz });
}

export function addUdl(project: Project, memberId: string, qy: number): void {
  project.loads.push({ kind: "member-udl", memberId, qy });
}

/** Simple simply-supported horizontal beam with pin at I and roller at J. */
export function simplySupportedBeam(L = 4): Project {
  const p = makeProject();
  addNode(p, "n1", 0, 0);
  addNode(p, "n2", L, 0);
  addMember(p, "m1", "n1", "n2");
  addSupport(p, "n1", "pin");
  addSupport(p, "n2", "roller");
  return p;
}

/** Cantilever fixed at I with free end J. */
export function cantilever(L = 3): Project {
  const p = makeProject();
  addNode(p, "n1", 0, 0);
  addNode(p, "n2", L, 0);
  addMember(p, "m1", "n1", "n2");
  addSupport(p, "n1", "fixed");
  return p;
}
