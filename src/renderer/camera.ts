/**
 * 2D camera for the CAD viewport.
 *
 * World coordinates are metres with +Y up; screen coordinates are CSS pixels
 * with +Y down. `scale` is pixels per metre.
 */
import type { Vec2 } from "./primitives.ts";

/** Minimum grid spacing in screen pixels; smaller = denser grid at every zoom. */
const MIN_GRID_PIXELS = 10;

export class Camera {
  centerX = 0;
  centerY = 0;
  scale = 80;
  width = 800;
  height = 600;

  worldToScreen(p: Vec2): Vec2 {
    return {
      x: (p.x - this.centerX) * this.scale + this.width / 2,
      y: this.height / 2 - (p.y - this.centerY) * this.scale,
    };
  }

  screenToWorld(p: Vec2): Vec2 {
    return {
      x: (p.x - this.width / 2) / this.scale + this.centerX,
      y: (this.height / 2 - p.y) / this.scale + this.centerY,
    };
  }

  /** Pan by a screen-space delta in CSS pixels. */
  pan(dxScreen: number, dyScreen: number): void {
    this.centerX -= dxScreen / this.scale;
    this.centerY += dyScreen / this.scale;
  }

  /** Zoom by `factor` keeping the world point under `screenPoint` fixed. */
  zoomAt(screenPoint: Vec2, factor: number): void {
    const before = this.screenToWorld(screenPoint);
    this.scale = clamp(this.scale * factor, 1, 100000);
    const after = this.screenToWorld(screenPoint);
    this.centerX += before.x - after.x;
    this.centerY += before.y - after.y;
  }

  /**
   * Adaptive grid spacing in metres so grid cells stay readable.
   * Steps follow a 1 / 2 / 5 × 10ⁿ decade sequence with no upper or lower
   * bound, so the grid keeps refining as far as zooming allows.
   */
  gridStep(): number {
    const minStep = MIN_GRID_PIXELS / this.scale;
    const decade = 10 ** Math.floor(Math.log10(minStep));
    for (const multiplier of [1, 2, 5]) {
      if (multiplier * decade >= minStep) return multiplier * decade;
    }
    return 10 * decade;
  }

  /** Visible world bounds (with a small margin). */
  visibleBounds(): { minX: number; maxX: number; minY: number; maxY: number } {
    const topLeft = this.screenToWorld({ x: 0, y: 0 });
    const bottomRight = this.screenToWorld({ x: this.width, y: this.height });
    return {
      minX: Math.min(topLeft.x, bottomRight.x),
      maxX: Math.max(topLeft.x, bottomRight.x),
      minY: Math.min(topLeft.y, bottomRight.y),
      maxY: Math.max(topLeft.y, bottomRight.y),
    };
  }

  /** Fit the camera to a set of world points. */
  fitToPoints(points: readonly Vec2[], padding = 0.15): void {
    if (points.length === 0) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    const usableW = this.width * (1 - padding * 2);
    const usableH = this.height * (1 - padding * 2);
    this.scale = clamp(Math.min(usableW / spanX, usableH / spanY), 1, 100000);
    this.centerX = (minX + maxX) / 2;
    this.centerY = (minY + maxY) / 2;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
