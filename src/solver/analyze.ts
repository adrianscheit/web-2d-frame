/**
 * Direct Stiffness Method orchestrator for 2D frames.
 *
 * Pure TypeScript (no DOM/WebGL) so it can run inside a WebWorker and in unit
 * tests. All values are strict SI (see AGENTS.md §2).
 */
import type { Member, MemberLoadDistribution, Project } from "../core/model/types.ts";
import { DEFAULT_LOAD_ANGLE_DEG } from "../core/model/types.ts";
import { angleToDirection } from "../core/model/angles.ts";
import type {
  DiagramPoint,
  MemberResult,
  NodeDisplacement,
  Reaction,
  SolverResult,
} from "../core/model/results.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import { localElementStiffness, type Matrix6 } from "./element-stiffness.ts";
import {
  elementGeometry,
  globalElementStiffness,
  globalToLocalVector,
  localToGlobalVector,
} from "./transformation.ts";
import { buildDofMap, memberEndKey } from "./dof-map.ts";
import {
  distributedLocalComponents,
  distributionCumulatives,
  localEquivalentLoadsForDistribution,
  selfWeightQy,
} from "./loads.ts";
import { SingularMatrixError, solveLinearSystem } from "./linear-system.ts";
import { sampleMemberDisplacement } from "./member-displacement.ts";
import { matVec, zeros, type Matrix } from "./matrix.ts";
import { SolverError } from "./errors.ts";
import { SOLVER_VERSION } from "./version.ts";

export type ProgressCallback = (progress: number, stage: string) => void;

interface MemberAssembly {
  member: Member;
  L: number;
  c: number;
  s: number;
  T: Matrix6;
  kLocal: Matrix6;
  /** Axial rigidity E·A, SI: N */
  EA: number;
  /** Flexural rigidity E·Iz, SI: N·m² */
  EI: number;
  dofIndices: number[];
  /** Accumulated local consistent nodal loads from distributed loads. */
  eqLocal: number[];
  /** Local distributed load terms (shape + magnitude) for force diagrams. */
  distributedLoads: Array<{
    qx: number;
    qy: number;
    distribution: MemberLoadDistribution;
  }>;
}

const DIAGRAM_SAMPLES = 21;

function addToMatrix(target: Matrix, source: number[][], dofs: number[]): void {
  for (let i = 0; i < dofs.length; i++) {
    const row = target[dofs[i]!]!;
    const srcRow = source[i]!;
    for (let j = 0; j < dofs.length; j++) {
      row[dofs[j]!]! += srcRow[j]!;
    }
  }
}

function addToVector(target: number[], source: readonly number[], dofs: number[]): void {
  for (let i = 0; i < dofs.length; i++) target[dofs[i]!]! += source[i]!;
}

function sampleDiagram(
  L: number,
  fn: (s: number) => number,
  samples = DIAGRAM_SAMPLES,
): { points: DiagramPoint[]; maxAbs: number } {
  const points: DiagramPoint[] = [];
  let maxAbs = 0;
  for (let i = 0; i < samples; i++) {
    const s = (L * i) / (samples - 1);
    const value = fn(s);
    maxAbs = Math.max(maxAbs, Math.abs(value));
    points.push({ s, value });
  }
  return { points, maxAbs };
}

