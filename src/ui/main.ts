import "./styles.css";
import type { Project, SupportKind } from "../core/model/types.ts";
import { DEFAULT_LOAD_ANGLE_DEG } from "../core/model/types.ts";
import type { SolverResult } from "../core/model/results.ts";
import { maxInterpolatedDisplacement } from "../core/model/deformation.ts";
import { createEmptyProject, parseProjectJson, serializeProject } from "../core/schema/schema.ts";
import { validateProject } from "../core/validator/validator.ts";
import { History } from "../core/history.ts";
import * as editing from "../core/model/editing.ts";
import type { SolverRequest, SolverResponse } from "../solver/worker.ts";
import { Editor, type ContextTarget, type EditorHost, type ResultSelection } from "./editor.ts";
import { ContextMenu, type ContextMenuItem } from "./context-menu.ts";
import { ModalHost, alertDialog, confirmDialog } from "./modal.ts";
import { renderRibbon, type RibbonCallbacks, type RibbonState, type RibbonTab } from "./ribbon.ts";
import {
  openProjectOptions,
  openProgressDialog,
  openSaveSolvedPrompt,
} from "./dialogs.ts";
import { openExampleDialog, openWelcomeDialog } from "./welcome-dialog.ts";
import type { ExampleProject } from "./examples.ts";
import { openNodalLoadDialog, openMemberLoadDialog } from "./load-dialogs.ts";
import { openMaterialsDialog, openSectionsDialog } from "./library-dialog.ts";
import { openQuantitiesDialog } from "./quantities-dialog.ts";
import { renderPropertiesPanel, type NodalLoadValues, type PropertiesContext } from "./properties-panel.ts";
import { downloadText, pickTextFile, projectFilename, solvedFilename } from "./io.ts";
import { el } from "./dom.ts";
import {
  formatForce,
  formatLength,
  formatMoment,
  lengthUnitLabel,
  forceUnitLabel,
  stressUnitLabel,
} from "./units.ts";

declare global {
  interface Window {
    __frame2d?: {
      webgl2: boolean;
      solverVersion: string | null;
    };
  }
}

const canvas = document.getElementById("viewport") as HTMLCanvasElement;
const overlayCanvas = document.getElementById("overlay") as HTMLCanvasElement;
const ribbonPanel = document.getElementById("ribbon-panel") as HTMLElement;
const workerStatus = document.getElementById("worker-status") as HTMLElement;
const statusBar = document.getElementById("status-bar") as HTMLElement;
const propertiesPanel = document.getElementById("properties-panel") as HTMLElement;
const resultInfoPanel = document.getElementById("result-info") as HTMLElement;
const modalRoot = document.getElementById("modal-root") as HTMLElement;

const modalHost = new ModalHost(modalRoot);
const history = new History<Project>((state) => structuredClone(state));
const contextMenu = new ContextMenu();

let project: Project = createEmptyProject("Frame2D project");
let activeTab: RibbonTab = "file";
let dirty = false;
let supportKind: SupportKind = "pin";
let materialId = "steel-S235";
let sectionTypeId = "HEA200";
let statusMessage = "";
let solverVersion: string | null = null;

window.__frame2d = { webgl2: false, solverVersion: null };

// --- solver worker ---------------------------------------------------------

interface PendingSolve {
  resolve: (result: SolverResult) => void;
  reject: (error: Error & { code?: string }) => void;
  onProgress?: (progress: number, stage: string) => void;
}

const pendingSolves = new Map<string, PendingSolve>();
let requestCounter = 0;

// The solver worker is bundled as a separate entry point at `./solver-worker.js`
// (see scripts/dev.ts and scripts/build.ts).
export function solverWorkerUrl(base: string = document.baseURI): URL {
  return new URL("./solver-worker.js", base);
}

const worker = new Worker(solverWorkerUrl(), { type: "module" });

worker.onmessage = (event: MessageEvent<SolverResponse>) => {
  const response = event.data;
  if (response.type === "pong") {
    solverVersion = response.solverVersion;
    if (window.__frame2d) window.__frame2d.solverVersion = solverVersion;
    workerStatus.textContent = `Solver worker v${solverVersion} ready`;
    return;
  }
  if (response.type === "progress") {
    pendingSolves.get(response.requestId)?.onProgress?.(response.progress, response.stage);
    return;
  }
  const pending = pendingSolves.get(response.requestId);
  if (!pending) return;
  pendingSolves.delete(response.requestId);
  if (response.type === "result") {
    pending.resolve(response.result);
  } else if (response.type === "error") {
    const error = new Error(response.message) as Error & { code?: string };
    error.code = response.code;
    pending.reject(error);
  }
};

