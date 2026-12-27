# Frame2D — Browser-Based 2D Frame Editor and Simulator

A free, educational web application (TypeScript + WebGL2 + WebWorker) for designing and statically analyzing 2D frames. All calculations run locally in the browser — no backend, no installation, and ready for **GitHub Pages**.

> **Educational disclaimer:** Frame2D is built for learning structural mechanics, quick sketching, and building engineering intuition. Results and simplified Eurocode-inspired indicators (elastic utilization, basic deflection checks) are indicative only and **do not** replace certified structural design software. **No warranty or guarantee of any kind is given for the results or their accuracy** — use at your own risk; the author accepts no liability for any use of the outputs.

## Highlights

* **Ribbon UI** (MS Word / Outlook style): File, Draw / Edit and Results tabs with a selection-aware Properties panel on every tab. Opening Results without results runs the solver automatically; Run Solver lives in the editor below Zoom Fit and is hidden while results exist.
* **WebGL2 CAD editor:** smooth pan/zoom, adaptive grid, snapping, live dimensions, right-click to cancel, undo/redo.
* **Modeling:** members, pin/roller/fixed supports, nodal and member loads (uniform/triangular), automatic member splitting, rigid connection groups.
* **Libraries:** built-in steel, concrete, timber and aluminium materials plus HEA/HEB/IPE/RHS/SHS/RECT sections, with editable and importable project overrides.
* **Solver:** Direct Stiffness Method in a WebWorker with self-weight, configurable gravity $g$ and mechanism detection.
* **Results:** reactions, $N$/$T$/$M$, displacement, deformed shape and indicative-check diagrams, plus inline result diagrams in the Properties panel.
* **Strict SI under the hood**, with display-unit conversion only in the UI; versioned, self-contained JSON project files.

Full feature reference: [`docs/FEATURES.md`](./docs/FEATURES.md).

## Quick Start

Prerequisite: [Bun](https://bun.sh/) (packages, scripts, dev server, build and unit tests).

```bash
bun install                       # install dependencies
bunx playwright install chromium  # one-time browser download for E2E tests

bun run dev                       # dev server with HMR at http://localhost:3000
bun run build                     # static production build into dist/
bun run serve                     # serve dist/ at http://localhost:4173

bun run typecheck                 # tsc --noEmit
bun run test                      # unit tests (bun test)
bun run test:e2e                  # Playwright E2E tests against the dev server
bun run test:all                  # typecheck + unit + E2E

bun run check-examples            # check built-in examples (validator, solver, checks)
bun run check-examples file.json  # check one or more saved project JSON files
```

## Tech Stack

* **Language:** TypeScript (English UI)
* **Rendering:** Raw WebGL2 (minimal dependencies)
* **Compute:** WebWorker (pure TypeScript)
* **Tooling:** Bun — single-builder policy for GitHub Pages static output
* **Testing:** Unit tests (`bun test`) + Playwright E2E tests

## Project Structure

```text
index.html   # app shell (ribbon + WebGL2 canvas + text overlay)
src/core/    # pure TypeScript domain model, schema, libraries, validator, checks
src/solver/  # direct stiffness solver classes + WebWorker entry
src/renderer/# raw WebGL2 rendering (camera, grid, scene, overlay)
src/ui/      # ribbon, editor interactions, properties panel, dialogs, IO
scripts/     # Bun dev server, static build, serve, project/example checker
e2e/         # Playwright E2E specs
docs/        # feature and theory reference
```

Module-by-module layout, architecture rules and coding conventions: [`AGENTS.md`](./AGENTS.md).

## Roadmap

* \[x\] **v0.1 — Core & Solver:** SI domain model, rigid-group DOF solver classes, WebWorker + unit tests.
* \[x\] **v0.2 — WebGL2 Editor & Ribbon:** Adaptive grid, live dimensions, member splitting, canvas rigid-group arcs, modal dialogs, validator.
* \[x\] **v0.3 — Results & Files:** Results view, $N/T/M$ diagrams, deformation scaling, `*_solved_<timestamp>.json` flow, Playwright E2E tests.
* \[ \] **Post-MVP:** Cloud sync (Google Drive / OneDrive / Dropbox / Cloudflare free tier).

## CI & Deployment

GitHub Actions (`.github/workflows/ci-cd.yml`) runs on every push/PR to `main`:

1. **Test** — `bun run typecheck`, `bun test`, and Playwright E2E tests (Chromium).
2. **Build** — `bun run build` with Bun, uploading `dist/` as the Pages artifact.
3. **Deploy** — on pushes to `main` only, deploys the artifact to **GitHub Pages** via `actions/deploy-pages`.

One-time setup: set **Settings → Pages → Source** to **GitHub Actions**. All jobs use the low-energy **`ubuntu-slim`** runner (1 vCPU, public repositories) with a 15-minute limit.

**Dependabot** (`.github/dependabot.yml`) checks weekly for Bun package (`package.json` / `bun.lock`) and GitHub Actions updates, opening grouped PRs that run the same test/build checks (deploy only on `main` pushes).

## Documentation

* [`docs/FEATURES.md`](./docs/FEATURES.md) — detailed user-facing feature reference.
* [`docs/THEORY.md`](./docs/THEORY.md) — short theory reference: conventions, solver equations, elastic curve sampling and indicative checks.
* [`AGENTS.md`](./AGENTS.md) — architecture, SI unit rules, UI/UX invariants, and agent/contributor guidelines.
* [`LICENSE`](./LICENSE) — GPL-3.0-or-later.