export function analyzeProject(
  project: Project,
  onProgress?: ProgressCallback,
): SolverResult {
  const report = (progress: number, stage: string) => onProgress?.(progress, stage);

  report(0.02, "Validating model");
  if (project.members.length === 0) {
    throw new SolverError("INVALID_MODEL", "The model has no members to solve.");
  }

  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const materialById = new Map(mergeMaterials(project.materials).map((m) => [m.id, m]));
  const sectionById = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s]));
  const familyById = new Map(project.families.map((f) => [f.id, f]));

  report(0.08, "Mapping degrees of freedom");
  const dofMap = buildDofMap(project);
  const { ndof } = dofMap;

  const K = zeros(ndof, ndof);
  const F = new Array<number>(ndof).fill(0);

  // --- element stiffness assembly -----------------------------------------
  report(0.15, "Assembling stiffness matrix");
  const assemblies: MemberAssembly[] = [];
  for (const member of project.members) {
    const nodeI = nodeById.get(member.nodeI);
    const nodeJ = nodeById.get(member.nodeJ);
    const family = familyById.get(member.familyId);
    const material = family ? materialById.get(family.materialId) : undefined;
    const section = family ? sectionById.get(family.sectionTypeId) : undefined;
    if (!nodeI || !nodeJ) {
      throw new SolverError("INVALID_MODEL", `Member ${member.id} references a missing node.`);
    }
    if (!family) {
      throw new SolverError(
        "INVALID_MODEL",
        `Member ${member.id} references unknown family ${member.familyId}.`,
      );
    }
    if (!material) {
      throw new SolverError(
        "INVALID_MODEL",
        `Family ${family.id} references unknown material ${family.materialId}.`,
      );
    }
    if (!section) {
      throw new SolverError(
        "INVALID_MODEL",
        `Family ${family.id} references unknown section ${family.sectionTypeId}.`,
      );
    }

    const geom = elementGeometry(nodeI.x, nodeI.y, nodeJ.x, nodeJ.y);
    const kLocal = localElementStiffness({
      E: material.E,
      A: section.A,
      Iz: section.Iz,
      L: geom.L,
    });
    const kGlobal = globalElementStiffness(kLocal, geom.T);

    const dofI = dofMap.nodeDofs.get(member.nodeI);
    const dofJ = dofMap.nodeDofs.get(member.nodeJ);
    const rotI = dofMap.rotDofByEnd.get(memberEndKey(member.id, "i"));
    const rotJ = dofMap.rotDofByEnd.get(memberEndKey(member.id, "j"));
    if (!dofI || !dofJ || rotI === undefined || rotJ === undefined) {
      throw new SolverError("INVALID_MODEL", `Could not map DOFs for member ${member.id}.`);
    }
    const dofIndices = [dofI.ux, dofI.uy, rotI, dofJ.ux, dofJ.uy, rotJ];
    addToMatrix(K, kGlobal as number[][], dofIndices);

    assemblies.push({
      member,
      L: geom.L,
      c: geom.c,
      s: geom.s,
      T: geom.T,
      kLocal,
      EA: material.E * section.A,
      EI: material.E * section.Iz,
      dofIndices,
      eqLocal: new Array<number>(6).fill(0),
      distributedLoads: [],
    });
  }

  // --- loads ---------------------------------------------------------------
  report(0.35, "Assembling loads");
  const addDistributedLoad = (
    assembly: MemberAssembly,
    qxGlobal: number,
    qyGlobal: number,
    distribution: MemberLoadDistribution = "uniform",
  ) => {
    const { qx, qy } = distributedLocalComponents(qxGlobal, qyGlobal, assembly.c, assembly.s);
    const eq = localEquivalentLoadsForDistribution(qx, qy, assembly.L, distribution);
    for (let i = 0; i < 6; i++) assembly.eqLocal[i]! += eq[i]!;
    if (qx !== 0 || qy !== 0) {
      assembly.distributedLoads.push({ qx, qy, distribution });
    }
  };

  for (const node of project.nodes) {
    const load = node.load;
    if (!load) continue;
    const dofs = dofMap.nodeDofs.get(node.id);
    if (!dofs) {
      throw new SolverError("INVALID_MODEL", `Nodal load references missing node ${node.id}.`);
    }
    F[dofs.ux]! += load.fx;
    F[dofs.uy]! += load.fy;
    const firstRot = dofMap.rotDofsByNode.get(node.id)?.[0];
    if (firstRot !== undefined) F[firstRot]! += load.mz;
  }

  for (const assembly of assemblies) {
    const load = assembly.member.load;
    if (!load) continue;
    const angle = load.angle ?? DEFAULT_LOAD_ANGLE_DEG;
    const direction = angleToDirection(angle);
    addDistributedLoad(
      assembly,
      load.q * direction.x,
      load.q * direction.y,
      load.distribution ?? "uniform",
    );
  }

  if (project.options.solver.includeSelfWeight) {
    for (const assembly of assemblies) {
      const family = familyById.get(assembly.member.familyId);
      const material = family ? materialById.get(family.materialId) : undefined;
      const section = family ? sectionById.get(family.sectionTypeId) : undefined;
      if (!material || !section) continue;
      addDistributedLoad(
        assembly,
        0,
        selfWeightQy(material.density, section.A, project.options.solver.g),
        "uniform",
      );
    }
  }

  // Transform accumulated local equivalent loads into the global load vector.
  for (const assembly of assemblies) {
    const globalEq = localToGlobalVector(assembly.eqLocal, assembly.T);
    addToVector(F, globalEq, assembly.dofIndices);
  }

  // --- solve reduced system ------------------------------------------------
  report(0.5, "Solving linear system");
  const nFree = dofMap.freeDofs.length;
  const Kff = zeros(nFree, nFree);
  const Ff = new Array<number>(nFree).fill(0);
  for (let i = 0; i < nFree; i++) {
    const gi = dofMap.freeDofs[i]!;
    Ff[i] = F[gi]!;
    const row = Kff[i]!;
    const kRow = K[gi]!;
    for (let j = 0; j < nFree; j++) {
      row[j] = kRow[dofMap.freeDofs[j]!]!;
    }
  }

  let freeSolution: number[];
  try {
    freeSolution = solveLinearSystem(Kff, Ff);
  } catch (error) {
    if (error instanceof SingularMatrixError) {
      throw new SolverError(
        "MECHANISM",
        "The structure is unstable (mechanism or insufficient supports).",
      );
    }
    throw error;
  }

  const u = new Array<number>(ndof).fill(0);
  for (let i = 0; i < nFree; i++) u[dofMap.freeDofs[i]!] = freeSolution[i]!;
  if (u.some((value) => !Number.isFinite(value))) {
    throw new SolverError("NUMERICAL", "Solver produced non-finite displacements.");
  }

  // --- reactions -----------------------------------------------------------
  report(0.7, "Computing reactions");
  const Ku = matVec(K, u);
  const residual = Ku.map((value, i) => value - F[i]!);

  const supportNodes = new Set(project.nodes.filter((n) => n.support).map((n) => n.id));
  const reactions: Reaction[] = [];
  for (const node of project.nodes) {
    if (!supportNodes.has(node.id)) continue;
    const dofs = dofMap.nodeDofs.get(node.id);
    if (!dofs) continue;
    let mz = 0;
    for (const rot of dofMap.rotDofsByNode.get(node.id) ?? []) {
      if (dofMap.constrained.has(rot)) mz += residual[rot]!;
    }
    reactions.push({
      nodeId: node.id,
      fx: dofMap.constrained.has(dofs.ux) ? residual[dofs.ux]! : 0,
      fy: dofMap.constrained.has(dofs.uy) ? residual[dofs.uy]! : 0,
      mz,
    });
  }

  // --- post-processing: displacements & member diagrams --------------------
  report(0.85, "Post-processing member forces");
  const displacements: NodeDisplacement[] = project.nodes.map((node) => {
    const dofs = dofMap.nodeDofs.get(node.id)!;
    const firstRot = dofMap.rotDofsByNode.get(node.id)?.[0];
    return {
      nodeId: node.id,
      ux: u[dofs.ux]!,
      uy: u[dofs.uy]!,
      rz: firstRot === undefined ? 0 : u[firstRot]!,
    };
  });
  const maxDisplacement = displacements.reduce(
    (max, d) => Math.max(max, Math.hypot(d.ux, d.uy)),
    0,
  );

  const memberResults: MemberResult[] = assemblies.map((assembly) => {
    const uElemGlobal = assembly.dofIndices.map((dof) => u[dof]!);
    const uLocal = globalToLocalVector(uElemGlobal, assembly.T);
    const ku = matVec(assembly.kLocal as Matrix, uLocal);
    const p = ku.map((value, i) => value - assembly.eqLocal[i]!);

    const { L, distributedLoads } = assembly;
    const axial = sampleDiagram(L, (s) => {
      const u = s / L;
      let loadIntegral = 0;
      for (const load of distributedLoads) {
        loadIntegral += load.qx * L * distributionCumulatives(load.distribution, u).i0;
      }
      return -p[0]! - loadIntegral;
    });
    const shear = sampleDiagram(L, (s) => {
      const u = s / L;
      let loadIntegral = 0;
      for (const load of distributedLoads) {
        loadIntegral += load.qy * L * distributionCumulatives(load.distribution, u).i0;
      }
      return p[1]! + loadIntegral;
    });
    const moment = sampleDiagram(L, (s) => {
      const u = s / L;
      let loadIntegral = 0;
      for (const load of distributedLoads) {
        loadIntegral += load.qy * L * L * distributionCumulatives(load.distribution, u).i1;
      }
      return -p[2]! + p[1]! * s + loadIntegral;
    });

    const displacement = sampleMemberDisplacement({
      L,
      c: assembly.c,
      s: assembly.s,
      EA: assembly.EA,
      EI: assembly.EI,
      endForces: p,
      localEndDisplacements: uLocal,
      distributedLoads,
      samples: DIAGRAM_SAMPLES,
    });

    return {
      memberId: assembly.member.id,
      length: L,
      axial: axial.points,
      shear: shear.points,
      moment: moment.points,
      maxAbsAxial: axial.maxAbs,
      maxAbsShear: shear.maxAbs,
      maxAbsMoment: moment.maxAbs,
      endForces: p,
      localEndDisplacements: uLocal,
      displacement,
    };
  });

  report(1, "Done");
  return {
    solverVersion: SOLVER_VERSION,
    solvedAt: new Date().toISOString(),
    displacements,
    reactions,
    members: memberResults,
    maxDisplacement,
    warnings: [],
  };
}