worker.onerror = (event) => {
  workerStatus.textContent = `Worker error: ${event.message}`;
};

function solveInWorker(
  input: Project,
  onProgress?: (progress: number, stage: string) => void,
): Promise<SolverResult> {
  return new Promise((resolve, reject) => {
    const requestId = `req-${++requestCounter}`;
    pendingSolves.set(requestId, { resolve, reject, onProgress });
    const { results: _ignored, ...projectInput } = input;
    const request: SolverRequest = { type: "solve", requestId, project: projectInput };
    worker.postMessage(request);
  });
}

const ping: SolverRequest = { type: "ping" };
worker.postMessage(ping);


// --- UI state helpers ------------------------------------------------------

let editor: Editor;

function setStatus(message: string): void {
  statusMessage = message;
  updateStatusBar();
}

function markDirty(): void {
  dirty = true;
  document.title = `Frame2D — ${project.name}${dirty ? " *" : ""}`;
}

function updateStatusBar(): void {
  const validation = validateProject(project);
  const issueCount = validation.errors.length + validation.warnings.length;
  const supportCount = project.nodes.filter((node) => node.support).length;
  const parts = [
    `📐 ${project.nodes.length} nodes · ${project.members.length} members · ${supportCount} supports`,
    issueCount > 0
      ? `⚠️ ${validation.errors.length} errors, ${validation.warnings.length} warnings`
      : "✅ No issues",
    `Units: ${lengthUnitLabel(project.options.units.lengthUnit)} / ${forceUnitLabel(project.options.units.forceUnit)} / ${stressUnitLabel(project.options.units.stressUnit)}`,
    activeTab === "draw"
      ? "✏️ Editable"
      : activeTab === "results"
        ? "🔒 Read-only results"
        : "🔒 Read-only",
  ];
  if (statusMessage) parts.push(statusMessage);
  statusBar.textContent = parts.join("  |  ");
  statusBar.title = validation.issues.map((i) => `${i.severity}: ${i.message}`).join("\n");
}

function refreshRibbon(): void {
  const state: RibbonState = {
    activeTab,
    tool: editor.tool,
    defaultMaterialId: materialId,
    defaultSectionTypeId: sectionTypeId,
    defaultSupportKind: supportKind,
    diagramMode: editor.diagramMode,
    deformationScale: editor.deformationScale,
    project,
    hasResults: Boolean(project.results),
    selectedNodeId: editor.selectedNodeId,
    selectedMemberId: editor.selectedMemberId,
    canUndo: history.canUndo(),
    canRedo: history.canRedo(),
  };
  renderRibbon(ribbonPanel, state, ribbonCallbacks);
}

function refreshProperties(): void {
  // Properties only exist in Draw / Edit and only while a node or member is selected.
  const hasSelection =
    (editor.selectedNodeId !== null && project.nodes.some((n) => n.id === editor.selectedNodeId)) ||
    (editor.selectedMemberId !== null &&
      project.members.some((m) => m.id === editor.selectedMemberId));
  const visible = activeTab === "draw" && hasSelection;
  propertiesPanel.style.display = visible ? "flex" : "none";
  if (!visible) return;
  renderPropertiesPanel(propertiesPanel, propertiesContext);
}

function resultRow(label: string, value: string): HTMLElement {
  return el(
    "div",
    { class: "result-info__row" },
    el("span", { class: "result-info__label", text: label }),
    el("span", { class: "result-info__value", text: value }),
  );
}

