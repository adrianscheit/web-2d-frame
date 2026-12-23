# AGENTIC.md — AI Guidelines and Project Architecture

This file defines working rules for AI agents (and human contributors) developing **Frame2D** — a browser-based 2D frame editor and static structural simulator written in TypeScript.

## 1. Project Goals and Philosophy

* **Keep it simple (no overengineering):** This is already an ambitious engineering project. Prefer straightforward, readable code and minimal dependencies over clever abstractions.
* **100% client-side:** All structural calculations run in the browser (no backend). Deploys cleanly as static files to **GitHub Pages**.
* **Education and UX over heavy FEM:** Prioritize responsiveness (WebGL2), a clean CAD editor with an adaptive grid, live dimensioning, and readable internal force diagrams ($N, T, M$, deflections).
* **Data ownership:** Projects are saved and loaded as explicitly versioned **JSON** files.

## 2. Units Rule (Strict SI Under the Hood)

* **JSON, domain model, and solver are strictly SI:** lengths in `m`, forces in `N`, moments in `N·m`, stresses/moduli in `Pa`, areas in `m²`, moments of inertia in `m⁴`, gravity $g$ in `m/s²`.
* **Presentation-only conversion:** The project JSON stores user display preferences (e.g., `m`, `mm`, `in`, `kN`, `MPa`), and conversion happens **only** in the UI presentation layer. This minimizes unit-conversion bugs inside the solver.
* **Angle convention:** All angles are degrees measured counter-clockwise from +X (world +Y is up): **0° = right, 90° = up, 180° = left, 270° = down (equivalent to -90°)**. Use the helpers in `src/core/model/angles.ts` for every conversion between angles and direction vectors/radians.

## 3. Architecture and Separation of Concerns

```text
src/
├── core/          # Pure TypeScript (zero UI or WebGL dependencies)
│   ├── model/     # Domain types: Node, Member, Support, Load, Material, SectionType, RigidGroup
│   ├── schema/    # JSON validation and migration (schemaVersion)
│   ├── sections/  # Built-in section types (shape, A, Iz, Wz)
│   ├── materials/ # Basic materials (e.g., S235, S355, C25/30)
│   └── validator/ # Live model validator (dangling members, unsupported islands, etc.)
├── solver/        # Direct Stiffness Method for 2D frames (clean, unit-tested classes)
│   ├── worker.ts  # WebWorker entry point with progress reporting
│   └── tests/     # Thorough unit tests against analytical formulas
├── renderer/      # Raw WebGL2 layer (adaptive grid, members, supports, rigid arcs, diagrams)
└── ui/            # Simplified Ribbon UI, modal dialogs, JSON import/export
```

### Hard Rules

1. **`src/core` and `src/solver` must not import UI or WebGL.**
2. **Calculations belong in a WebWorker.** While the solver runs, the editor pauses behind a progress modal dialog.
3. **Nodal supports only in MVP.** Do not implement linear/Winkler supports along members.

## 4. Domain Rules (Nodes, Splitting, and Rigid Connection Groups)

* **Splitting members:** Connecting a member or support to the middle of an existing member splits it into two segments connected by a node. Moving that node keeps both attached segments updated.
* **No orphan nodes:** Nodes disappear automatically when their attached members are removed (unless explicitly needed while drawing).
* **Rigid connection groups (beyond simple pin/fixed):**
  * Instead of a single boolean per node, a node stores **rigid connection groups** — subsets of incident member ends that share the same rotational degree of freedom (e.g., `{A, B}` fixed together while `{C}` rotates freely, or `{A, B, C}` and `{D, E}` as two independent rigid groups).
  * **Direct canvas GUI (do not expose technical member IDs in dialogs):**
    * Rigidly connected members at a node are visually linked by an **arc** around the node.
    * Selecting a node shows its connected members and rigid groups in the Properties panel, where groups can be created, edited and broken.
    * Each member end at a node can belong to at most one rigid group (0 or 1).

## 5. Data Model (Materials & Sections)

* **Material** (`id`, `name`, `standard`, `E`, `fy` or `fck`, `density`)
* **SectionType** (`id`, `name`, `shape`: `'I' | 'RHS' | 'RECT'`, `A`, `Iz`, `Wz`, `dimensions`)
* Built-in libraries are the base. Project entries either extend the base (custom) or override a built-in id (customized, marked in the dialogs). The project JSON embeds used built-ins and keeps all custom/customized project items; unused unmodified built-in copies are dropped on save. Materials and sections can be imported from another project JSON file (custom/customized entries only). There is no "family" grouping concept.

## 6. UI / UX Guidelines

