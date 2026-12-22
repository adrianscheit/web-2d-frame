/**
 * Canonical angle convention used across the whole app.
 *
 * Angles are measured in degrees counter-clockwise from the +X axis in world
 * coordinates, where +X is right and +Y is up:
 *
 *   0°   = right (+X)
 *   90°  = up    (+Y)
 *   180° = left  (-X)
 *   270° = down  (-Y)  — equivalent to -90°
 *
 * All user-facing angles (member orientation, nodal/member load directions and
 * live-drawing readouts) use this convention. Store and display angles in
 * degrees; convert to radians only via these helpers.
 */
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

/** Convert degrees (0° right, 90° up, 180° left, 270°/−90° down) to radians. */
export function degreesToRadians(degrees: number): number {
  return degrees * DEG_TO_RAD;
}

/** Convert radians to degrees. */
export function radiansToDegrees(radians: number): number {
  return radians * RAD_TO_DEG;
}

/** Unit direction vector for an angle in degrees (0° right, 90° up, 270°/−90° down). */
export function angleToDirection(degrees: number): { x: number; y: number } {
  const radians = degreesToRadians(degrees);
  return { x: Math.cos(radians), y: Math.sin(radians) };
}

/**
 * Angle in degrees (CCW from +X, in (-180°, 180°]) for a direction vector.
 * 0° = right, 90° = up, ±180° = left, -90° = down.
 */
export function directionToAngle(x: number, y: number): number {
  return radiansToDegrees(Math.atan2(y, x));
}

/** Normalize an angle in degrees to [0°, 360°) (e.g. -90° → 270°). */
export function normalizeAngle(degrees: number): number {
  const normalized = degrees % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}
