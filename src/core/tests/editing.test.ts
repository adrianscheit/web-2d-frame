import { describe, expect, test } from "bun:test";
import {
  addMemberBetween,
  addPairToRigidGroup,
  addToRigidGroup,
  breakRigidGroup,
  cleanCoordinate,
  countLibraryConflicts,
  createRigidGroup,
  createRigidGroupFromMembers,
  embedUsedLibrary,
  ensureNodeAt,
  extractProjectLibrary,
  findMemberNear,
  materialOrigin,
  removeFamily,
  usedFamilyIds,
  memberLoadValues,
  mergeCoincidentNodes,
  mergeNodeIntoCoincident,
  mergeProjectLibrary,
  moveNode,
  nextId,
  removeFromRigidGroup,
  removeMemberFromRigidGroups,
  removeMember,
  removeNode,
  removePairFromRigidGroup,
  resolvedGroups,
  sectionOrigin,
  setMemberAngleAtNode,
  setMemberLengthAtNode,
  setMemberLoad,
  setMemberUdl,
  setRigidGroups,
  snapPointForEdit,
  snapToStep,
  splitMember,
  usedMaterialIds,
  usedSectionTypeIds,
} from "../model/editing.ts";
import {
  addMember,
  addNode,
  addSupport,
  addUdl,
  ensureFamily,
  makeProject,
  simplySupportedBeam,
} from "../../test/fixtures.ts";
import { BUILTIN_MATERIALS } from "../materials/library.ts";
import { BUILTIN_SECTION_TYPES } from "../sections/library.ts";

describe("editing helpers", () => {
  test("nextId increments the numeric suffix", () => {
    expect(nextId("N", ["N1", "N3", "M9"])).toBe("N4");
    expect(nextId("M", [])).toBe("M1");
  });

  test("moveNode updates coordinates", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    moveNode(p, "n1", 2, 3);
    expect(p.nodes[0]).toEqual({ id: "n1", x: 2, y: 3 });
  });

  test("moveNode merges nodes that land on the same position", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 3);
    addMember(p, "m1", "n2", "n3");
    addSupport(p, "n1", "pin");
    moveNode(p, "n2", 0, 0);
    expect(p.nodes).toHaveLength(2);
    expect(p.nodes.some((n) => n.id === "n2")).toBe(true);
    // The moved node survives and inherits the other node's support.
    expect(p.nodes.find((n) => n.id === "n2")!.support).toBe("pin");
    expect(p.members).toHaveLength(1);
    expect([p.members[0]!.nodeI, p.members[0]!.nodeJ]).toEqual(["n2", "n3"]);
  });

  test("mergeCoincidentNodes collapses duplicate positions", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 0, 0);
    addNode(p, "n3", 3, 0);
    addMember(p, "m1", "n1", "n3");
    addMember(p, "m2", "n2", "n3");
    mergeCoincidentNodes(p);
    expect(p.nodes).toHaveLength(2);
    expect(p.members).toHaveLength(1);
  });
});