function renderResultInfo(): void {
  const selection: ResultSelection | null = editor.resultSelection;
  const results = project.results;
  if (activeTab !== "results" || !selection || !results) {
    resultInfoPanel.hidden = true;
    resultInfoPanel.replaceChildren();
    return;
  }
  const forceUnit = project.options.units.forceUnit;
  const lengthUnit = project.options.units.lengthUnit;
  if (selection.kind === "member") {
    const member = project.members.find((m) => m.id === selection.memberId);
    const memberResult = results.members.find((m) => m.memberId === selection.memberId);
    if (!member || !memberResult) {
      resultInfoPanel.hidden = true;
      resultInfoPanel.replaceChildren();
      return;
    }
    const maxDeflection = memberResult.displacement?.reduce(
      (max, point) => Math.max(max, Math.hypot(point.ux, point.uy)),
      0,
    );
    resultInfoPanel.hidden = false;
    resultInfoPanel.replaceChildren(
      el("div", { class: "result-info__title", text: "Member result" }),
      resultRow("Length", formatLength(memberResult.length, lengthUnit)),
      resultRow("Max |N|", formatForce(memberResult.maxAbsAxial, forceUnit)),
      resultRow("Max |T|", formatForce(memberResult.maxAbsShear, forceUnit)),
      resultRow("Max |M|", formatMoment(memberResult.maxAbsMoment, forceUnit)),
      ...(maxDeflection !== undefined
        ? [resultRow("Max |δ|", formatLength(maxDeflection, lengthUnit, 4))]
        : []),
    );
    return;
  }
  const reaction = results.reactions.find((r) => r.nodeId === selection.nodeId);
  const displacement = results.displacements.find((d) => d.nodeId === selection.nodeId);
  if (!reaction && !displacement) {
    resultInfoPanel.hidden = true;
    resultInfoPanel.replaceChildren();
    return;
  }
  const rows: HTMLElement[] = [el("div", { class: "result-info__title", text: "Node reaction / displacement" })];
  if (reaction) {
    rows.push(
      resultRow("Fx", formatForce(reaction.fx, forceUnit)),
      resultRow("Fy", formatForce(reaction.fy, forceUnit)),
      resultRow("Mz", formatMoment(reaction.mz, forceUnit)),
    );
  }
  if (displacement) {
    rows.push(
      resultRow("Ux", formatLength(displacement.ux, lengthUnit, 4)),
      resultRow("Uy", formatLength(displacement.uy, lengthUnit, 4)),
      resultRow("Rz", `${((displacement.rz * 180) / Math.PI).toFixed(3)}°`),
    );
  }
  resultInfoPanel.hidden = false;
  resultInfoPanel.replaceChildren(...rows);
}

function refresh(): void {
  editor.readOnly = activeTab !== "draw";
  editor.resultsMode = activeTab === "results";
  editor.requestRender();
  updateStatusBar();
  refreshRibbon();
  refreshProperties();
  renderResultInfo();
}

function setActiveTab(tab: RibbonTab): void {
  const previousTab = activeTab;
  activeTab = tab;
  for (const button of document.querySelectorAll<HTMLButtonElement>(".ribbon__tab")) {
    const active = button.dataset.tab === tab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  }
  if (tab !== "draw") {
    // Pan is the default (and only editing-neutral) operation outside Draw / Edit.
    editor.setSelection(null, null);
    editor.setTool("pan");
  } else if (previousTab !== "draw") {
    editor.setTool("select");
  }
  if (tab !== "results") editor.clearResultSelection();
  refresh();
}

/** Fit after the ribbon/viewport layout has settled (e.g. after loading a file). */
function zoomToFitAfterLayout(): void {
  requestAnimationFrame(() => {
    editor.resize();
    editor.zoomToFit();
  });
}

// --- model mutation & dialogs ---------------------------------------------

async function mutateProject(fn: (p: Project) => void): Promise<boolean> {
  if (activeTab !== "draw") {
    setStatus("Switch to Draw / Edit to modify the model.");
    return false;
  }
  const before = structuredClone(project);
  if (project.results) {
    const ok = await confirmDialog(
      modalHost,
      "Clear results?",
      "Modifying the model will clear the current results. Continue?",
      "Modify & clear",
      "Cancel",
    );
    if (!ok) {
      editor.requestRender();
      return false;
    }
    delete project.results;
    editor.clearResultSelection();
  }
  history.push(before);
  fn(project);
  markDirty();
  refresh();
  return true;
}

async function commitNodeMove(nodeId: string, original: { x: number; y: number }): Promise<void> {
  const before = structuredClone(project);
  editing.setNodePosition(before, nodeId, original.x, original.y);
  if (project.results) {
    const ok = await confirmDialog(
      modalHost,
      "Clear results?",
      "Moving a node will clear the current results. Continue?",
      "Move & clear",
      "Cancel",
    );
    if (!ok) {
      editing.setNodePosition(project, nodeId, original.x, original.y);
      editor.requestRender();
      return;
    }
    delete project.results;
    editor.clearResultSelection();
    if (activeTab === "results") setActiveTab("draw");
  }
  // Nodes at the same position are merged automatically.
  editing.mergeCoincidentNodes(project);
  history.push(before);
  markDirty();
  refresh();
}

function undo(): void {
  const previous = history.undo(project);
  if (!previous) {
    setStatus("Nothing to undo");
    return;
  }
  project = previous;
  editor.setSelection(null, null);
  if (activeTab === "results" && !project.results) setActiveTab("draw");
  markDirty();
  refresh();
  setStatus("↩️ Undo");
}

