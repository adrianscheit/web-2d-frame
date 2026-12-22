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
 * Steel truss bridge: a flat 40 m road deck with a curved truss above and below.
 *
 * The top and bottom chords are quasi-curved parabolas that run from one
 * support to the other (pin at S0, roller at S20), while the road stays
 * straight and flat along y = 0. Verticals and alternating diagonals tie the
 * three lines together.
 *
 * 20 panels give 59 nodes and 134 members. All members use S355 steel; the top
 * and bottom chords use the largest section (HEB300), the road uses the medium
 * section (HEB200), the verticals use HEA100 and the diagonals use a hollow
 * RHS100x100x5 section.
 *
 * The road carries an 8 kN/m downward load, and midspan point loads on the top
 * and bottom chords model mounted equipment and hanging installations.
 */
function steelTrussBridge(): Project {
  const p = createEmptyProject("Steel truss bridge");

  const panels = 20;
  const panelWidth = 2; // m → 40 m span
  const materialId = "steel-S355";
  const chordSection = "HEB300";
  const roadSection = "HEB200";
  const verticalSection = "HEA100";
  const diagonalSection = "RHS100x100x5";

  // Moderately reduced loads so the indicative checks (stress and L/250
  // deflection) pass comfortably: a light deck load plus midspan point loads
  // for equipment mounted on the top chord and installations hanging below.
  const deckLoad = 8000; // N/m
  const topEquipmentLoad = 20000; // N downward at the top chord midspan
  const bottomEquipmentLoad = 30000; // N downward at the bottom chord midspan

  // Parabolic arch profile: zero at both supports, tallest at midspan.
  const archY = (station: number, height: number) => {
    const t = station / panels;
    return height * 4 * t * (1 - t);
  };
  const topHeight = 5;
  const bottomHeight = 4;

  // The supports are shared by the top chord, the flat road and the bottom chord.
  p.nodes.push({ id: "S0", x: 0, y: 0 });
  p.nodes.push({ id: `S${panels}`, x: panels * panelWidth, y: 0 });

  // Interior nodes of the top chord, flat road and bottom chord.
  for (let i = 1; i < panels; i++) {
    const x = i * panelWidth;
    p.nodes.push({ id: `T${i}`, x, y: archY(i, topHeight) });
    p.nodes.push({ id: `R${i}`, x, y: 0 });
    p.nodes.push({ id: `B${i}`, x, y: -archY(i, bottomHeight) });
  }

  const addMember = (id: string, nodeI: string, nodeJ: string, sectionTypeId: string) => {
    p.members.push({ id, nodeI, nodeJ, materialId, sectionTypeId });
  };

  // Three continuous lines from S0 to S20: curved top chord, flat road and
  // curved bottom chord.
  for (let i = 0; i < panels; i++) {
    const topI = i === 0 ? "S0" : `T${i}`;
    const topJ = i + 1 === panels ? `S${panels}` : `T${i + 1}`;
    const roadI = i === 0 ? "S0" : `R${i}`;
    const roadJ = i + 1 === panels ? `S${panels}` : `R${i + 1}`;
    const bottomI = i === 0 ? "S0" : `B${i}`;
    const bottomJ = i + 1 === panels ? `S${panels}` : `B${i + 1}`;
    addMember(`MT${i}`, topI, topJ, chordSection);
    addMember(`MR${i}`, roadI, roadJ, roadSection);
    addMember(`MB${i}`, bottomI, bottomJ, chordSection);
  }

  // Verticals connect the top chord to the road and the road to the bottom.
  for (let i = 1; i < panels; i++) {
    addMember(`VT${i}`, `T${i}`, `R${i}`, verticalSection);
    addMember(`VB${i}`, `R${i}`, `B${i}`, verticalSection);
  }

  // Alternating diagonals triangulate the interior panels above and below the
  // road.
  for (let i = 1; i < panels - 1; i++) {
    if (i % 2 === 1) {
      addMember(`DT${i}`, `T${i}`, `R${i + 1}`, diagonalSection);
      addMember(`DB${i}`, `R${i}`, `B${i + 1}`, diagonalSection);
    } else {
      addMember(`DT${i}`, `R${i}`, `T${i + 1}`, diagonalSection);
      addMember(`DB${i}`, `B${i}`, `R${i + 1}`, diagonalSection);
    }
  }

  // One pin support and one roller support at the road ends.
  p.supports = [
    { nodeId: "S0", kind: "pin" },
    { nodeId: `S${panels}`, kind: "roller" },
  ];

  // 8 kN/m downward load on the flat road deck.
  for (let i = 0; i < panels; i++) {
    p.loads.push({
      kind: "member-udl",
      memberId: `MR${i}`,
      qy: -deckLoad,
      q: deckLoad,
      angle: -90,
      distribution: "uniform",
    });
  }

  // Point loads roughly at midspan simulating heavy installations: equipment
  // mounted on the top chord and hanging loads on the bottom chord.
  const mid = panels / 2;
  p.loads.push({
    kind: "nodal",
    nodeId: `T${mid}`,
    fx: 0,
    fy: -topEquipmentLoad,
    mz: 0,
  });
  p.loads.push({
    kind: "nodal",
    nodeId: `B${mid}`,
    fx: 0,
    fy: -bottomEquipmentLoad,
    mz: 0,
  });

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
      "40 m steel bridge with 2 supports, 59 nodes and 134 members: flat loaded road deck between quasi-curved HEB300 top/bottom chords, plus midspan point loads.",
    create: steelTrussBridge,
  },
];
