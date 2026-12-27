/**
 * Built-in example projects (strict SI) offered from the welcome dialog.
 *
 * Each example is created fresh so the user can freely edit and save it.
 */
import { createEmptyProject } from "../core/schema/schema.ts";
import type { Project } from "../core/model/types.ts";
import { nextId } from "../core/model/editing.ts";
import { nextFamilyColor } from "../core/model/families.ts";

export interface ExampleProject {
  id: string;
  name: string;
  description: string;
  /** Factory returning a fresh, independent project instance. */
  create(): Project;
}

/** Start an example project with no pre-seeded default family. */
function freshExample(name: string): Project {
  const p = createEmptyProject(name);
  p.families = [];
  return p;
}

/** Reuse or create a family for the example project. */
function ensureFamily(
  project: Project,
  materialId: string,
  sectionTypeId: string,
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
  const family = {
    id: nextId("family-", project.families.map((item) => item.id)),
    materialId,
    sectionTypeId,
    color: nextFamilyColor(project.families),
    ...(name ? { name } : {}),
  };
  project.families.push(family);
  return family.id;
}

function simplySupportedBeam(): Project {
  const p = freshExample("Simply supported beam");
  const familyId = ensureFamily(p, "steel-S235", "HEA200");
  p.nodes = [
    { id: "N1", x: 0, y: 0, support: "pin" },
    { id: "N2", x: 4, y: 0, support: "roller" },
  ];
  p.members = [
    {
      id: "M1",
      nodeI: "N1",
      nodeJ: "N2",
      familyId,
      load: { q: 10000, angle: -90, distribution: "uniform" },
    },
  ];
  return p;
}

function cantileverBeam(): Project {
  const p = freshExample("Cantilever beam");
  const familyId = ensureFamily(p, "steel-S355", "IPE200");
  p.nodes = [
    { id: "N1", x: 0, y: 0, support: "fixed" },
    { id: "N2", x: 3, y: 0, load: { fx: 0, fy: -5000, mz: 0 } },
  ];
  p.members = [{ id: "M1", nodeI: "N1", nodeJ: "N2", familyId }];
  return p;
}

function portalFrame(): Project {
  const p = freshExample("Portal frame");
  const familyId = ensureFamily(p, "steel-S235", "HEA240");
  p.nodes = [
    { id: "N1", x: 0, y: 0, support: "pin" },
    { id: "N2", x: 0, y: 3, load: { fx: 10000, fy: 0, mz: 0 } },
    { id: "N3", x: 6, y: 3 },
    { id: "N4", x: 6, y: 0, support: "pin" },
  ];
  p.members = [
    { id: "M1", nodeI: "N1", nodeJ: "N2", familyId },
    {
      id: "M2",
      nodeI: "N2",
      nodeJ: "N3",
      familyId,
      load: { q: 5000, angle: -90, distribution: "uniform" },
    },
    { id: "M3", nodeI: "N3", nodeJ: "N4", familyId },
  ];
  return p;
}

/**
 * Deck bridge (bottom chord only): a flat 40 m road deck on nine supports.
 *
 * There is no truss and no top chord — only the straight, flat road deck at
 * y = 0 (the bottom chord), continuous over two end supports and seven
 * intermediate piers every 5 m (pin at S0, rollers at S5 … S40). 40 panels of
 * 1 m give 41 nodes and 40 members, all HEB300 S355 steel, carrying an 8 kN/m
 * downward load along the road.
 */
function deckBridge(): Project {
  const p = freshExample("Deck bridge (bottom chord only)");

  const panels = 40;
  const panelWidth = 1; // m → 40 m span
  const deckFamily = ensureFamily(p, "steel-S355", "HEB300", "Bottom chord");
  const deckLoad = 8000; // N/m

  // Flat road deck nodes; supports at every 5 m (every 5 panels).
  for (let i = 0; i <= panels; i++) {
    const support =
      i === 0 ? "pin" : i % 5 === 0 ? "roller" : undefined;
    p.nodes.push({
      id: `S${i}`,
      x: i * panelWidth,
      y: 0,
      ...(support ? { support } : {}),
    });
  }

  for (let i = 0; i < panels; i++) {
    p.members.push({
      id: `MD${i}`,
      nodeI: `S${i}`,
      nodeJ: `S${i + 1}`,
      familyId: deckFamily,
      load: { q: deckLoad, angle: -90, distribution: "uniform" },
    });
  }

  return p;
}