describe("member splitting", () => {
  test("splitMember creates a node and two segments, conserving UDL", () => {
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -1000);
    const node = splitMember(p, "m1", { x: 2, y: 0 });

    expect(node.x).toBeCloseTo(2, 9);
    expect(p.nodes).toHaveLength(3);
    expect(p.members).toHaveLength(2);
    expect(p.members[0]!.nodeJ).toBe(node.id);
    expect(p.members[1]!.nodeI).toBe(node.id);
    expect(p.members.filter((m) => m.load)).toHaveLength(2);
    expect(p.members[0]!.load).toEqual({ q: 1000, angle: -90, distribution: "uniform" });
    expect(p.members[1]!.load).toEqual({ q: 1000, angle: -90, distribution: "uniform" });
  });

  test("splitMember at an endpoint returns the existing node", () => {
    const p = simplySupportedBeam(4);
    const node = splitMember(p, "m1", { x: 0, y: 0 });
    expect(node.id).toBe("n1");
    expect(p.members).toHaveLength(1);
  });

  test("ensureNodeAt splits a member when the point is mid-span", () => {
    const p = simplySupportedBeam(4);
    const node = ensureNodeAt(p, { x: 2, y: 0.001 }, 0.05);
    expect(p.members).toHaveLength(2);
    expect(p.nodes).toHaveLength(3);
    expect(node.x).toBeCloseTo(2, 9);
  });

  test("addMemberBetween splits an existing member and connects the new one", () => {
    const p = simplySupportedBeam(4);
    const familyId = ensureFamily(p, "steel-S235", "HEA200");
    const member = addMemberBetween(p, { x: 2, y: 0 }, { x: 2, y: 3 }, familyId, 0.05);
    expect(member).not.toBeNull();
    expect(p.members).toHaveLength(3);
    expect(p.nodes).toHaveLength(4);
  });

  test("addMemberBetween rigidBothEnds=false hinges the new member at shared nodes", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    const familyId = ensureFamily(p, "steel-S235", "HEA200");

    // New member from n2 to a new point: its end at n2 must be hinged (own group).
    const member = addMemberBetween(p, { x: 4, y: 0 }, { x: 0, y: 3 }, familyId, 0.05, false);
    expect(member).not.toBeNull();
    const groups = resolvedGroups(p, "n2");
    expect(groups).toContainEqual(["m1", "m2"]);
    expect(groups).toContainEqual([member!.id]);
  });

  test("addMemberBetween rigidBothEnds=true connects the new member to the existing group", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    const familyId = ensureFamily(p, "steel-S235", "HEA200");

    const member = addMemberBetween(p, { x: 4, y: 0 }, { x: 0, y: 3 }, familyId, 0.05, true);
    expect(member).not.toBeNull();
    expect(resolvedGroups(p, "n2")).toEqual([["m1", "m2", member!.id]]);
  });

  test("findMemberNear finds the closest segment", () => {
    const p = simplySupportedBeam(4);
    const hit = findMemberNear(p, { x: 2, y: 0.02 }, 0.1);
    expect(hit?.member.id).toBe("m1");
    expect(hit?.t).toBeCloseTo(0.5, 6);
  });
});

describe("removal & orphan cleanup", () => {
  test("removeMember removes attached loads and orphan nodes", () => {
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -1000);
    removeMember(p, "m1");
    expect(p.members).toHaveLength(0);
    expect(p.members.some((m) => m.load)).toBe(false);
    // Nodes with supports are kept.
    expect(p.nodes).toHaveLength(2);
  });

  test("removeMember drops an unsupported orphan node", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2");
    removeMember(p, "m1");
    expect(p.nodes).toHaveLength(0);
  });

  test("removeNode removes incident members, supports and loads", () => {
    const p = simplySupportedBeam(4);
    addSupport(p, "n1", "fixed");
    removeNode(p, "n1");
    expect(p.nodes.some((n) => n.id === "n1")).toBe(false);
    expect(p.members).toHaveLength(0);
    expect(p.nodes.find((n) => n.id === "n2")!.support).toBe("roller");
  });
});

