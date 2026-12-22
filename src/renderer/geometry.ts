/** Pure geometry helpers for scene building and hit testing. */
import type { Color, Primitive, Vec2 } from "./primitives.ts";

/** Rigid-group rings: the first group uses the base radius, each next group grows. */
export const RIGID_RING_BASE_PX = 16;
export const RIGID_RING_STEP_PX = 7;

export function rigidRingRadiusPx(groupIndex: number, basePx = RIGID_RING_BASE_PX, stepPx = RIGID_RING_STEP_PX): number {
  return basePx + Math.max(0, groupIndex) * stepPx;
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function distPointToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function angleOf(from: Vec2, to: Vec2): number {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

/** Normalize an angle to (-π, π]. */
export function normalizeAngle(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

export interface ArcRange {
  startAngle: number;
  endAngle: number;
}

/**
 * Arcs visually joining the member directions of one rigid group.
 * `angles` are directions from the node to the other end of each member.
 */
export function rigidGroupArcs(angles: readonly number[]): ArcRange[] {
  if (angles.length < 2) return [];
  if (angles.length === 2) {
    const a = angles[0]!;
    const diff = normalizeAngle(angles[1]! - a);
    return [{ startAngle: a, endAngle: a + diff }];
  }
  const sorted = [...angles].sort((x, y) => x - y);
  const arcs: ArcRange[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    arcs.push({ startAngle: sorted[i]!, endAngle: sorted[i + 1]! });
  }
  return arcs;
}

export function arrowPrimitives(
  from: Vec2,
  to: Vec2,
  color: Color,
  width: number,
  headSize: number,
): Primitive[] {
  const angle = angleOf(from, to);
  const headA = {
    x: to.x - headSize * Math.cos(angle - Math.PI / 7),
    y: to.y - headSize * Math.sin(angle - Math.PI / 7),
  };
  const headB = {
    x: to.x - headSize * Math.cos(angle + Math.PI / 7),
    y: to.y - headSize * Math.sin(angle + Math.PI / 7),
  };
  return [
    { kind: "line", a: from, b: to, color, width },
    { kind: "line", a: to, b: headA, color, width },
    { kind: "line", a: to, b: headB, color, width },
  ];
}

export function supportPrimitives(
  node: Vec2,
  kind: "pin" | "roller" | "fixed",
  size: number,
  color: Color,
): Primitive[] {
  const primitives: Primitive[] = [];
  const width = 2;
  if (kind === "fixed") {
    const half = size * 1.1;
    const top = node.y - size * 0.15;
    const bottom = node.y - size * 1.1;
    primitives.push({
      kind: "polyline",
      points: [
        { x: node.x - half, y: top },
        { x: node.x + half, y: top },
        { x: node.x + half, y: bottom },
        { x: node.x - half, y: bottom },
      ],
      closed: true,
      color,
      width,
    });
    for (let i = 0; i <= 4; i++) {
      const x = node.x - half + (i * (2 * half)) / 4;
      primitives.push({
        kind: "line",
        a: { x, y: bottom },
        b: { x: x - size * 0.35, y: bottom - size * 0.5 },
        color,
        width: 1.5,
      });
    }
    return primitives;
  }

  // Pin / roller: triangle with apex at the node.
  const apex = { x: node.x, y: node.y };
  const baseY = node.y - size * 1.3;
  const left = { x: node.x - size, y: baseY };
  const right = { x: node.x + size, y: baseY };
  primitives.push({
    kind: "polyline",
    points: [apex, left, right],
    closed: true,
    color,
    width,
  });
  if (kind === "roller") {
    const r = size * 0.28;
    for (const cx of [node.x - size * 0.55, node.x + size * 0.55]) {
      primitives.push({
        kind: "circle",
        center: { x: cx, y: baseY - r },
        radius: r,
        color,
        width: 1.5,
      });
    }
    const groundY = baseY - r * 2;
    primitives.push({
      kind: "line",
      a: { x: node.x - size * 1.2, y: groundY },
      b: { x: node.x + size * 1.2, y: groundY },
      color,
      width: 1.5,
    });
  } else {
    primitives.push({
      kind: "line",
      a: { x: node.x - size * 1.2, y: baseY },
      b: { x: node.x + size * 1.2, y: baseY },
      color,
      width: 1.5,
    });
  }
  return primitives;
}
