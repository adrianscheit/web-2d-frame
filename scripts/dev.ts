/**
 * Development server: Bun fullstack dev server with HMR for index.html + TS.
 * Usage: `bun run dev` (runs `bun --hot scripts/dev.ts`).
 *
 * Bun does not rewrite `new Worker(new URL("./worker.ts", import.meta.url))`
 * when bundling HTML, so the solver worker is bundled on demand and served at
 * `/solver-worker.js`.
 */
import index from "../index.html";

const port = Number(process.env.PORT ?? 3000);

async function bundleSolverWorker(): Promise<Response> {
  const result = await Bun.build({
    entrypoints: ["./src/solver/worker.ts"],
    target: "browser",
    format: "esm",
  });

  if (!result.success) {
    for (const log of result.logs) console.error(log);
    return new Response("Worker build failed", { status: 500 });
  }

  const output = result.outputs[0];
  if (!output) {
    return new Response("Worker build produced no output", { status: 500 });
  }

  return new Response(await output.text(), {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

const server = Bun.serve({
  port,
  development: true,
  routes: {
    "/": index,
    "/solver-worker.js": bundleSolverWorker,
  },
  fetch() {
    return new Response("Not found", { status: 404 });
  },
});

console.log(`Frame2D dev server running at ${server.url}`);
