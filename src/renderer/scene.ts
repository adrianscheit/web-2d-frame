/**
 * Pure scene builder: converts the domain model + UI state into renderable
 * primitives (world coordinates). Testable without WebGL.
 */
import type { DiagramMode, DisplayUnits, Member, Node, Project } from "../core/model/types.ts";
import { distributionFactor } from "../core/model/types.ts";
import type { DiagramPoint, MemberResult, SolverResult } from "../core/model/results.ts";
import { angleToDirection, directionToAngle } from "../core/model/angles.ts";
import { memberLoadValues, rigidGroupsEffective } from "../core/model/editing.ts";
import { sampleMemberDeformation } from "../core/model/deformation.ts";
import {
  canonicalMemberAxis,
  canonicalMemberDiagramPoints,
  type MemberDiagramKind,
} from "../core/model/member-diagrams.ts";
import { computeIndicativeChecks, type MemberCheck } from "../core/checks/indicative.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import { familyLabel, hexToRgb } from "../core/model/families.ts";
import type { ValidationReport } from "../core/validator/validator.ts";
import type { Camera } from "./camera.ts";
import { COLORS, type Color, type Primitive, type TextPrimitive, type Vec2 } from "./primitives.ts";
import { arrowPrimitives, rigidRingRadiusPx, supportPrimitives } from "./geometry.ts";
import { buildGrid } from "./grid.ts";
import { buildDofMap } from "../solver/dof-map.ts";
import { formatLength, formatStress } from "../ui/units.ts";

export function memberLabelText(
  member: Member,
  families: Map<string, { name?: string; materialId: string; sectionTypeId: string }>,
  materials: Map<string, { name: string }>,
  sections: Map<string, { name: string }>,
): string {
  const family = families.get(member.familyId);
  const materialName = family
    ? materials.get(family.materialId)?.name ?? "Unknown material"
    : "Unknown material";
  const sectionName = family
    ? sections.get(family.sectionTypeId)?.name ?? "Unknown section"
    : "Unknown section";
  return familyLabel(family, materialName, sectionName);
}

/** Maximum characters per line before a member label is wrapped into multiple lines. */
export const MEMBER_LABEL_MAX_CHARS = 36;

/** Wrap a single label line on whitespace so long labels become multi-line. */
export function wrapLabelLine(line: string, maxChars = MEMBER_LABEL_MAX_CHARS): string[] {
  if (line.length <= maxChars) return [line];
  const words = line.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [line];
}

export interface LabelLine {
  text: string;
  color: string;
}

const LABEL_TEXT_COLOR = "#475569";
const LABEL_OK_COLOR = "#047857";
const LABEL_BAD_COLOR = "#b91c1c";

/** Wrap colored label lines, preserving each line's color. */
function wrapColoredLabelLines(lines: LabelLine[]): LabelLine[] {
  const wrapped: LabelLine[] = [];
  for (const line of lines) {
    for (const part of wrapLabelLine(line.text)) wrapped.push({ text: part, color: line.color });
  }
  return wrapped;
}

/** Result lines appended to a member label in the Indicative Checks diagram mode. */
export function memberCheckLabelLines(
  check: MemberCheck,
  options: Pick<DisplayUnits, "lengthUnit" | "forceUnit" | "stressUnit">,
): LabelLine[] {
  const stressColor = check.stressOk ? LABEL_OK_COLOR : LABEL_BAD_COLOR;
  const deflectionColor = check.deflectionOk ? LABEL_OK_COLOR : LABEL_BAD_COLOR;
  const axial = formatStress(check.axialStress, options.stressUnit);
  const bending = formatStress(check.bendingStress, options.stressUnit);
  const utilization = `${(check.utilization * 100).toFixed(1)}%`;
  const deflection = formatLength(check.maxDeflection, options.lengthUnit, 4);
  const limit = formatLength(check.deflectionLimit, options.lengthUnit, 4);
  return [
    { text: `σN ${axial} · σM ${bending}`, color: stressColor },
    { text: `Util ${utilization} ${check.stressOk ? "✓" : "✕"}`, color: stressColor },
    {
      text: `δ ${deflection} ≤ ${limit} (L/250) ${check.deflectionOk ? "✓" : "✕"}`,
      color: deflectionColor,
    },
  ];
}

export interface MemberLabelLayout {
  /** World-space anchor position (above the member). */
  position: Vec2;
  /** Screen-space rotation in radians (parallel to the member, never upside-down). */
  rotation: number;
}

/** Screen-space distance between the member and its label anchor (kept close). */
export const MEMBER_LABEL_OFFSET_PX = 6;