describe("rigid groups", () => {
  function twoMemberNode() {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    return p;
  }

  test("default resolved group contains all incident members", () => {
    const p = twoMemberNode();
    expect(resolvedGroups(p, "n2")).toEqual([["m1", "m2"]]);
  });

  test("createRigidGroup keeps a single group as default", () => {
    const p = twoMemberNode();
    createRigidGroup(p, "n2", "m1", "m2");
    expect(resolvedGroups(p, "n2")).toEqual([["m1", "m2"]]);
    expect(p.nodes.find((n) => n.id === "n2")!.rigidGroups).toBeUndefined();
  });

  test("addToRigidGroup moves a member into the target group", () => {
    const p = twoMemberNode();
    addNode(p, "n4", 0, 3);
    addMember(p, "m3", "n2", "n4");
    p.nodes.find((n) => n.id === "n2")!.rigidGroups = [["m1"], ["m2", "m3"]];
    addToRigidGroup(p, "n2", 0, "m3");
    expect(resolvedGroups(p, "n2")).toEqual([["m1", "m3"], ["m2"]]);
  });

  test("setRigidGroups replaces the grouping at a node", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 0);
    addNode(p, "n3", 3, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    setRigidGroups(p, "n2", [["m1"], ["m2"]]);
    expect(resolvedGroups(p, "n2")).toEqual([["m1"], ["m2"]]);
  });

  test("breakRigidGroup makes every incident member independent", () => {
    const p = twoMemberNode();
    breakRigidGroup(p, "n2");
    expect(resolvedGroups(p, "n2")).toEqual([["m1"], ["m2"]]);
  });

  test("removeFromRigidGroup removes only that member from the target group", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 0);
    addNode(p, "n3", 3, 3);
    addNode(p, "n4", 3, -3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addMember(p, "m3", "n2", "n4");
    setRigidGroups(p, "n2", [["m1", "m2"], ["m3"]]);
    removeFromRigidGroup(p, "n2", 0, "m1");
    const groups = resolvedGroups(p, "n2");
    expect(groups).toHaveLength(3);
    expect(groups.some((g) => g.length === 2 && g.includes("m1") && g.includes("m2"))).toBe(false);
    expect(groups.find((g) => g.includes("m2"))?.includes("m1")).toBe(false);
    expect(groups.find((g) => g.includes("m3"))).toEqual(["m3"]);
  });

  test("removeMemberFromRigidGroups drops a group left with fewer than 2 members", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 0);
    addNode(p, "n3", 3, 3);
    addNode(p, "n4", 3, -3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addMember(p, "m3", "n2", "n4");
    setRigidGroups(p, "n2", [["m1", "m2"], ["m3"]]);
    // m1 leaves {m1, m2}: the remaining {m2} is too small, so the group is removed.
    removeMemberFromRigidGroups(p, "n2", "m1");
    for (const group of resolvedGroups(p, "n2")) expect(group.length).toBeLessThanOrEqual(1);
  });

  test("removeMemberFromRigidGroups keeps a rigid group that still has 2+ members", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 0);
    addNode(p, "n3", 3, 3);
    addNode(p, "n4", 3, -3);
    addNode(p, "n5", 3, 6);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addMember(p, "m3", "n2", "n4");
    addMember(p, "m4", "n2", "n5");
    setRigidGroups(p, "n2", [["m1", "m2", "m3"], ["m4"]]);
    removeMemberFromRigidGroups(p, "n2", "m1");
    const groups = resolvedGroups(p, "n2");
    expect(groups).toContainEqual(["m2", "m3"]);
    expect(groups.find((g) => g.includes("m1"))).toEqual(["m1"]);
  });
});

describe("library embedding", () => {
  test("embedUsedLibrary embeds used material and section", () => {
    const p = simplySupportedBeam(4);
    expect(p.materials).toHaveLength(0);
    embedUsedLibrary(p);
    expect(p.materials.some((m) => m.id === "steel-S235")).toBe(true);
    expect(p.sectionTypes.some((s) => s.id === "HEA200")).toBe(true);
  });

  test("embedUsedLibrary does not duplicate entries", () => {
    const p = simplySupportedBeam(4);
    embedUsedLibrary(p);
    embedUsedLibrary(p);
    expect(p.materials.filter((m) => m.id === "steel-S235")).toHaveLength(1);
  });

  test("embedUsedLibrary drops unused built-in copies but keeps project items", () => {
    const p = simplySupportedBeam(4);
    const builtinS355 = BUILTIN_MATERIALS.find((m) => m.id === "steel-S355")!;
    const builtinRhs = BUILTIN_SECTION_TYPES.find((s) => s.id === "RHS100x100x5")!;
    p.materials.push({ ...builtinS355 }, { id: "custom-material-1", name: "Mine", E: 1e11, fy: 1e8, density: 1000 }, {
      id: "steel-S420",
      name: "S420",
      standard: "EN 10025-2",
      E: 200e9,
      fy: 420e6,
      density: 7850,
    });
    p.sectionTypes.push(
      { ...builtinRhs, dimensions: { ...builtinRhs.dimensions } },
      { id: "custom-section-1", name: "Mine", shape: "RECT", A: 0.1, Iz: 1e-4, Wz: 1e-3, dimensions: {} },
    );

    embedUsedLibrary(p);

    // Used built-ins are embedded.
    expect(p.materials.some((m) => m.id === "steel-S235")).toBe(true);
    expect(p.sectionTypes.some((s) => s.id === "HEA200")).toBe(true);
    // Unused unmodified built-in copies are dropped.
    expect(p.materials.some((m) => m.id === "steel-S355")).toBe(false);
    expect(p.sectionTypes.some((s) => s.id === "RHS100x100x5")).toBe(false);
    // Custom entries and customized built-in overrides persist.
    expect(p.materials.some((m) => m.id === "custom-material-1")).toBe(true);
    expect(p.materials.find((m) => m.id === "steel-S420")?.E).toBe(200e9);
    expect(p.sectionTypes.some((s) => s.id === "custom-section-1")).toBe(true);
  });
});

