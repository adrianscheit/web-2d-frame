/**
 * Small dense matrix helpers for the direct stiffness solver.
 * Matrices are plain row-major number[][]; sizes are small (6×6 elements,
 * global system solved by Gaussian elimination).
 */

export type Matrix = number[][];

export function zeros(rows: number, cols: number): Matrix {
  return Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
}

export function identity(n: number): Matrix {
  const m = zeros(n, n);
  for (let i = 0; i < n; i++) m[i]![i] = 1;
  return m;
}

export function transpose(a: Matrix): Matrix {
  const rows = a.length;
  const cols = rows > 0 ? a[0]!.length : 0;
  const out = zeros(cols, rows);
  for (let i = 0; i < rows; i++) {
    const row = a[i]!;
    for (let j = 0; j < cols; j++) out[j]![i] = row[j]!;
  }
  return out;
}

export function multiply(a: Matrix, b: Matrix): Matrix {
  const n = a.length;
  const k = b.length;
  const m = k > 0 ? b[0]!.length : 0;
  if (n > 0 && a[0]!.length !== k) {
    throw new Error(`Matrix dimension mismatch: ${a[0]!.length} vs ${k}`);
  }
  const out = zeros(n, m);
  for (let i = 0; i < n; i++) {
    const ai = a[i]!;
    const oi = out[i]!;
    for (let p = 0; p < k; p++) {
      const aip = ai[p]!;
      if (aip === 0) continue;
      const bp = b[p]!;
      for (let j = 0; j < m; j++) oi[j]! += aip * bp[j]!;
    }
  }
  return out;
}

export function matVec(a: Matrix, x: readonly number[]): number[] {
  const out = new Array<number>(a.length).fill(0);
  for (let i = 0; i < a.length; i++) {
    const row = a[i]!;
    let sum = 0;
    for (let j = 0; j < row.length; j++) sum += row[j]! * (x[j] ?? 0);
    out[i] = sum;
  }
  return out;
}

export function addInPlace(target: Matrix, source: Matrix): void {
  for (let i = 0; i < target.length; i++) {
    const t = target[i]!;
    const s = source[i]!;
    for (let j = 0; j < t.length; j++) t[j]! += s[j]!;
  }
}