* **Simplified Ribbon menu** (MS Word/Outlook style):
  * **File:** New, Load, Save, **Project Options** (display units, gravity constant $g$, and self-weight toggle — enabled by default and saved per project), separate **Materials** and **Sections** library dialogs (used items marked, built-in items editable as customized overrides), and **Import Materials/Sections** from another project file.
  * **Draw / Edit:** implicit Select default (nodes draggable by default; pan via middle mouse/Space/two-finger touch), Members (drag or click-click with live preview), Properties (Material + Section defaults, connected members with editable angles at nodes, read-only rigid-group angles, rigid-group editing), Support (existing nodes, or creates a new node at the clicked point), Loads (nodal on nodes and member loads on members, with angle/distribution), history, view. Grid/labels/loads are always shown; Esc cancels and returns to Select; invalid clicks in a tool are ignored. Nodes are dragged in Select; the **Move Node** Edit tool moves a selected node (or one clicked after activating the tool) to the next clicked point, snapping to existing nodes first and then the grid; dropping/moving a node onto another node merges them.
  * **Solver:** Run solver and progress modal.
  * **Results:** Reactions are always visible with results. The Diagrams selector offers $N$, $T$, $M$, Displacement, Deformed Shape (default) and Indicative Checks (there is no "None" option and no separate Reactions toggle). Displacement diagrams are sampled from the exact Euler–Bernoulli elastic curve stored per member. Indicative checks are shown directly on member labels as colorized multi-line text (educational only — NOT a full Eurocode design check), with no dialog or table.
* **Selection & Properties panel:** Click-select and drag-pan work on **every tab** (click a node/member to select, drag a node to move it, drag empty canvas to pan; Esc returns to Select). The left Properties panel is visible on every tab whenever a node or member is selected and hidden when nothing is selected; it always uses the same editable Draw / Edit style (editing from File / Results asks before clearing results and returns to Draw / Edit). When results exist, a results section is shown on top of the model properties: selected members show summary values, end forces, indicative checks and larger inline diagrams for $N$, $T$, $M$ and displacement with axis/min/max labels and hover tooltips for sampled values; selected nodes show reactions, displacements and connected member end forces.
* **Mode separation:** When viewing **Results** (under the Solver/Results tab), canvas editing tools are disabled; the model can only be selected/inspected, while editing a property or dragging a node is treated as a model edit that asks before clearing results and returns to Draw / Edit.
* **Standard modal dialogs:** Dimmed backdrop; closed via `X` button or clicking the backdrop. Used for the Welcome dialog, Material Library, Section Library, Load dialogs, Project Options, and Solver Progress.
* **Adaptive grid & live dimensions:** Grid spacing scales with zoom (`0.1 m → 0.5 m → 1 m → 5 m`) with a separate `Snap` toggle. Show live length $L$, angle, and distance to the nearest node/support while drawing.
* **Live validator:** Surface errors directly in the editor (e.g., dangling member ends, missing supports, mechanisms).
* **Results lifecycle:**
  * After solving, prompt the user to save a copy with a default suffix like `*_solved_<timestamp>.json` containing both input and results.
  * Opening a JSON file that already contains results opens directly in **Results** view.
  * If the user modifies the model **or solver settings that affect results (e.g., gravity constant $g$)**, **ask for confirmation** before clearing the results and returning to editable mode.

## 7. FEM Solver Guidelines

* Organize the solver into clean, focused, well-unit-tested classes (e.g., element stiffness, transformation, assembly, boundary conditions, rigid-group DOF mapping, post-processing).
* Support member end releases/hinges via node rigid-group mapping and self-weight using configurable $g$.
* Detect mechanisms / singular stiffness matrices and return structured errors instead of `NaN` or `Infinity`.

## 8. Tooling & Testing

* **Bun-first, single builder:** Prefer **Bun** for package management, scripts, local dev server, and unit tests (`bun test`). If `bun build` hits limitations for static bundling (e.g., WebWorker assets), switch **entirely** to a single alternative builder — do not maintain two builders.
* **E2E tests:** Simple **Playwright** E2E tests running directly against `bun run dev` / `serve` / `start`.
* **Language:** English is the only UI language in MVP.
* Try to keep the answers in BLUF and short answers if possible to make it accurate

## 9. Eurocode Scope & Disclaimer

* Include only simple indicative checks (e.g., basic elastic stress/utilization and simple deflection check like $L/250$).
* Always clearly state in UI and docs that this is an educational tool and **not** a full Eurocode design check.

## 10. Out of Scope for MVP

* Cloud sync (Google Drive / OneDrive / Dropbox) and Cloudflare backend integration.
* Non-uniform/trapezoidal distributed loads beyond MVP scope.