/**
 * Serves the static production build from `dist/` (run `bun run build` first).
 * Usage: `bun run serve` (alias of `bun run start`).
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const distDir = resolve("./dist");
if (!existsSync(resolve(distDir, "index.html"))) {
  console.error("dist/index.html not found. Run `bun run build` first.");
  process.exit(1);
}

const port = Number(process.env.PORT ?? 4173);

const server = Bun.serve({
  port,
  fetch(request) {
    const url = new URL(request.url);
    const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
    const filePath = resolve(distDir, `.${pathname}`);
    if (!filePath.startsWith(distDir)) {
      return new Response("Forbidden", { status: 403 });
    }
    const file = Bun.file(filePath);
    return new Response(file);
  },
});

console.log(`Serving dist/ at ${server.url}`);
