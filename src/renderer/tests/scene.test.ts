import { describe, expect, test } from "bun:test";
import { Camera } from "../camera.ts";
import {
  DIMENSION_LABEL_FONT_SIZE,
  MEMBER_LABEL_OFFSET_PX,
  buildScene,
  dimensionGuidesForPoint,
  dimensionLabelLayout,
  memberCheckLabelLines,
  memberLabelLayout,
  wrapLabelLine,
  type SceneInput,
} from "../scene.ts";
import { analyzeProject } from "../../solver/analyze.ts";
import { addMember, addNode, addSupport, addUdl, makeProject, simplySupportedBeam } from "../../test/fixtures.ts";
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
  test("member lines use the family colour and labels use the family label", () => {
    const project = simplySupportedBeam(4);
    project.families[0] = {
      ...project.families[0]!,
      name: "Main beam",
      color: "#1d4ed8",
    };
    const primitives = buildScene({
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
      results: null,
      diagramMode: "deformed",
      deformationScale: 1,
      showLabels: true,
      showLoads: false,
    });
    const memberLine = primitives.find(
      (p) => p.kind === "line" && p.color[0] === 0x1d / 255 && p.color[1] === 0x4e / 255,
    );
    expect(memberLine).toBeDefined();
    const label = primitives.find(
      (p): p is TextPrimitive => p.kind === "text" && p.text.includes("Main beam"),
    );
    expect(label).toBeDefined();
    expect(label!.text).toContain("S235");
    expect(label!.text).toContain("HEA 200");
  });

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

