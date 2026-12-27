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
 * Steel truss bridge: a flat 40 m road deck with a curved truss above and below.
 *
 * The top and bottom chords are quasi-curved parabolas that run from one
 * support to the other (pin at S0, roller at S20), while the road stays
 * straight and flat along y = 0. Verticals and alternating diagonals tie the
 * three lines together.
 *
 * 20 panels give 59 nodes and 134 members. All members use S355 steel; the top
 * and bottom chords use the largest section (HEB300) as two separate named
 * families (different colours), the road uses the medium section (HEB200), the
 * verticals use HEA100 and the diagonals use a hollow RHS100x100x5 section.
 *
 * The road carries an 8 kN/m downward load, and midspan point loads on the top
 * and bottom chords model mounted equipment and hanging installations.
 */
function steelTrussBridge(): Project {
  const p = freshExample("Steel truss bridge");

  const panels = 20;
  const panelWidth = 2; // m → 40 m span
  // Top and bottom chords share material and section, but are distinct families
  // (distinguished by their unique custom names and colours).
  const topChordFamily = ensureFamily(p, "steel-S355", "HEB300", "Top chord");
  const bottomChordFamily = ensureFamily(p, "steel-S355", "HEB300", "Bottom chord");
  const roadFamily = ensureFamily(p, "steel-S355", "HEB200");
  const verticalFamily = ensureFamily(p, "steel-S355", "HEA100");
  const diagonalFamily = ensureFamily(p, "steel-S355", "RHS100x100x5");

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
  p.nodes.push({ id: "S0", x: 0, y: 0, support: "pin" });
  p.nodes.push({ id: `S${panels}`, x: panels * panelWidth, y: 0, support: "roller" });

  // Interior nodes of the top chord, flat road and bottom chord.
  for (let i = 1; i < panels; i++) {
    const x = i * panelWidth;
    p.nodes.push({ id: `T${i}`, x, y: archY(i, topHeight) });
    p.nodes.push({ id: `R${i}`, x, y: 0 });
    p.nodes.push({ id: `B${i}`, x, y: -archY(i, bottomHeight) });
  }

  const addMember = (id: string, nodeI: string, nodeJ: string, familyId: string) => {
    p.members.push({ id, nodeI, nodeJ, familyId });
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
    addMember(`MT${i}`, topI, topJ, topChordFamily);
    addMember(`MR${i}`, roadI, roadJ, roadFamily);
    addMember(`MB${i}`, bottomI, bottomJ, bottomChordFamily);
  }

  // Verticals connect the top chord to the road and the road to the bottom.
  for (let i = 1; i < panels; i++) {
    addMember(`VT${i}`, `T${i}`, `R${i}`, verticalFamily);
    addMember(`VB${i}`, `R${i}`, `B${i}`, verticalFamily);
  }

  // Alternating diagonals triangulate the interior panels above and below the
  // road.
  for (let i = 1; i < panels - 1; i++) {
    if (i % 2 === 1) {
      addMember(`DT${i}`, `T${i}`, `R${i + 1}`, diagonalFamily);
      addMember(`DB${i}`, `R${i}`, `B${i + 1}`, diagonalFamily);
    } else {
      addMember(`DT${i}`, `R${i}`, `T${i + 1}`, diagonalFamily);
      addMember(`DB${i}`, `B${i}`, `R${i + 1}`, diagonalFamily);
    }
  }

  // 8 kN/m downward load on the flat road deck.
  for (const member of p.members) {
    if (!member.id.startsWith("MR")) continue;
    member.load = {
      q: deckLoad,
      angle: -90,
      distribution: "uniform",
    };
  }

  // Point loads roughly at midspan simulating heavy installations: equipment
  // mounted on the top chord and hanging loads on the bottom chord.
  const mid = panels / 2;
  const topNode = p.nodes.find((node) => node.id === `T${mid}`);
  if (topNode) topNode.load = { fx: 0, fy: -topEquipmentLoad, mz: 0 };
  const bottomNode = p.nodes.find((node) => node.id === `B${mid}`);
  if (bottomNode) bottomNode.load = { fx: 0, fy: -bottomEquipmentLoad, mz: 0 };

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
