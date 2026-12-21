/// <reference lib="webworker" />
/**
 * WebWorker entry point for the Frame2D direct stiffness solver.
 *
 * The solver always runs off the main thread so the editor can pause behind a
 * progress modal while solving (AGENTIC.md §3).
 */
import type { Project } from "../core/model/types.ts";
import type { SolverResult } from "../core/model/results.ts";
import { analyzeProject } from "./analyze.ts";
import { SolverError } from "./errors.ts";
import { SOLVER_VERSION } from "./version.ts";

export type SolverRequest =
  | { type: "ping" }
  | { type: "solve"; requestId: string; project: Project };

export type SolverResponse =
  | { type: "pong"; solverVersion: string }
  | { type: "progress"; requestId: string; progress: number; stage: string }
  | { type: "result"; requestId: string; result: SolverResult }
  | { type: "error"; requestId: string; code: string; message: string };

export { SOLVER_VERSION };

self.onmessage = (event: MessageEvent<SolverRequest>) => {
  const request = event.data;

  if (request.type === "ping") {
    const response: SolverResponse = { type: "pong", solverVersion: SOLVER_VERSION };
    self.postMessage(response);
    return;
  }

  if (request.type === "solve") {
    const { requestId, project } = request;
    try {
      const result = analyzeProject(project, (progress, stage) => {
        const response: SolverResponse = { type: "progress", requestId, progress, stage };
        self.postMessage(response);
      });
      const response: SolverResponse = { type: "result", requestId, result };
      self.postMessage(response);
    } catch (error) {
      const code = error instanceof SolverError ? error.code : "UNKNOWN";
      const message = error instanceof Error ? error.message : String(error);
      const response: SolverResponse = { type: "error", requestId, code, message };
      self.postMessage(response);
    }
  }
};