describe("rigid group rendering", () => {
  function sceneInput(project: ReturnType<typeof makeProject>): SceneInput {
    return {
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
      results: null,
      diagramMode: "deformed",
      deformationScale: 1,
      showLabels: false,
      showLoads: false,
    };
  }

  function cornerProject(): ReturnType<typeof makeProject> {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 4);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    return p;
  }

  test("draws one membership dot per member end on the rigid-group circle", () => {
    const p = cornerProject();
    addSupport(p, "n2", "pin");
    const primitives = buildScene(sceneInput(p));
    const camera = testCamera();
    const dotRadius = 3 / camera.scale;
    const dots = primitives.filter(
      (prim) => prim.kind === "circle" && prim.fill === true && Math.abs(prim.radius - dotRadius) < 1e-9,
    );
    expect(dots).toHaveLength(2);
    // Dots lie on the ring along the member axes: m1 points -X, m2 points +Y.
    const ring = 16 / camera.scale;
    const centers = dots.map((d) => (d as { center: { x: number; y: number } }).center);
    expect(centers.some((c) => Math.abs(c.x - (4 - ring)) < 1e-9 && Math.abs(c.y) < 1e-9)).toBe(true);
    expect(centers.some((c) => Math.abs(c.x - 4) < 1e-9 && Math.abs(c.y - ring) < 1e-9)).toBe(true);
  });

  test("hides rigid-group circles at a fixed support (they have no effect)", () => {
    const p = cornerProject();
    addSupport(p, "n2", "fixed");
    const primitives = buildScene(sceneInput(p));
    const fullRings = primitives.filter(
      (prim) => prim.kind === "arc" && Math.abs(prim.endAngle - Math.PI * 2) < 1e-9,
    );
    expect(fullRings).toHaveLength(0);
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
    // Downward sag plots below the member (left normal points up → negative v).
    const diagramLine = diagramLines.find((p) => p.width === 1.5)!;
    expect(diagramLine.points[10]!.y).toBeLessThan(-0.1);
    expect(peak!.text.startsWith("-")).toBe(true);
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

describe("member drawing auto-dimensions", () => {
  function gridNodesProject() {
    const project = makeProject();
    project.options.units.lengthUnit = "m";
    addNode(project, "left", -2, 0);
    addNode(project, "above", 0, 3);
    addNode(project, "right", 1.5, -2);
    addNode(project, "below", 5, -1);
    return project;
  }

  test("finds the nearest node on each side horizontally and vertically", () => {
    const project = gridNodesProject();
    const guides = dimensionGuidesForPoint(project, { x: 0, y: 0 }, project.options.units);
    const find = (x: number, y: number) =>
      guides.find((guide) => guide.node.x === x && guide.node.y === y);
    expect(guides).toHaveLength(4);
    // Horizontally: nearest x on the left and on the right.
    expect(find(-2, 0)?.distance).toBeCloseTo(2, 9);
    expect(find(1.5, -2)?.distance).toBeCloseTo(1.5, 9);
    expect(find(-2, 0)?.projected).toEqual({ x: -2, y: 0 });
    // Vertically: nearest y above and below.
    expect(find(0, 3)?.distance).toBeCloseTo(3, 9);
    expect(find(5, -1)?.distance).toBeCloseTo(1, 9);
    expect(find(0, 3)?.label).toBe("3.000 m");
  });

  test("guides render only for grid-snapped endpoints while drawing a member", () => {
    const project = gridNodesProject();
    const baseInput: SceneInput = {
      project,
      camera: testCamera(),
      showGrid: false,
      selectedNodeId: null,
      selectedMemberId: null,
      hoveredNodeId: null,
      hoveredMemberId: null,
      hoveredRigidArc: null,
      validation: null,
      liveDraw: {
        from: { x: -2, y: 0 },
        to: { x: 0, y: 0 },
        length: 2,
        angleDeg: 0,
        nearestDistance: null,
        fromGrid: false,
        toGrid: true,
        dimensionGuides: true,
      },
      results: null,
      diagramMode: "deformed",
      deformationScale: 1,
      showLabels: false,
      showLoads: false,
    };
    const primitives = buildScene(baseInput);
    const dimensionLines = primitives.filter(
      (p) => p.kind === "line" && p.color === COLORS.dimension,
    );
    expect(dimensionLines.length).toBeGreaterThan(0);
    const texts = primitives.filter((p): p is TextPrimitive => p.kind === "text");
    // Only the grid endpoint (0, 0) contributes guides, not the snapped start node.
    expect(texts.some((t) => t.text === "3.000 m")).toBe(true);
    expect(texts.filter((t) => t.text === "2.000 m")).toHaveLength(1);

    // Without the dimensionGuides flag (e.g. Move Node) no guide lines appear.
    const moved = buildScene({
      ...baseInput,
      liveDraw: { ...baseInput.liveDraw!, dimensionGuides: false },
    });
    expect(
      moved.filter((p) => p.kind === "line" && p.color === COLORS.dimension),
    ).toHaveLength(0);
  });

  test("hover before the first Member click shows guides without a preview line or text", () => {
    const project = gridNodesProject();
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
      liveDraw: {
        from: { x: 0, y: 0 },
        to: { x: 0, y: 0 },
        length: 0,
        angleDeg: 0,
        nearestDistance: null,
        fromGrid: true,
        dimensionGuides: true,
        preview: false,
        dimensionText: false,
      },
      results: null,
      diagramMode: "deformed",
      deformationScale: 1,
      showLabels: false,
      showLoads: false,
    };
    const primitives = buildScene(input);
    expect(
      primitives.filter((p) => p.kind === "line" && p.color === COLORS.dimension).length,
    ).toBeGreaterThan(0);
    expect(primitives.filter((p) => p.kind === "line" && p.color === COLORS.preview)).toHaveLength(0);
    expect(primitives.filter((p): p is TextPrimitive => p.kind === "text").some((t) => t.text.includes("L="))).toBe(false);
  });

  test("Move Node preview shows the length line and guides when the destination is on the grid", () => {
    const project = gridNodesProject();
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
      liveDraw: {
        from: { x: -2, y: 0 },
        to: { x: 0, y: 0 },
        length: 2,
        angleDeg: 0,
        nearestDistance: null,
        fromGrid: false,
        toGrid: true,
        dimensionGuides: true,
      },
      results: null,
      diagramMode: "deformed",
      deformationScale: 1,
      showLabels: false,
      showLoads: false,
    };
    const primitives = buildScene(input);
    // Member-style preview line plus L/angle text.
    expect(primitives.filter((p) => p.kind === "line" && p.color === COLORS.preview)).toHaveLength(1);
    const texts = primitives.filter((p): p is TextPrimitive => p.kind === "text");
    expect(texts.some((t) => t.text.includes("L="))).toBe(true);
    // Auto-dimensions to the nearest nodes around the grid destination.
    expect(
      primitives.filter((p) => p.kind === "line" && p.color === COLORS.dimension).length,
    ).toBeGreaterThan(0);
    expect(texts.some((t) => t.text === "3.000 m")).toBe(true);

    // Destination snapped to an existing node: length preview stays, no guides.
    const snapped = buildScene({
      ...input,
      liveDraw: { ...input.liveDraw!, toGrid: false, to: { x: 1.5, y: -2 } },
    });
    expect(snapped.filter((p) => p.kind === "line" && p.color === COLORS.dimension)).toHaveLength(0);
    expect(
      snapped.filter((p): p is TextPrimitive => p.kind === "text" && p.text.includes("L=")),
    ).toHaveLength(1);
  });

  test("all four auto-dimension labels are parallel to their lines and never overlap", () => {
    const project = gridNodesProject();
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
      liveDraw: {
        from: { x: 0, y: 0 },
        to: { x: 0, y: 0 },
        length: 0,
        angleDeg: 0,
        nearestDistance: null,
        fromGrid: true,
        dimensionGuides: true,
        preview: false,
        dimensionText: false,
      },
      results: null,
      diagramMode: "deformed",
      deformationScale: 1,
      showLabels: false,
      showLoads: false,
    };
    const texts = buildScene(input).filter((p): p is TextPrimitive => p.kind === "text");
    expect(texts).toHaveLength(4);
    // Horizontal dimension labels are unrotated, vertical ones are rotated ±90°.
    const horizontal = texts.filter((t) => Math.abs(t.rotation ?? 0) < 1e-9);
    const vertical = texts.filter(
      (t) => Math.abs(Math.abs(t.rotation ?? 0) - Math.PI / 2) < 1e-9,
    );
    expect(horizontal).toHaveLength(2);
    expect(vertical).toHaveLength(2);

    // Approximate bounding boxes in screen space must not overlap.
    const boxes = texts.map((t) => {
      const screen = camera.worldToScreen(t.position);
      const textWidth = t.text.length * 6.2;
      const textHeight = DIMENSION_LABEL_FONT_SIZE;
      const rotated = Math.abs(t.rotation ?? 0) > Math.PI / 4;
      const halfW = (rotated ? textHeight : textWidth) / 2;
      const halfH = (rotated ? textWidth : textHeight) / 2;
      return {
        text: t.text,
        minX: screen.x - halfW,
        maxX: screen.x + halfW,
        minY: screen.y - halfH,
        maxY: screen.y + halfH,
      };
    });
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
        const overlapY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
        expect(overlapX <= 0 || overlapY <= 0).toBe(true);
      }
    }
  });

  test("dimensionLabelLayout keeps labels rotated parallel to their dimension line", () => {
    const camera = testCamera();
    const point = { x: 0, y: 0 };
    const right = dimensionLabelLayout(point, { x: 2, y: 0 }, "2.000 m", camera);
    const left = dimensionLabelLayout(point, { x: -2, y: 0 }, "2.000 m", camera);
    const above = dimensionLabelLayout(point, { x: 0, y: 2 }, "2.000 m", camera);
    const below = dimensionLabelLayout(point, { x: 0, y: -2 }, "2.000 m", camera);
    expect(right.rotation).toBe(0);
    expect(left.rotation).toBe(0);
    expect(above.rotation).toBeCloseTo(-Math.PI / 2, 12);
    expect(below.rotation).toBeCloseTo(-Math.PI / 2, 12);
    // Each label sits in its own quadrant around the snapped point.
    const p = camera.worldToScreen(point);
    const r = camera.worldToScreen(right.position);
    const l = camera.worldToScreen(left.position);
    const a = camera.worldToScreen(above.position);
    const b = camera.worldToScreen(below.position);
    expect(r.x).toBeGreaterThan(p.x);
    expect(r.y).toBeLessThan(p.y);
    expect(l.x).toBeLessThan(p.x);
    expect(l.y).toBeGreaterThan(p.y);
    expect(a.x).toBeLessThan(p.x);
    expect(a.y).toBeLessThan(p.y);
    expect(b.x).toBeGreaterThan(p.x);
    expect(b.y).toBeGreaterThan(p.y);
  });

  test("auto-dimension and length labels stay close to the snapped point at any zoom", () => {
    const project = gridNodesProject();
    for (const scale of [80, 800]) {
      const camera = testCamera();
      camera.scale = scale;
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
        liveDraw: {
          from: { x: -100, y: 0 },
          to: { x: 0, y: 0 },
          length: 100,
          angleDeg: 0,
          nearestDistance: null,
          fromGrid: false,
          toGrid: true,
          dimensionGuides: true,
        },
        results: null,
        diagramMode: "deformed",
        deformationScale: 1,
        showLabels: false,
        showLoads: false,
      };
      const texts = buildScene(input).filter((p): p is TextPrimitive => p.kind === "text");
      const pointScreen = camera.worldToScreen({ x: 0, y: 0 });
      const labels = texts.filter((t) => t.text.includes("L=") || /m$/.test(t.text));
      expect(labels.length).toBeGreaterThanOrEqual(5);
      for (const label of labels) {
        const screen = camera.worldToScreen(label.position);
        expect(Math.hypot(screen.x - pointScreen.x, screen.y - pointScreen.y)).toBeLessThan(60);
      }
    }
  });
});
