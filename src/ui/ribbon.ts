/** Simplified MS Word / Outlook style ribbon content per tab (with emoji icons). */
import type { Project, SupportKind } from "../core/model/types.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import { button, el, select } from "./dom.ts";
import type { DiagramMode } from "../renderer/scene.ts";
import type { Tool } from "./editor.ts";

export type RibbonTab = "file" | "draw" | "results";

export interface RibbonState {
  activeTab: RibbonTab;
  tool: Tool;
  defaultMaterialId: string;
  defaultSectionTypeId: string;
  defaultSupportKind: SupportKind;
  diagramMode: DiagramMode;
  deformationScale: number;
  project: Project;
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
  onImportLibrary(): void;
  onQuantities(): void;
  onDefaultMaterialChange(materialId: string): void;
  onDefaultSectionChange(sectionTypeId: string): void;
  onDefaultSupportChange(kind: SupportKind): void;
  onUndo(): void;
  onRedo(): void;
  onRunSolver(): void;
  onDiagramMode(mode: DiagramMode): void;
  onDeformationScale(scale: number): void;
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

export function renderRibbon(
  container: HTMLElement,
  state: RibbonState,
  callbacks: RibbonCallbacks,
): void {
  container.replaceChildren();
  if (state.activeTab === "file") {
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
          attrs: { "data-action": "materials" },
        }),
        button("📐 Sections", callbacks.onSections, {
          class: "btn btn--ribbon",
          title: "Open the section library to view or add section types.",
          attrs: { "data-action": "sections" },
        }),
        button("📥 Import Materials/Sections", callbacks.onImportLibrary, {
          class: "btn btn--ribbon",
          title: "Import custom or customized materials and sections from another project JSON file.",
          attrs: { "data-action": "import-library" },
        }),
      ),
      group(
        "Summary",
        button("📊 Takeoff", callbacks.onQuantities, {
          class: "btn btn--ribbon",
          title: "Show total lengths and masses for every section type and material.",
          attrs: { "data-action": "quantities" },
        }),
      ),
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
        "Beam / Member",
        toolButton(
          "📏 Member",
          "member",
          state,
          callbacks,
          "Draw a member by dragging from one point to another, or click the start point and then click the end point. Connecting mid-span splits existing members. Esc cancels and returns to Select.",
        ),
        el(
          "label",
          { class: "ribbon-field", title: "Default material for newly drawn members." },
          el("span", { text: "Material" }),
          materialSelect,
        ),
        el(
          "label",
          { class: "ribbon-field", title: "Default section for newly drawn members." },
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
          "Place a support on an existing node or at a new point (creates a new node, splitting a member if clicked mid-span). Select a support to change its type in Properties.",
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
      group("History", undoButton, redoButton),
      group(
        "Edit",
        toolButton(
          "✥ Move Node",
          "move-node",
          state,
          callbacks,
          "Move a node to a clicked destination point (snapped to existing nodes first, then the grid). If a node is selected, click its new position; otherwise click a node first and then its new position. Dropping onto another node merges them. Press Esc to return to Select.",
        ),
        toolButton(
          "🗑️ Delete",
          "delete",
          state,
          callbacks,
          "Deletes a node or member. If something is selected it is deleted immediately; otherwise click nodes or members in the viewport to delete them. Press Esc to return to Select.",
        ),
      ),
    );
    return;
  }

  // Merged Solver / Results tab
  const scaleInput = el("input", {
    class: "input input--small",
    attrs: { type: "number", min: "0", step: "1", "data-control": "deformation-scale" },
  });
  scaleInput.value = String(state.deformationScale);
  // The scale only applies to the deformed shape.
  scaleInput.disabled = !state.hasResults || state.diagramMode !== "deformed";
  scaleInput.addEventListener("change", () => {
    const value = Number(scaleInput.value);
    if (Number.isFinite(value) && value > 0) callbacks.onDeformationScale(value);
  });

  const diagramButton = (label: string, mode: DiagramMode, tooltip: string) => {
    const diagramBtn = button(label, () => callbacks.onDiagramMode(mode), {
      class: `btn btn--ribbon${state.diagramMode === mode ? " is-active" : ""}`,
      title: tooltip,
      attrs: { "data-diagram": mode, "aria-pressed": String(state.diagramMode === mode) },
    });
    diagramBtn.disabled = !state.hasResults;
    return diagramBtn;
  };

  container.append(
    group(
      "Solve",
      button("▶️ Run Solver", callbacks.onRunSolver, {
        class: "btn btn--ribbon btn--primary",
        title: "Run the static analysis in a background worker and show the results.",
      }),
    ),
    group(
      "Diagrams",
      diagramButton("📊 N", "axial", "Show the axial force diagram."),
      diagramButton("📊 T", "shear", "Show the shear force diagram."),
      diagramButton("📊 M", "moment", "Show the bending moment diagram."),
      diagramButton(
        "📉 Displacement",
        "displacement",
        "Show the elastic displacement diagram along each member.",
      ),
      diagramButton(
        "✅ Indicative Checks",
        "checks",
        "Show indicative elastic stress and deflection checks on member labels (educational only — NOT a full Eurocode design check).",
      ),
      diagramButton(
        "📈 Deformed Shape",
        "deformed",
        "Show the exaggerated deformed shape.",
      ),
      el(
        "label",
        { class: "ribbon-field", title: "Visual scale factor for the deformed shape." },
        el("span", { text: "Scale ×" }),
        scaleInput,
      ),
    ),
    group(
      "Status",
      el("span", {
        class: "ribbon-note",
        text: state.hasResults
          ? "✅ Results available — click nodes, members or reactions to inspect results and diagrams; drag empty canvas to pan"
          : "No results yet — run the solver",
      }),
    ),
  );
}

