import "./styles.css";
import type { Project } from "../core/model/types.ts";
import type { SolverResult } from "../core/model/results.ts";
import { maxInterpolatedDisplacement } from "../core/model/deformation.ts";
import { createEmptyProject, parseProjectJson, serializeProject } from "../core/schema/schema.ts";
import { validateProject } from "../core/validator/validator.ts";
import { History } from "../core/history.ts";
import * as editing from "../core/model/editing.ts";
import type { SolverRequest, SolverResponse } from "../solver/worker.ts";
import { Editor, type EditorHost } from "./editor.ts";
import { ModalHost, alertDialog, confirmDialog } from "./modal.ts";
import { renderRibbon, type RibbonCallbacks, type RibbonState, type RibbonTab } from "./ribbon.ts";
import { openProjectOptions, openProgressDialog } from "./dialogs.ts";
import { openExampleDialog, openWelcomeDialog } from "./welcome-dialog.ts";
import type { ExampleProject } from "./examples.ts";
import { openMaterialsDialog, openSectionsDialog } from "./library-dialog.ts";
import { openFamiliesDialog } from "./families-dialog.ts";
import { openQuantitiesDialog } from "./quantities-dialog.ts";
import { renderPropertiesPanel, type NodalLoadValues, type PropertiesContext } from "./properties-panel.ts";
import { downloadText, pickTextFile, projectFilename } from "./io.ts";
import { lengthUnitLabel, forceUnitLabel, stressUnitLabel } from "./units.ts";
import { formatTechStatus } from "./status-tech.ts";

declare global {
  interface Window {
    __frame2d?: {
      webgl2: boolean;
      solverVersion: string | null;
    };
    /** Defined inline in index.html so the loading/error screens work even before this module loads. */
    __frame2dBoot?: {
      ready(): void;
      fail(title: string, message: string, detail?: unknown): void;
      isReady(): boolean;
    };
  }
}

/** Show the critical error screen (defined inline in index.html). */
function showFatalError(title: string, message: string, detail?: unknown): void {
  window.__frame2dBoot?.fail(title, message, detail);
}

const canvas = document.getElementById("viewport") as HTMLCanvasElement;
const overlayCanvas = document.getElementById("overlay") as HTMLCanvasElement;
const ribbonPanel = document.getElementById("ribbon-panel") as HTMLElement;
const workerStatus = document.getElementById("worker-status") as HTMLElement;
const statusMain = document.getElementById("status-main") as HTMLElement;
const statusTech = document.getElementById("status-tech") as HTMLElement;
const propertiesPanel = document.getElementById("properties-panel") as HTMLElement;
const modalRoot = document.getElementById("modal-root") as HTMLElement;
const runSolverButton = document.getElementById("run-solver") as HTMLButtonElement | null;

const modalHost = new ModalHost(modalRoot);
const history = new History<Project>((state) => structuredClone(state));

let project: Project = createEmptyProject("Frame2D project");
let activeTab: RibbonTab = "file";
let dirty = false;
let statusMessage = "";
let solverVersion: string | null = null;
let solving = false;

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

let worker: Worker | null = null;

function initSolverWorker(): void {
  try {
    const created = new Worker(solverWorkerUrl(), { type: "module" });
    worker = created;

    created.onmessage = (event: MessageEvent<SolverResponse>) => {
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

    created.onerror = (event) => {
      workerStatus.textContent = `Worker error: ${event.message}`;
      showFatalError(
        "Solver worker failed",
        "Frame2D could not start or reach its solver worker. Reload the page to try again.",
        event.message || "Worker error",
      );
    };

    const ping: SolverRequest = { type: "ping" };
    created.postMessage(ping);
  } catch (error) {
    worker = null;
    workerStatus.textContent = "Solver worker unavailable";
    showFatalError(
      "Solver worker unavailable",
      "Frame2D could not start its solver worker. Your browser may block Web Workers or the script failed to load.",
      error instanceof Error ? error.message : String(error),
    );
  }
}

function solveInWorker(
  input: Project,
  onProgress?: (progress: number, stage: string) => void,
): Promise<SolverResult> {
  return new Promise((resolve, reject) => {
    if (!worker) {
      reject(new Error("The solver worker is unavailable."));
      return;
    }
    const requestId = `req-${++requestCounter}`;
    pendingSolves.set(requestId, { resolve, reject, onProgress });
    const { results: _ignored, ...projectInput } = input;
    const request: SolverRequest = { type: "solve", requestId, project: projectInput };
    worker.postMessage(request);
  });
}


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
  ];
  if (statusMessage) parts.push(statusMessage);
  statusMain.textContent = parts.join("  |  ");
  // Tooltip lists the user-facing messages (never technical node/member ids);
  // per-item issues are shown in the Properties Panel for the selected node/member.
  const messages = [...new Set(validation.issues.map((i) => `${i.severity}: ${i.message}`))];
  statusMain.title = messages.join("\n");
}

