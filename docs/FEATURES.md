# Frame2D — Feature Reference

Detailed, user-facing description of what Frame2D does. For setup, see the [README](../README.md); for architecture rules and coding conventions, see [AGENTS.md](../AGENTS.md); for the solver and check theory, see [THEORY.md](./THEORY.md).

## Ribbon UI (MS Word / Outlook style)

* **File:** New, Load, Save, **Project Options** (display units, gravity constant $g$, self-weight toggle), separate **Materials** and **Sections** libraries, **Import Materials/Sections/Families** from another project JSON file, and **Takeoff** (lengths/masses per family and per material). The privacy/disclaimer notice appears in the startup welcome dialog (no cookies, no user data sent or saved — everything stays in the browser).
* **Draw / Edit (merged):** grouped ribbon with **Member** (draw tool + one default **Family** selector + **Rigid on both ends** checkbox + **Families Manager**), History (Undo / Redo) and Edit (Move Node, Delete). The default family and the rigid-both-ends checkbox are saved in the project JSON under `options.defaults`. New projects start with **no families**; selecting **Member** then opens the Families Manager automatically and preselects the newly defined family. If no family is defined, the Member function stays deactivated (Select). Every operation has a tooltip. Pressing **Esc** or **right-clicking** the canvas cancels any active tool and returns to **Select**; leaving the Draw / Edit tab also cancels the active Member / Move Node / Delete function.
  * **Select** is the implicit default tool (no button): click a node or member to select it (click empty canvas to deselect), and drag anywhere on the canvas to pan (empty canvas, on a node/member, middle mouse, Space+drag or two-finger touch). Dragging never moves nodes.
  * **Member** draws by dragging, or by clicking the start point then the end point, with a live preview. Auto-dimensions show the horizontal and vertical distances to the nearest nodes on both sides as a positioning aid whenever a point lies on the grid (not on an existing node) — already from the hovered first point before any click, and for the previewed end point.
  * **Move Node** moves a selected node (or one clicked after activating the tool) to the next clicked point using node-first/grid snapping; the tool stays active after moving a node so several nodes can be moved in a row. While choosing the destination it shows the same length/angle preview line as Member drawing, plus auto-dimensions when the destination lies on the grid (not on an existing node). Dropping or moving a node onto another node merges them. Supports and loads are edited in the Properties panel (select a node or member).
* **Results:** the ribbon tab is purely a results view with always-visible reactions and a Diagrams selector: $N$, $T$, $M$, Displacement, Deformed Shape (default) or Indicative Checks (no "None" option). Opening the tab when no results exist runs the solver automatically with a progress modal (empty or invalid models stay unsolved without a modal). Displacement diagrams sample the exact Euler–Bernoulli elastic curve along each member and plot the signed transverse deflection on the side the member actually deflects toward. Indicative check results (elastic stress, simplified EC3 §6.3.1 buckling reduction, utilization, deflection vs. $L/250$) are printed in each member label as colorized multi-line text (green/red) — no dialog or table, and no technical member IDs. A short educational-only remark in the Properties panel explains the scope and limitations of the checks. The canvas behaves identically on every ribbon tab; the Properties panel shows the computed results.
* **Solver:** **Run Solver** lives in the editor (viewport corner, below **Zoom Fit**) and runs the static analysis in a WebWorker with a progress modal. It is hidden while results exist, because nothing can change until the results are discarded. Gravity $g$ and member self-weight (enabled by default) live in **Project Options** and are saved per project. The last results-view options (diagram selector and deformation scale) are saved in the project under `options.defaults` and preserved between solver runs.

## Status bar

* Left-aligned model summary: node/member/support counts, validator status, display units and the latest action message.
* Right-aligned live technical readout: **🖥️ Hardware acceleration** (WebGL2 rendering status), render FPS while interacting (or Idle), last frame time in ms, canvas CSS size / device pixel ratio and zoom in px/m.

## Canvas aids

* Grid, labels and loads are always displayed (no view toggles).
* Labels show validation status indicators (✓ / ⚠ / ✕) and each member shows a selectable **family label** (optional custom name, material and section) instead of technical IDs; labels sit close to the member and wrap onto multiple lines when long. Member lines are drawn in the family's dark colour from a limited palette.
* Live dimensions while drawing (length $L$, angle, distance to nearest node/support). Auto-dimension labels are anchored right next to the snapped point so they stay visible at any zoom level, rotated parallel to their dimension line and laid out so all four directions stay separate without overlapping. Two-finger pinch zooms the canvas only; the app UI itself is never browser-zoomed.
* **Adaptive grid:** smooth pan and zoom with finer spacing steps (0.1 / 0.2 / 0.5 / 1 / 2 / 5 …) and an optional **Snap** toggle.
* **Live validator:** dangling ends, missing supports, mechanisms and similar issues are highlighted directly in the editor.
* **Rigid-group arcs:** hover an arc to highlight its group; drag a member to another member to create a group; drag a member onto an arc to join that group.

