/** Simplified MS Word / Outlook style ribbon content per tab (with emoji icons). */
import type { Project, SupportKind } from "../core/model/types.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import { button, el, select } from "./dom.ts";
import type { DiagramMode } from "../renderer/scene.ts";
import type { Tool } from "./editor.ts";

export type RibbonTab = "file" | "draw" | "solver" | "results";

export interface RibbonState {
  activeTab: RibbonTab;
  tool: Tool;
  snapEnabled: boolean;
  defaultMaterialId: string;
  defaultSectionTypeId: string;
  defaultSupportKind: SupportKind;
  diagramMode: DiagramMode;
  showDeformed: boolean;
  showReactions: boolean;
  deformationScale: number;
  project: Project;
  readOnly: boolean;
  hasResults: boolean;
  selectedNodeId: string | null;
  selectedMemberId: string | null;
  canUndo: boolean;
  canRedo: boolean;
}

export interface RibbonCallbacks {
  onTabChange(tab: RibbonTab): void;
  onNew(): void;
  onLoad(): void;
  onSave(): void;
  onProjectOptions(): void;
  onToolChange(tool: Tool): void;
  onMaterials(): void;
  onSections(): void;
  onToggleSnap(): void;
  onDefaultMaterialChange(materialId: string): void;
  onDefaultSectionChange(sectionTypeId: string): void;
  onDefaultSupportChange(kind: SupportKind): void;
  onDelete(): void;
  onUndo(): void;
  onRedo(): void;
  onRunSolver(): void;
  onSolverSettings(): void;
  onDiagramMode(mode: DiagramMode): void;
  onToggleDeformed(): void;
  onToggleReactions(): void;
  onDeformationScale(scale: number): void;
  onZoomFit(): void;
  onShowChecks(): void;
}

function group(title: string, ...children: HTMLElement[]): HTMLElement {
  return el(
    "div",
    { class: "ribbon-group" },
    el("div", { class: "ribbon-group__items" }, ...children),
    el("div", { class: "ribbon-group__title", text: title }),
  );
}

function toolButton(
  label: string,
  tool: Tool,
  state: RibbonState,
  callbacks: RibbonCallbacks,
  tooltip: string,
): HTMLButtonElement {
  return button(label, () => callbacks.onToolChange(tool), {
    class: `btn btn--ribbon${state.tool === tool ? " is-active" : ""}`,
    title: tooltip,
    attrs: { "data-tool": tool, "aria-pressed": String(state.tool === tool) },
  });
}

function toggleButton(
  label: string,
  active: boolean,
  onClick: () => void,
  testId: string,
  tooltip: string,
): HTMLButtonElement {
  return button(label, onClick, {
    class: `btn btn--ribbon${active ? " is-active" : ""}`,
    title: tooltip,
    attrs: { "data-toggle": testId, "aria-pressed": String(active) },
  });
}

