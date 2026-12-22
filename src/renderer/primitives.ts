/** 2D scene primitives shared by the scene builder and WebGL2 renderer. */

export interface Vec2 {
  x: number;
  y: number;
}

/** RGBA color, components in 0..1. */
export type Color = readonly [number, number, number, number];

export interface LinePrimitive {
  kind: "line";
  a: Vec2;
  b: Vec2;
  color: Color;
  /** Line width in CSS pixels */
  width: number;
}

export interface PolylinePrimitive {
  kind: "polyline";
  points: Vec2[];
  color: Color;
  width: number;
  closed?: boolean;
}

export interface PolygonPrimitive {
  kind: "polygon";
  points: Vec2[];
  color: Color;
}

export interface CirclePrimitive {
  kind: "circle";
  center: Vec2;
  /** Radius in world units */
  radius: number;
  color: Color;
  width: number;
  fill?: boolean;
}

export interface ArcPrimitive {
  kind: "arc";
  center: Vec2;
  /** Radius in world units */
  radius: number;
  /** Radians, CCW from +X */
  startAngle: number;
  endAngle: number;
  color: Color;
  width: number;
}

export interface TextPrimitive {
  kind: "text";
  /** World position */
  position: Vec2;
  /** Text to draw. May contain `\n` for multi-line labels. */
  text: string;
  color: string;
  /** Optional per-line colors for multi-line text (index matches `text.split("\n")`). */
  lineColors?: string[];
  /** Font size in CSS pixels */
  size?: number;
  align?: "left" | "center" | "right";
  baseline?: "top" | "middle" | "bottom";
  bold?: boolean;
  /** Rotation in radians, clockwise in screen space (same as canvas `rotate`). */
  rotation?: number;
}

export type Primitive =
  | LinePrimitive
  | PolylinePrimitive
  | PolygonPrimitive
  | CirclePrimitive
  | ArcPrimitive
  | TextPrimitive;

export const COLORS = {
  gridMinor: [0.85, 0.88, 0.92, 1] as Color,
  gridMajor: [0.72, 0.77, 0.84, 1] as Color,
  axis: [0.55, 0.62, 0.72, 1] as Color,
  member: [0.16, 0.22, 0.31, 1] as Color,
  memberSelected: [0.05, 0.5, 0.95, 1] as Color,
  memberHover: [0.13, 0.72, 0.55, 1] as Color,
  memberError: [0.86, 0.2, 0.2, 1] as Color,
  memberWarning: [0.95, 0.62, 0.06, 1] as Color,
  node: [0.16, 0.22, 0.31, 1] as Color,
  nodeSelected: [0.05, 0.5, 0.95, 1] as Color,
  support: [0.1, 0.35, 0.65, 1] as Color,
  load: [0.85, 0.2, 0.35, 1] as Color,
  loadSelected: [0.05, 0.5, 0.95, 1] as Color,
  loadHover: [0.13, 0.72, 0.55, 1] as Color,
  reaction: [0.1, 0.6, 0.35, 1] as Color,
  rigidArc: [0.55, 0.3, 0.85, 1] as Color,
  rigidArcHover: [0.85, 0.35, 0.1, 1] as Color,
  preview: [0.05, 0.5, 0.95, 1] as Color,
  deformed: [0.9, 0.45, 0.1, 1] as Color,
  diagramAxial: [0.1, 0.55, 0.35, 1] as Color,
  diagramShear: [0.15, 0.45, 0.85, 1] as Color,
  diagramMoment: [0.75, 0.25, 0.55, 1] as Color,
  diagramDisplacement: [0.05, 0.6, 0.7, 1] as Color,
  dimension: [0.25, 0.3, 0.4, 1] as Color,
} as const;