## Properties panel (left side)

Visible on **every ribbon tab** whenever a node or member is selected, hidden when nothing is selected. It always uses the same editable Draw / Edit layout; editing asks before clearing results and returns to Draw / Edit.

* When results exist, a **Result · Member** section appears on top with summary values (max |N|/|T|/|M|/|δ|, end forces, indicative checks including buckling χ and a scope note) and four inline diagrams (axial $N$, shear $T$, moment $M$, displacement) with min/max labels, axis positions (0 / mid / L, normalized left → right / bottom → top) and hover tooltips for sampled values. A selected node shows reactions, displacements and connected member-end forces.
* Members use a single **Family** selector (their material, section and member colour are derived from the family) and display their editable load model (magnitude, angle, distribution).
* Selected nodes list their **Connected members** with editable angle inputs (changing an angle moves/rotates the member around the node); rigid-group angles are display-only.
* Selected elements show properties (coordinates, support type, load magnitude/angle, delete/split actions) without technical IDs. Rigid groups are managed here: add/remove individual member ends, break groups, connect all, or create a rigid group from the non-rigid members when at least 2 exist. A selected member shows a single rigidity status (rigid on both ends / one end / not rigid), with one button to remove the rigid connections on both ends (a group left with fewer than 2 members is removed entirely).

## Supports, rigid groups and node removal

* Supports are selectable and their type is editable in Properties. Clicking a rigid-group arc shows that group's properties.
* A rigid group requires at least 2 members, and each member end can belong to at most one rigid group at a node.
* Deleting a vertex removes its support and loads; any pair of collinear incident members using the same family is merged into one member, while every unpaired incident member is removed.

## Loads

* Nodal loads: magnitude + angle. Member loads: magnitude + angle + distribution (uniform / single-side triangular / reversed single-side triangular / symmetric triangular with peak at mid-span). All loads default to acting downward from the top.
* **Angle convention (whole app):** degrees measured counter-clockwise from +X — 0° = right, 90° = up, 180° = left, 270° = down (equivalent to -90°).
* Loads are selectable; uniform member loads are drawn with a transparent rectangle in addition to the arrows.

## Right-click

* Right-clicking the canvas has no context menu: it acts exactly like pressing **Esc** — cancels the active operation, deselects and returns to **Select** (works on every ribbon tab).
* Undo / Redo live in the ribbon (with Ctrl+Z / Ctrl+Y); Run Solver and Zoom fit live in the viewport corner buttons.

## Families, materials & sections libraries

* **Families** couple a material, a section type and one always-dark display colour for member lines. The optional custom name is part of the label; names and unnamed material/section pairs must be unique (two families with the same material and section need distinct custom names, e.g. bridge top/bottom chords). Members reference a family, so editing a family's material or section updates every member using it automatically.
* **Families Manager** (Draw / Edit tab) adds, edits and deletes families; deleting a family used by members asks for confirmation and removes those members too. It also opens automatically the first time the Member tool is selected in a project without families.
* Built-in **Materials** (S235/S275/S355/S420, C20/25–C40/50, glulam/timber, aluminium) and **Sections** (HEA, HEB, IPE, RHS, SHS, RECT concrete rectangles with many sizes, each with its shape).
* Managed in separate dialogs: items referenced by members (through their families) are marked **✓ used**, and built-in items can be edited (creating a marked **customized** project override, with an option to reset to the default).
* Project entries extend (**custom**) or override (**customized**) the built-in base library; saving embeds only the used built-ins plus all custom/customized project items and all project families, and custom/customized entries plus families can be imported from another project file. The Takeoff dialog lists lengths/masses per family (with its custom name and colour swatch) and per material.

## Editing, history and solver lifecycle

* **Undo / Redo** for all model edits (snapshot-based, bounded to 100 steps).
* **Strict SI under the hood:** project JSON, domain model and solver use SI base units (`m`, `N`, `N·m`, `Pa`, `m/s²`); display units are converted only in the UI presentation layer.
* **WebWorker solver:** Direct Stiffness Method for 2D frames with unit-tested classes, self-weight and mechanism detection; the editor pauses behind a progress dialog while solving.
* Results are shown directly after solving (no save prompt); opening the Results tab without results runs the solver automatically, and opening a saved file that contains results jumps straight to Results view. The last results-view options (diagram mode, deformation scale) are saved in the project defaults and reused on the next solve.
* Modifying the model — or solver settings such as gravity $g$ / self-weight in Project Options — asks for confirmation before clearing results.
