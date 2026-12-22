/**
 * Built-in example projects (strict SI) offered from the welcome dialog.
 *
 * Each example is created fresh so the user can freely edit and save it.
 */
import { createEmptyProject } from "../core/schema/schema.ts";
import type { Project } from "../core/model/types.ts";

export interface ExampleProject {
  id: string;
  name: string;
  description: string;
  /** Factory returning a fresh, independent project instance. */
  create(): Project;
}

function simplySupportedBeam(): Project {
  const p = createEmptyProject("Simply supported beam");
  p.nodes = [
    { id: "N1", x: 0, y: 0 },
    { id: "N2", x: 4, y: 0 },
  ];
  p.members = [
    { id: "M1", nodeI: "N1", nodeJ: "N2", materialId: "steel-S235", sectionTypeId: "HEA200" },
  ];
  p.supports = [
    { nodeId: "N1", kind: "pin" },
    { nodeId: "N2", kind: "roller" },
  ];
  p.loads = [
    {
      kind: "member-udl",
      memberId: "M1",
      qy: -10000,
      q: 10000,
      angle: -90,
      distribution: "uniform",
    },
  ];
  return p;
}

function cantileverBeam(): Project {
  const p = createEmptyProject("Cantilever beam");
  p.nodes = [
    { id: "N1", x: 0, y: 0 },
    { id: "N2", x: 3, y: 0 },
  ];
  p.members = [
    { id: "M1", nodeI: "N1", nodeJ: "N2", materialId: "steel-S355", sectionTypeId: "IPE200" },
  ];
  p.supports = [{ nodeId: "N1", kind: "fixed" }];
  p.loads = [{ kind: "nodal", nodeId: "N2", fx: 0, fy: -5000, mz: 0 }];
  return p;
}

function portalFrame(): Project {
  const p = createEmptyProject("Portal frame");
  p.nodes = [
    { id: "N1", x: 0, y: 0 },
    { id: "N2", x: 0, y: 3 },
    { id: "N3", x: 6, y: 3 },
    { id: "N4", x: 6, y: 0 },
  ];
  p.members = [
    { id: "M1", nodeI: "N1", nodeJ: "N2", materialId: "steel-S235", sectionTypeId: "HEA240" },
    { id: "M2", nodeI: "N2", nodeJ: "N3", materialId: "steel-S235", sectionTypeId: "HEA240" },
    { id: "M3", nodeI: "N3", nodeJ: "N4", materialId: "steel-S235", sectionTypeId: "HEA240" },
  ];
  p.supports = [
    { nodeId: "N1", kind: "pin" },
    { nodeId: "N4", kind: "pin" },
  ];
  p.loads = [
    { kind: "nodal", nodeId: "N2", fx: 10000, fy: 0, mz: 0 },
    {
      kind: "member-udl",
      memberId: "M2",
      qy: -5000,
      q: 5000,
      angle: -90,
      distribution: "uniform",
    },
  ];
  return p;
}

export const EXAMPLES: readonly ExampleProject[] = [
  {
    id: "simply-supported-beam",
    name: "Simply supported beam",
    description: "4 m steel beam with pin/roller supports and a 10 kN/m uniform load.",
    create: simplySupportedBeam,
  },
  {
    id: "cantilever",
    name: "Cantilever beam",
    description: "3 m steel cantilever fixed at one end with a 5 kN tip load.",
    create: cantileverBeam,
  },
  {
    id: "portal-frame",
    name: "Portal frame",
    description: "Single-bay steel portal frame with a lateral load and roof load.",
    create: portalFrame,
  },
];