describe("library origins, usage and import", () => {
  test("materialOrigin distinguishes builtin, customized and custom", () => {
    const builtin = BUILTIN_MATERIALS.find((m) => m.id === "steel-S235")!;
    expect(materialOrigin({ ...builtin })).toBe("builtin");
    expect(materialOrigin({ ...builtin, E: 190e9 })).toBe("customized");
    expect(materialOrigin({ id: "my-mat", name: "My mat", E: 1e11, fy: 1e8, density: 1000 })).toBe(
      "custom",
    );
  });

  test("sectionOrigin distinguishes builtin, customized and custom", () => {
    const builtin = BUILTIN_SECTION_TYPES.find((s) => s.id === "HEA200")!;
    expect(sectionOrigin({ ...builtin, dimensions: { ...builtin.dimensions } })).toBe("builtin");
    expect(sectionOrigin({ ...builtin, Wz: builtin.Wz * 1.1, dimensions: { ...builtin.dimensions } })).toBe(
      "customized",
    );
    expect(
      sectionOrigin({ id: "my-sec", name: "My sec", shape: "RECT", A: 0.1, Iz: 1e-4, Wz: 1e-3, dimensions: {} }),
    ).toBe("custom");
  });

  test("used id helpers reflect family references of members", () => {
    const p = simplySupportedBeam(4);
    expect([...usedFamilyIds(p)]).toEqual([p.families[0]!.id]);
    expect([...usedMaterialIds(p)]).toEqual(["steel-S235"]);
    expect([...usedSectionTypeIds(p)]).toEqual(["HEA200"]);
  });

  test("removeFamily deletes the family and its members", () => {
    const p = simplySupportedBeam(4);
    removeFamily(p, p.families[0]!.id);
    expect(p.families).toHaveLength(0);
    expect(p.members).toHaveLength(0);
    // Supports stay, orphaned free nodes are cleaned up.
    expect(p.nodes.some((n) => n.id === "n1")).toBe(true);
  });

  test("extractProjectLibrary includes all families", () => {
    const p = simplySupportedBeam(4);
    ensureFamily(p, "steel-S355", "HEB300", "Top chord");
    const library = extractProjectLibrary(p);
    expect(library.families).toHaveLength(2);
    expect(library.families.map((f) => f.name ?? "").sort()).toEqual(["", "Top chord"]);
  });

  test("extractProjectLibrary keeps only custom and customized entries", () => {
    const p = simplySupportedBeam(4);
    const builtinMat = BUILTIN_MATERIALS.find((m) => m.id === "steel-S235")!;
    const builtinSec = BUILTIN_SECTION_TYPES.find((s) => s.id === "HEA200")!;
    p.materials.push(
      { ...builtinMat },
      { id: "custom-material-1", name: "Mine", E: 1e11, fy: 1e8, density: 1000 },
      { ...builtinMat, id: "steel-S355", fy: 300e6 },
    );
    p.sectionTypes.push(
      { ...builtinSec, dimensions: { ...builtinSec.dimensions } },
      { id: "custom-section-1", name: "Mine", shape: "RECT", A: 0.1, Iz: 1e-4, Wz: 1e-3, dimensions: {} },
    );
    const library = extractProjectLibrary(p);
    expect(library.materials.map((m) => m.id)).toEqual(["custom-material-1", "steel-S355"]);
    expect(library.sectionTypes.map((s) => s.id)).toEqual(["custom-section-1"]);
  });

  test("mergeProjectLibrary adds new items, updates conflicts and counts both", () => {
    const target = simplySupportedBeam(4);
    target.materials.push({ id: "steel-S355", name: "S355", E: 210e9, fy: 355e6, density: 7850 });
    const library = {
      materials: [
        { id: "steel-S355", name: "S355", E: 200e9, fy: 355e6, density: 7850 },
        { id: "custom-material-9", name: "Other", E: 1e11, fy: 1e8, density: 900 },
      ],
      sectionTypes: [
        { id: "HEA200", name: "HEA 200", shape: "I" as const, A: 5.38e-3, Iz: 3.692e-5, Wz: 4e-4, dimensions: {} },
      ],
      families: [
        { id: "family-1", materialId: "steel-S235", sectionTypeId: "HEA200", color: "#1e293b" },
        { id: "family-2", materialId: "steel-S355", sectionTypeId: "HEB300", color: "#1d4ed8", name: "Top chord" },
      ],
    };
    expect(countLibraryConflicts(target, library)).toBe(1);
    const result = mergeProjectLibrary(target, library);
    expect(result.addedMaterials).toBe(1);
    expect(result.updatedMaterials).toBe(1);
    expect(target.materials.find((m) => m.id === "steel-S355")?.E).toBe(200e9);
    // Re-importing the same library changes nothing.
    const again = mergeProjectLibrary(target, library);
    expect(again.addedMaterials + again.updatedMaterials).toBe(0);
  });
});