/**
 * Layout for a member label: rotated parallel to the member, offset above it
 * (along the text's local "up" direction), and oriented so the text always
 * reads toward the top of the screen (never upside-down).
 */
export function memberLabelLayout(a: Vec2, b: Vec2, camera: Camera): MemberLabelLayout {
  const screenA = camera.worldToScreen(a);
  const screenB = camera.worldToScreen(b);
  const sdx = screenB.x - screenA.x;
  const sdy = screenB.y - screenA.y;
  let rotation = sdx === 0 && sdy === 0 ? 0 : Math.atan2(sdy, sdx);
  // Keep the text upright relative to the screen: rotate into [-90°, 90°].
  if (rotation > Math.PI / 2) rotation -= Math.PI;
  else if (rotation < -Math.PI / 2) rotation += Math.PI;

  // Text local "up" direction after rotation (screen space, +Y down).
  const up = { x: Math.sin(rotation), y: -Math.cos(rotation) };
  const offsetPx = MEMBER_LABEL_OFFSET_PX;
  const midScreen = {
    x: (screenA.x + screenB.x) / 2,
    y: (screenA.y + screenB.y) / 2,
  };
  const labelScreen = {
    x: midScreen.x + up.x * offsetPx,
    y: midScreen.y + up.y * offsetPx,
  };
  return { position: camera.screenToWorld(labelScreen), rotation };
}

export type { DiagramMode } from "../core/model/types.ts";

export interface LiveDraw {
  from: Vec2;
  to: Vec2;
  length: number;
  angleDeg: number;
  /** Member drawing start point was snapped to the grid (not an existing node). */
  fromGrid?: boolean;
  /** Member drawing current end point is snapped to the grid (not an existing node). */
  toGrid?: boolean;
  /** Show auto-dimension guides to the nearest nodes horizontally and vertically. */
  dimensionGuides?: boolean;
  /** Draw the preview line (default true). */
  preview?: boolean;
  /** Draw the L / angle / distance text label (default true). */
  dimensionText?: boolean;
}

/**
 * Auto-dimension data from a grid point to the nearest node on each side
 * (left/right horizontally, above/below vertically). Used while drawing a
 * member from a grid point (not an existing node) as a positioning aid.
 */
export interface DimensionGuide {
  point: Vec2;
  node: Vec2;
  /** Projection of the nearest node onto the point's horizontal/vertical axis. */
  projected: Vec2;
  distance: number;
  label: string;
}

const DIMENSION_EPSILON = 1e-9;

export function dimensionGuidesForPoint(
  project: Project,
  point: Vec2,
  units: DisplayUnits,
): DimensionGuide[] {
  const eps = DIMENSION_EPSILON;
  let left: { x: number; y: number } | null = null;
  let right: { x: number; y: number } | null = null;
  let below: { x: number; y: number } | null = null;
  let above: { x: number; y: number } | null = null;
  for (const node of project.nodes) {
    if (Math.abs(node.x - point.x) <= eps && Math.abs(node.y - point.y) <= eps) continue;
    if (node.x < point.x - eps && (!left || node.x > left.x)) left = { x: node.x, y: node.y };
    if (node.x > point.x + eps && (!right || node.x < right.x)) right = { x: node.x, y: node.y };
    if (node.y < point.y - eps && (!below || node.y > below.y)) below = { x: node.x, y: node.y };
    if (node.y > point.y + eps && (!above || node.y < above.y)) above = { x: node.x, y: node.y };
  }
  const guides: DimensionGuide[] = [];
  const add = (node: { x: number; y: number } | null, projected: Vec2 | null, distance: number) => {
    if (!node || !projected || distance <= eps) return;
    guides.push({
      point: { x: point.x, y: point.y },
      node: { x: node.x, y: node.y },
      projected,
      distance,
      label: formatLength(distance, units.lengthUnit),
    });
  };
  if (left) add(left, { x: left.x, y: point.y }, point.x - left.x);
  if (right) add(right, { x: right.x, y: point.y }, right.x - point.x);
  if (below) add(below, { x: point.x, y: below.y }, point.y - below.y);
  if (above) add(above, { x: point.x, y: above.y }, above.y - point.y);
  return guides;
}

/** Font size used for auto-dimension labels (CSS pixels). */
export const DIMENSION_LABEL_FONT_SIZE = 10;
/** Approximate character width at `DIMENSION_LABEL_FONT_SIZE` (CSS pixels). */
const DIMENSION_LABEL_CHAR_WIDTH = 6.2;
/** Screen-space gap between a dimension label and the snapped point/line. */
const DIMENSION_LABEL_GAP_PX = 4;

