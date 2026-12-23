# Frame2D — Browser-Based 2D Frame Editor and Simulator

A free, educational web application (TypeScript + WebGL2 + WebWorker) for designing and analyzing 2D frames statically. All calculations run locally in the browser — no backend, no installation, and ready for **GitHub Pages**.

> **Educational disclaimer:** Frame2D is built for learning structural mechanics, quick sketching, and building engineering intuition. Results and simplified Eurocode-inspired indicators (elastic utilization, basic deflection checks) are indicative only and **do not** replace certified structural design software. **No warranty or guarantee of any kind is given for the results or their accuracy** — use at your own risk; the author accepts no liability for any use of the outputs.

---

## MVP Features

* **Simplified Ribbon UI** (MS Word / Outlook style)
  * **File:** New, Load, Save, **Project Options** (display units + solver settings), separate **Materials** and **Sections** libraries, and **Import Materials/Sections** from another project JSON file. The privacy/disclaimer notice is shown in the startup welcome dialog (no cookies, no user data sent or saved — everything stays in the browser).
  * **Draw / Edit (merged):** grouped ribbon with **Beam / Member**, **Properties** (Material + Section defaults), **Support**, **Loads** (Nodal Load + Member Load), History (Undo / Redo), Edit (Move Node, Delete) and View (Zoom Fit, Snap). **Select** is the implicit default tool (no button needed): nodes are draggable by default, and panning always works with the middle mouse button, Space+drag or two-finger touch. Rigid groups are managed in the Properties panel. Every operation has a tooltip. Pressing **Esc** cancels any active tool/operation and returns to **Select**. The **Member** tool draws by dragging or by clicking the start point and then clicking the end point with a live preview (Esc cancels without drawing). Other tools act only on their valid targets: Support places on existing nodes or creates a new node at the clicked point (splitting a member when clicked mid-span), Nodal Load on nodes, Member Load on members, Move Node moves a selected node (or one clicked after activating the tool) to the next clicked point using the same node-first/grid snapping, and Delete removes nodes or members. Dropping or moving a node onto another node merges them.
  * **Always-on canvas aids:** grid, labels and loads are always displayed (no view toggles). Labels show validation status indicators (✓ / ⚠ / ✕) and each member shows a selectable material · section label instead of technical IDs; labels sit close to their member and wrap to multiple lines when long (e.g. indicative check results). On every ribbon tab the implicit default interaction is the same: **click** a node or member to select it, **drag a node** to move it, and **drag empty canvas** (or middle-drag / Space+drag / two-finger touch) to pan.
  * **Solver:** Run solver with progress modal. Gravity constant $g$ and member self-weight (enabled by default) are configured in **Project Options** and saved per project.
  * **Results:** Read-only view with always-visible reactions and a Diagrams selector: $N$, $T$, $M$, Displacement, Deformed Shape (default) or Indicative Checks (no "None" option). Displacement diagrams plot the exact Euler–Bernoulli elastic curve sampled along each member. Indicative check results (elastic stress, utilization, deflection vs. $L/250$) are printed directly in each member label as colorized multi-line text (green/red depending on pass/fail) — no dialog or table, and no technical member IDs. Educational only, not a full Eurocode design check. Clicking a member or node in Results selects it (with the same click-select / drag-pan behavior as Draw / Edit); the Properties panel then shows its computed results and member diagrams on top.
* **Properties panel (left side):** visible on **every ribbon tab** whenever a node or member is selected, and hidden when nothing is selected. It always uses the same Draw / Edit editable layout; editing a property from a read-only tab asks before clearing results and returns to Draw / Edit. When results exist, a **Result · Member** section is shown on top with summary values (max |N|/|T|/|M|/|δ|, end forces, indicative checks) and four inline diagrams (axial N, shear T, moment M, displacement) with min/max labels, axis positions (I / mid / J) and hover tooltips showing the sampled value; a selected node shows reactions, displacements and connected member-end forces. Members use a pair of **Material** and **Section** selectors, and display their editable load model (magnitude, angle, distribution). Selected nodes list their **Connected members** with editable angle inputs (changing an angle moves/rotates the member around the node). Rigid-group angles are display-only. Selected elements show properties (coordinates, support type, load magnitude/angle, delete/split actions) without technical IDs.
* **Supports & rigid groups:** supports are selectable and their type is editable in Properties. Clicking a rigid-group arc around a vertex shows that group's properties with member-end angles displayed read-only. A rigid group requires at least 2 members to exist, and each member end can belong to at most one rigid group at a node. Rigid groups are edited in the node Properties panel: add/remove individual member ends to/from groups, break groups, connect all, or create a rigid group from the non-rigid members when at least 2 exist.
* **Loads:** nodal loads have magnitude + angle; member loads have magnitude + angle + distribution (uniform / single-side triangular / reversed single-side triangular / symmetric triangular with peak at mid-span). All loads default to acting downward from the top. **Angle convention (whole app):** degrees measured counter-clockwise from +X — 0° = right, 90° = up, 180° = left, 270° = down (equivalent to -90°). Selecting a member and clicking Member Load opens its dialog immediately.
* **Node removal:** deleting a vertex removes its support and loads; any pair of collinear incident members with the same material and section is merged into one member, while every unpaired incident member is removed.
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
* **Materials & Sections Libraries (File tab)**
  * Expanded built-in **Materials** (S235/S275/S355/S420, C20/25–C40/50, glulam/timber, aluminium) and **Sections** (HEA, HEB, IPE, RHS, SHS, RECT concrete rectangles with many sizes, each with its shape).
  * Materials and sections are managed in separate dialogs: items referenced by members are marked **✓ used**, and built-in items can be edited (creating a marked **customized** project override, with an option to reset to the default). Project entries extend (**custom**) or override (**customized**) the built-in base library; saving embeds only the used built-ins plus all custom/customized project items, and custom/customized entries can be imported from another project file.
* **Strict SI Under the Hood**
  * Project JSON, domain model, and solver always use **SI base units** (`m`, `N`, `N·m`, `Pa`, `m/s²`). Display units are converted only in the UI presentation layer.
* **WebWorker Solver & Results Lifecycle**
  * Direct Stiffness Method for 2D frames with clean, unit-tested classes, self-weight, and mechanism detection.
  * Pauses the editor behind a progress dialog while solving.
  * Shows results directly after solving (no save prompt); opening a saved file that contains results jumps straight to Results view.
  * Modifying the model **or solver settings like gravity $g$ / self-weight in Project Options** asks for confirmation before clearing results.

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
  sections/            # built-in section type library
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
  ribbon.ts            # ribbon tabs and grouped buttons (File/Draw-Edit/Solver/Results)
  properties-panel.ts   # selection-aware properties panel (all tabs; results + diagrams on top)
  result-diagrams.ts    # inline SVG member diagrams (N, T, M, displacement) for the panel
  context-menu.ts       # right-click context menu
  dialogs.ts           # project options, solver settings, progress, save prompt
  load-dialogs.ts       # nodal / member load dialogs
  library-dialog.ts     # separate Materials and Sections library dialogs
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
