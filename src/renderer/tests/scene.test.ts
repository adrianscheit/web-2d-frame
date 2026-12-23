import { describe, expect, test } from "bun:test";
import { Camera } from "../camera.ts";
import {
  MEMBER_LABEL_OFFSET_PX,
  buildScene,
  memberCheckLabelLines,
  memberLabelLayout,
  wrapLabelLine,
  type SceneInput,
} from "../scene.ts";
import { analyzeProject } from "../../solver/analyze.ts";
import { addUdl, simplySupportedBeam } from "../../test/fixtures.ts";
import { COLORS, type PolylinePrimitive, type TextPrimitive } from "../primitives.ts";

function testCamera(): Camera {
  const camera = new Camera();
  camera.width = 800;
  camera.height = 600;
  camera.scale = 80;
  return camera;
}

describe("memberLabelLayout", () => {
  test("horizontal member: label is above it and rotation is zero", () => {
    const camera = testCamera();
    const layout = memberLabelLayout({ x: 0, y: 0 }, { x: 4, y: 0 }, camera);
    expect(layout.rotation).toBeCloseTo(0, 12);
    expect(layout.position.x).toBeCloseTo(2, 12);
    // Screen Y decreases upward → world Y increases upward.
    expect(layout.position.y).toBeGreaterThan(0);
    const screenMid = camera.worldToScreen({ x: 2, y: 0 });
    const labelScreen = camera.worldToScreen(layout.position);
    expect(labelScreen.y).toBeCloseTo(screenMid.y - MEMBER_LABEL_OFFSET_PX, 6);
  });

  test("reversed member endpoints stay readable (never upside-down)", () => {
    const camera = testCamera();
    const forward = memberLabelLayout({ x: 0, y: 0 }, { x: 4, y: 0 }, camera);
    const reversed = memberLabelLayout({ x: 4, y: 0 }, { x: 0, y: 0 }, camera);
    expect(reversed.rotation).toBeCloseTo(0, 12);
    expect(reversed.position.y).toBeCloseTo(forward.position.y, 12);
  });

  test("inclined member: rotation follows the member and label sits above it", () => {
    const camera = testCamera();
    const a = { x: 0, y: 0 };
    const b = { x: 4, y: 3 };
    const layout = memberLabelLayout(a, b, camera);
    // Screen direction is (4, -3) → angle -atan(3/4).
    expect(layout.rotation).toBeCloseTo(-Math.atan2(3, 4), 12);
    expect(layout.rotation).toBeGreaterThanOrEqual(-Math.PI / 2);
    expect(layout.rotation).toBeLessThanOrEqual(Math.PI / 2);
    const labelScreen = camera.worldToScreen(layout.position);
    const midScreen = camera.worldToScreen({ x: 2, y: 1.5 });
    // Offset is perpendicular to the member on its upper side.
    expect(labelScreen.y).toBeLessThan(midScreen.y);
  });

  test("vertical member: rotation is ±90° and the label is offset sideways", () => {
    const camera = testCamera();
    const layout = memberLabelLayout({ x: 0, y: 0 }, { x: 0, y: 3 }, camera);
    expect(Math.abs(layout.rotation)).toBeCloseTo(Math.PI / 2, 12);
    expect(layout.position.x).not.toBeCloseTo(0, 6);
  });
});