export interface DimensionLabelLayout {
  /** World-space label center (anchored next to the snapped point). */
  position: Vec2;
  /** Screen-space rotation parallel to the dimension line (never upside-down). */
  rotation: number;
}

/**
 * Layout for an auto-dimension label: rotated parallel to its dimension line
 * and placed in its own quadrant around the snapped point (right → top-right,
 * left → bottom-left, above → top-left, below → bottom-right). This keeps all
 * four labels near the cursor without overlapping each other at any zoom level.
 */
export function dimensionLabelLayout(
  point: Vec2,
  projected: Vec2,
  label: string,
  camera: Camera,
): DimensionLabelLayout {
  const p = camera.worldToScreen(point);
  const q = camera.worldToScreen(projected);
  const width = label.length * DIMENSION_LABEL_CHAR_WIDTH;
  const height = DIMENSION_LABEL_FONT_SIZE;
  const gap = DIMENSION_LABEL_GAP_PX;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    // Horizontal dimension line: text reads horizontally.
    if (dx >= 0) {
      // Right → top-right quadrant.
      return {
        position: camera.screenToWorld({
          x: p.x + gap + width / 2,
          y: p.y - gap - height / 2,
        }),
        rotation: 0,
      };
    }
    // Left → bottom-left quadrant.
    return {
      position: camera.screenToWorld({
        x: p.x - gap - width / 2,
        y: p.y + gap + height / 2,
      }),
      rotation: 0,
    };
  }
  // Vertical dimension line: text reads bottom-to-top (rotated −90°).
  const rotation = -Math.PI / 2;
  if (dy <= 0) {
    // Above → top-left quadrant (rotated text extends along Y, height along X).
    return {
      position: camera.screenToWorld({
        x: p.x - gap - height / 2,
        y: p.y - gap - width / 2,
      }),
      rotation,
    };
  }
  // Below → bottom-right quadrant.
  return {
    position: camera.screenToWorld({
      x: p.x + gap + height / 2,
      y: p.y + gap + width / 2,
    }),
    rotation,
  };
}

/**
 * Screen-space label anchor placed right next to `anchor` (the snapped point)
 * and slightly off the line toward `other`, so the label stays beside the
 * snapped point and remains visible at any zoom level.
 */
function nearPointLabelPosition(anchor: Vec2, other: Vec2, camera: Camera): Vec2 {
  const a = camera.worldToScreen(anchor);
  const o = camera.worldToScreen(other);
  const dx = o.x - a.x;
  const dy = o.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 1e-6 ? dx / len : 1;
  const uy = len > 1e-6 ? dy / len : 0;
  // Perpendicular offset: keep horizontal labels above the line and vertical
  // labels to its right.
  let perpX = -uy;
  let perpY = ux;
  if (perpY > 1e-6 || (Math.abs(perpY) <= 1e-6 && perpX < 0)) {
    perpX = -perpX;
    perpY = -perpY;
  }
  const labelScreen = {
    x: a.x + ux * 12 + perpX * 11,
    y: a.y + uy * 12 + perpY * 11,
  };
  return camera.screenToWorld(labelScreen);
}

function buildDimensionGuides(input: SceneInput, liveDraw: LiveDraw): Primitive[] {
  const { project, camera } = input;
  const primitives: Primitive[] = [];
  const points: Vec2[] = [];
  if (liveDraw.fromGrid) points.push(liveDraw.from);
  const fromToDistance = Math.hypot(liveDraw.to.x - liveDraw.from.x, liveDraw.to.y - liveDraw.from.y);
  if (liveDraw.toGrid && fromToDistance > DIMENSION_EPSILON) points.push(liveDraw.to);
  const color = COLORS.dimension;
  for (const point of points) {
    for (const guide of dimensionGuidesForPoint(project, point, project.options.units)) {
      primitives.push({ kind: "line", a: guide.point, b: guide.projected, color, width: 1 });
      if (
        Math.abs(guide.node.x - guide.projected.x) > DIMENSION_EPSILON ||
        Math.abs(guide.node.y - guide.projected.y) > DIMENSION_EPSILON
      ) {
        primitives.push({ kind: "line", a: guide.node, b: guide.projected, color, width: 1 });
      }
      // Anchor the label next to the snapped point (not mid-line) so it stays
      // visible next to the cursor even when zoomed in, rotated parallel to
      // its dimension line and placed so all four guides stay separate.
      const layout = dimensionLabelLayout(guide.point, guide.projected, guide.label, camera);
      primitives.push(
        text(layout.position, guide.label, "#475569", {
          size: DIMENSION_LABEL_FONT_SIZE,
          align: "center",
          rotation: layout.rotation,
        }),
      );
    }
  }
  return primitives;
}