describe("setMemberUdl", () => {
  test("replaces an existing member UDL", () => {
    const p = simplySupportedBeam(4);
    setMemberUdl(p, "m1", -1000);
    setMemberUdl(p, "m1", -2000);
    const member = p.members[0]!;
    expect(member.load).toEqual({
      q: 2000,
      angle: -90,
      distribution: "uniform",
    });
  });

  test("removes the member load when magnitude is zero", () => {
    const p = simplySupportedBeam(4);
    setMemberUdl(p, "m1", -1000);
    setMemberUdl(p, "m1", 0);
    expect(p.members[0]!.load).toBeUndefined();
  });

  test("sets a member load model with angle and distribution", () => {
    const p = simplySupportedBeam(4);
    setMemberLoad(p, "m1", { magnitude: 10000, angle: -90, distribution: "triangular-end" });
    const member = p.members[0]!;
    expect(member.load).toBeDefined();
    expect(memberLoadValues(member.load)).toEqual({
      magnitude: 10000,
      angle: -90,
      distribution: "triangular-end",
    });
    expect(member.load).toEqual({ q: 10000, angle: -90, distribution: "triangular-end" });
  });

  test("member load angle uses 0° right, 90° up, 180° left, 270°/−90° down", () => {
    const p = simplySupportedBeam(4);
    setMemberLoad(p, "m1", { magnitude: 10000, angle: 90, distribution: "uniform" });
    expect(p.members[0]!.load).toMatchObject({ q: 10000, angle: 90 });
    // 270° and -90° both point straight down.
    for (const angle of [270, -90]) {
      setMemberLoad(p, "m1", { magnitude: 10000, angle, distribution: "uniform" });
      expect(p.members[0]!.load).toMatchObject({ q: 10000, angle });
    }
    // A horizontal load keeps its angle and has no vertical component.
    for (const angle of [0, 180]) {
      setMemberLoad(p, "m1", { magnitude: 10000, angle, distribution: "uniform" });
      expect(p.members[0]!.load).toMatchObject({ q: 10000, angle });
    }
  });
});

