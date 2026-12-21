/**
 * Local stiffness matrix for a 2D Euler–Bernoulli frame element.
 *
 * DOF order: [u_i, v_i, θ_i, u_j, v_j, θ_j].
 * All inputs are SI (E in Pa, A in m², Iz in m⁴, L in m); output is in
 * N/m, N·rad, N·m/m, N·m etc. (strict SI under the hood).
 */

export interface FrameElementProps {
  /** Young's modulus, SI: Pa */
  E: number;
  /** Cross-sectional area, SI: m² */
  A: number;
  /** Second moment of area about z, SI: m⁴ */
  Iz: number;
  /** Element length, SI: m */
  L: number;
}

export type Matrix6 = [
  [number, number, number, number, number, number],
  [number, number, number, number, number, number],
  [number, number, number, number, number, number],
  [number, number, number, number, number, number],
  [number, number, number, number, number, number],
  [number, number, number, number, number, number],
];

export function localElementStiffness({ E, A, Iz, L }: FrameElementProps): Matrix6 {
  if (!(L > 0)) {
    throw new Error(`Element length must be positive, got ${L}`);
  }

  const ea = (E * A) / L;
  const ei = E * Iz;
  const l2 = L * L;
  const l3 = l2 * L;

  const k12 = (12 * ei) / l3;
  const k6 = (6 * ei) / l2;
  const k4 = (4 * ei) / L;
  const k2 = (2 * ei) / L;

  return [
    [ea, 0, 0, -ea, 0, 0],
    [0, k12, k6, 0, -k12, k6],
    [0, k6, k4, 0, -k6, k2],
    [-ea, 0, 0, ea, 0, 0],
    [0, -k12, -k6, 0, k12, -k6],
    [0, k6, k2, 0, -k6, k4],
  ];
}
