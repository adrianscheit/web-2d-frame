import { describe, expect, test } from "bun:test";
import { Camera } from "../../renderer/camera.ts";
import { hitDeformedMember, hitLoad, hitMember, hitSupport } from "../hit-test.ts";
import {
  addNodalLoad,
  addNode,
  addUdl,
  makeProject,
  simplySupportedBeam,
} from "../../test/fixtures.ts";
import { analyzeProject } from "../../solver/analyze.ts";

function testCamera(): Camera {
  const camera = new Camera();
  camera.width = 800;
  camera.height = 600;
  camera.scale = 80;
  return camera;
}

describe("hitMember label area", () => {
  test("detects the member label above the horizontal member", () => {
    const camera = testCamera();
    const p = simplySupportedBeam(4);
    // Label is ~12 px (0.15 m) above the member midpoint at y = 0.
    expect(hitMember(p, { x: 2, y: 0.15 }, camera)?.member.id).toBe("m1");
    // Below the member is not the label.
    expect(hitMember(p, { x: 2, y: -0.15 }, camera)).toBeNull();
  });
});

describe("hitSupport", () => {
  test("detects the support symbol below a node", () => {
    const camera = testCamera();
    const p = simplySupportedBeam(4);
    expect(hitSupport(p, { x: 0, y: -0.1 }, camera)?.nodeId).toBe("n1");
    // Above the node is not the support symbol.
    expect(hitSupport(p, { x: 0, y: 0.1 }, camera)).toBeNull();
  });
});

describe("hitDeformedMember", () => {
  test("follows the curved midspan deflection instead of a straight chord", () => {
    const camera = testCamera();
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -10000);
    const result = analyzeProject(p);
    const scale = 100;
    // Midspan sag is about -0.00358 m × 100 ≈ -0.36 m.
    const hit = hitDeformedMember(p, result, scale, { x: 2, y: -0.36 }, camera);
    expect(hit?.member.id).toBe("m1");
    expect(hit?.t).toBeCloseTo(0.5, 1);
    // The straight chord (y = 0) is far from the sagged midspan.
    expect(hitDeformedMember(p, result, scale, { x: 2, y: 0 }, camera)).toBeNull();
  });
});

describe("hitLoad", () => {
  test("detects a member UDL rectangle and its arrows", () => {
    const camera = testCamera();
    const p = simplySupportedBeam(4);
    addUdl(p, "m1", -10000); // downward -> rectangle above the member
    expect(hitLoad(p, { x: 2, y: 0.15 }, camera)).toEqual({ kind: "member-udl", memberId: "m1" });
    expect(hitLoad(p, { x: 2, y: -0.5 }, camera)).toBeNull();
  });

  test("detects a nodal load arrow", () => {
    const camera = testCamera();
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNodalLoad(p, "n1", 0, -1000);
    expect(hitLoad(p, { x: 0, y: 0.2 }, camera)).toEqual({ kind: "nodal", nodeId: "n1" });
    expect(hitLoad(p, { x: 1, y: 1 }, camera)).toBeNull();
  });
});
