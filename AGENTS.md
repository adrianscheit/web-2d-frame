# AGENTS.md — Agent & Contributor Guidelines

Working rules for AI agents and human contributors on **Frame2D**, a browser-based 2D frame editor and static structural simulator (TypeScript).

* User-facing feature reference: [`docs/FEATURES.md`](./docs/FEATURES.md)
* Setup, commands, CI and roadmap: [`README.md`](./README.md)

This file holds only rules, architecture and conventions — keep it that way.

## 1. Project Goals and Philosophy

* **Keep it simple (no overengineering):** prefer straightforward, readable code and minimal dependencies over clever abstractions.
* **100% client-side:** all calculations run in the browser; static output for **GitHub Pages**.
* **Education and UX over heavy FEM:** prioritize WebGL2 responsiveness, a clean CAD editor (adaptive grid, live dimensions) and readable $N, T, M$ / deflection diagrams.
* **Data ownership:** projects are explicitly versioned **JSON** files.

## 2. Units and Angles (Hard Rule)

* **JSON, domain model and solver are strictly SI:** `m`, `N`, `N·m`, `Pa`, `m²`, `m⁴`, $g$ in `m/s²`.
* **Presentation-only conversion:** display preferences (e.g. `m`, `cm`, `mm`, `in`, `kN`, `MPa`) are stored in project JSON and converted **only** in the UI layer.
* **Angle convention:** degrees counter-clockwise from +X (world +Y is up): **0° = right, 90° = up, 180° = left, 270° = down**. Use `src/core/model/angles.ts` for every angle ↔ vector/radian conversion.

## 3. Architecture and Hard Rules

```text
index.html               # app shell (ribbon + WebGL2 canvas + text overlay)
src/core/                # pure TypeScript (zero UI or WebGL dependencies)
  model/                 # domain types, results, angles, deformation, editing, quantities, families
  history.ts             # snapshot-based undo/redo history
  schema/schema.ts       # JSON validation, migration (schemaVersion), serialization
  materials/library.ts   # built-in material library
  sections/library.ts    # built-in section type library
  validator/validator.ts # live model validator
  checks/indicative.ts   # indicative Eurocode-inspired checks
  tests/                 # core unit tests
src/solver/              # Direct Stiffness Method for 2D frames
  element-stiffness.ts   # local 6×6 element stiffness
  transformation.ts      # coordinate transformation
  dof-map.ts             # global DOF mapping incl. rigid connection groups
  loads.ts               # consistent nodal loads & self-weight
  linear-system.ts       # Gaussian elimination + mechanism detection
  matrix.ts / errors.ts  # small matrix helpers and structured solver errors
  member-displacement.ts # exact Euler–Bernoulli elastic curve sampling
  analyze.ts             # solver orchestrator
  worker.ts              # WebWorker protocol (ping / solve / progress)
  tests/                 # solver unit tests
src/renderer/            # raw WebGL2 layer
  camera.ts              # pan/zoom + adaptive grid step
  grid.ts                # adaptive grid lines
  scene.ts               # pure scene builder (model + state → primitives)
  geometry.ts / primitives.ts
  gl-renderer.ts         # batched WebGL2 triangle renderer
  overlay.ts             # 2D canvas text overlay
  tests/                 # renderer unit tests
src/ui/                  # ribbon UI, modals, editor interactions, import/export
  main.ts                # app orchestrator
  editor.ts              # canvas interaction (draw/split/rigid arcs/pan/zoom)
  hit-test.ts            # canvas hit testing
  ribbon.ts              # ribbon tabs and grouped buttons
  properties-panel.ts    # selection-aware properties panel (all tabs; results on top)
  result-diagrams.ts     # inline SVG member diagrams (N, T, M, displacement)
  dialogs.ts             # project options, solver settings, progress, save prompt
  load-distributions.ts  # member load distribution helpers
  library-dialog.ts      # separate Materials and Sections library dialogs
  families-dialog.ts     # Families Manager (material + section + colour)
  quantities-dialog.ts   # derived quantity breakdown dialog
  welcome-dialog.ts      # startup welcome/privacy dialog
  modal.ts / dom.ts      # modal system and DOM helpers
  examples.ts            # built-in example projects
  units.ts               # presentation-only unit conversion
  io.ts                  # JSON file import/export
  styles.css             # UI styling
  tests/                 # UI unit tests
src/test/fixtures.ts     # shared test fixtures
scripts/                 # Bun dev server, static build, serve, project/example checker
e2e/                     # Playwright E2E specs (*.e2e.ts)
docs/FEATURES.md         # user-facing feature reference
```

### Hard Rules

1. **`src/core` and `src/solver` must not import UI or WebGL.**
2. **Calculations belong in a WebWorker.** While the solver runs, the editor pauses behind a progress modal dialog.
3. **Nodal supports only in MVP.** Do not implement linear/Winkler supports along members.

## 4. Domain Rules (Nodes, Splitting, Rigid Groups)

