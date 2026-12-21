/** Simplified MS Word / Outlook style ribbon content per tab (with emoji icons). */
import type { Project } from "../core/model/types.ts";
import { button, el } from "./dom.ts";
import type { DiagramMode } from "../renderer/scene.ts";
import type { Tool } from "./editor.ts";

export type RibbonTab = "file" | "draw" | "solver" | "results";

export interface RibbonState {
  activeTab: RibbonTab;
  tool: Tool;
  snapEnabled: boolean;
  showGrid: boolean;
  showLabels: boolean;
  showLoads: boolean;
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
  onLibrary(): void;
  onToggleSnap(): void;
  onToggleGrid(): void;
  onToggleLabels(): void;
  onToggleLoads(): void;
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

function toolButton(label: string, tool: Tool, state: RibbonState, callbacks: RibbonCallbacks): HTMLButtonElement {
  return button(label, () => callbacks.onToolChange(tool), {
    class: `btn btn--ribbon${state.tool === tool ? " is-active" : ""}`,
    attrs: { "data-tool": tool, "aria-pressed": String(state.tool === tool) },
  });
}

function toggleButton(label: string, active: boolean, onClick: () => void, testId: string): HTMLButtonElement {
  return button(label, onClick, {
    class: `btn btn--ribbon${active ? " is-active" : ""}`,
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
        button("📄 New", callbacks.onNew, { class: "btn btn--ribbon" }),
        button("📂 Load", callbacks.onLoad, { class: "btn btn--ribbon" }),
        button("💾 Save", callbacks.onSave, { class: "btn btn--ribbon" }),
        button("⚙️ Project Options", callbacks.onProjectOptions, { class: "btn btn--ribbon" }),
      ),
      notice,
    );
    return;
  }

  if (state.activeTab === "draw") {
    const undoButton = button("↩️ Undo", callbacks.onUndo, {
      class: "btn btn--ribbon",
      attrs: { "data-action": "undo" },
    });
    undoButton.disabled = !state.canUndo;
    const redoButton = button("↪️ Redo", callbacks.onRedo, {
      class: "btn btn--ribbon",
      attrs: { "data-action": "redo" },
    });
    redoButton.disabled = !state.canRedo;

    container.append(
      group(
        "Tools",
        toolButton("🖱️ Select", "select", state, callbacks),
        toolButton("✋ Pan", "pan", state, callbacks),
        toolButton("✋ Move Node", "move", state, callbacks),
        toolButton("📏 Member", "member", state, callbacks),
        toolButton("🧱 Support", "support", state, callbacks),
        toolButton("⬇️ Nodal Load", "nodal-load", state, callbacks),
        toolButton("📉 Member Load", "member-load", state, callbacks),
        toolButton("🔗 Rigid Group", "rigid", state, callbacks),
      ),
      group("History", undoButton, redoButton),
      group(
        "Edit",
        button("🗑️ Delete Selected", callbacks.onDelete, { class: "btn btn--ribbon" }),
        button("🎯 Zoom Fit", callbacks.onZoomFit, { class: "btn btn--ribbon" }),
      ),
      group(
        "Library",
        button("🗂️ Material & Family Library", callbacks.onLibrary, { class: "btn btn--ribbon" }),
        button("⚙️ Family Config", callbacks.onLibrary, { class: "btn btn--ribbon" }),
      ),
      group(
        "View",
        toggleButton("🧲 Snap", state.snapEnabled, callbacks.onToggleSnap, "snap"),
        toggleButton("🔲 Grid", state.showGrid, callbacks.onToggleGrid, "grid"),
        toggleButton("🏷️ Labels", state.showLabels, callbacks.onToggleLabels, "labels"),
        toggleButton("⚖️ Loads", state.showLoads, callbacks.onToggleLoads, "loads"),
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
        button("▶️ Run Solver", callbacks.onRunSolver, { class: "btn btn--ribbon btn--primary" }),
        button("⚙️ Solver Settings", callbacks.onSolverSettings, { class: "btn btn--ribbon" }),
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

  const diagramButton = (label: string, mode: DiagramMode) =>
    button(label, () => callbacks.onDiagramMode(mode), {
      class: `btn btn--ribbon${state.diagramMode === mode ? " is-active" : ""}`,
      attrs: { "data-diagram": mode, "aria-pressed": String(state.diagramMode === mode) },
    });

  container.append(
    group(
      "Deformation",
      toggleButton("📈 Deformed Shape", state.showDeformed, callbacks.onToggleDeformed, "deformed"),
      el("label", { class: "ribbon-field" }, el("span", { text: "Scale ×" }), scaleInput),
    ),
    group(
      "Reactions",
      toggleButton("🔄 Reactions", state.showReactions, callbacks.onToggleReactions, "reactions"),
    ),
    group(
      "Diagrams",
      diagramButton("📊 N", "axial"),
      diagramButton("📊 T", "shear"),
      diagramButton("📊 M", "moment"),
      diagramButton("🚫 None", "none"),
    ),
    group(
      "Checks",
      button("✅ Indicative Checks", callbacks.onShowChecks, { class: "btn btn--ribbon" }),
      button("🎯 Zoom Fit", callbacks.onZoomFit, { class: "btn btn--ribbon" }),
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

