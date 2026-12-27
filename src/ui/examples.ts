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
 * Deck truss bridge (bottom chord only): a flat 24 m road deck with a curved
 * bottom chord hanging below and the standard frame of verticals and
 * diagonals between them — there is no top chord and no truss above the road.
 *
 * The road stays straight and flat along y = 0, while the bottom chord is a
 * quasi-curved parabola below it, running from pin at S0 to roller at S12.
 * 12 panels of 2 m give 24 nodes and 47 members: 12 road members, 12 bottom
 * chord members, 11 verticals and 12 alternating (non-crossing) diagonals.
 *
 * All members use S355 steel: the bottom chord uses HEB300, the road HEB200,
 * the verticals HEA100 and the diagonals a hollow RHS100x100x5 section. The
 * road carries an 8 kN/m downward load and a 30 kN load hangs at the bottom
 * chord midspan.
 */
function deckBridge(): Project {
  const p = freshExample("Deck truss bridge (bottom chord only)");

  const panels = 12;
  const panelWidth = 2; // m → 24 m span
  const bottomHeight = 4; // m at midspan
  const bottomChordFamily = ensureFamily(p, "steel-S355", "HEB300", "Bottom chord");
  const roadFamily = ensureFamily(p, "steel-S355", "HEB200", "Road deck");
  const verticalFamily = ensureFamily(p, "steel-S355", "HEA100");
  const diagonalFamily = ensureFamily(p, "steel-S355", "RHS100x100x5");

  const deckLoad = 8000; // N/m
  const hangingLoad = 30000; // N downward at the bottom chord midspan

  // Parabolic profile: zero at both supports, deepest at midspan.
  const archY = (station: number) => {
    const t = station / panels;
    return bottomHeight * 4 * t * (1 - t);
  };

  // Supports shared by the flat road and the bottom chord.
  p.nodes.push({ id: "S0", x: 0, y: 0, support: "pin" });
  p.nodes.push({ id: `S${panels}`, x: panels * panelWidth, y: 0, support: "roller" });

  // Interior nodes of the flat road and the hanging bottom chord.
  for (let i = 1; i < panels; i++) {
    const x = i * panelWidth;
    p.nodes.push({ id: `R${i}`, x, y: 0 });
    p.nodes.push({ id: `B${i}`, x, y: -archY(i) });
  }

  // Resolve the road / bottom chord node at a station.
  const roadAt = (station: number) =>
    station === 0 ? "S0" : station === panels ? `S${panels}` : `R${station}`;
  const bottomAt = (station: number) =>
    station === 0 ? "S0" : station === panels ? `S${panels}` : `B${station}`;

  // Two continuous lines from S0 to S12: flat road and hanging bottom chord.
  for (let i = 0; i < panels; i++) {
    p.members.push({
      id: `MR${i}`,
      nodeI: roadAt(i),
      nodeJ: roadAt(i + 1),
      familyId: roadFamily,
      load: { q: deckLoad, angle: -90, distribution: "uniform" },
    });
    p.members.push({
      id: `MB${i}`,
      nodeI: bottomAt(i),
      nodeJ: bottomAt(i + 1),
      familyId: bottomChordFamily,
    });
  }

  // Standard frame between road and bottom chord: a vertical at every interior
  // station and one alternating diagonal per panel (no crossing diagonals).
  for (let i = 1; i < panels; i++) {
    p.members.push({ id: `V${i}`, nodeI: `R${i}`, nodeJ: `B${i}`, familyId: verticalFamily });
  }
  for (let i = 0; i < panels; i++) {
    if (i % 2 === 0) {
      p.members.push({
        id: `D${i}`,
        nodeI: roadAt(i),
        nodeJ: bottomAt(i + 1),
        familyId: diagonalFamily,
      });
    } else {
      p.members.push({
        id: `D${i}`,
        nodeI: bottomAt(i),
        nodeJ: roadAt(i + 1),
        familyId: diagonalFamily,
      });
    }
  }

  // Hanging load at the bottom chord midspan.
  const bottomNode = p.nodes.find((node) => node.id === `B${panels / 2}`);
  if (bottomNode) bottomNode.load = { fx: 0, fy: -hangingLoad, mz: 0 };

  return p;
}

/**
 * Through truss bridge (intermediate + top chord): a flat 24 m road deck with
 * two chords above it — an intermediate chord and a curved top chord — and
 * non-crossing frames (verticals plus one alternating diagonal per panel)
 * between the road and the intermediate chord, and between the intermediate
 * chord and the top chord.
 *
 * The road stays straight and flat along y = 0, while the intermediate chord
 * and the top chord are proportional quasi-curved parabolas above it, both
 * running from pin at S0 to roller at S12. 12 panels of 2 m give 35 nodes and
 * 82 members: 12 road members, 12 intermediate chord members, 12 top chord
 * members, 22 verticals and 24 alternating diagonals (12 per tier) — no
 * diagonals cross.
 *
 * All members use S355 steel: the top chord uses HEB300, the intermediate
 * chord HEA240, the road HEB200, the verticals HEA100 and the diagonals a
 * hollow RHS100x100x5 section. The road carries an 8 kN/m downward load and
 * the top chord midspan an additional 20 kN point load for mounted equipment.
 */