export function renderRibbon(
  container: HTMLElement,
  state: RibbonState,
  callbacks: RibbonCallbacks,
): void {
  container.replaceChildren();
  if (state.activeTab === "file") {
    const notice = el(
      "div",
      { class: "ribbon-notice", attrs: { "data-notice": "privacy" } },
      el("strong", { text: "🔒 Privacy & disclaimer" }),
      el("span", {
        text: " No cookies, no analytics, and no user data is sent or saved anywhere — your project stays in this browser only. ⚠️ Educational tool: results are indicative only, provided with no guarantee of accuracy.",
      }),
    );
    container.append(
      group(
        "Project",
        button("📄 New", callbacks.onNew, {
          class: "btn btn--ribbon",
          title: "Start a new empty project (asks before discarding unsaved changes).",
        }),
        button("📂 Load", callbacks.onLoad, {
          class: "btn btn--ribbon",
          title: "Open a project JSON file from your computer.",
        }),
        button("💾 Save", callbacks.onSave, {
          class: "btn btn--ribbon",
          title: "Download the current project as a JSON file.",
        }),
        button("⚙️ Project Options", callbacks.onProjectOptions, {
          class: "btn btn--ribbon",
          title: "Choose display units (length, force, stress).",
        }),
      ),
      group(
        "Library",
        button("🧱 Materials", callbacks.onMaterials, {
          class: "btn btn--ribbon",
          title: "Open the material library to view or add materials.",
        }),
        button("📐 Sections", callbacks.onSections, {
          class: "btn btn--ribbon",
          title: "Open the section library to view or add section types.",
        }),
      ),
      notice,
    );
    return;
  }

  if (state.activeTab === "draw") {
    const undoButton = button("↩️ Undo", callbacks.onUndo, {
      class: "btn btn--ribbon",
      title: "Undo the last model edit (Ctrl/Cmd+Z).",
      attrs: { "data-action": "undo" },
    });
    undoButton.disabled = !state.canUndo;
    const redoButton = button("↪️ Redo", callbacks.onRedo, {
      class: "btn btn--ribbon",
      title: "Redo the last undone model edit (Ctrl/Cmd+Shift+Z).",
      attrs: { "data-action": "redo" },
    });
    redoButton.disabled = !state.canRedo;

    const materialSelect = select(
      mergeMaterials(state.project.materials).map((m) => ({ value: m.id, label: m.name })),
      state.defaultMaterialId,
      (value) => callbacks.onDefaultMaterialChange(value),
      {
        "data-prop": "ribbon-default-material",
        title: "Material used for newly drawn members.",
      },
    );
    const sectionSelect = select(
      mergeSectionTypes(state.project.sectionTypes).map((s) => ({ value: s.id, label: s.name })),
      state.defaultSectionTypeId,
      (value) => callbacks.onDefaultSectionChange(value),
      {
        "data-prop": "ribbon-default-section",
        title: "Section used for newly drawn members.",
      },
    );
    const supportSelect = select<SupportKind>(
      [
        { value: "pin", label: "Pin" },
        { value: "roller", label: "Roller" },
        { value: "fixed", label: "Fixed" },
      ],
      state.defaultSupportKind,
      (value) => callbacks.onDefaultSupportChange(value),
      {
        "data-prop": "default-support",
        title: "Support type used when placing new supports.",
      },
    );

    container.append(
      group(
        "Select & Pan",
        toolButton(
          "🖱️ Select",
          "select",
          state,
          callbacks,
          "Select elements and drag nodes to move them. Click supports, loads, members or rigid-group arcs to edit their properties. Esc returns to Select.",
        ),
        toolButton(
          "✋ Pan",
          "pan",
          state,
          callbacks,
          "Pan the canvas by dragging. Middle mouse button or holding Space also pans.",
        ),
      ),
      group(
        "Beam / Member",
        toolButton(
          "📏 Member",
          "member",
          state,
          callbacks,
          "Draw a member by dragging from one point to another. Connecting mid-span splits existing members.",
        ),
      ),
      group(
        "Properties",
        el(
          "label",
          { class: "ribbon-field", title: "Defaults for newly drawn members." },
          el("span", { text: "Material" }),
          materialSelect,
        ),
        el(
          "label",
          { class: "ribbon-field", title: "Defaults for newly drawn members." },
          el("span", { text: "Section" }),
          sectionSelect,
        ),
      ),
      group(
        "Support",
        toolButton(
          "🧱 Support",
          "support",
          state,
          callbacks,
          "Place a support at a node or along a member. Select a support to change its type in Properties.",
        ),
        el(
          "label",
          { class: "ribbon-field", title: "Support type used for new supports." },
          el("span", { text: "New support" }),
          supportSelect,
        ),
      ),
      group(
        "Loads",
        toolButton(
          "⬇️ Nodal Load",
          "nodal-load",
          state,
          callbacks,
          "Add or edit a nodal load (magnitude and angle) at a vertex. If a node is selected, the dialog opens immediately.",
        ),
        toolButton(
          "📉 Member Load",
          "member-load",
          state,
          callbacks,
          "Add or edit a member load model (magnitude, angle, distribution). If a member is selected, the dialog opens immediately.",
        ),
      ),
      group(
        "Rigid Groups",
        toolButton(
          "➕ Add to rigid group",
          "rigid-add",
          state,
          callbacks,
          "Drag one member onto another member sharing a common vertex to rigidly connect their ends.",
        ),
        toolButton(
          "➖ Remove from rigid group",
          "rigid-remove",
          state,
          callbacks,
          "Drag one member onto another member sharing a common vertex to disconnect their ends (hinge).",
        ),
        el("span", {
          class: "ribbon-note",
          title: "Click a rigid-group arc around a vertex to edit its members and angles.",
          text: "Click an arc to edit its group.",
        }),
      ),
      group("History", undoButton, redoButton),
      group(
        "Edit",
        button("🗑️ Delete Selected", callbacks.onDelete, {
          class: "btn btn--ribbon",
          title: "Delete the selected node, member, support or load. Deleting a vertex between two collinear matching members joins them.",
        }),
      ),
      group(
        "View",
        button("🎯 Zoom Fit", callbacks.onZoomFit, {
          class: "btn btn--ribbon",
          title: "Zoom to fit all nodes in the viewport.",
        }),
        toggleButton(
          "🧲 Snap",
          state.snapEnabled,
          callbacks.onToggleSnap,
          "snap",
          "Snap drawing and dragging to the adaptive grid.",
        ),
        el("span", { class: "ribbon-note", text: "Grid, labels and loads are always shown." }),
      ),
      group(
        "Mode",
        el("span", {
          class: "ribbon-note",
          text: state.readOnly ? "🔒 Read-only results view" : "✏️ Editable",
        }),
      ),
    );
    return;
  }

  if (state.activeTab === "solver") {
    container.append(
      group(
        "Solve",
        button("▶️ Run Solver", callbacks.onRunSolver, {
          class: "btn btn--ribbon btn--primary",
          title: "Run the static analysis in a background worker and open the results view.",
        }),
        button("⚙️ Solver Settings", callbacks.onSolverSettings, {
          class: "btn btn--ribbon",
          title: "Configure gravity constant and self-weight inclusion.",
        }),
      ),
      group(
        "Status",
        el("span", {
          class: "ribbon-note",
          text: state.hasResults ? "✅ Results available in the Results tab" : "No results yet",
        }),
      ),
    );
    return;
  }

  // Results tab
  const scaleInput = el("input", {
    class: "input input--small",
    attrs: { type: "number", min: "0", step: "1", "data-control": "deformation-scale" },
  });
  scaleInput.value = String(state.deformationScale);
  scaleInput.addEventListener("change", () => {
    const value = Number(scaleInput.value);
    if (Number.isFinite(value) && value > 0) callbacks.onDeformationScale(value);
  });

  const diagramButton = (label: string, mode: DiagramMode, tooltip: string) =>
    button(label, () => callbacks.onDiagramMode(mode), {
      class: `btn btn--ribbon${state.diagramMode === mode ? " is-active" : ""}`,
      title: tooltip,
      attrs: { "data-diagram": mode, "aria-pressed": String(state.diagramMode === mode) },
    });

  container.append(
    group(
      "Deformation",
      toggleButton(
        "📈 Deformed Shape",
        state.showDeformed,
        callbacks.onToggleDeformed,
        "deformed",
        "Show or hide the exaggerated deformed shape.",
      ),
      el(
        "label",
        { class: "ribbon-field", title: "Visual scale factor for the deformed shape." },
        el("span", { text: "Scale ×" }),
        scaleInput,
      ),
    ),
    group(
      "Reactions",
      toggleButton(
        "🔄 Reactions",
        state.showReactions,
        callbacks.onToggleReactions,
        "reactions",
        "Show or hide support reactions.",
      ),
    ),
    group(
      "Diagrams",
      diagramButton("📊 N", "axial", "Show the axial force diagram."),
      diagramButton("📊 T", "shear", "Show the shear force diagram."),
      diagramButton("📊 M", "moment", "Show the bending moment diagram."),
      diagramButton("🚫 None", "none", "Hide internal force diagrams."),
    ),
    group(
      "Checks",
      button("✅ Indicative Checks", callbacks.onShowChecks, {
        class: "btn btn--ribbon",
        title: "Open indicative elastic stress and deflection checks (educational only).",
      }),
      button("🎯 Zoom Fit", callbacks.onZoomFit, {
        class: "btn btn--ribbon",
        title: "Zoom to fit all nodes in the viewport.",
      }),
    ),
    group(
      "Mode",
      el("span", {
        class: "ribbon-note",
        text: state.readOnly ? "🔒 Read-only results view" : "✏️ Editable",
      }),
    ),
  );
}