describe("member label wrapping and indicative checks", () => {
  test("long labels wrap into multiple lines on whitespace", () => {
    const lines = wrapLabelLine("S235 · HEA200 · Very long material and section description", 20);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(20);
    expect(lines.join(" ")).toBe("S235 · HEA200 · Very long material and section description");
  });

  test("short labels stay on a single line", () => {
    expect(wrapLabelLine("S235 · HEA200")).toEqual(["S235 · HEA200"]);
  });

  test("check lines are colorized green when passing and red when failing", () => {
    const pass = memberCheckLabelLines(
      {
        memberId: "m1",
        axialStress: 1e6,
        bendingStress: 2e6,
        strength: 235e6,
        stressUtilization: 0.1,
        utilization: 0.1,
        maxDeflection: 0.001,
        deflectionLimit: 0.016,
        deflectionOk: true,
        stressOk: true,
      },
      { lengthUnit: "mm", forceUnit: "kN", stressUnit: "MPa" },
    );
    expect(pass.every((line) => line.color === "#047857")).toBe(true);
    expect(pass.some((line) => line.text.includes("σN"))).toBe(true);
    expect(pass.some((line) => line.text.includes("Util"))).toBe(true);
    expect(pass.some((line) => line.text.includes("L/250"))).toBe(true);

    const fail = memberCheckLabelLines(
      {
        memberId: "m1",
        axialStress: 1e9,
        bendingStress: 2e9,
        strength: 235e6,
        stressUtilization: 12.5,
        utilization: 12.5,
        maxDeflection: 0.2,
        deflectionLimit: 0.016,
        deflectionOk: false,
        stressOk: false,
      },
      { lengthUnit: "mm", forceUnit: "kN", stressUnit: "MPa" },
    );
    expect(fail.every((line) => line.color === "#b91c1c")).toBe(true);
  });

  test("Indicative Checks diagram renders check results in the member label", () => {
    const project = simplySupportedBeam(4);
    addUdl(project, "m1", -1000);
    const results = analyzeProject(project);
    const camera = testCamera();
    const input: SceneInput = {
      project,
      camera,
      showGrid: false,
      selectedNodeId: null,
      selectedMemberId: null,
      hoveredNodeId: null,
      hoveredMemberId: null,
      hoveredRigidArc: null,
      validation: null,
      liveDraw: null,
      results,
      diagramMode: "checks",
      deformationScale: 1,
      showLabels: true,
      showLoads: false,
    };
    const texts = buildScene(input).filter((p): p is TextPrimitive => p.kind === "text");
    const label = texts.find((t) => t.text.includes("Util"));
    expect(label).toBeDefined();
    const lines = label!.text.split("\n");
    expect(lines.length).toBeGreaterThan(3);
    expect(label!.lineColors).toHaveLength(lines.length);
    // First line is the material · section label in its neutral color.
    expect(label!.lineColors![0]).toBe("#475569");
  });
});

describe("Displacement diagram rendering", () => {
  test("simply supported beam under UDL shows a displacement diagram with peak label", () => {
    const project = simplySupportedBeam(4);
    addUdl(project, "m1", -10000);
    const results = analyzeProject(project);
    const input: SceneInput = {
      project,
      camera: testCamera(),
      showGrid: false,
      selectedNodeId: null,
      selectedMemberId: null,
      hoveredNodeId: null,
      hoveredMemberId: null,
      hoveredRigidArc: null,
      validation: null,
      liveDraw: null,
      results,
      diagramMode: "displacement",
      deformationScale: 100,
      showLabels: false,
      showLoads: false,
    };
    const primitives = buildScene(input);
    const diagramLines = primitives.filter(
      (p): p is PolylinePrimitive =>
        p.kind === "polyline" && p.color === COLORS.diagramDisplacement,
    );
    expect(diagramLines.length).toBeGreaterThanOrEqual(2);
    const texts = primitives.filter((p): p is TextPrimitive => p.kind === "text");
    const peak = texts.find((t) => t.text.includes("mm") || t.text.endsWith("m"));
    expect(peak).toBeDefined();
    expect(peak!.text).toContain("m");
  });
});

describe("Deformed Shape rendering", () => {
  test("simply supported beam under UDL is drawn as a curved polyline", () => {
    const project = simplySupportedBeam(4);
    addUdl(project, "m1", -10000);
    const results = analyzeProject(project);
    const input: SceneInput = {
      project,
      camera: testCamera(),
      showGrid: false,
      selectedNodeId: null,
      selectedMemberId: null,
      hoveredNodeId: null,
      hoveredMemberId: null,
      hoveredRigidArc: null,
      validation: null,
      liveDraw: null,
      results,
      diagramMode: "deformed",
      deformationScale: 100,
      showLabels: false,
      showLoads: false,
    };
    const deformed = buildScene(input).filter(
      (p): p is PolylinePrimitive =>
        p.kind === "polyline" && p.color === COLORS.deformed,
    );
    expect(deformed).toHaveLength(1);
    const points = deformed[0]!.points;
    expect(points).toHaveLength(21);
    // Ends stay at the support nodes, midspan sags below the original axis.
    expect(points[0]!.y).toBeCloseTo(0, 9);
    expect(points[points.length - 1]!.y).toBeCloseTo(0, 9);
    expect(points[10]!.y).toBeLessThan(-0.1);
  });
});