function throughTrussBridge(): Project {
  const p = freshExample("Truss bridge (intermediate + top chord)");

  const panels = 12;
  const panelWidth = 2; // m → 24 m span
  const midHeight = 3; // m at midspan (intermediate chord)
  const topHeight = 6; // m at midspan (top chord)
  const topChordFamily = ensureFamily(p, "steel-S355", "HEB300", "Top chord");
  const midChordFamily = ensureFamily(p, "steel-S355", "HEA240", "Intermediate chord");
  const roadFamily = ensureFamily(p, "steel-S355", "HEB200", "Road deck");
  const verticalFamily = ensureFamily(p, "steel-S355", "HEA100");
  const diagonalFamily = ensureFamily(p, "steel-S355", "RHS100x100x5");

  const deckLoad = 8000; // N/m
  const topEquipmentLoad = 20000; // N downward at the top chord midspan

  // Parabolic arch profile: zero at both supports, tallest at midspan.
  const archY = (station: number, height: number) => {
    const t = station / panels;
    return height * 4 * t * (1 - t);
  };

  // Supports at the two ends of the flat road.
  p.nodes.push({ id: "S0", x: 0, y: 0, support: "pin" });
  p.nodes.push({ id: `S${panels}`, x: panels * panelWidth, y: 0, support: "roller" });

  // Interior nodes of the flat road, the intermediate chord and the top chord.
  for (let i = 1; i < panels; i++) {
    const x = i * panelWidth;
    p.nodes.push({ id: `R${i}`, x, y: 0 });
    p.nodes.push({ id: `M${i}`, x, y: archY(i, midHeight) });
    p.nodes.push({ id: `T${i}`, x, y: archY(i, topHeight) });
  }

  const addMember = (id: string, nodeI: string, nodeJ: string, familyId: string) => {
    p.members.push({ id, nodeI, nodeJ, familyId });
  };

  // Resolve a chord node at a station (both chords share the end supports).
  const roadAt = (station: number) =>
    station === 0 ? "S0" : station === panels ? `S${panels}` : `R${station}`;
  const midAt = (station: number) =>
    station === 0 ? "S0" : station === panels ? `S${panels}` : `M${station}`;
  const topAt = (station: number) =>
    station === 0 ? "S0" : station === panels ? `S${panels}` : `T${station}`;

  // Three continuous lines from S0 to S12: flat road, intermediate chord and
  // curved top chord.
  for (let i = 0; i < panels; i++) {
    addMember(`MR${i}`, roadAt(i), roadAt(i + 1), roadFamily);
    addMember(`MM${i}`, midAt(i), midAt(i + 1), midChordFamily);
    addMember(`MT${i}`, topAt(i), topAt(i + 1), topChordFamily);
  }

  // Frames between road and intermediate chord, and between intermediate chord
  // and top chord: a vertical at every interior station plus one alternating
  // diagonal per panel in each tier, so no members cross.
  for (let i = 1; i < panels; i++) {
    addMember(`VR${i}`, `R${i}`, `M${i}`, verticalFamily);
    addMember(`VT${i}`, `M${i}`, `T${i}`, verticalFamily);
  }
  for (let i = 0; i < panels; i++) {
    if (i % 2 === 0) {
      addMember(`DR${i}`, roadAt(i), midAt(i + 1), diagonalFamily);
      addMember(`DT${i}`, midAt(i), topAt(i + 1), diagonalFamily);
    } else {
      addMember(`DR${i}`, midAt(i), roadAt(i + 1), diagonalFamily);
      addMember(`DT${i}`, topAt(i), midAt(i + 1), diagonalFamily);
    }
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
    name: "Deck truss bridge (bottom chord only)",
    description:
      "24 m deck truss with 24 nodes and 47 members: flat loaded road deck, curved HEB300 bottom chord below it and a frame of verticals and non-crossing diagonals between them, plus a hanging midspan load.",
    create: deckBridge,
  },
  {
    id: "through-truss-bridge",
    name: "Truss bridge (intermediate + top chord)",
    description:
      "24 m through truss with 35 nodes and 82 members: flat loaded road deck, an intermediate HEA240 chord and a curved HEB300 top chord above it, with non-crossing verticals and diagonals in both tiers, plus a midspan point load.",
    create: throughTrussBridge,
  },
];
