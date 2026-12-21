import { describe, expect, test } from "bun:test";
import {
  addMemberBetween,
  addToRigidGroup,
  breakRigidGroup,
  createRigidGroup,
  embedUsedLibrary,
  ensureNodeAt,
  findMemberNear,
  moveNode,
  nextId,
  removeMember,
  removeNode,
  resolvedGroups,
  setMemberUdl,
  splitMember,
} from "../model/editing.ts";
import {
  addMember,
  addNode,
  addSupport,
  addUdl,
  makeProject,
  simplySupportedBeam,
} from "../../test/fixtures.ts";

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
    expect(p.loads.filter((l) => l.kind === "member-udl")).toHaveLength(2);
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
    const member = addMemberBetween(p, { x: 2, y: 0 }, { x: 2, y: 3 }, "steel-S235", "HEA200", 0.05);
    expect(member).not.toBeNull();
    expect(p.members).toHaveLength(3);
    expect(p.nodes).toHaveLength(4);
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
    expect(p.loads).toHaveLength(0);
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
    expect(p.supports.some((s) => s.nodeId === "n1")).toBe(false);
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
    expect(p.rigidGroups).toHaveLength(0);
  });

  test("addToRigidGroup moves a member into the target group", () => {
    const p = twoMemberNode();
    addNode(p, "n4", 0, 3);
    addMember(p, "m3", "n2", "n4");
    p.rigidGroups.push({ nodeId: "n2", groups: [["m1"], ["m2", "m3"]] });
    addToRigidGroup(p, "n2", 0, "m3");
    expect(resolvedGroups(p, "n2")).toEqual([["m1", "m3"], ["m2"]]);
  });

  test("breakRigidGroup makes every incident member independent", () => {
    const p = twoMemberNode();
    breakRigidGroup(p, "n2");
    expect(resolvedGroups(p, "n2")).toEqual([["m1"], ["m2"]]);
  });
});

describe("library embedding", () => {
  test("embedUsedLibrary embeds used material, section and family", () => {
    const p = simplySupportedBeam(4);
    expect(p.materials).toHaveLength(0);
    embedUsedLibrary(p);
    expect(p.materials.some((m) => m.id === "steel-S235")).toBe(true);
    expect(p.sectionTypes.some((s) => s.id === "HEA200")).toBe(true);
    expect(p.families.some((f) => f.id === "family-HEA")).toBe(true);
  });

  test("embedUsedLibrary does not duplicate entries", () => {
    const p = simplySupportedBeam(4);
    embedUsedLibrary(p);
    embedUsedLibrary(p);
    expect(p.materials.filter((m) => m.id === "steel-S235")).toHaveLength(1);
  });
});

describe("setMemberUdl", () => {
  test("replaces an existing member UDL", () => {
    const p = simplySupportedBeam(4);
    setMemberUdl(p, "m1", -1000);
    setMemberUdl(p, "m1", -2000);
    expect(p.loads).toHaveLength(1);
    expect(p.loads[0]).toEqual({ kind: "member-udl", memberId: "m1", qy: -2000 });
  });

  test("removes the UDL when qy is zero", () => {
    const p = simplySupportedBeam(4);
    setMemberUdl(p, "m1", -1000);
    setMemberUdl(p, "m1", 0);
    expect(p.loads).toHaveLength(0);
  });
});