function redo(): void {
  const next = history.redo(project);
  if (!next) {
    setStatus("Nothing to redo");
    return;
  }
  project = next;
  editor.setSelection(null, null);
  if (activeTab === "results" && !project.results) setActiveTab("draw");
  markDirty();
  refresh();
  setStatus("↪️ Redo");
}

async function editNodalLoad(nodeId: string): Promise<void> {
  const node = project.nodes.find((n) => n.id === nodeId);
  const existing = node?.load;
  const current = existing
    ? { fx: existing.fx, fy: existing.fy, mz: existing.mz }
    : { fx: 0, fy: 0, mz: 0 };
  const input = await openNodalLoadDialog(modalHost, project, nodeId, current);
  if (!input) return;
  await mutateProject((p) => {
    const target = p.nodes.find((n) => n.id === nodeId);
    if (!target) return;
    if (input.fx !== 0 || input.fy !== 0 || input.mz !== 0) {
      target.load = { fx: input.fx, fy: input.fy, mz: input.mz };
    } else {
      delete target.load;
    }
  });
}

async function editMemberLoad(memberId: string): Promise<void> {
  const member = project.members.find((m) => m.id === memberId);
  const current = editing.memberLoadValues(member?.load) ?? {
    magnitude: 0,
    angle: DEFAULT_LOAD_ANGLE_DEG,
    distribution: "uniform" as const,
  };
  const input = await openMemberLoadDialog(modalHost, project, memberId, {
    magnitude: current.magnitude,
    angleDeg: current.angle,
    distribution: current.distribution,
  });
  if (!input) return;
  await mutateProject((p) =>
    editing.setMemberLoad(p, memberId, {
      magnitude: input.magnitude,
      angle: input.angleDeg,
      distribution: input.distribution,
    }),
  );
}

function setSupportAt(nodeId: string, kind: SupportKind): void {
  void mutateProject((p) => {
    const node = p.nodes.find((n) => n.id === nodeId);
    if (node) node.support = kind;
  });
}

function addSupportAtPoint(point: { x: number; y: number }, kind: SupportKind): void {
  void mutateProject((p) => {
    const node = editing.ensureNodeAt(p, point, 0.05);
    node.support = kind;
  });
}

function splitMemberAt(memberId: string, point: { x: number; y: number }): void {
  void mutateProject((p) => {
    editing.splitMember(p, memberId, point);
  });
}

function removeSupportAt(nodeId: string): void {
  void mutateProject((p) => {
    const node = p.nodes.find((n) => n.id === nodeId);
    if (node) delete node.support;
  });
}

function deleteNode(nodeId: string): void {
  editor.setSelection(null, null);
  void mutateProject((p) => editing.removeNode(p, nodeId));
}

function deleteMember(memberId: string): void {
  editor.setSelection(null, null);
  void mutateProject((p) => editing.removeMember(p, memberId));
}

function deleteNodalLoad(nodeId: string): void {
  void mutateProject((p) => {
    const node = p.nodes.find((n) => n.id === nodeId);
    if (node) delete node.load;
  });
}

function deleteMemberLoad(memberId: string): void {
  void mutateProject((p) => {
    const member = p.members.find((m) => m.id === memberId);
    if (member) delete member.load;
  });
}

function breakRigidGroupAt(nodeId: string): void {
  void mutateProject((p) => editing.breakRigidGroup(p, nodeId));
}

function addNodeAtPoint(point: { x: number; y: number }): void {
  void mutateProject((p) => {
    editing.ensureNodeAt(p, point, 0.05);
  });
}

function addNodalLoadAtPoint(point: { x: number; y: number }): void {
  let nodeId: string | null = null;
  void mutateProject((p) => {
    nodeId = editing.ensureNodeAt(p, point, 0.05).id;
  }).then(() => {
    if (nodeId) void editNodalLoad(nodeId);
  });
}