describe("rigid group drag pairs and editable angles", () => {
  test("addPairToRigidGroup merges ends, removePairFromRigidGroup hinges them", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 0);
    addNode(p, "n3", 3, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    breakRigidGroup(p, "n2");
    expect(resolvedGroups(p, "n2")).toEqual([["m1"], ["m2"]]);
    addPairToRigidGroup(p, "n2", "m1", "m2");
    expect(resolvedGroups(p, "n2")).toEqual([["m1", "m2"]]);
    removePairFromRigidGroup(p, "n2", "m1", "m2");
    expect(new Set(resolvedGroups(p, "n2").flat())).toEqual(new Set(["m1", "m2"]));
    expect(resolvedGroups(p, "n2")).toHaveLength(2);
  });

  test("createRigidGroupFromMembers groups non-rigid ends and keeps existing groups", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 0);
    addNode(p, "n3", 3, 3);
    addNode(p, "n4", 3, -3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addMember(p, "m3", "n2", "n4");
    breakRigidGroup(p, "n2");
    expect(resolvedGroups(p, "n2")).toHaveLength(3);

    // Group only m1 and m2; m3 stays hinged.
    createRigidGroupFromMembers(p, "n2", ["m1", "m2"]);
    const groups = resolvedGroups(p, "n2");
    expect(groups).toContainEqual(["m1", "m2"]);
    expect(groups).toContainEqual(["m3"]);
    // Each member end belongs to at most one group.
    const flat = groups.flat();
    expect(new Set(flat).size).toBe(flat.length);

    // Members already in a rigid group are ignored; fewer than 2 candidates is a no-op.
    createRigidGroupFromMembers(p, "n2", ["m1", "m2"]);
    expect(resolvedGroups(p, "n2")).toEqual(groups);

    // Adding two non-rigid members creates another group while preserving the first.
    breakRigidGroup(p, "n2");
    createRigidGroupFromMembers(p, "n2", ["m1", "m2"]);
    expect(resolvedGroups(p, "n2")).toContainEqual(["m1", "m2"]);
    expect(resolvedGroups(p, "n2")).toContainEqual(["m3"]);
  });

  test("setMemberAngleAtNode rotates the other end around the node", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2");
    setMemberAngleAtNode(p, "n1", "m1", 90);
    const n2 = p.nodes.find((n) => n.id === "n2")!;
    expect(n2.x).toBeCloseTo(0, 9);
    expect(n2.y).toBeCloseTo(4, 9);
  });

  test("setMemberLengthAtNode moves the other end along the same direction", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 3, 4);
    addMember(p, "m1", "n1", "n2");
    setMemberLengthAtNode(p, "n1", "m1", 10);
    const n2 = p.nodes.find((n) => n.id === "n2")!;
    expect(n2.x).toBeCloseTo(6, 9);
    expect(n2.y).toBeCloseTo(8, 9);

    // Works from the J end too, anchoring the other node.
    setMemberLengthAtNode(p, "n2", "m1", 5);
    const n1 = p.nodes.find((n) => n.id === "n1")!;
    expect(n1.x).toBeCloseTo(3, 9);
    expect(n1.y).toBeCloseTo(4, 9);
  });

  test("setMemberLengthAtNode ignores non-positive or non-finite lengths", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2");
    setMemberLengthAtNode(p, "n1", "m1", 0);
    setMemberLengthAtNode(p, "n1", "m1", -2);
    setMemberLengthAtNode(p, "n1", "m1", Number.NaN);
    const n2 = p.nodes.find((n) => n.id === "n2")!;
    expect(n2.x).toBeCloseTo(4, 9);
    expect(n2.y).toBeCloseTo(0, 9);
  });

  test("setMemberAngleAtNode follows 0° right, 90° up, 180° left, 270°/−90° down", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2");
    const n2 = p.nodes.find((n) => n.id === "n2")!;
    const cases: Array<[number, number, number]> = [
      [0, 4, 0],
      [90, 0, 4],
      [180, -4, 0],
      [270, 0, -4],
      [-90, 0, -4],
    ];
    for (const [angle, x, y] of cases) {
      n2.x = 4;
      n2.y = 0;
      setMemberAngleAtNode(p, "n1", "m1", angle);
      expect(n2.x).toBeCloseTo(x, 9);
      expect(n2.y).toBeCloseTo(y, 9);
    }
  });
});