/** Refresh the right-aligned live technical readout (hardware acceleration, FPS, frame time, canvas). */
function updateTechStatus(): void {
  const stats = editor ? editor.getRenderStats() : null;
  const items = formatTechStatus(window.__frame2d?.webgl2 === true, stats);
  statusTech.replaceChildren(
    ...items.map((text, index) => {
      const item = document.createElement("span");
      item.className = "status-bar__tech-item";
      item.textContent = text;
      if (index === 0) item.title = "WebGL2 hardware-accelerated rendering is active.";
      return item;
    }),
  );
  statusTech.title =
    "Live technical readout: hardware acceleration (WebGL2), FPS while rendering, last frame time, canvas size / pixel ratio, zoom.";
}

/**
 * Keep the saved default family valid for the current project families.
 * New projects start with no families at all; a default is only chosen once one exists.
 */
function syncDefaultFamily(): void {
  const defaults = project.options.defaults;
  if (project.families.length === 0) {
    defaults.defaultFamilyId = null;
    return;
  }
  if (
    !defaults.defaultFamilyId ||
    !project.families.some((family) => family.id === defaults.defaultFamilyId)
  ) {
    defaults.defaultFamilyId = project.families[0]!.id;
  }
}

/**
 * Apply the saved results-view defaults (diagram mode + deformation scale) to
 * the editor when a project is created, loaded or restored from history. A null
 * deformation scale falls back to auto-fitting the current results (or 1).
 */
function syncViewStateFromDefaults(): void {
  const defaults = project.options.defaults;
  editor.diagramMode = defaults.diagramMode;
  editor.deformationScale =
    defaults.deformationScale ??
    (project.results ? computeDeformationScale(project, project.results) : 1);
}

/** Run Solver lives in the editor and only exists while there are no results. */
function updateRunSolverButton(): void {
  if (!runSolverButton) return;
  const hasResults = Boolean(project.results);
  runSolverButton.hidden = hasResults;
  runSolverButton.disabled = hasResults || solving;
}

function refreshRibbon(): void {
  syncDefaultFamily();
  const state: RibbonState = {
    activeTab,
    tool: editor.tool,
    defaultFamilyId: project.options.defaults.defaultFamilyId ?? "",
    memberRigidBothEnds: project.options.defaults.memberRigidBothEnds,
    diagramMode: project.options.defaults.diagramMode,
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
  // The properties panel is visible on every tab whenever a node or member is
  // selected; it is hidden when nothing is selected.
  const hasSelection =
    (editor.selectedNodeId !== null && project.nodes.some((n) => n.id === editor.selectedNodeId)) ||
    (editor.selectedMemberId !== null &&
      project.members.some((m) => m.id === editor.selectedMemberId));
  propertiesPanel.style.display = hasSelection ? "flex" : "none";
  if (!hasSelection) {
    propertiesPanel.replaceChildren();
    propertiesPanel.classList.remove("properties-panel--selected");
    return;
  }
  renderPropertiesPanel(propertiesPanel, propertiesContext);
}

function refresh(): void {
  // A Member function without any family can never draw anything: deactivate it.
  if (project.families.length === 0 && editor.tool === "member") {
    editor.setTool("select");
  }
  editor.requestRender();
  updateStatusBar();
  updateRunSolverButton();
  refreshRibbon();
  refreshProperties();
}

function setActiveTab(tab: RibbonTab): void {
  // Leaving Draw / Edit cancels the active drawing/editing function (Member,
  // Move Node, Delete) and returns to Select.
  if (tab !== "draw" && typeof editor !== "undefined" && editor && editor.tool !== "select") {
    editor.cancelOperation();
  }
  activeTab = tab;
  for (const button of document.querySelectorAll<HTMLButtonElement>(".ribbon__tab")) {
    const active = button.dataset.tab === tab;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  }
  // Opening Results without results runs the solver automatically. Empty or
  // invalid models are left unsolved so no error modal pops up on tab switch;
  // the Run Solver button in the editor covers that case.
  if (tab === "results" && !project.results && !solving) {
    refresh();
    if (project.members.length > 0 && validateProject(project).isValid) {
      void runSolver();
    } else {
      setStatus("No results yet — run the solver from the editor");
    }
    return;
  }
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
  }
  history.push(before);
  fn(project);
  // Editing returns to Draw / Edit.
  if (activeTab !== "draw") setActiveTab("draw");
  markDirty();
  refresh();
  return true;
}

