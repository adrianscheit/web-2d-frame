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

/**
 * Steel truss bridge: a flat 40 m road deck at y = 0 with a dense truss both
 * above and beneath it, carried by two supports at the bottom chord ends.
 *
 * 20 panels × 5 chord lines gives 105 nodes and 264 members. All members use
 * S355 steel; the top and bottom chords use the largest section (HEB300), the
 * road uses the medium section (HEB200), and the bracing in between uses
 * smaller I and hollow sections.
 */
function steelTrussBridge(): Project {
  const p = createEmptyProject("Steel truss bridge");

  const panels = 20;
  const panelWidth = 2; // m → 40 m span
  const materialId = "steel-S355";

  // Horizontal chord lines from top to bottom (metres).
  const lines = [
    { key: "T", y: 8 },
    { key: "U", y: 4 },
    { key: "R", y: 0 },
    { key: "L", y: -3 },
    { key: "B", y: -6 },
  ] as const;

  for (const line of lines) {
    for (let i = 0; i <= panels; i++) {
      p.nodes.push({ id: `${line.key}${i}`, x: i * panelWidth, y: line.y });
    }
  }

  const addMember = (id: string, nodeI: string, nodeJ: string, sectionTypeId: string) => {
    p.members.push({ id, nodeI, nodeJ, materialId, sectionTypeId });
  };

  // Horizontal chords: biggest sections for the top and bottom lines, medium
  // section for the loaded road, smaller hollow sections in between.
  const chordSections = {
    T: "HEB300",
    U: "RHS150x100x5",
    R: "HEB200",
    L: "RHS100x100x5",
    B: "HEB300",
  } as const;

  for (const line of lines) {
    for (let i = 0; i < panels; i++) {
      addMember(
        `M${line.key}${i}`,
        `${line.key}${i}`,
        `${line.key}${i + 1}`,
        chordSections[line.key],
      );
    }
  }

  // Verticals at every station, connecting adjacent chord lines.
  const verticals = [
    { suffix: "T", upper: "T", lower: "U", sectionTypeId: "HEA100" },
    { suffix: "U", upper: "U", lower: "R", sectionTypeId: "SHS100x100x5" },
    { suffix: "L", upper: "R", lower: "L", sectionTypeId: "SHS80x80x4" },
    { suffix: "B", upper: "L", lower: "B", sectionTypeId: "HEA100" },
  ] as const;

  for (const web of verticals) {
    for (let i = 0; i <= panels; i++) {
      addMember(
        `V${web.suffix}${i}`,
        `${web.upper}${i}`,
        `${web.lower}${i}`,
        web.sectionTypeId,
      );
    }
  }

  // Zig-zag diagonals in every panel between adjacent chord lines.
  const diagonals = [
    { suffix: "T", lower: "U", upper: "T", sectionTypeId: "HEA100" },
    { suffix: "U", lower: "R", upper: "U", sectionTypeId: "SHS100x100x5" },
    { suffix: "L", lower: "L", upper: "R", sectionTypeId: "SHS80x80x4" },
    { suffix: "B", lower: "B", upper: "L", sectionTypeId: "HEA100" },
  ] as const;

  for (const web of diagonals) {
    for (let i = 0; i < panels; i++) {
      const even = i % 2 === 0;
      const nodeI = even ? `${web.lower}${i}` : `${web.upper}${i}`;
      const nodeJ = even ? `${web.upper}${i + 1}` : `${web.lower}${i + 1}`;
      addMember(`D${web.suffix}${i}`, nodeI, nodeJ, web.sectionTypeId);
    }
  }

  // Two supports at the bottom chord ends (pin + roller).
  p.supports = [
    { nodeId: "B0", kind: "pin" },
    { nodeId: `B${panels}`, kind: "roller" },
  ];

  // 10 kN/m downward uniform load on every flat road segment.
  for (let i = 0; i < panels; i++) {
    p.loads.push({
      kind: "member-udl",
      memberId: `MR${i}`,
      qy: -10000,
      q: 10000,
      angle: -90,
      distribution: "uniform",
    });
  }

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
  {
    id: "steel-truss-bridge",
    name: "Steel truss bridge",
    description:
      "40 m steel bridge with 2 supports, 105 nodes and 264 members: flat loaded road, HEB300 top/bottom chords and smaller bracing above and below.",
    create: steelTrussBridge,
  },
];
