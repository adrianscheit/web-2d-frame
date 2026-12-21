/**
 * Dense linear system solver (Gaussian elimination with partial pivoting).
 *
 * Used for the reduced free-DOF stiffness system K_ff · u_f = F_f.
 * Detects singular/ill-conditioned systems (mechanisms) and throws a
 * structured `SingularMatrixError` instead of returning NaN/Infinity.
 */
import type { Matrix } from "./matrix.ts";

export class SingularMatrixError extends Error {
  constructor(message = "Stiffness matrix is singular (mechanism or insufficient supports)") {
    super(message);
    this.name = "SingularMatrixError";
  }
}

/**
 * Solve A · x = b in place on copies of the inputs.
 * @throws SingularMatrixError when the matrix is singular or non-finite.
 */
export function solveLinearSystem(A: Matrix, b: readonly number[]): number[] {
  const n = A.length;
  if (n !== b.length) {
    throw new Error(`Linear system size mismatch: ${n} vs ${b.length}`);
  }
  if (n === 0) return [];

  // Work on copies so callers keep their matrices intact.
  const M = A.map((row) => row.slice());
  const rhs = b.slice();

  let scale = 0;
  for (const row of M) {
    for (const value of row) {
      if (!Number.isFinite(value)) throw new SingularMatrixError("Non-finite stiffness entry");
      scale = Math.max(scale, Math.abs(value));
    }
  }
  if (scale === 0) throw new SingularMatrixError();
  const tolerance = scale * 1e-12;

  for (let col = 0; col < n; col++) {
    // Partial pivoting: find the row with the largest absolute pivot.
    let pivotRow = col;
    let pivotAbs = Math.abs(M[col]![col]!);
    for (let row = col + 1; row < n; row++) {
      const candidate = Math.abs(M[row]![col]!);
      if (candidate > pivotAbs) {
        pivotAbs = candidate;
        pivotRow = row;
      }
    }
    if (pivotAbs <= tolerance) {
      throw new SingularMatrixError();
    }
    if (pivotRow !== col) {
      const tmpRow = M[col]!;
      M[col] = M[pivotRow]!;
      M[pivotRow] = tmpRow;
      const tmpRhs = rhs[col]!;
      rhs[col] = rhs[pivotRow]!;
      rhs[pivotRow] = tmpRhs;
    }

    const pivot = M[col]![col]!;
    const pivotRowData = M[col]!;
    for (let row = col + 1; row < n; row++) {
      const rowData = M[row]!;
      const factor = rowData[col]! / pivot;
      if (factor === 0) continue;
      rowData[col] = 0;
      for (let j = col + 1; j < n; j++) {
        rowData[j]! -= factor * pivotRowData[j]!;
      }
      rhs[row]! -= factor * rhs[col]!;
    }
  }

  // Back substitution.
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    const rowData = M[row]!;
    let sum = rhs[row]!;
    for (let j = row + 1; j < n; j++) sum -= rowData[j]! * x[j]!;
    const value = sum / rowData[row]!;
    if (!Number.isFinite(value)) throw new SingularMatrixError();
    x[row] = value;
  }
  return x;
}
