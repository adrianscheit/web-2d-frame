/**
 * Coordinate transformation for a 2D frame element.
 *
 * Local DOFs: [u_i, v_i, θ_i, u_j, v_j, θ_j].
 * `T` maps global displacements to local displacements: u_local = T · u_global.
 */
import type { Matrix6 } from "./element-stiffness.ts";
import { multiply, transpose, type Matrix } from "./matrix.ts";

export interface ElementGeometry {
  /** Element length, SI: m */
  L: number;
  /** cos(α) */
  c: number;
  /** sin(α) */
  s: number;
  /** 6×6 transformation matrix (local = T · global) */
  T: Matrix6;
}

export function elementGeometry(
  xi: number,
  yi: number,
  xj: number,
  yj: number,
): ElementGeometry {
  const dx = xj - xi;
  const dy = yj - yi;
  const L = Math.hypot(dx, dy);
  if (!(L > 0)) {
    throw new Error(`Element length must be positive, got ${L}`);
  }
  const c = dx / L;
  const s = dy / L;
  const T: Matrix6 = [
    [c, s, 0, 0, 0, 0],
    [-s, c, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 0],
    [0, 0, 0, c, s, 0],
    [0, 0, 0, -s, c, 0],
    [0, 0, 0, 0, 0, 1],
  ];
  return { L, c, s, T };
}

/** Global element stiffness: k_global = Tᵀ · k_local · T. */
export function globalElementStiffness(kLocal: Matrix6, T: Matrix6): Matrix6 {
  const result = multiply(multiply(transpose(T as Matrix), kLocal as Matrix), T as Matrix);
  return result as Matrix6;
}

/** Transform a local 6-vector to global coordinates: f_global = Tᵀ · f_local. */
export function localToGlobalVector(fLocal: readonly number[], T: Matrix6): number[] {
  const Tt = transpose(T as Matrix);
  const out = new Array<number>(6).fill(0);
  for (let i = 0; i < 6; i++) {
    let sum = 0;
    for (let j = 0; j < 6; j++) sum += Tt[i]![j]! * fLocal[j]!;
    out[i] = sum;
  }
  return out;
}

/** Transform a global 6-vector to local coordinates: f_local = T · f_global. */
export function globalToLocalVector(fGlobal: readonly number[], T: Matrix6): number[] {
  const out = new Array<number>(6).fill(0);
  for (let i = 0; i < 6; i++) {
    let sum = 0;
    for (let j = 0; j < 6; j++) sum += T[i]![j]! * fGlobal[j]!;
    out[i] = sum;
  }
  return out;
}
