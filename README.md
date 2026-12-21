# Frame2D — Browser-Based 2D Frame Editor and Simulator

A free, educational web application (TypeScript + WebGL2 + WebWorker) for designing and analyzing 2D frames statically. All calculations run locally in the browser — no backend, no installation, and ready for **GitHub Pages**.

> **Educational disclaimer:** Frame2D is built for learning structural mechanics, quick sketching, and building engineering intuition. Results and simplified Eurocode-inspired indicators (elastic utilization, basic deflection checks) are indicative only and **do not** replace certified structural design software. **No warranty or guarantee of any kind is given for the results or their accuracy** — use at your own risk; the author accepts no liability for any use of the outputs.

---

## MVP Features

* **Simplified Ribbon UI** (MS Word / Outlook style)
  * **File:** New, Load, Save, **Project Options** (modal dialog for display units such as `m`, `mm`, `in`), and the privacy/disclaimer notice (no cookies, no user data sent or saved — everything stays in the browser).
  * **Draw / Edit (merged):** Select, Pan, **Move Node**, Member, Support, Nodal Load, Member Load, Rigid Group, Undo / Redo (also `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`), Delete Selected, Zoom Fit, Material & Family Library, Family Config, and view toggles.
  * **Solver:** Run solver with progress modal, **Solver Settings** (configurable gravity constant $g$ for self-weight).
  * **Results:** Read-only view for deformed shape, reactions, $N/T/M$ diagrams, and indicative checks.
* **Properties panel** (right side): shows **Default (new elements)** when nothing is selected, and switches to the full editable properties of the selected node, member, support or load (coordinates, support kind, material/section, UDL, load values, delete/split actions). Default vs selected states are visually distinct (badge + accent border).
* **Fully editable elements:** nodes (drag/coordinates/support/loads), members (material/section/UDL/split/delete), supports (change kind, remove, **drag to move** to another node or mid-span), loads (select, edit, delete), rigid groups (drag/arc/break).
* **Right-click context menu** on the canvas:
  * Empty space: draw member from here, add pin/roller/fixed support here, add nodal load here, add node here.
  * Node: set/remove support, add nodal load, move node, draw member from here, delete node.
  * Support: change kind, remove support, move support, delete node.
  * Member: add uniform load, split here, delete member.
  * Load: edit load, delete load.
  * Rigid arc: break rigid group, delete node.
  * Always: Undo / Redo / Zoom fit.
* **Loads are selectable** and uniform member loads are drawn with a **transparent rectangle** in addition to the arrows.
* **Undo / Redo history** for all model edits (snapshot-based, bounded to 100 steps).
* **Finer adaptive grid:** more intermediate spacing steps (0.1 / 0.2 / 0.5 / 1 / 2 / 5 …) with a smaller screen threshold, so the grid is denser at every zoom level.
* **WebGL2 CAD Editor**
  * Smooth pan and zoom with an **adaptive grid** (spacing scales with zoom) and optional snapping.
  * Live dimensions while drawing (length $L$, angle, distance to nearest node/support).
  * Live validator highlighting issues directly in the editor (e.g., dangling ends, mechanisms).
* **Nodes & Rigid Connection Groups**
  * Connecting a member or support mid-span automatically **splits the member** at a new node.
  * Define independent **rigid connection groups** per node right on the canvas:
    * Rigidly connected members are visually joined by an **arc** around the node.
    * Hover an arc to highlight its group; drag a member to another member to create a group; drag a member onto an arc to join that group.
* **"Families" Library**
  * Clear separation between **Material** (`S235`, `S355`, `C25/30`, etc.) and **Family → Section Type** (`HEA`, `RHS`, concrete rectangle).
  * Used and custom materials/families are embedded inside the project JSON so they can be reused or imported across projects.
* **Strict SI Under the Hood**
  * Project JSON, domain model, and solver always use **SI base units** (`m`, `N`, `N·m`, `Pa`, `m/s²`). Display units are converted only in the UI presentation layer.
* **WebWorker Solver & Results Lifecycle**
  * Direct Stiffness Method for 2D frames with clean, unit-tested classes, self-weight, and mechanism detection.
  * Pauses the editor behind a progress dialog while solving.
  * Prompts to save solved projects as `*_solved_<timestamp>.json`; opening a solved file jumps straight to Results view.
  * Modifying the model **or solver settings like gravity $g$** asks for confirmation before clearing results.

---

## Tech Stack

* **Language:** TypeScript (English UI)
* **Rendering:** Raw WebGL2 (minimal dependencies)
* **Compute:** WebWorker (pure TypeScript)
* **Tooling:** Bun (packages, local server, `bun test`) — single-builder policy for GitHub Pages static output
* **Testing:** Unit tests for solver classes (`bun test`) + simple Playwright E2E tests against `bun run dev/serve/start`

