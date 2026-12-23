# Frame2D — Feature Reference

Detailed, user-facing description of what Frame2D does. For setup, see the [README](../README.md); for architecture rules and coding conventions, see [AGENTS.md](../AGENTS.md); for the solver and check theory, see [THEORY.md](./THEORY.md).

## Ribbon UI (MS Word / Outlook style)

* **File:** New, Load, Save, **Project Options** (display units, gravity constant $g$, self-weight toggle), separate **Materials** and **Sections** libraries, and **Import Materials/Sections** from another project JSON file. The privacy/disclaimer notice appears in the startup welcome dialog (no cookies, no user data sent or saved — everything stays in the browser).
* **Draw / Edit (merged):** grouped ribbon with **Member**, **Properties** (Material + Section defaults), **Support**, **Loads** (Nodal Load + Member Load), History (Undo / Redo), Edit (Move Node, Delete) and View (Zoom Fit, Snap). Every operation has a tooltip. Pressing **Esc** cancels any active tool and returns to **Select**.
  * **Select** is the implicit default tool (no button): click a node or member to select it, drag a node to move it, and pan by dragging empty canvas, middle mouse, Space+drag or two-finger touch.
  * **Member** draws by dragging, or by clicking the start point then the end point, with a live preview.
  * Other tools act only on valid targets: **Support** places on existing nodes or creates a node at the clicked point (splitting a member mid-span), **Nodal Load** on nodes, **Member Load** on members (selecting a member and clicking Member Load opens its dialog immediately), **Move Node** moves a selected node (or one clicked after activating the tool) to the next clicked point using node-first/grid snapping, and **Delete** removes nodes or members. Dropping or moving a node onto another node merges them.
* **Solver:** Run solver with a progress modal. Gravity $g$ and member self-weight (enabled by default) live in **Project Options** and are saved per project.
* **Results:** view with always-visible reactions and a Diagrams selector: $N$, $T$, $M$, Displacement, Deformed Shape (default) or Indicative Checks (no "None" option). Displacement diagrams sample the exact Euler–Bernoulli elastic curve along each member. Indicative check results (elastic stress, simplified EC3 §6.3.1 buckling reduction, utilization, deflection vs. $L/250$) are printed in each member label as colorized multi-line text (green/red) — no dialog or table, and no technical member IDs. A short educational-only remark in the Properties panel explains the scope and limitations of the checks. The canvas behaves identically on every ribbon tab; the Properties panel shows the computed results.

## Status bar

* Left-aligned model summary: node/member/support counts, validator status, display units and the latest action message.
* Right-aligned live technical readout: **🖥️ Hardware acceleration** (WebGL2 rendering status), render FPS while interacting (or Idle), last frame time in ms, canvas CSS size / device pixel ratio and zoom in px/m.

## Canvas aids

* Grid, labels and loads are always displayed (no view toggles).
* Labels show validation status indicators (✓ / ⚠ / ✕) and each member shows a selectable material · section label instead of technical IDs; labels sit close to the member and wrap onto multiple lines when long.
* Live dimensions while drawing (length $L$, angle, distance to nearest node/support).
* **Adaptive grid:** smooth pan and zoom with finer spacing steps (0.1 / 0.2 / 0.5 / 1 / 2 / 5 …) and an optional **Snap** toggle.
* **Live validator:** dangling ends, missing supports, mechanisms and similar issues are highlighted directly in the editor.
* **Rigid-group arcs:** hover an arc to highlight its group; drag a member to another member to create a group; drag a member onto an arc to join that group.

## Properties panel (left side)

Visible on **every ribbon tab** whenever a node or member is selected, hidden when nothing is selected. It always uses the same editable Draw / Edit layout; editing asks before clearing results and returns to Draw / Edit.

* When results exist, a **Result · Member** section appears on top with summary values (max |N|/|T|/|M|/|δ|, end forces, indicative checks including buckling χ and a scope note) and four inline diagrams (axial $N$, shear $T$, moment $M$, displacement) with min/max labels, axis positions (I / mid / J) and hover tooltips for sampled values. A selected node shows reactions, displacements and connected member-end forces.
* Members use a pair of **Material** and **Section** selectors and display their editable load model (magnitude, angle, distribution).
* Selected nodes list their **Connected members** with editable angle inputs (changing an angle moves/rotates the member around the node); rigid-group angles are display-only.
* Selected elements show properties (coordinates, support type, load magnitude/angle, delete/split actions) without technical IDs. Rigid groups are managed here: add/remove individual member ends, break groups, connect all, or create a rigid group from the non-rigid members when at least 2 exist. A selected member shows whether each end (I and J) is rigid or hinged, with a button to remove that end from its rigid group (a group left with fewer than 2 members is removed entirely).

## Supports, rigid groups and node removal

* Supports are selectable and their type is editable in Properties. Clicking a rigid-group arc shows that group's properties.
* A rigid group requires at least 2 members, and each member end can belong to at most one rigid group at a node.
* Deleting a vertex removes its support and loads; any pair of collinear incident members with the same material and section is merged into one member, while every unpaired incident member is removed.

## Loads

* Nodal loads: magnitude + angle. Member loads: magnitude + angle + distribution (uniform / single-side triangular / reversed single-side triangular / symmetric triangular with peak at mid-span). All loads default to acting downward from the top.
* **Angle convention (whole app):** degrees measured counter-clockwise from +X — 0° = right, 90° = up, 180° = left, 270° = down (equivalent to -90°).
* Loads are selectable; uniform member loads are drawn with a transparent rectangle in addition to the arrows.

## Right-click context menu

* **Empty space:** draw member from here.
* **Node:** set/remove support, add nodal load, draw member from here (the member starts at that node and the next click finishes it), delete node.
* **Support:** change kind, remove support, draw member from here (starting at the node), delete node.
* **Member:** add uniform load, split here, delete member.
* **Load:** edit load, delete load.
* **Rigid arc:** break rigid group, delete node.
* **When a tool other than Select/Pan is active:** **Cancel (Esc)** is the first entry — it works like pressing Esc (cancels the operation, deselects and returns to Select).
* Undo / Redo are not in the context menu (they live in the ribbon, with Ctrl+Z / Ctrl+Y); Zoom fit lives in the viewport corner button.

The same menu is available on every ribbon tab; editing actions from File or Results ask before clearing results and return to Draw / Edit.

## Materials & sections libraries (File tab)

* Built-in **Materials** (S235/S275/S355/S420, C20/25–C40/50, glulam/timber, aluminium) and **Sections** (HEA, HEB, IPE, RHS, SHS, RECT concrete rectangles with many sizes, each with its shape).
* Managed in separate dialogs: items referenced by members are marked **✓ used**, and built-in items can be edited (creating a marked **customized** project override, with an option to reset to the default).
* Project entries extend (**custom**) or override (**customized**) the built-in base library; saving embeds only the used built-ins plus all custom/customized project items, and custom/customized entries can be imported from another project file.

## Editing, history and solver lifecycle

* **Undo / Redo** for all model edits (snapshot-based, bounded to 100 steps).
* **Strict SI under the hood:** project JSON, domain model and solver use SI base units (`m`, `N`, `N·m`, `Pa`, `m/s²`); display units are converted only in the UI presentation layer.
* **WebWorker solver:** Direct Stiffness Method for 2D frames with unit-tested classes, self-weight and mechanism detection; the editor pauses behind a progress dialog while solving.
* Results are shown directly after solving (no save prompt); opening a saved file that contains results jumps straight to Results view.
* Modifying the model — or solver settings such as gravity $g$ / self-weight in Project Options — asks for confirmation before clearing results.
