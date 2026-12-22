import { describe, expect, test } from "bun:test";
import { buildDofMap, memberEndKey } from "../dof-map.ts";
import { addMember, addNode, addSupport, makeProject } from "../../test/fixtures.ts";

describe("buildDofMap", () => {
  test("assigns 2 translational DOFs per node and one shared rotation by default", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");

    const map = buildDofMap(p);
    expect(map.nodeDofs.get("n1")).toEqual({ ux: 0, uy: 1 });
    expect(map.nodeDofs.get("n2")).toEqual({ ux: 2, uy: 3 });
    expect(map.nodeDofs.get("n3")).toEqual({ ux: 4, uy: 5 });

    // n2 has two incident ends rigidly connected -> one shared rotational DOF.
    const rotM1 = map.rotDofByEnd.get(memberEndKey("m1", "j"))!;
    const rotM2 = map.rotDofByEnd.get(memberEndKey("m2", "i"))!;
    expect(rotM1).toBe(rotM2);
    expect(map.rotDofsByNode.get("n2")).toHaveLength(1);
    // 6 translational + 3 rotational (one per node) = 9 DOFs.
    expect(map.ndof).toBe(9);
  });

  test("explicit rigid groups create independent rotational DOFs", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 8, 0);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    p.nodes.find((n) => n.id === "n2")!.rigidGroups = [["m1"], ["m2"]];

    const map = buildDofMap(p);
    const rotM1 = map.rotDofByEnd.get(memberEndKey("m1", "j"))!;
    const rotM2 = map.rotDofByEnd.get(memberEndKey("m2", "i"))!;
    expect(rotM1).not.toBe(rotM2);
    expect(map.rotDofsByNode.get("n2")).toHaveLength(2);
  });

  test("members missing from an explicit group get their own DOF", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 3);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    p.nodes.find((n) => n.id === "n2")!.rigidGroups = [["m1"]];

    const map = buildDofMap(p);
    expect(map.rotDofByEnd.get(memberEndKey("m1", "j"))).not.toBe(
      map.rotDofByEnd.get(memberEndKey("m2", "i")),
    );
  });

  test("support constraints: pin, roller and fixed", () => {
    const p = makeProject();
    addNode(p, "pin", 0, 0);
    addNode(p, "roller", 4, 0);
    addNode(p, "fixed", 8, 0);
    addMember(p, "m1", "pin", "roller");
    addMember(p, "m2", "roller", "fixed");
    addSupport(p, "pin", "pin");
    addSupport(p, "roller", "roller");
    addSupport(p, "fixed", "fixed");

    const map = buildDofMap(p);
    const pin = map.nodeDofs.get("pin")!;
    expect(map.constrained.has(pin.ux)).toBe(true);
    expect(map.constrained.has(pin.uy)).toBe(true);
    // Pin does not constrain rotation.
    expect(map.rotDofsByNode.get("pin")!.every((d) => !map.constrained.has(d))).toBe(true);

    const roller = map.nodeDofs.get("roller")!;
    expect(map.constrained.has(roller.ux)).toBe(false);
    expect(map.constrained.has(roller.uy)).toBe(true);

    const fixed = map.nodeDofs.get("fixed")!;
    expect(map.constrained.has(fixed.ux)).toBe(true);
    expect(map.constrained.has(fixed.uy)).toBe(true);
    expect(map.rotDofsByNode.get("fixed")!.every((d) => map.constrained.has(d))).toBe(true);
  });

  test("free DOFs and free index map are consistent", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2");
    addSupport(p, "n1", "pin");
    addSupport(p, "n2", "roller");

    const map = buildDofMap(p);
    expect(map.freeDofs.length).toBe(map.ndof - map.constrained.size);
    map.freeDofs.forEach((dof, index) => {
      expect(map.freeIndex.get(dof)).toBe(index);
    });
  });
});