function openContextMenu(clientX: number, clientY: number, target: ContextTarget): void {
  const items: ContextMenuItem[] = [];
  const readOnly = activeTab !== "draw";
  if (!readOnly) {
    if (target.supportKind && target.nodeId) {
      const nodeId = target.nodeId;
      items.push(
        { label: "🧱 Set pin support", onSelect: () => setSupportAt(nodeId, "pin") },
        { label: "🧱 Set roller support", onSelect: () => setSupportAt(nodeId, "roller") },
        { label: "🧱 Set fixed support", onSelect: () => setSupportAt(nodeId, "fixed") },
        { label: "🗑️ Remove support", onSelect: () => removeSupportAt(nodeId) },
        { label: "🗑️ Delete node", onSelect: () => deleteNode(nodeId) },
      );
    } else if (target.nodeId) {
      const nodeId = target.nodeId;
      const node = project.nodes.find((n) => n.id === nodeId);
      const hasSupport = Boolean(node?.support);
      items.push(
        { label: "🧱 Set pin support", onSelect: () => setSupportAt(nodeId, "pin") },
        { label: "🧱 Set roller support", onSelect: () => setSupportAt(nodeId, "roller") },
        { label: "🧱 Set fixed support", onSelect: () => setSupportAt(nodeId, "fixed") },
      );
      if (hasSupport) {
        items.push({ label: "🗑️ Remove support", onSelect: () => removeSupportAt(nodeId) });
      }
      items.push(
        { label: "⬇️ Add/edit nodal load…", onSelect: () => void editNodalLoad(nodeId) },
        {
          label: "📏 Draw member from here",
          onSelect: () => {
            editor.setTool("member");
            refreshRibbon();
          },
        },
        { label: "🗑️ Delete node", onSelect: () => deleteNode(nodeId) },
      );
      if (node?.load) {
        items.splice(items.length - 2, 0, {
          label: "🗑️ Delete load",
          onSelect: () => deleteNodalLoad(nodeId),
        });
      }
    } else if (target.memberId) {
      const memberId = target.memberId;
      const member = project.members.find((m) => m.id === memberId);
      items.push(
        { label: "📉 Add/edit member load…", onSelect: () => void editMemberLoad(memberId) },
        { label: "✂️ Split member here", onSelect: () => splitMemberAt(memberId, target.world) },
        { label: "🗑️ Delete member", onSelect: () => deleteMember(memberId) },
      );
      if (member?.load) {
        items.splice(items.length - 1, 0, {
          label: "🗑️ Delete load",
          onSelect: () => deleteMemberLoad(memberId),
        });
      }
    } else if (target.rigidArc) {
      const nodeId = target.rigidArc.nodeId;
      items.push(
        { label: "🔓 Break rigid group", onSelect: () => breakRigidGroupAt(nodeId) },
        { label: "🗑️ Delete node", onSelect: () => deleteNode(nodeId) },
      );
    } else {
      items.push(
        {
          label: "📏 Draw member from here",
          onSelect: () => {
            editor.setTool("member");
            refreshRibbon();
          },
        },
        { label: "🧱 Add pin support here", onSelect: () => addSupportAtPoint(target.world, "pin") },
        { label: "🧱 Add roller support here", onSelect: () => addSupportAtPoint(target.world, "roller") },
        { label: "🧱 Add fixed support here", onSelect: () => addSupportAtPoint(target.world, "fixed") },
        { label: "⬇️ Add nodal load here", onSelect: () => addNodalLoadAtPoint(target.world) },
        { label: "➕ Add node here", onSelect: () => addNodeAtPoint(target.world) },
      );
    }
    items.push({ label: "", separator: true, onSelect: () => {} });
  }
  items.push(
    { label: "↩️ Undo", onSelect: undo, disabled: !history.canUndo() },
    { label: "↪️ Redo", onSelect: redo, disabled: !history.canRedo() },
    { label: "🎯 Zoom fit", onSelect: () => editor.zoomToFit() },
  );
  contextMenu.open(clientX, clientY, items);
}

const editorHost: EditorHost = {
  getProject: () => project,
  getResults: () => project.results ?? null,
  mutate: (fn) => {
    void mutateProject(fn);
  },
  commitNodeMove: (nodeId, original) => {
    void commitNodeMove(nodeId, original);
  },
  onSelectionChanged: (nodeId, memberId) => {
    if (memberId) setStatus("Selected member");
    else if (nodeId) setStatus("Selected node");
    else setStatus("");
    refreshProperties();
  },
  onResultSelectionChanged: () => {
    renderResultInfo();
  },
  onToolChanged: () => {
    refreshRibbon();
  },
  onStatus: (text) => setStatus(text),
  openNodalLoadDialog: (nodeId) => {
    void editNodalLoad(nodeId);
  },
  openMemberLoadDialog: (memberId) => {
    void editMemberLoad(memberId);
  },
  openContextMenu: (clientX, clientY, target) => openContextMenu(clientX, clientY, target),
  getSupportKind: () => supportKind,
  getMaterialId: () => materialId,
  getSectionTypeId: () => sectionTypeId,
};