---

## Roadmap

* \[x\] **v0.1 — Core & Solver:** SI domain model, rigid-group DOF solver classes, WebWorker + unit tests.
* \[x\] **v0.2 — WebGL2 Editor & Ribbon:** Adaptive grid, live dimensions, member splitting, canvas rigid-group arcs, modal dialogs, validator.
* \[x\] **v0.3 — Results & Files:** Read-only Results view, $N/T/M$ diagrams, deformation scaling, `*_solved_<timestamp>.json` flow, Playwright E2E tests.
* \[ \] **Post-MVP:** Cloud sync (Google Drive / OneDrive / Dropbox / Cloudflare free tier).

---

## Working with This Repository

### Prerequisites

* [Bun](https://bun.sh/) (used for packages, scripts, dev server, build, and unit tests)

### Quick Start

```bash
bun install                    # install dependencies
bunx playwright install chromium  # one-time browser download for E2E tests

bun run dev                    # dev server with HMR at http://localhost:3000
bun run build                  # static production build into dist/
bun run serve                  # serve dist/ at http://localhost:4173

bun run typecheck              # tsc --noEmit
bun run test                   # unit tests (bun test)
bun run test:e2e               # Playwright E2E tests against the dev server
bun run test:all               # typecheck + unit + E2E
```

### Project Layout

```text
index.html             # app shell (ribbon + WebGL2 canvas + text overlay)
src/core/              # pure TypeScript (no UI/WebGL)
  model/               # SI domain types, results types, editing operations
  history.ts           # snapshot-based undo/redo history
  schema/              # JSON validation, migration, serialization
  materials/           # built-in material library
  families/            # built-in family → section type library
  validator/           # live model validator
  checks/              # indicative Eurocode-inspired checks
src/solver/            # direct stiffness solver classes, worker entry, unit tests
  element-stiffness.ts  # local 6×6 element stiffness
  transformation.ts    # coordinate transformation
  dof-map.ts            # global DOF mapping incl. rigid connection groups
  loads.ts             # consistent nodal loads & self-weight
  linear-system.ts      # Gaussian elimination + mechanism detection
  analyze.ts           # solver orchestrator
  worker.ts            # WebWorker protocol (ping / solve / progress)
src/renderer/          # raw WebGL2 layer
  camera.ts            # pan/zoom + adaptive grid step
  grid.ts              # adaptive grid lines
  scene.ts             # pure scene builder (model + state → primitives)
  gl-renderer.ts        # batched WebGL2 triangle renderer
  overlay.ts           # 2D canvas text overlay
src/ui/                # ribbon UI, modals, editor interactions, import/export
  main.ts              # app orchestrator
  editor.ts            # canvas interaction (draw/split/rigid arcs/pan/zoom)
  ribbon.ts            # ribbon tabs and buttons (File/Draw-Edit/Solver/Results)
  properties-panel.ts   # selection-aware properties panel (default vs selected)
  context-menu.ts       # right-click context menu
  dialogs.ts           # project options, solver settings, progress, save prompt
  load-dialogs.ts       # nodal / member load dialogs
  library-dialog.ts     # material & family library dialog
  modal.ts / dom.ts    # modal system and DOM helpers
  units.ts             # presentation-only unit conversion
  io.ts                # JSON file import/export
scripts/dev.ts         # Bun dev server (bundles app + solver worker)
scripts/build.ts       # single-builder static output for GitHub Pages
scripts/serve.ts       # serves dist/
e2e/                   # Playwright E2E specs (`*.e2e.ts`)
```

### Continuous Integration & Deployment

GitHub Actions (`.github/workflows/ci-cd.yml`) runs on every push/PR to `main`:

1. **Test** — `bun run typecheck`, `bun test`, and Playwright E2E tests (Chromium).
2. **Build** — `bun run build` with Bun, uploading `dist/` as the Pages artifact.
3. **Deploy** — on pushes to `main` only, deploys the artifact to **GitHub Pages** via `actions/deploy-pages`.

One-time setup: in the repository settings, open **Settings → Pages** and set **Source** to **GitHub Actions**.

**Dependabot** (`.github/dependabot.yml`) checks weekly for updates to Bun packages (`package.json` / `bun.lock`) and GitHub Actions workflow versions, opening grouped PRs. Those PRs trigger the `pull_request` event, so typecheck, unit tests, E2E, and build run automatically on every Dependabot PR (deploy only happens on `main` pushes).

All jobs run on the low-energy **`ubuntu-slim`** runner (1 vCPU, for public repositories), with a 15-minute job limit per job.

See [`AGENTIC.md`](./AGENTIC.md) for architecture rules, SI unit conventions, rigid-group canvas UX, Ribbon structure, and testing guidelines.

## License

[LICENSE](./LICENSE)