export interface SceneInput {
  project: Project;
  camera: Camera;
  showGrid: boolean;
  selectedNodeId: string | null;
  selectedMemberId: string | null;
  selectedSupportNodeId?: string | null;
  selectedRigidGroup?: { nodeId: string; groupIndex: number } | null;
  selectedResultMemberId?: string | null;
  selectedResultReactionNodeId?: string | null;
  hoveredNodeId: string | null;
  hoveredMemberId: string | null;
  hoveredRigidArc: { nodeId: string; groupIndex: number } | null;
  validation: ValidationReport | null;
  liveDraw: LiveDraw | null;
  results: SolverResult | null;
  diagramMode: DiagramMode;
  deformationScale: number;
  showLabels: boolean;
  showLoads: boolean;
}

function px(camera: Camera, pixels: number): number {
  return pixels / camera.scale;
}

function text(
  position: Vec2,
  value: string,
  color: string,
  options: Partial<Omit<TextPrimitive, "kind" | "position" | "text" | "color">> = {},
): TextPrimitive {
  return { kind: "text", position, text: value, color, ...options };
}

export function buildScene(input: SceneInput): Primitive[] {
  const { project, camera } = input;
  const primitives: Primitive[] = [];
  const nodeById = new Map(project.nodes.map((n) => [n.id, n]));
  const materialById = new Map(mergeMaterials(project.materials).map((m) => [m.id, m] as const));
  const sectionById = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s] as const));
  const familyById = new Map(project.families.map((f) => [f.id, f] as const));
  const dofMap = buildDofMap(project);

  if (input.showGrid) primitives.push(...buildGrid(camera));

  const errorNodes = new Set<string>();
  const warningNodes = new Set<string>();
  const errorMembers = new Set<string>();
  const warningMembers = new Set<string>();
  for (const issue of input.validation?.issues ?? []) {
    if (issue.nodeId) (issue.severity === "error" ? errorNodes : warningNodes).add(issue.nodeId);
    if (issue.memberId) (issue.severity === "error" ? errorMembers : warningMembers).add(issue.memberId);
  }

  // Members belonging to a hovered rigid group are highlighted together.
  const hoveredGroupMembers = new Set<string>();
  if (input.hoveredRigidArc) {
    const visibleGroups = (dofMap.groupsByNode.get(input.hoveredRigidArc.nodeId) ?? []).filter(
      (group) => group.length >= 2,
    );
    const group = visibleGroups[input.hoveredRigidArc.groupIndex];
    for (const key of group ?? []) hoveredGroupMembers.add(key.split("|")[0]!);
  }

  // --- indicative checks (for member labels) ------------------------------
  const checksByMemberId = new Map<string, MemberCheck>();
  if (input.results && input.diagramMode === "checks") {
    for (const check of computeIndicativeChecks(project, input.results).members) {
      checksByMemberId.set(check.memberId, check);
    }
  }

  // --- members -------------------------------------------------------------
  for (const member of project.members) {
    const a = nodeById.get(member.nodeI);
    const b = nodeById.get(member.nodeJ);
    if (!a || !b) continue;
    const family = familyById.get(member.familyId);
    const rgb = family ? hexToRgb(family.color) : null;
    let color: Color = rgb ? [rgb[0], rgb[1], rgb[2], 1] : COLORS.member;
    let width = 2.5;
    if (errorMembers.has(member.id)) color = COLORS.memberError;
    else if (warningMembers.has(member.id)) color = COLORS.memberWarning;
    if (hoveredGroupMembers.has(member.id)) {
      color = COLORS.rigidArcHover;
      width = 4;
    }
    if (input.hoveredMemberId === member.id) {
      color = COLORS.memberHover;
      width = 4;
    }
    if (input.selectedMemberId === member.id) {
      color = COLORS.memberSelected;
      width = 4;
    }
    if (input.selectedResultMemberId === member.id) {
      color = COLORS.memberSelected;
      width = 4.5;
    }
    primitives.push({ kind: "line", a, b, color, width });
    if (input.showLabels) {
      const labelLayout = memberLabelLayout(a, b, camera);
      const labelLines: LabelLine[] = [
        {
          text: memberLabelText(member, familyById, materialById, sectionById),
          color: LABEL_TEXT_COLOR,
        },
      ];
      const check = checksByMemberId.get(member.id);
      if (check) labelLines.push(...memberCheckLabelLines(check, project.options.units));
      const wrappedLines = wrapColoredLabelLines(labelLines);
      primitives.push(
        text(labelLayout.position, wrappedLines.map((line) => line.text).join("\n"),
          LABEL_TEXT_COLOR,
          {
            size: 10,
            align: "center",
            // Anchor the bottom edge near the member so long multi-line labels
            // grow away from it and never overlap the member line.
            baseline: "bottom",
            rotation: labelLayout.rotation,
            lineColors: wrappedLines.map((line) => line.color),
          },
        ),
      );
      if (errorMembers.has(member.id) || warningMembers.has(member.id)) {
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        primitives.push(
          text(
            { x: mid.x, y: mid.y + px(camera, 12) },
            errorMembers.has(member.id) ? "✕" : "⚠",
            errorMembers.has(member.id) ? "#b91c1c" : "#b45309",
            { size: 13, bold: true },
          ),
        );
      }
    }
  }

  // --- deformed shape ------------------------------------------------------
  if (input.results && input.diagramMode === "deformed") {
    const results = input.results;
    const dispByNode = new Map(results.displacements.map((d) => [d.nodeId, d]));
    const deformedNodePos = (nodeId: string): Vec2 | null => {
      const node = nodeById.get(nodeId);
      if (!node) return null;
      const d = dispByNode.get(nodeId);
      if (!d) return node;
      return {
        x: node.x + d.ux * input.deformationScale,
        y: node.y + d.uy * input.deformationScale,
      };
    };
    for (const member of project.members) {
      const sampled = sampleMemberDeformation(project, results, member, input.deformationScale);
      if (sampled && sampled.length >= 2) {
        primitives.push({
          kind: "polyline",
          points: sampled.map((point) => ({ x: point.x, y: point.y })),
          color: COLORS.deformed,
          width: 2,
        });
        continue;
      }
      const a = deformedNodePos(member.nodeI);
      const b = deformedNodePos(member.nodeJ);
      if (!a || !b) continue;
      primitives.push({ kind: "line", a, b, color: COLORS.deformed, width: 2 });
    }
  }

  // --- diagrams ------------------------------------------------------------
  if (
    input.results &&
    (input.diagramMode === "axial" ||
      input.diagramMode === "shear" ||
      input.diagramMode === "moment" ||
      input.diagramMode === "displacement")
  ) {
    primitives.push(...buildDiagrams(input, nodeById));
  }

  // --- supports ------------------------------------------------------------
  const supportSize = px(camera, 11);
  for (const node of project.nodes) {
    if (!node.support) continue;
    const supportColor =
      input.selectedSupportNodeId === node.id || input.selectedNodeId === node.id
        ? COLORS.memberSelected
        : COLORS.support;
    primitives.push(...supportPrimitives(node, node.support, supportSize, supportColor));
  }

  // --- loads ---------------------------------------------------------------
  if (input.showLoads) primitives.push(...buildLoads(input, nodeById));

  // --- reactions (always visible with results) ----------------------------
  if (input.results) primitives.push(...buildReactions(input, nodeById));

  // --- rigid connection group arcs ----------------------------------------
  primitives.push(...buildRigidArcs(input, nodeById, dofMap));

  // --- nodes ---------------------------------------------------------------
  const nodeRadius = px(camera, 4);
  for (const node of project.nodes) {
    let color: Color = COLORS.node;
    if (errorNodes.has(node.id)) color = COLORS.memberError;
    else if (warningNodes.has(node.id)) color = COLORS.memberWarning;
    if (input.hoveredNodeId === node.id) color = COLORS.memberHover;
    if (input.selectedNodeId === node.id) color = COLORS.nodeSelected;
    primitives.push({ kind: "circle", center: node, radius: nodeRadius, color, width: 1, fill: true });
    if (input.showLabels) {
      // Never expose technical node ids: show a status/validation indicator instead.
      const indicator =
        errorNodes.has(node.id) ? "✕" : warningNodes.has(node.id) ? "⚠" : "✓";
      const indicatorColor = errorNodes.has(node.id)
        ? "#b91c1c"
        : warningNodes.has(node.id)
          ? "#b45309"
          : "#16a34a";
      primitives.push(
        text({ x: node.x + px(camera, 8), y: node.y + px(camera, 6) }, indicator, indicatorColor, {
          size: 11,
          bold: errorNodes.has(node.id) || warningNodes.has(node.id),
          align: "left",
          baseline: "bottom",
        }),
      );
    }
  }

  // --- live drawing preview ------------------------------------------------
  if (input.liveDraw) {
    const { from, to, length, angleDeg } = input.liveDraw;
    if (input.liveDraw.dimensionGuides) {
      primitives.push(...buildDimensionGuides(input, input.liveDraw));
    }
    if (input.liveDraw.preview !== false) {
      primitives.push({ kind: "line", a: from, b: to, color: COLORS.preview, width: 2 });
    }
    if (input.liveDraw.dimensionText !== false) {
      // Anchor the length label next to the snapped end point (`to`) so it
      // stays visible there even when zoomed in.
      const labelPosition = nearPointLabelPosition(to, from, camera);
      primitives.push(
        text(
          labelPosition,
          `L=${length.toFixed(3)} m  ∠${angleDeg.toFixed(1)}°`,
          "#0f172a",
          { size: 12, bold: true },
        ),
      );
    }
  }

  return primitives;
}

