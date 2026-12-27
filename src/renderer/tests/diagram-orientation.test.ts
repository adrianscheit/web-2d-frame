import { describe, expect, test } from "bun:test";
import { Camera } from "../camera.ts";
import { buildScene, type SceneInput } from "../scene.ts";
import { analyzeProject } from "../../solver/analyze.ts";
import {
  addMember,
  addNodalLoad,
  addNode,
  addSupport,
  addUdl,
  makeProject,
} from "../../test/fixtures.ts";

function testCamera(): Camera {
  const camera = new Camera();
  camera.width = 800;
  camera.height = 600;
  camera.scale = 80;
  return camera;
}

function frame(reversed: boolean) {
  const p = makeProject();
  addNode(p, "a", 0, 0);
  addNode(p, "b", 4, 0);
  addMember(p, "m1", reversed ? "b" : "a", reversed ? "a" : "b");
  addSupport(p, "a", "fixed");
  addUdl(p, "m1", -10000);
  addNodalLoad(p, "b", 1000, -2000);
  return p;
}

function sceneInput(project: ReturnType<typeof frame>, results: ReturnType<typeof analyzeProject>, diagramMode: SceneInput["diagramMode"]): SceneInput {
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
    results,
    diagramMode,
    deformationScale: 100,
    showLabels: false,
    showLoads: false,
  };
}

function round(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function diagramSnapshot(input: SceneInput): string[] {
  return buildScene(input)
    .filter((p) => p.kind === "polyline" || p.kind === "text")
    .map((p) => {
      if (p.kind === "polyline") {
        return `polyline:${p.points
          .map((pt) => `${round(pt.x)},${round(pt.y)}`)
          .join(";")}`;
      }
      return `text:${p.text}`;
    });
}

describe("diagram orientation independence", () => {
  test("canvas diagrams are identical whether the member is drawn a → b or b → a", () => {
    const forwardProject = frame(false);
    const reversedProject = frame(true);
    const forwardResults = analyzeProject(forwardProject);
    const reversedResults = analyzeProject(reversedProject);
    for (const mode of ["axial", "shear", "moment", "displacement"] as const) {
      const forward = diagramSnapshot(sceneInput(forwardProject, forwardResults, mode));
      const reversed = diagramSnapshot(sceneInput(reversedProject, reversedResults, mode));
      expect(forward.length).toBeGreaterThan(0);
      expect(reversed).toEqual(forward);
    }
  });
});
