/// <reference lib="webworker" />
/**
 * WebWorker entry point for the Frame2D direct stiffness solver.
 *
 * The solver always runs off the main thread so the editor can freeze behind
 * a progress modal while solving (AGENTIC.md §3).
 *
 * For now this worker only implements a `ping` health check that the UI and
 * the E2E smoke test use to verify the worker pipeline end-to-end.
 */

export type SolverRequest = { type: "ping" };
export type SolverResponse = { type: "pong"; solverVersion: string };

export const SOLVER_VERSION = "0.1.0";

self.onmessage = (event: MessageEvent<SolverRequest>) => {
  const request = event.data;

  if (request.type === "ping") {
    const response: SolverResponse = { type: "pong", solverVersion: SOLVER_VERSION };
    self.postMessage(response);
  }
};