function formatDiagramValue(mode: DiagramMode, value: number, units: DisplayUnits): string {
  if (mode === "displacement") return formatLength(value, units.lengthUnit, 3);
  const unit = mode === "moment" ? "kN·m" : "kN";
  return `${(value / 1000).toFixed(2)} ${unit}`;
}

function diagramPointsFor(
  mode: DiagramMode,
  member: MemberResult,
  nodeI: Vec2,
  nodeJ: Vec2,
): DiagramPoint[] {
  if (
    mode !== "axial" &&
    mode !== "shear" &&
    mode !== "moment" &&
    mode !== "displacement"
  ) {
    return [];
  }
  const kind: MemberDiagramKind = mode;
  // Normalize to a canonical orientation so diagrams and signs are independent
  // of the direction in which the member was drawn.
  return canonicalMemberDiagramPoints(kind, member, { nodeI, nodeJ });
}

function buildDiagrams(input: SceneInput, nodeById: Map<string, { x: number; y: number }>): Primitive[] {
  const { project, camera, results, diagramMode } = input;
  if (!results) return [];
  if (
    diagramMode !== "axial" &&
    diagramMode !== "shear" &&
    diagramMode !== "moment" &&
    diagramMode !== "displacement"
  ) {
    return [];
  }
  const resultById = new Map(results.members.map((m) => [m.memberId, m]));
  const color =
    diagramMode === "axial"
      ? COLORS.diagramAxial
      : diagramMode === "shear"
        ? COLORS.diagramShear
        : diagramMode === "moment"
          ? COLORS.diagramMoment
          : COLORS.diagramDisplacement;

  let maxValue = 0;
  let maxLength = 0;
  for (const member of project.members) {
    const a = nodeById.get(member.nodeI);
    const b = nodeById.get(member.nodeJ);
    const mr = resultById.get(member.id);
    if (!a || !b || !mr) continue;
    const points = diagramPointsFor(diagramMode, mr, a, b);
    if (points.length === 0) continue;
    for (const point of points) maxValue = Math.max(maxValue, Math.abs(point.value));
    maxLength = Math.max(maxLength, mr.length);
  }
  if (maxValue <= 0 || maxLength <= 0) return [];
  const scale = (0.25 * maxLength) / maxValue;
  const fill: Color = [color[0], color[1], color[2], 0.18];
  const primitives: Primitive[] = [];

  for (const member of project.members) {
    const a = nodeById.get(member.nodeI);
    const b = nodeById.get(member.nodeJ);
    const mr = resultById.get(member.id);
    if (!a || !b || !mr) continue;
    const points = diagramPointsFor(diagramMode, mr, a, b);
    if (points.length === 0) continue;
    // Plot along the canonical axis (left → right, vertical bottom → top) so
    // geometry, sign and side match the physical frame forces.
    const axis = canonicalMemberAxis({ nodeI: a, nodeJ: b });
    const start = axis.nodeI;
    const end = axis.nodeJ;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const L = Math.hypot(dx, dy);
    if (L === 0) continue;
    const nx = -dy / L;
    const ny = dx / L;
    const base: Vec2[] = [];
    const offset: Vec2[] = [];
    let peak = points[0]!;
    for (const pt of points) {
      const t = pt.s / L;
      const bx = start.x + dx * t;
      const by = start.y + dy * t;
      base.push({ x: bx, y: by });
      offset.push({ x: bx + nx * pt.value * scale, y: by + ny * pt.value * scale });
      if (Math.abs(pt.value) > Math.abs(peak.value)) peak = pt;
    }
    primitives.push({ kind: "polygon", points: [...base, ...offset.slice().reverse()], color: fill });
    primitives.push({ kind: "polyline", points: offset, color, width: 1.5 });
    primitives.push({ kind: "polyline", points: base, color, width: 1 });

    const t = peak.s / L;
    const lx = start.x + dx * t + nx * peak.value * scale;
    const ly = start.y + dy * t + ny * peak.value * scale;
    // Place the peak label just outside the diagram, on the side it extends to.
    const outward = peak.value < 0 ? -1 : 1;
    primitives.push(
      text(
        {
          x: lx + nx * outward * px(camera, 10),
          y: ly + ny * outward * px(camera, 10),
        },
        formatDiagramValue(diagramMode, peak.value, project.options.units),
        "#0f172a",
        { size: 10, bold: true },
      ),
    );
  }
  return primitives;
}