* **Splitting members:** connecting a member or support to the middle of an existing member splits it into two segments joined by a node; moving that node keeps both segments updated.
* **No orphan nodes:** nodes disappear automatically when their attached members are removed (unless explicitly needed while drawing).
* **Rigid connection groups:**
  * Model rigid connections as **groups of incident member ends** sharing one rotational DOF (e.g. `{A, B}` fixed together while `{C}` rotates freely), not a single boolean per node.
  * Each member end at a node belongs to **at most one** group (0 or 1); a group needs at least 2 members.
  * **Canvas GUI, no technical member IDs in dialogs:** groups are drawn as **arcs** around the node, created/edited/broken in the node Properties panel, and by dragging members onto members or arcs on the canvas.

## 5. Data Model (Families, Materials & Sections)

* **Family:** `id`, `materialId`, `sectionTypeId`, `color` (limited dark palette), optional `name`. Members reference `familyId` only; family labels are the optional name plus material and section. Names and unnamed material/section pairs must be unique; two families sharing material and section must have distinct custom names.
* **Material:** `id`, `name`, `standard`, `E`, `fy` or `fck`, `density`.
* **SectionType:** `id`, `name`, `shape` (`'I' | 'RHS' | 'RECT'`), `A`, `Iz`, `Wz`, `dimensions`.
* Built-in libraries are the base; project entries extend it (**custom**) or override a built-in id (**customized**). Saving embeds used built-ins plus all custom/customized items and all project families, dropping unused unmodified built-ins. Import accepts custom/customized entries plus families.

## 6. UI / UX Invariants

For the full interaction walkthrough see [`docs/FEATURES.md`](./docs/FEATURES.md). Rules that must not regress:

* **Ribbon tabs:** File / Draw-Edit / Results. Every control has a tooltip.
* **Implicit Select:** click-select and drag-pan (anywhere on the canvas, middle mouse, Space+drag, two-finger touch) work on **every** tab; dragging never moves nodes (use the Move Node tool, which stays active after each move). **Esc**, right-click and leaving the Draw / Edit tab cancel any active tool and return to Select; invalid clicks in a tool are ignored.
* **Always-on aids:** grid, labels and loads are always shown (no view toggles). Live dimensions show $L$, angle and distance to the nearest node/support.
* **Properties panel:** visible on every ribbon tab whenever a node or member is selected, hidden otherwise; always uses the same editable Draw/Edit layout. Editing from File/Results asks before clearing results and returns to Draw/Edit.
* **Results view:** reactions always visible; Diagrams selector offers $N$, $T$, $M$, Displacement, Deformed Shape (default) and Indicative Checks — no "None", no separate Reactions toggle. Indicative checks appear in member labels as colorized multi-line text (educational only, **not** a full Eurocode design check), with no dialog/table and no technical IDs.
* **Results lifecycle:** opening the Results tab without results runs the solver automatically (empty/invalid models stay unsolved without a modal); **Run Solver lives in the editor below Zoom Fit** and is hidden while results exist; show results directly after solving (no save prompt); a JSON file containing results opens directly in Results; modifying the model **or results-affecting solver settings (e.g. $g$)** asks for confirmation before clearing results. The last results-view options (diagram mode and deformation scale) are saved in `options.defaults` and preserved between solver runs.
* **Uniform editor:** the canvas behaves identically on every ribbon tab (selection, dragging, right-click = cancel/Esc, tools); model edits from File / Results ask before clearing results and return to Draw / Edit.
* **Modal dialogs:** dimmed backdrop, closed via `X` or backdrop click (Welcome, Material/Section libraries, Load dialogs, Project Options, Solver Progress).
* **Adaptive grid & validator:** grid spacing scales with zoom (`0.1 / 0.2 / 0.5 / 1 / 2 / 5 …`) with a separate **Snap** toggle; the live validator surfaces issues (dangling ends, missing supports, mechanisms) directly in the editor.

## 7. FEM Solver Guidelines

* Clean, focused, unit-tested classes (element stiffness, transformation, assembly, boundary conditions, rigid-group DOF mapping, post-processing).
* Support member end releases/hinges via node rigid-group mapping and self-weight using configurable $g$.
* Detect mechanisms / singular stiffness matrices and return structured errors instead of `NaN` or `Infinity`.

## 8. Tooling & Testing

* **Bun-first, single builder:** Bun for packages, scripts, dev server and unit tests. If `bun build` hits static-bundling limits (e.g. WebWorker assets), switch **entirely** to one alternative — never maintain two builders.
* **Tests:** unit tests co-located under `src/**/tests` (`bun run test`); Playwright E2E in `e2e/` against `bun run dev` / `serve` / `start` (`bun run test:e2e`); `bun run test:all` runs everything.
* **Language:** English is the only UI language in MVP.
* **Communication:** BLUF, short answers where possible.

## 9. Eurocode Scope & Disclaimer

* Only simple indicative checks (basic elastic stress/utilization, deflection like $L/250$).
* Always state in UI and docs that this is an educational tool and **not** a full Eurocode design check.

## 10. Out of Scope for MVP

* Cloud sync (Google Drive / OneDrive / Dropbox) and Cloudflare backend integration.
* Non-uniform/trapezoidal distributed loads beyond MVP scope.
