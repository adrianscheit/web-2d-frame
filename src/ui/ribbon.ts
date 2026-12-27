/** Simplified MS Word / Outlook style ribbon content per tab (with emoji icons). */
import type { Project } from "../core/model/types.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import { familyLabel } from "../core/model/families.ts";
import { button, checkbox, el, select } from "./dom.ts";
import type { DiagramMode } from "../renderer/scene.ts";
import type { Tool } from "./editor.ts";

export type RibbonTab = "file" | "draw" | "results";

export interface RibbonState {
  activeTab: RibbonTab;
  tool: Tool;
  defaultFamilyId: string;
  memberRigidBothEnds: boolean;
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
  onFamilies(): void;
  onImportLibrary(): void;
  onQuantities(): void;
  onDefaultFamilyChange(familyId: string): void;
  onMemberRigidBothEndsChange(rigid: boolean): void;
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
        button("📥 Import Materials/Sections/Families", callbacks.onImportLibrary, {
          class: "btn btn--ribbon",
          title: "Import custom or customized materials, sections and families from another project JSON file.",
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

    const materialNames = new Map(
      mergeMaterials(state.project.materials).map((m) => [m.id, m.name] as const),
    );
    const sectionNames = new Map(
      mergeSectionTypes(state.project.sectionTypes).map((s) => [s.id, s.name] as const),
    );
    const hasFamilies = state.project.families.length > 0;
    const familySelect = select(
      hasFamilies
        ? state.project.families.map((family) => ({
            value: family.id,
            label: familyLabel(
              family,
              materialNames.get(family.materialId) ?? family.materialId,
              sectionNames.get(family.sectionTypeId) ?? family.sectionTypeId,
            ),
          }))
        : [{ value: "", label: "No families yet — create one" }],
      state.defaultFamilyId,
      (value) => callbacks.onDefaultFamilyChange(value),
      {
        "data-prop": "ribbon-default-family",
        title: hasFamilies
          ? "Family used for newly drawn members (saved in Project Options defaults)."
          : "No families yet — select Member or open Families Manager to define one.",
      },
    );
    familySelect.disabled = !hasFamilies;
    const rigidBothEnds = checkbox(
      "Rigid on both ends",
      state.memberRigidBothEnds,
      { "data-prop": "ribbon-member-rigid-both-ends" },
    );
    rigidBothEnds.label.title =
      "New members are rigidly connected at both ends (uncheck to hinge new member ends). Saved in Project Options defaults.";
    rigidBothEnds.label.classList.add("ribbon-checkbox");
    rigidBothEnds.input.addEventListener("change", () =>
      callbacks.onMemberRigidBothEndsChange(rigidBothEnds.input.checked),
    );
    container.append(
      group(
        "Member",
        toolButton(
          "📏 Member",
          "member",
          state,
          callbacks,
          "Draw a member by dragging from one point to another, or click the start point and then click the end point. Connecting mid-span splits existing members. Esc cancels and returns to Select.",
        ),
        el(
          "label",
          { class: "ribbon-field", title: "Default family for newly drawn members." },
          el("span", { text: "Family" }),
          familySelect,
        ),
        rigidBothEnds.label,
        button("🗂️ Families Manager", callbacks.onFamilies, {
          class: "btn btn--ribbon",
          title: "Add, edit or delete member families (material + section + colour).",
          attrs: { "data-action": "families-manager" },
        }),
      ),
      group("History", undoButton, redoButton),
      group(
        "Edit",
        toolButton(
          "✥ Move Node",
          "move-node",
          state,
          callbacks,
          "Move a node to a clicked destination point (snapped to existing nodes first, then the grid). If a node is selected, click its new position; otherwise click a node first and then its new position. The tool stays active after each move; dropping onto another node merges them. Press Esc to return to Select.",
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