/**
 * Through truss bridge: a flat 24 m road deck with a curved top chord and a
 * dense web of small members between the road and the top chord.
 *
 * The road stays straight and flat along y = 0 (bottom chord), while the top
 * chord is a quasi-curved parabola that runs from support to support (pin at
 * S0, roller at S24). 24 fine panels of 1 m give 48 nodes and 117 members:
 * 24 road members, 24 top chord members, 23 verticals and X diagonals in
 * every interior panel — a very dense web of small members above the road.
 *
 * All members use S355 steel: the top chord uses HEB300, the road HEB200, the
 * verticals HEA100 and the diagonals a hollow RHS100x100x5 section. The road
 * carries an 8 kN/m downward load and the top chord midspan an additional
 * 20 kN point load for mounted equipment.
 */
function throughTrussBridge(): Project {
  const p = freshExample("Truss bridge (dense web, top chord)");

  const panels = 24;
  const panelWidth = 1; // m → 24 m span
  const topHeight = 7; // m at midspan
  const topChordFamily = ensureFamily(p, "steel-S355", "HEB300", "Top chord");
  const roadFamily = ensureFamily(p, "steel-S355", "HEB200", "Road deck");
  const verticalFamily = ensureFamily(p, "steel-S355", "HEA100");
  const diagonalFamily = ensureFamily(p, "steel-S355", "RHS100x100x5");

  const deckLoad = 8000; // N/m
  const topEquipmentLoad = 20000; // N downward at the top chord midspan

  // Parabolic arch profile: zero at both supports, tallest at midspan.
  const archY = (station: number) => {
    const t = station / panels;
    return topHeight * 4 * t * (1 - t);
  };

  // Supports at the two ends of the flat road.
  p.nodes.push({ id: "S0", x: 0, y: 0, support: "pin" });
  p.nodes.push({ id: `S${panels}`, x: panels * panelWidth, y: 0, support: "roller" });

  // Interior nodes of the curved top chord and the flat road.
  for (let i = 1; i < panels; i++) {
    const x = i * panelWidth;
    p.nodes.push({ id: `T${i}`, x, y: archY(i) });
    p.nodes.push({ id: `R${i}`, x, y: 0 });
  }

  const addMember = (id: string, nodeI: string, nodeJ: string, familyId: string) => {
    p.members.push({ id, nodeI, nodeJ, familyId });
  };

  // Resolve the top chord / road node at a station (supports shared at both ends).
  const topAt = (station: number) =>
    station === 0 ? "S0" : station === panels ? `S${panels}` : `T${station}`;
  const roadAt = (station: number) =>
    station === 0 ? "S0" : station === panels ? `S${panels}` : `R${station}`;

  // Two continuous lines from S0 to S24: curved top chord and flat road.
  for (let i = 0; i < panels; i++) {
    addMember(`MT${i}`, topAt(i), topAt(i + 1), topChordFamily);
    addMember(`MR${i}`, roadAt(i), roadAt(i + 1), roadFamily);
  }

  // Dense web: a vertical at every interior station and X diagonals (both
  // directions) in every panel between the road and the top chord. The two
  // flat end diagonals are skipped: they would coincide with the road members
  // because the top chord starts at the support nodes.
  for (let i = 1; i < panels; i++) {
    addMember(`V${i}`, `R${i}`, `T${i}`, verticalFamily);
  }
  for (let i = 0; i < panels; i++) {
    if (i + 1 < panels) addMember(`DA${i}`, roadAt(i), topAt(i + 1), diagonalFamily);
    if (i > 0) addMember(`DB${i}`, topAt(i), roadAt(i + 1), diagonalFamily);
  }

  // 8 kN/m downward load on the flat road deck.
  for (const member of p.members) {
    if (!member.id.startsWith("MR")) continue;
    member.load = { q: deckLoad, angle: -90, distribution: "uniform" };
  }

  // Point load at midspan simulating equipment mounted on the top chord.
  const mid = panels / 2;
  const topNode = p.nodes.find((node) => node.id === `T${mid}`);
  if (topNode) topNode.load = { fx: 0, fy: -topEquipmentLoad, mz: 0 };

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
    id: "deck-bridge",
    name: "Deck bridge (bottom chord only)",
    description:
      "40 m flat steel road deck on 9 supports (pin + 8 rollers), 41 nodes and 40 HEB300 members — bottom chord only, no truss, 8 kN/m deck load.",
    create: deckBridge,
  },
  {
    id: "through-truss-bridge",
    name: "Truss bridge (dense web, top chord)",
    description:
      "24 m through truss with 48 nodes and 117 members: flat loaded road deck, curved HEB300 top chord and a dense 1 m web of verticals and X diagonals between them, plus a midspan point load.",
    create: throughTrussBridge,
  },
];
