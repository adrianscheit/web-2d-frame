/** Structured solver errors (never return NaN/Infinity to the UI). */
export type SolverErrorCode = "INVALID_MODEL" | "MECHANISM" | "NUMERICAL";

export class SolverError extends Error {
  constructor(
    readonly code: SolverErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SolverError";
  }
}
