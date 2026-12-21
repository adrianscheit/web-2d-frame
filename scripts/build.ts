/**
 * Static production build for GitHub Pages (single-builder policy: Bun).
 * Output goes to `dist/`.
 */
import { rm } from "node:fs/promises";

const outdir = "./dist";
await rm(outdir, { recursive: true, force: true });

const builds = [
  Bun.build({
    entrypoints: ["./index.html"],
    outdir,
    target: "browser",
    minify: true,
    sourcemap: "linked",
  }),
  // The solver worker is a separate bundle; the app resolves it at
  // `./solver-worker.js` relative to the deployment root.
  Bun.build({
    entrypoints: ["./src/solver/worker.ts"],
    outdir,
    target: "browser",
    format: "esm",
    minify: true,
    sourcemap: "linked",
    naming: "solver-worker.[ext]",
  }),
];

let outputCount = 0;
for (const result of await Promise.all(builds)) {
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  outputCount += result.outputs.length;
}

console.log(`Built ${outputCount} files into ${outdir}/`);
