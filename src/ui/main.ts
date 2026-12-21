import "./styles.css";
import type { SolverRequest, SolverResponse } from "../solver/worker";

declare global {
  interface Window {
    __frame2d?: {
      webgl2: boolean;
      solverVersion: string | null;
    };
  }
}

const canvas = document.getElementById("viewport") as HTMLCanvasElement;
const workerStatus = document.getElementById("worker-status");

function initCanvas(): boolean {
  const gl = canvas.getContext("webgl2");
  if (!gl) {
    workerStatus?.replaceChildren("WebGL2 unavailable");
    return false;
  }

  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.973, 0.98, 0.988, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  resize();
  new ResizeObserver(resize).observe(canvas);
  return true;
}

const webgl2 = initCanvas();
window.__frame2d = { webgl2, solverVersion: null };

// The solver worker is bundled as a separate entry point at `./solver-worker.js`
// (see scripts/dev.ts and scripts/build.ts). Resolving it against
// document.baseURI keeps it working on localhost and under a GitHub Pages
// project subpath.
export function solverWorkerUrl(base: string = document.baseURI): URL {
  return new URL("./solver-worker.js", base);
}

let worker: Worker;
try {
  worker = new Worker(solverWorkerUrl(), { type: "module" });
} catch (error) {
  workerStatus?.replaceChildren(`Worker failed: ${String(error)}`);
  throw error;
}

worker.onmessage = (event: MessageEvent<SolverResponse>) => {
  const response = event.data;
  if (response.type === "pong") {
    if (window.__frame2d) window.__frame2d.solverVersion = response.solverVersion;
    workerStatus?.replaceChildren(`Solver worker v${response.solverVersion} ready`);
  }
};

worker.onerror = (event) => {
  workerStatus?.replaceChildren(`Worker error: ${event.message}`);
};

const ping: SolverRequest = { type: "ping" };
worker.postMessage(ping);

// Ribbon tab selection (minimal shell until the real ribbon is implemented).
for (const tab of document.querySelectorAll<HTMLButtonElement>(".ribbon__tab")) {
  tab.addEventListener("click", () => {
    for (const other of document.querySelectorAll<HTMLButtonElement>(".ribbon__tab")) {
      const active = other === tab;
      other.classList.toggle("is-active", active);
      other.setAttribute("aria-selected", String(active));
    }
  });
}
