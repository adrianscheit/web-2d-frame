# Frame2D — Browser-Based 2D Frame Editor and Simulator

A free, educational web application (TypeScript + WebGL2 + WebWorker) for designing and analyzing 2D frames statically. All calculations run locally in the browser — no backend, no installation, and ready for **GitHub Pages**.

> **Educational disclaimer:** Frame2D is built for learning structural mechanics, quick sketching, and building engineering intuition. Results and simplified Eurocode-inspired indicators (elastic utilization, basic deflection checks) are indicative only and **do not** replace certified structural design software.

---

## MVP Features

* **Simplified Ribbon UI** (MS Word / Outlook style)
  * **File:** New, Load, Save, and **Project Options** (modal dialog for display units such as `m`, `mm`, `in`).
  * **Draw / Structure:** Nodal supports, members (with family selector), family configuration, material & family library, loads (including self-weight).
  * **Solver:** Run solver with progress modal, **Solver Settings** (configurable gravity constant $g$ for self-weight).
  * **Results:** Read-only view for deformed shape, reactions, $N/T/M$ diagrams, and indicative checks.
* **WebGL2 CAD Editor**
  * Smooth pan and zoom with an **adaptive grid** (spacing scales with zoom) and optional snapping.
  * Live dimensions while drawing (length $L$, angle, distance to nearest node/support).
  * Live validator highlighting issues directly in the editor (e.g., dangling ends, mechanisms).
* **Nodes & Rigid Connection Groups**
  * Connecting a member or support mid-span automatically **splits the member** at a new node.
  * Define independent **rigid connection groups** per node right on the canvas:
    * Rigidly connected members are visually joined by an **arc** around the node.
    * Hover an arc to highlight its group; drag a member to another member to create a group; drag a member onto an arc to join that group.
* **Revit-Style "Families" Library**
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

* \[ \] **v0.1 — Core & Solver:** SI domain model, rigid-group DOF solver classes, WebWorker + unit tests.
* \[ \] **v0.2 — WebGL2 Editor & Ribbon:** Adaptive grid, live dimensions, member splitting, canvas rigid-group arcs, modal dialogs, validator.
* \[ \] **v0.3 — Results & Files:** Read-only Results view, $N/T/M$ diagrams, deformation scaling, `*_solved_<timestamp>.json` flow, Playwright E2E tests.
* \[ \] **Post-MVP:** Cloud sync (Google Drive / OneDrive / Dropbox / Cloudflare free tier).

---

## Working with This Repository

See [`AGENTIC.md`](./AGENTIC.md) for architecture rules, SI unit conventions, rigid-group canvas UX, Ribbon structure, and testing guidelines.

## License

[license.md](./license.md)
