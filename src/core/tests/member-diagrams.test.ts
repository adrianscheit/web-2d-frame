import { describe, expect, test } from "bun:test";
import { analyzeProject } from "../../solver/analyze.ts";
import {
  addMember,
  addNodalLoad,
  addNode,
  addSupport,
  addUdl,
  makeProject,
} from "../../test/fixtures.ts";
import {
  canonicalMemberAxis,
  canonicalMemberDiagramPoints,
} from "../model/member-diagrams.ts";

function frame(reversed: boolean) {
  const p = makeProject();
  addNode(p, "a", 0, 0);
  addNode(p, "b", 3, 4);
  addMember(p, "m1", reversed ? "b" : "a", reversed ? "a" : "b");
  addSupport(p, "a", "fixed");
  addSupport(p, "b", "roller");
  addUdl(p, "m1", -10000);
  addNodalLoad(p, "b", 5000, -2000);
  return p;
}

describe("canonical member axis", () => {
  test("normalizes to left → right and bottom → top", () => {
    expect(canonicalMemberAxis({ nodeI: { x: 0, y: 0 }, nodeJ: { x: 4, y: 0 } }).reversed).toBe(false);
    expect(canonicalMemberAxis({ nodeI: { x: 4, y: 0 }, nodeJ: { x: 0, y: 0 } }).reversed).toBe(true);
    // Vertical members normalize bottom → top.
    expect(canonicalMemberAxis({ nodeI: { x: 0, y: 0 }, nodeJ: { x: 0, y: 4 } }).reversed).toBe(false);
    expect(canonicalMemberAxis({ nodeI: { x: 0, y: 4 }, nodeJ: { x: 0, y: 0 } }).reversed).toBe(true);
    // Inclined members keep the left → right convention regardless of slope.
    expect(canonicalMemberAxis({ nodeI: { x: 0, y: 4 }, nodeJ: { x: 3, y: 0 } }).reversed).toBe(false);
    expect(canonicalMemberAxis({ nodeI: { x: 3, y: 0 }, nodeJ: { x: 0, y: 4 } }).reversed).toBe(true);
  });
});

describe("orientation-independent member diagrams", () => {
  test("N, T, M and displacement are identical for either drawn direction", () => {
    const forward = analyzeProject(frame(false));
    const reversed = analyzeProject(frame(true));
    const memberForward = forward.members[0]!;
    const memberReversed = reversed.members[0]!;
    const axisForward = { nodeI: { x: 0, y: 0 }, nodeJ: { x: 3, y: 4 } };
    const axisReversed = { nodeI: { x: 3, y: 4 }, nodeJ: { x: 0, y: 0 } };

    for (const kind of ["axial", "shear", "moment", "displacement"] as const) {
      const a = canonicalMemberDiagramPoints(kind, memberForward, axisForward);
      const b = canonicalMemberDiagramPoints(kind, memberReversed, axisReversed);
      expect(a.length).toBeGreaterThan(1);
      expect(b).toHaveLength(a.length);
      for (let i = 0; i < a.length; i++) {
        expect(b[i]!.s).toBeCloseTo(a[i]!.s, 9);
        expect(b[i]!.value).toBeCloseTo(a[i]!.value, 6);
      }
    }

    // Sanity: the case actually carries non-zero force components.
    const moment = canonicalMemberDiagramPoints("moment", memberForward, axisForward);
    expect(Math.max(...moment.map((p) => Math.abs(p.value)))).toBeGreaterThan(0);
  });

  test("bending moment stays sagging-positive when the beam is drawn right → left", () => {
    const build = (reversed: boolean) => {
      const p = makeProject();
      addNode(p, "a", 0, 0);
      addNode(p, "b", 4, 0);
      addMember(p, "m1", reversed ? "b" : "a", reversed ? "a" : "b");
      addSupport(p, "a", "pin");
      addSupport(p, "b", "roller");
      addUdl(p, "m1", -10000);
      return p;
    };
    const forward = analyzeProject(build(false));
    const reversed = analyzeProject(build(true));
    const a = canonicalMemberDiagramPoints("moment", forward.members[0]!, {
      nodeI: { x: 0, y: 0 },
      nodeJ: { x: 4, y: 0 },
    });
    const b = canonicalMemberDiagramPoints("moment", reversed.members[0]!, {
      nodeI: { x: 4, y: 0 },
      nodeJ: { x: 0, y: 0 },
    });
    // Midspan sagging moment is positive in both orientations.
    expect(a[10]!.value).toBeGreaterThan(0);
    expect(b[10]!.value).toBeCloseTo(a[10]!.value, 6);
  });
});
