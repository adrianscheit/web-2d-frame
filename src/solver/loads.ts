/**
 * Consistent nodal loads for member distributed loads (strict SI).
 *
 * A uniform load is given in global +Y (`qyGlobal`, N/m). It is decomposed
 * into local axial/transverse components and converted to the consistent
 * 6-DOF nodal load vector for an Euler–Bernoulli frame element.
 */

/** Decompose a global-Y uniform load into local (axial, transverse) components. */
export function udlLocalComponents(
  qyGlobal: number,
  c: number,
  s: number,
): { qx: number; qy: number } {
  return { qx: qyGlobal * s, qy: qyGlobal * c };
}

/**
 * Consistent local nodal load vector for uniform local loads.
 * DOF order: [u_i, v_i, θ_i, u_j, v_j, θ_j].
 */
export function localEquivalentLoads(qx: number, qy: number, L: number): number[] {
  const ql = qy * L * L;
  return [
    (qx * L) / 2,
    (qy * L) / 2,
    ql / 12,
    (qx * L) / 2,
    (qy * L) / 2,
    -ql / 12,
  ];
}

/** Self-weight uniform load in global Y (N/m, negative = downward). */
export function selfWeightQy(density: number, area: number, g: number): number {
  return -density * area * g;
}