const propertiesContext: PropertiesContext = {
  get project() {
    return project;
  },
  get selectedNodeId() {
    return editor.selectedNodeId;
  },
  get selectedMemberId() {
    return editor.selectedMemberId;
  },
  onMemberMaterial: (memberId, id) => {
    void mutateProject((p) => {
      const member = p.members.find((m) => m.id === memberId);
      if (member) member.materialId = id;
    });
  },
  onMemberSection: (memberId, id) => {
    void mutateProject((p) => {
      const member = p.members.find((m) => m.id === memberId);
      if (member) member.sectionTypeId = id;
    });
  },
  onMemberLoad: (memberId, values) => {
    void mutateProject((p) => editing.setMemberLoad(p, memberId, values));
  },
  onNodeMove: (nodeId, x, y) => {
    void mutateProject((p) => {
      editing.moveNode(p, nodeId, x, y);
    });
  },
  onSupportKind: (nodeId, kind) => {
    void mutateProject((p) => {
      const node = p.nodes.find((n) => n.id === nodeId);
      if (!node) return;
      if (kind) node.support = kind;
      else delete node.support;
    });
  },
  onNodalLoad: (nodeId, values: NodalLoadValues | null) => {
    void mutateProject((p) => {
      const node = p.nodes.find((n) => n.id === nodeId);
      if (!node) return;
      if (values && (values.fx !== 0 || values.fy !== 0 || values.mz !== 0)) {
        node.load = { fx: values.fx, fy: values.fy, mz: values.mz };
      } else {
        delete node.load;
      }
    });
  },
  onDeleteNode: (nodeId) => {
    editor.setSelection(null, null);
    void mutateProject((p) => editing.removeNode(p, nodeId));
  },
  onDeleteMember: (memberId) => {
    editor.setSelection(null, null);
    void mutateProject((p) => editing.removeMember(p, memberId));
  },
  onSplitMember: (memberId) => {
    void mutateProject((p) => {
      const member = p.members.find((m) => m.id === memberId);
      if (!member) return;
      const a = p.nodes.find((n) => n.id === member.nodeI);
      const b = p.nodes.find((n) => n.id === member.nodeJ);
      if (!a || !b) return;
      editing.splitMember(p, memberId, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    });
  },
  onMemberAngleAtNode: (nodeId, memberId, angleDeg) => {
    void mutateProject((p) => editing.setMemberAngleAtNode(p, nodeId, memberId, angleDeg));
  },
  onAddToRigidGroup: (nodeId, groupIndex, memberId) => {
    void mutateProject((p) => editing.addToRigidGroup(p, nodeId, groupIndex, memberId));
  },
  onRemoveFromRigidGroup: (nodeId, groupIndex, memberId) => {
    void mutateProject((p) => editing.removeFromRigidGroup(p, nodeId, groupIndex, memberId));
  },
  onCreateRigidGroup: (nodeId, memberIds) => {
    void mutateProject((p) => editing.createRigidGroupFromMembers(p, nodeId, memberIds));
  },
  onBreakRigidGroups: (nodeId) => {
    void mutateProject((p) => editing.breakRigidGroup(p, nodeId));
  },
  onConnectAllRigid: (nodeId) => {
    void mutateProject((p) => editing.connectAllRigidGroups(p, nodeId));
  },
};


// --- file operations -------------------------------------------------------

async function newProject(): Promise<void> {
  if (project.nodes.length > 0 || project.members.length > 0) {
    const ok = await confirmDialog(
      modalHost,
      "New project",
      "Discard the current project and start a new one?",
      "New project",
      "Cancel",
    );
    if (!ok) return;
  }
  project = createEmptyProject("Frame2D project");
  history.clear();
  dirty = false;
  document.title = "Frame2D — 2D Frame Editor";
  editor.setSelection(null, null);
  editor.diagramMode = "deformed";
  setActiveTab("draw");
  zoomToFitAfterLayout();
  setStatus("New project created");
}

/**
 * Activate a project loaded from a file or an example. Projects with embedded
 * results open in the Solver / Results tab; editable projects open in Draw/Edit.
 */
function applyLoadedProject(loaded: Project, message: string): void {
  project = loaded;
  history.clear();
  dirty = false;
  document.title = `Frame2D — ${project.name}`;
  editor.setSelection(null, null);
  editor.diagramMode = "deformed";
  if (project.results) {
    editor.deformationScale = computeDeformationScale(project, project.results);
    setActiveTab("results");
  } else {
    setActiveTab("draw");
  }
  zoomToFitAfterLayout();
  setStatus(message);
}

async function loadProject(): Promise<void> {
  const file = await pickTextFile();
  if (!file) return;
  try {
    const parsed = parseProjectJson(file.text);
    applyLoadedProject(parsed, `Loaded ${file.name}`);
  } catch (error) {
    await alertDialog(
      modalHost,
      "Load failed",
      error instanceof Error ? error.message : String(error),
    );
  }
}

function loadExample(example: ExampleProject): void {
  applyLoadedProject(example.create(), `Loaded example: ${example.name}`);
}

async function showWelcome(): Promise<void> {
  const action = await openWelcomeDialog(modalHost);
  if (action === "new") {
    await newProject();
  } else if (action === "open") {
    await loadProject();
  } else if (action === "example") {
    const example = await openExampleDialog(modalHost);
    if (example) loadExample(example);
  }
}

function saveProject(): void {
  editing.embedUsedLibrary(project);
  downloadText(projectFilename(project.name), serializeProject(project));
  dirty = false;
  document.title = `Frame2D — ${project.name}`;
  setStatus("Project saved");
}

async function projectOptions(): Promise<void> {
  const before = structuredClone(project);
  const changed = await openProjectOptions(modalHost, project);
  if (!changed) return;
  const solverChanged =
    before.options.solver.g !== project.options.solver.g ||
    before.options.solver.includeSelfWeight !== project.options.solver.includeSelfWeight;
  if (solverChanged && project.results) {
    const ok = await confirmDialog(
      modalHost,
      "Clear results?",
      "Changing solver settings clears the current results. Continue?",
      "Apply & clear",
      "Cancel",
    );
    if (!ok) {
      project = before;
      refresh();
      return;
    }
    delete project.results;
    editor.clearResultSelection();
    if (activeTab === "results") setActiveTab("draw");
  }
  history.push(before);
  markDirty();
  refresh();
}

async function materialsLibrary(): Promise<void> {
  const before = structuredClone(project);
  const changed = await openMaterialsDialog(modalHost, project);
  if (changed) {
    history.push(before);
    markDirty();
    refresh();
  }
}

async function sectionsLibrary(): Promise<void> {
  const before = structuredClone(project);
  const changed = await openSectionsDialog(modalHost, project);
  if (changed) {
    history.push(before);
    markDirty();
    refresh();
  }
}

/**
 * Import custom / customized materials and sections from another project JSON
 * file into the current project library. Base built-ins are already available
 * everywhere, so only project-defined entries are imported.
 */
async function importLibrary(): Promise<void> {
  const file = await pickTextFile();
  if (!file) return;
  let source: Project;
  try {
    source = parseProjectJson(file.text);
  } catch (error) {
    await alertDialog(
      modalHost,
      "Import failed",
      error instanceof Error ? error.message : String(error),
    );
    return;
  }
  const library = editing.extractProjectLibrary(source);
  if (library.materials.length === 0 && library.sectionTypes.length === 0) {
    await alertDialog(
      modalHost,
      "Nothing to import",
      `${file.name} contains no custom or customized materials/sections.`,
    );
    return;
  }
  const conflicts = editing.countLibraryConflicts(project, library);
  if (conflicts > 0) {
    const ok = await confirmDialog(
      modalHost,
      "Replace project items?",
      `${file.name} defines ${conflicts} item(s) that already exist in this project with different values. Replace them with the imported definitions?`,
      "Import & replace",
      "Cancel",
    );
    if (!ok) return;
  }
  const before = structuredClone(project);
  const result = editing.mergeProjectLibrary(project, library);
  const importedMaterials = result.addedMaterials + result.updatedMaterials;
  const importedSections = result.addedSections + result.updatedSections;
  if (importedMaterials === 0 && importedSections === 0) {
    setStatus(`Library already matches ${file.name}`);
    return;
  }
  history.push(before);
  markDirty();
  refresh();
  setStatus(
    `Imported ${importedMaterials} material(s) and ${importedSections} section(s) from ${file.name}`,
  );
}

function computeDeformationScale(p: Project, result: SolverResult): number {
  const maxDisplacement = Math.max(
    result.maxDisplacement,
    maxInterpolatedDisplacement(p, result),
  );
  if (!(maxDisplacement > 0) || p.nodes.length === 0) return 1;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of p.nodes) {
    minX = Math.min(minX, node.x);
    maxX = Math.max(maxX, node.x);
    minY = Math.min(minY, node.y);
    maxY = Math.max(maxY, node.y);
  }
  const diagonal = Math.hypot(maxX - minX, maxY - minY) || 1;
  const target = 0.08 * diagonal;
  const scale = Math.max(1, Math.min(1e6, target / maxDisplacement));
  return Number(scale.toPrecision(2));
}