/** Move a node to a point chosen with the Move Node tool (asks before clearing results). */
async function moveNodeTo(nodeId: string, x: number, y: number): Promise<void> {
  const before = structuredClone(project);
  if (project.results) {
    const ok = await confirmDialog(
      modalHost,
      "Clear results?",
      "Moving a node will clear the current results. Continue?",
      "Move & clear",
      "Cancel",
    );
    if (!ok) {
      setStatus("Move cancelled");
      editor.requestRender();
      return;
    }
    delete project.results;
  }
  if (activeTab !== "draw") setActiveTab("draw");
  editing.moveNode(project, nodeId, x, y);
  history.push(before);
  markDirty();
  refresh();
  setStatus("Node moved");
}

function undo(): void {
  const previous = history.undo(project);
  if (!previous) {
    setStatus("Nothing to undo");
    return;
  }
  project = previous;
  editor.setSelection(null, null);
  syncViewStateFromDefaults();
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
  syncViewStateFromDefaults();
  if (activeTab === "results" && !project.results) setActiveTab("draw");
  markDirty();
  refresh();
  setStatus("↪️ Redo");
}

const editorHost: EditorHost = {
  getProject: () => project,
  getResults: () => project.results ?? null,
  mutate: (fn) => {
    void mutateProject(fn);
  },
  moveNodeTo: (nodeId, x, y) => {
    void moveNodeTo(nodeId, x, y);
  },
  onSelectionChanged: (nodeId, memberId) => {
    if (memberId) setStatus("Selected member");
    else if (nodeId) setStatus("Selected node");
    else setStatus("");
    refreshProperties();
  },
  onToolChanged: () => {
    refreshRibbon();
  },
  onStatus: (text) => setStatus(text),
  getFamilyId: () => project.options.defaults.defaultFamilyId ?? "",
  getMemberRigidBothEnds: () => project.options.defaults.memberRigidBothEnds,
};