function buildLoads(
  input: SceneInput,
  nodeById: Map<string, { x: number; y: number }>,
): Primitive[] {
  const { project, camera } = input;
  const primitives: Primitive[] = [];
  const arrowLen = px(camera, 34);
  const head = px(camera, 9);

  for (const node of project.nodes) {
    const load = node.load;
    if (!load) continue;
    const selected = input.selectedNodeId === node.id;
    const hovered = input.hoveredNodeId === node.id;
    const color = selected ? COLORS.loadSelected : hovered ? COLORS.loadHover : COLORS.load;
    const labelColor = selected ? "#1d4ed8" : hovered ? "#047857" : "#9f1239";
    const mag = Math.hypot(load.fx, load.fy);
    if (mag > 0) {
      const dirx = load.fx / mag;
      const diry = load.fy / mag;
      const angleDeg = directionToAngle(load.fx, load.fy);
      const from = { x: node.x - dirx * arrowLen, y: node.y - diry * arrowLen };
      primitives.push(...arrowPrimitives(from, node, color, selected ? 3 : 2, head));
      primitives.push(
        text(
          { x: from.x, y: from.y + px(camera, 12) },
          `${(mag / 1000).toFixed(2)} kN ∠${angleDeg.toFixed(0)}°`,
          labelColor,
          { size: 11 },
        ),
      );
    }
    if (load.mz !== 0) {
      const r = px(camera, 18);
      const end = load.mz > 0 ? Math.PI * 1.5 : -Math.PI * 1.5;
      const strokeWidth = selected ? 3 : 2;
      primitives.push({ kind: "arc", center: node, radius: r, startAngle: 0, endAngle: end, color, width: strokeWidth });
      // Arrowhead at the arc end showing the direction of the moment.
      const direction = load.mz > 0 ? 1 : -1;
      const tangentAngle = end + direction * (Math.PI / 2);
      const tip = { x: node.x + r * Math.cos(end), y: node.y + r * Math.sin(end) };
      const headLength = px(camera, 9);
      const tail = {
        x: tip.x - headLength * Math.cos(tangentAngle),
        y: tip.y - headLength * Math.sin(tangentAngle),
      };
      primitives.push(...arrowPrimitives(tail, tip, color, strokeWidth, px(camera, 7)));
      primitives.push(
        text({ x: node.x + r * 1.4, y: node.y + r * 0.6 }, `${(load.mz / 1000).toFixed(2)} kN·m`, labelColor, {
          size: 11,
        }),
      );
    }
  }

  for (const member of project.members) {
    const load = member.load;
    if (!load) continue;
    const a = nodeById.get(member.nodeI);
    const b = nodeById.get(member.nodeJ);
    if (!a || !b) continue;
    const selected = input.selectedMemberId === member.id;
    const hovered = input.hoveredMemberId === member.id;
    const color = selected ? COLORS.loadSelected : hovered ? COLORS.loadHover : COLORS.load;
    const labelColor = selected ? "#1d4ed8" : hovered ? "#047857" : "#9f1239";
    const values = memberLoadValues(load);
    if (!values) continue;
    const { magnitude, angle: angleDeg, distribution } = values;
    if (magnitude === 0) continue;
    const dir = angleToDirection(angleDeg);
    const offset = px(camera, 24);
    const samples = 10;
    const base: Vec2[] = [];
    const tail: Vec2[] = [];
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const factor = distributionFactor(distribution, t);
      base.push(p);
      tail.push({ x: p.x - dir.x * offset * factor, y: p.y - dir.y * offset * factor });
    }
    const polygon = [...base, ...tail.slice().reverse()];
    const fill: Color = [color[0], color[1], color[2], selected ? 0.22 : 0.12];
    const outline: Color = [color[0], color[1], color[2], 0.55];
    primitives.push({ kind: "polygon", points: polygon, color: fill });
    primitives.push({ kind: "polyline", points: polygon, closed: true, color: outline, width: 1 });
    const arrowCount = 5;
    for (let i = 0; i < arrowCount; i++) {
      const t = (i + 0.5) / arrowCount;
      const factor = distributionFactor(distribution, t);
      if (factor <= 1e-6) continue;
      const basePt = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const from = {
        x: basePt.x - dir.x * offset * factor,
        y: basePt.y - dir.y * offset * factor,
      };
      primitives.push(...arrowPrimitives(from, basePt, color, selected ? 2 : 1.5, px(camera, 7)));
    }
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    primitives.push(
      text(
        { x: mid.x - dir.x * offset * 1.4, y: mid.y - dir.y * offset * 1.4 },
        `${(magnitude / 1000).toFixed(2)} kN/m ∠${angleDeg.toFixed(0)}°` +
          (distribution !== "uniform" ? ` (${distribution})` : ""),
        labelColor,
        { size: 11 },
      ),
    );
  }

  return primitives;
}