async function runSolver(): Promise<void> {
  if (project.members.length === 0) {
    await alertDialog(modalHost, "Nothing to solve", "Draw at least one member first.");
    return;
  }
  const progress = openProgressDialog(modalHost, "Solving…");
  try {
    const result = await solveInWorker(project, (value, stage) => progress.update(value, stage));
    progress.close();
    project.results = result;
    editor.clearResultSelection();
    editor.deformationScale = computeDeformationScale(project, result);
    editor.diagramMode = "deformed";
    setActiveTab("results");
    markDirty();
    refresh();
    zoomToFitAfterLayout();
    setStatus(`Solved with solver v${result.solverVersion}`);
    const filename = await openSaveSolvedPrompt(modalHost, solvedFilename(project.name));
    if (filename) {
      editing.embedUsedLibrary(project);
      downloadText(filename, serializeProject(project));
      setStatus(`Solved project saved as ${filename}`);
    }
  } catch (error) {
    progress.close();
    const err = error as Error & { code?: string };
    await alertDialog(modalHost, "Solver error", `${err.code ? `[${err.code}] ` : ""}${err.message}`);
    setStatus("Solver failed");
  }
}

const ribbonCallbacks: RibbonCallbacks = {
  onTabChange: setActiveTab,
  onNew: () => void newProject(),
  onLoad: () => void loadProject(),
  onSave: () => saveProject(),
  onProjectOptions: () => void projectOptions(),
  onToolChange: (tool) => {
    // Clicking the already-active function again returns to the default Select tool.
    if (tool === editor.tool) {
      editor.setTool("select");
      setStatus("Select tool");
      return;
    }
    if (tool === "delete") {
      if (editor.selectedNodeId || editor.selectedMemberId) {
        // Delete the current selection immediately without activating Delete mode.
        editor.deleteSelection();
        return;
      }
      editor.setTool("delete");
      setStatus("Delete: click a node or member to remove it. Press Esc to return to Select.");
      return;
    }
    if (tool === "member-load" && editor.selectedMemberId) {
      const memberId = editor.selectedMemberId;
      editor.setTool("select");
      void editMemberLoad(memberId);
      return;
    }
    if (tool === "nodal-load" && editor.selectedNodeId) {
      const nodeId = editor.selectedNodeId;
      editor.setTool("select");
      void editNodalLoad(nodeId);
      return;
    }
    editor.setTool(tool);
    refreshRibbon();
  },
  onMaterials: () => void materialsLibrary(),
  onSections: () => void sectionsLibrary(),
  onImportLibrary: () => void importLibrary(),
  onQuantities: () => openQuantitiesDialog(modalHost, project),
  onDefaultMaterialChange: (id) => {
    materialId = id;
    refreshRibbon();
    refreshProperties();
  },
  onDefaultSectionChange: (id) => {
    sectionTypeId = id;
    refreshRibbon();
    refreshProperties();
  },
  onDefaultSupportChange: (kind) => {
    supportKind = kind;
    refreshRibbon();
    refreshProperties();
  },
  onUndo: () => undo(),
  onRedo: () => redo(),
  onRunSolver: () => void runSolver(),
  onDiagramMode: (mode) => {
    editor.diagramMode = mode;
    editor.requestRender();
    refreshRibbon();
  },
  onDeformationScale: (scale) => {
    editor.deformationScale = scale;
    editor.requestRender();
  },
};

// --- init ------------------------------------------------------------------

try {
  editor = new Editor(canvas, overlayCanvas, editorHost);
  window.__frame2d = { webgl2: true, solverVersion: window.__frame2d?.solverVersion ?? solverVersion };
} catch (error) {
  workerStatus.textContent = `WebGL2 unavailable: ${error instanceof Error ? error.message : String(error)}`;
  window.__frame2d = { webgl2: false, solverVersion: null };
  throw error;
}

for (const tabButton of document.querySelectorAll<HTMLButtonElement>(".ribbon__tab")) {
  tabButton.addEventListener("click", () => {
    const tab = tabButton.dataset.tab as RibbonTab | undefined;
    if (tab) setActiveTab(tab);
  });
}

document.getElementById("zoom-fit")?.addEventListener("click", () => editor.zoomToFit());

document.addEventListener("keydown", (event) => {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  ) {
    return;
  }
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key === "z" && !event.shiftKey) {
    event.preventDefault();
    undo();
  } else if ((key === "z" && event.shiftKey) || key === "y") {
    event.preventDefault();
    redo();
  }
});

document.title = "Frame2D — 2D Frame Editor";
setActiveTab("file");
setStatus("Ready — draw a structure in the Draw tab");
void showWelcome();