describe("removeNode merging collinear matching members", () => {
  test("joins two collinear members with same material/section and removes support/load", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 2, 0);
    addNode(p, "n3", 4, 0);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addSupport(p, "n2", "pin");
    p.nodes.find((n) => n.id === "n2")!.load = { fx: 1000, fy: 0, mz: 0 };
    removeNode(p, "n2");
    expect(p.nodes.some((n) => n.id === "n2")).toBe(false);
    expect(p.nodes.some((n) => n.support)).toBe(false);
    expect(p.nodes.some((n) => n.load)).toBe(false);
    expect(p.members).toHaveLength(1);
    expect(new Set([p.members[0]!.nodeI, p.members[0]!.nodeJ])).toEqual(new Set(["n1", "n3"]));
  });

  test("does not merge when the members are not collinear", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 2, 0);
    addNode(p, "n3", 2, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    removeNode(p, "n2");
    expect(p.members).toHaveLength(0);
  });

  test("merges a collinear matching pair and removes unpaired incident members", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 2, 0);
    addNode(p, "n3", 4, 0);
    addNode(p, "n4", 2, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addMember(p, "m3", "n2", "n4");
    removeNode(p, "n2");
    expect(p.members).toHaveLength(1);
    expect(new Set([p.members[0]!.nodeI, p.members[0]!.nodeJ])).toEqual(new Set(["n1", "n3"]));
    expect(p.nodes.some((n) => n.id === "n4")).toBe(false);
  });

  test("does not merge a collinear pair using different material or section", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 2, 0);
    addNode(p, "n3", 4, 0);
    addMember(p, "m1", "n1", "n2", "steel-S235", "HEA200");
    addMember(p, "m2", "n2", "n3", "steel-S355", "HEA200");
    removeNode(p, "n2");
    expect(p.members).toHaveLength(0);
  });

  test("merges every collinear matching pair at a node", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 2, 0);
    addNode(p, "n3", 4, 0);
    addNode(p, "n4", 2, -2);
    addNode(p, "n5", 2, 2);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addMember(p, "m3", "n2", "n4");
    addMember(p, "m4", "n2", "n5");
    removeNode(p, "n2");
    expect(p.members).toHaveLength(2);
    const pairs = p.members.map((m) => [m.nodeI, m.nodeJ].sort().join("|")).sort();
    expect(pairs).toEqual(["n1|n3", "n4|n5"]);
  });
});

