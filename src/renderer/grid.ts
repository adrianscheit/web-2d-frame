/** Adaptive grid generation (spacing scales with zoom). */
import type { Camera } from "./camera.ts";
import { COLORS, type LinePrimitive } from "./primitives.ts";

const MAX_LINES = 600;

export function buildGrid(camera: Camera): LinePrimitive[] {
  const step = camera.gridStep();
  const bounds = camera.visibleBounds();
  const lines: LinePrimitive[] = [];

  const startX = Math.floor(bounds.minX / step) * step;
  const endX = Math.ceil(bounds.maxX / step) * step;
  const startY = Math.floor(bounds.minY / step) * step;
  const endY = Math.ceil(bounds.maxY / step) * step;

  const countX = Math.min(MAX_LINES, Math.round((endX - startX) / step) + 1);
  const countY = Math.min(MAX_LINES, Math.round((endY - startY) / step) + 1);

  for (let i = 0; i < countX; i++) {
    const x = startX + i * step;
    const index = Math.round(x / step);
    const isAxis = Math.abs(x) < step * 1e-6;
    const isMajor = index % 5 === 0;
    lines.push({
      kind: "line",
      a: { x, y: bounds.minY },
      b: { x, y: bounds.maxY },
      color: isAxis ? COLORS.axis : isMajor ? COLORS.gridMajor : COLORS.gridMinor,
      width: isAxis ? 1.5 : 1,
    });
  }
  for (let i = 0; i < countY; i++) {
    const y = startY + i * step;
    const index = Math.round(y / step);
    const isAxis = Math.abs(y) < step * 1e-6;
    const isMajor = index % 5 === 0;
    lines.push({
      kind: "line",
      a: { x: bounds.minX, y },
      b: { x: bounds.maxX, y },
      color: isAxis ? COLORS.axis : isMajor ? COLORS.gridMajor : COLORS.gridMinor,
      width: isAxis ? 1.5 : 1,
    });
  }
  return lines;
}