function buildReactions(input: SceneInput, nodeById: Map<string, { x: number; y: number }>): Primitive[] {
  const { results, camera } = input;
  if (!results) return [];
  const primitives: Primitive[] = [];
  const arrowLen = px(camera, 34);
  const head = px(camera, 9);
  for (const reaction of results.reactions) {
    const node = nodeById.get(reaction.nodeId);
    if (!node) continue;
    const selected = input.selectedResultReactionNodeId === reaction.nodeId;
    const color = selected ? COLORS.memberSelected : COLORS.reaction;
    const labelColor = selected ? "#1d4ed8" : "#065f46";
    const strokeWidth = selected ? 3 : 2;
    const mag = Math.hypot(reaction.fx, reaction.fy);
    if (mag > 1e-6) {
      const dirx = reaction.fx / mag;
      const diry = reaction.fy / mag;
      const to = { x: node.x + dirx * arrowLen, y: node.y + diry * arrowLen };
      primitives.push(...arrowPrimitives(node, to, color, strokeWidth, head));
      primitives.push(
        text({ x: to.x, y: to.y + px(camera, 12) }, `${(mag / 1000).toFixed(2)} kN`, labelColor, { size: 11 }),
      );
    }
    if (Math.abs(reaction.mz) > 1e-6) {
      const r = px(camera, 18);
      const end = reaction.mz > 0 ? Math.PI * 1.5 : -Math.PI * 1.5;
      primitives.push({ kind: "arc", center: node, radius: r, startAngle: 0, endAngle: end, color, width: strokeWidth });
      primitives.push(
        text({ x: node.x + r * 1.4, y: node.y - r * 0.6 }, `${(reaction.mz / 1000).toFixed(2)} kN·m`, labelColor, {
          size: 11,
        }),
      );
    }
  }
  return primitives;
}