describe("snapping and clean coordinates", () => {
  test("snapToStep returns clean decimals for noisy grid steps", () => {
    expect(snapToStep(0.30000000000000004, 0.1)).toBe(0.3);
    expect(snapToStep(0.15000000000000002, 0.05)).toBe(0.15);
    expect(snapToStep(0.6000000000000001, 0.2)).toBe(0.6);
    // Avoids the v/step half-step mis-rounding (0.3 / 0.2 = 1.4999999999999998).
    expect(snapToStep(0.3, 0.2)).toBe(0.4);
    expect(snapToStep(-0.0000001, 0.1)).toBe(0);
    expect(Object.is(snapToStep(-0.0000001, 0.1), 0)).toBe(true);
    expect(snapToStep(13, 5)).toBe(15);
    expect(snapToStep(2.9999999999999996, 1)).toBe(3);
  });

  test("cleanCoordinate rounds to nanometre precision and normalizes -0", () => {
    expect(cleanCoordinate(0.09999999999999998)).toBe(0.1);
    expect(cleanCoordinate(0.30000000000000004)).toBe(0.3);
    expect(cleanCoordinate(-1e-12)).toBe(0);
    expect(Object.is(cleanCoordinate(-1e-12), 0)).toBe(true);
    expect(cleanCoordinate(1.234567891234)).toBe(1.234567891);
  });

  test("snapPointForEdit prefers a node over the grid even with float noise", () => {
    const p = makeProject();
    addNode(p, "n1", 0.09999999999999998, 0.2);
    const result = snapPointForEdit(p, { x: 0.1, y: 0.2 }, 0.12, 0.1);
    expect(result.target).toBe("node");
    expect(result.node?.id).toBe("n1");
    expect(result.point.x).toBe(0.09999999999999998);
    expect(result.point.y).toBe(0.2);
  });

  test("snapPointForEdit falls back to cleaned grid and can exclude a node", () => {
    const p = makeProject();
    addNode(p, "n1", 0.3, 0.1);
    expect(snapPointForEdit(p, { x: 0.3, y: 0.1 }, 0.12, 0.2)).toMatchObject({
      target: "node",
      node: { id: "n1" },
    });
    const excluded = snapPointForEdit(p, { x: 0.3, y: 0.1 }, 0.12, 0.2, "n1");
    expect(excluded.target).toBe("grid");
    expect(excluded.node).toBeNull();
    const grid = snapPointForEdit(
      makeProject(),
      { x: 0.30000000000000004, y: -0.0000001 },
      0.12,
      0.1,
    );
    expect(grid.point).toEqual({ x: 0.3, y: 0 });
    expect(Object.is(grid.point.y, 0)).toBe(true);
  });

  test("addMemberBetween reuses a float-drifted node when given a grid point", () => {
    const p = makeProject();
    addNode(p, "n1", 0.30000000000000004, 0.1);
    const member = addMemberBetween(
      p,
      { x: 0, y: 0 },
      { x: 0.3, y: 0.1 },
      ensureFamily(p, "steel-S235", "HEA200"),
      0.01,
    );
    expect(member).not.toBeNull();
    expect([member!.nodeI, member!.nodeJ]).toContain("n1");
    expect(p.nodes.filter((n) => Math.abs(n.x - 0.3) < 1e-9)).toHaveLength(1);
  });

  test("new/split/rotated/moved coordinates are cleaned", () => {
    const p = makeProject();
    const node = ensureNodeAt(p, { x: 0.09999999999999998, y: 0.30000000000000004 }, 0.01);
    expect(node.x).toBe(0.1);
    expect(node.y).toBe(0.3);

    const beam = simplySupportedBeam(4);
    const split = splitMember(beam, "m1", { x: 0.30000000000000004, y: 0 });
    expect(split.x).toBe(0.3);

    const q = makeProject();
    addNode(q, "n1", 0, 0);
    addNode(q, "n2", 4, 0);
    addMember(q, "m1", "n1", "n2");
    setMemberAngleAtNode(q, "n1", "m1", 120);
    const n2 = q.nodes.find((n) => n.id === "n2")!;
    expect(n2.x).toBe(-2);
    expect(n2.y).toBe(3.464101615);

    const r = makeProject();
    addNode(r, "n1", 0.30000000000000004, 0.1);
    moveNode(r, "n1", 0.09999999999999998, 0.2);
    expect(r.nodes[0]!.x).toBe(0.1);
    expect(r.nodes[0]!.y).toBe(0.2);
  });

  test("mergeNodeIntoCoincident keeps the moved node regardless of array order", () => {
    for (const movedFirst of [true, false]) {
      const p = makeProject();
      if (movedFirst) {
        addNode(p, "moved", 0, 0);
        addNode(p, "target", 4, 0);
      } else {
        addNode(p, "target", 4, 0);
        addNode(p, "moved", 0, 0);
      }
      addNode(p, "other", 8, 0);
      addMember(p, "m1", "moved", "other");
      addSupport(p, "target", "fixed");
      p.nodes.find((n) => n.id === "moved")!.load = { fx: 100, fy: 0, mz: 0 };
      moveNode(p, "moved", 4, 0);
      expect(p.nodes.some((n) => n.id === "moved")).toBe(true);
      expect(p.nodes.some((n) => n.id === "target")).toBe(false);
      const moved = p.nodes.find((n) => n.id === "moved")!;
      expect(moved.support).toBe("fixed");
      expect(moved.load).toEqual({ fx: 100, fy: 0, mz: 0 });
      expect(p.members).toHaveLength(1);
      expect(p.members[0]!.nodeI).toBe("moved");
    }
  });

  test("mergeNodeIntoCoincident merges multiple coincident nodes into the moved one", () => {
    const p = makeProject();
    addNode(p, "moved", 0, 0);
    addNode(p, "a", 4, 0);
    addNode(p, "b", 4, 0);
    addNode(p, "c", 4, 0);
    mergeNodeIntoCoincident(p, "moved");
    expect(p.nodes).toHaveLength(4);
    moveNode(p, "moved", 4, 0);
    expect(p.nodes.map((n) => n.id)).toEqual(["moved"]);
  });
});