const propertiesContext: PropertiesContext = {
  get project() {
    return project;
  },
  get results() {
    return project.results ?? null;
  },
  get validation() {
    return validateProject(project);
  },
  get selectedNodeId() {
    return editor.selectedNodeId;
  },
  get selectedMemberId() {
    return editor.selectedMemberId;
  },
  onMemberFamily: (memberId, id) => {
    void mutateProject((p) => {
      const member = p.members.find((m) => m.id === memberId);
      if (member) member.familyId = id;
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
  onMemberLengthAtNode: (nodeId, memberId, length) => {
    void mutateProject((p) => editing.setMemberLengthAtNode(p, nodeId, memberId, length));
  },
  onAddToRigidGroup: (nodeId, groupIndex, memberId) => {
    void mutateProject((p) => editing.addToRigidGroup(p, nodeId, groupIndex, memberId));
  },
  onRemoveFromRigidGroup: (nodeId, groupIndex, memberId) => {
    void mutateProject((p) => editing.removeFromRigidGroup(p, nodeId, groupIndex, memberId));
  },
  onRemoveMemberRigidConnections: (memberId) => {
    void mutateProject((p) => {
      const member = p.members.find((m) => m.id === memberId);
      if (!member) return;
      editing.removeMemberFromRigidGroups(p, member.nodeI, memberId);
      editing.removeMemberFromRigidGroups(p, member.nodeJ, memberId);
    });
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
  onClose: () => {
    editor.setSelection(null, null);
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
  syncViewStateFromDefaults();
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
  syncDefaultFamily();
  history.clear();
  dirty = false;
  document.title = `Frame2D — ${project.name}`;
  editor.setSelection(null, null);
  syncViewStateFromDefaults();
  if (project.results) {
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
  syncDefaultFamily();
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

async function familiesManager(): Promise<void> {
  const before = structuredClone(project);
  const changed = await openFamiliesDialog(modalHost, project);
  if (!changed) return;
  if (project.results) {
    const ok = await confirmDialog(
      modalHost,
      "Clear results?",
      "Changing families can affect the model results. Continue?",
      "Apply & clear",
      "Cancel",
    );
    if (!ok) {
      project = before;
      refresh();
      return;
    }
    delete project.results;
    if (activeTab === "results") setActiveTab("draw");
  }
  syncDefaultFamily();
  history.push(before);
  markDirty();
  refresh();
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
  if (
    library.materials.length === 0 &&
    library.sectionTypes.length === 0 &&
    library.families.length === 0
  ) {
    await alertDialog(
      modalHost,
      "Nothing to import",
      `${file.name} contains no custom or customized materials/sections/families.`,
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
  const importedFamilies = result.addedFamilies + result.updatedFamilies;
  if (importedMaterials === 0 && importedSections === 0 && importedFamilies === 0) {
    setStatus(`Library already matches ${file.name}`);
    return;
  }
  syncDefaultFamily();
  history.push(before);
  markDirty();
  refresh();
  setStatus(
    `Imported ${importedMaterials} material(s), ${importedSections} section(s) and ${importedFamilies} family(ies) from ${file.name}`,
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
  if (solving) return;
  if (project.members.length === 0) {
    await alertDialog(modalHost, "Nothing to solve", "Draw at least one member first.");
    return;
  }
  solving = true;
  updateRunSolverButton();
  const progress = openProgressDialog(modalHost, "Solving…");
  try {
    const result = await solveInWorker(project, (value, stage) => progress.update(value, stage));
    progress.close();
    solving = false;
    project.results = result;
    // Preserve the last results-view options between solver runs: the diagram
    // mode stays as saved and a user-chosen deformation scale is reused;
    // otherwise auto-fit the deformed shape to the new results.
    syncViewStateFromDefaults();
    setActiveTab("results");
    markDirty();
    refresh();
    zoomToFitAfterLayout();
    setStatus(`Solved with solver v${result.solverVersion}`);
  } catch (error) {
    progress.close();
    solving = false;
    updateRunSolverButton();
    const err = error as Error & { code?: string };
    await alertDialog(modalHost, "Solver error", `${err.code ? `[${err.code}] ` : ""}${err.message}`);
    setStatus("Solver failed");
  }
}

/**
 * Open the Families Manager automatically when the Member tool is selected but
 * the project has no families yet. The newly defined family becomes the default
 * (preselected) family. Returns true when a family is available afterwards.
 */
async function ensureFamilyForMemberTool(): Promise<boolean> {
  if (project.families.length > 0) {
    syncDefaultFamily();
    return true;
  }
  const before = structuredClone(project);
  const beforeFamilyIds = new Set(project.families.map((family) => family.id));
  const changed = await openFamiliesDialog(modalHost, project);
  if (project.families.length === 0) {
    if (changed) {
      project = before;
      refresh();
    }
    setStatus("Member tool needs a family — define one in the Families Manager to draw members.");
    return false;
  }
  if (changed) {
    if (project.results) {
      const ok = await confirmDialog(
        modalHost,
        "Clear results?",
        "Changing families can affect the model results. Continue?",
        "Apply & clear",
        "Cancel",
      );
      if (!ok) {
        project = before;
        refresh();
        return false;
      }
      delete project.results;
      if (activeTab === "results") setActiveTab("draw");
    }
    const added = project.families.find((family) => !beforeFamilyIds.has(family.id));
    if (added) project.options.defaults.defaultFamilyId = added.id;
    history.push(before);
    markDirty();
  }
  syncDefaultFamily();
  refresh();
  return true;
}

async function activateMemberToolWithFamilyDialog(): Promise<void> {
  // Stay on Select while the family dialog is open; deactivate Member if no family is created.
  if (editor.tool !== "select") editor.setTool("select");
  const ok = await ensureFamilyForMemberTool();
  if (!ok) {
    refreshRibbon();
    return;
  }
  editor.setTool("member");
  setStatus(
    "Member: drag from one point to another or click the start and end points. Esc returns to Select.",
  );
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
    if (tool === "move-node") {
      editor.setTool("move-node");
      setStatus(
        editor.selectedNodeId
          ? "Move node: click the destination point. Esc cancels."
          : "Move node: click a node to move, then click its new position. Esc cancels.",
      );
      return;
    }
    if (tool === "member") {
      if (project.families.length === 0) {
        void activateMemberToolWithFamilyDialog();
        return;
      }
      syncDefaultFamily();
      editor.setTool("member");
      setStatus(
        "Member: drag from one point to another or click the start and end points. Esc returns to Select.",
      );
      return;
    }
    editor.setTool(tool);
    refreshRibbon();
  },
  onMaterials: () => void materialsLibrary(),
  onSections: () => void sectionsLibrary(),
  onFamilies: () => void familiesManager(),
  onImportLibrary: () => void importLibrary(),
  onQuantities: () => openQuantitiesDialog(modalHost, project),
  onDefaultFamilyChange: (id) => {
    if (!id || id === project.options.defaults.defaultFamilyId) return;
    const before = structuredClone(project);
    project.options.defaults.defaultFamilyId = id;
    history.push(before);
    markDirty();
    refreshRibbon();
    refreshProperties();
  },
  onMemberRigidBothEndsChange: (rigid) => {
    if (project.options.defaults.memberRigidBothEnds === rigid) return;
    const before = structuredClone(project);
    project.options.defaults.memberRigidBothEnds = rigid;
    history.push(before);
    markDirty();
    refreshRibbon();
  },
  onUndo: () => undo(),
  onRedo: () => redo(),
  onDiagramMode: (mode) => {
    const defaults = project.options.defaults;
    if (defaults.diagramMode === mode) return;
    const before = structuredClone(project);
    defaults.diagramMode = mode;
    editor.diagramMode = mode;
    history.push(before);
    markDirty();
    editor.requestRender();
    refreshRibbon();
  },
  onDeformationScale: (scale) => {
    const defaults = project.options.defaults;
    if (defaults.deformationScale === scale) return;
    const before = structuredClone(project);
    defaults.deformationScale = scale;
    editor.deformationScale = scale;
    history.push(before);
    markDirty();
    editor.requestRender();
  },
};

// --- init ------------------------------------------------------------------

function startApp(): void {
  try {
    editor = new Editor(canvas, overlayCanvas, editorHost);
    window.__frame2d = { webgl2: true, solverVersion: window.__frame2d?.solverVersion ?? solverVersion };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const webgl2Unavailable = /webgl2/i.test(detail);
    workerStatus.textContent = webgl2Unavailable ? "WebGL2 unavailable" : `Startup failed: ${detail}`;
    window.__frame2d = { webgl2: false, solverVersion: null };
    showFatalError(
      webgl2Unavailable ? "WebGL2 is required" : "Frame2D could not start",
      webgl2Unavailable
        ? "Frame2D needs WebGL2 to render the editor. Try updating your browser or enabling hardware acceleration / WebGL in its settings."
        : "An unexpected critical error occurred while starting the editor. Reload the page to try again.",
      detail,
    );
    return;
  }

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    window.__frame2d = { webgl2: false, solverVersion };
    workerStatus.textContent = "Graphics context lost";
    showFatalError(
      "Graphics context lost",
      "The browser lost the WebGL2 graphics context. Reload the page to continue.",
      "webglcontextlost",
    );
  });

  try {
    initSolverWorker();

    for (const tabButton of document.querySelectorAll<HTMLButtonElement>(".ribbon__tab")) {
      tabButton.addEventListener("click", () => {
        const tab = tabButton.dataset.tab as RibbonTab | undefined;
        if (tab) setActiveTab(tab);
      });
    }

    document.getElementById("zoom-fit")?.addEventListener("click", () => editor.zoomToFit());
    runSolverButton?.addEventListener("click", () => void runSolver());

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
  } catch (error) {
    showFatalError(
      "Frame2D could not start",
      "An unexpected critical error occurred while starting the application. Reload the page to try again.",
      error instanceof Error ? error.message : String(error),
    );
    return;
  }

  updateTechStatus();
  window.setInterval(updateTechStatus, 500);
  window.__frame2dBoot?.ready();
  void showWelcome();
}

startApp();

