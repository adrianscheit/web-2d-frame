/** Shared test fixtures for unit tests (strict SI). */
import { createEmptyProject } from "../core/schema/schema.ts";
import type { Project, SupportKind } from "../core/model/types.ts";
import { nextId } from "../core/model/editing.ts";
import { nextFamilyColor } from "../core/model/families.ts";

export const STEEL = "steel-S235";
export const HEA200 = "HEA200";

/** Find or create a family for the given material/section (optional name). */
export function ensureFamily(
  project: Project,
  materialId = STEEL,
  sectionTypeId = HEA200,
  name?: string,
): string {
  const existing = project.families.find((family) =>
    name
      ? family.name === name &&
        family.materialId === materialId &&
        family.sectionTypeId === sectionTypeId
      : !family.name &&
        family.materialId === materialId &&
        family.sectionTypeId === sectionTypeId,
  );
  if (existing) return existing.id;
  const id = nextId("family-", project.families.map((family) => family.id));
  project.families.push({
    id,
    materialId,
    sectionTypeId,
    color: nextFamilyColor(project.families),
    ...(name ? { name } : {}),
  });
  return id;
}

export function makeProject(): Project {
  const p = createEmptyProject("Test");
  // Analytical unit tests ignore self-weight unless a test enables it explicitly.
  p.options.solver.includeSelfWeight = false;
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
): string {
  const familyId = ensureFamily(project, materialId, sectionTypeId);
  project.members.push({ id, nodeI, nodeJ, familyId });
  return familyId;
}

export function addSupport(project: Project, nodeId: string, kind: SupportKind): void {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error(`Node ${nodeId} not found`);
  node.support = kind;
}

export function addNodalLoad(
  project: Project,
  nodeId: string,
  fx: number,
  fy: number,
  mz = 0,
): void {
  const node = project.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error(`Node ${nodeId} not found`);
  node.load = { fx, fy, mz };
}

export function addUdl(project: Project, memberId: string, qy: number): void {
  const member = project.members.find((m) => m.id === memberId);
  if (!member) throw new Error(`Member ${memberId} not found`);
  member.load = {
    q: Math.abs(qy),
    angle: qy < 0 ? -90 : 90,
    distribution: "uniform",
  };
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