function buildRigidArcs(
  input: SceneInput,
  nodeById: Map<string, Node>,
  dofMap: ReturnType<typeof buildDofMap>,
): Primitive[] {
  const { camera, project } = input;
  const primitives: Primitive[] = [];
  const memberById = new Map(project.members.map((member) => [member.id, member]));
  for (const [nodeId, groups] of dofMap.groupsByNode) {
    const node = nodeById.get(nodeId);
    if (!node) continue;
    // A fixed support constrains every rotation: rigid groups have no effect,
    // so do not draw them (the stored data is kept for other support kinds).
    if (!rigidGroupsEffective(node)) continue;
    const visibleGroups = groups.filter((group) => group.length >= 2);
    for (let gi = 0; gi < visibleGroups.length; gi++) {
      const group = visibleGroups[gi]!;
      const hovered = input.hoveredRigidArc?.nodeId === nodeId && input.hoveredRigidArc.groupIndex === gi;
      const selected =
        input.selectedNodeId === nodeId ||
        (input.selectedRigidGroup?.nodeId === nodeId && input.selectedRigidGroup.groupIndex === gi);
      const color = selected ? COLORS.memberSelected : hovered ? COLORS.rigidArcHover : COLORS.rigidArc;
      const radius = px(camera, rigidRingRadiusPx(gi));
      // Every rigid group (at least 2 members) is a full concentric circle around the node.
      primitives.push({
        kind: "arc",
        center: node,
        radius,
        startAngle: 0,
        endAngle: Math.PI * 2,
        color,
        width: selected || hovered ? 3 : 1.75,
      });
      // Membership dots: one filled dot on the group's circle along each member
      // axis, so it is visible which member ends belong to which circle.
      for (const key of group) {
        const memberId = key.split("|")[0]!;
        const member = memberById.get(memberId);
        if (!member) continue;
        const otherId = member.nodeI === nodeId ? member.nodeJ : member.nodeI;
        const other = nodeById.get(otherId);
        if (!other) continue;
        const dx = other.x - node.x;
        const dy = other.y - node.y;
        const len = Math.hypot(dx, dy);
        if (len === 0) continue;
        const dot = {
          x: node.x + (dx / len) * radius,
          y: node.y + (dy / len) * radius,
        };
        primitives.push({
          kind: "circle",
          center: dot,
          radius: px(camera, 3),
          color,
          width: 1,
          fill: true,
        });
      }
    }
  }
  return primitives;
}


