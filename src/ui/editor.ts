/**
 * Interactive WebGL2 canvas editor: pan/zoom, adaptive grid snapping, drawing
 * members (with mid-span splitting), supports, loads and node dragging.
 */
import type { Project, SupportKind } from "../core/model/types.ts";
import type { SolverResult } from "../core/model/results.ts";
import { validateProject } from "../core/validator/validator.ts";
import { directionToAngle } from "../core/model/angles.ts";
import * as editing from "../core/model/editing.ts";
import { Camera } from "../renderer/camera.ts";
import { GLRenderer } from "../renderer/gl-renderer.ts";
import { TextOverlay } from "../renderer/overlay.ts";
import { buildScene, type DiagramMode, type LiveDraw } from "../renderer/scene.ts";
import type { TextPrimitive } from "../renderer/primitives.ts";
import {
  hitDeformedMember,
  hitLoad,
  hitMember,
  hitNode,
  hitReaction,
  hitRigidArc,
  hitSupport,
  nearestNodeDistance,
} from "./hit-test.ts";
import { lengthUnitLabel, toDisplayLength } from "./units.ts";
import type { RenderStats } from "./status-tech.ts";

export type Tool =
  | "select"
  | "pan"
  | "member"
  | "support"
  | "nodal-load"
  | "member-load"
  | "move-node"
  | "delete";

export interface RigidGroupSelection {
  nodeId: string;
  groupIndex: number;
}

export interface ContextTarget {
  world: { x: number; y: number };
  nodeId: string | null;
  memberId: string | null;
  supportKind: SupportKind | null;
  rigidArc: RigidGroupSelection | null;
}

export interface EditorHost {
  getProject(): Project;
  getResults(): SolverResult | null;
  mutate(fn: (project: Project) => void): void;
  commitNodeMove(nodeId: string, original: { x: number; y: number }): void;
  moveNodeTo(nodeId: string, x: number, y: number): void;
  onSelectionChanged(nodeId: string | null, memberId: string | null): void;
  onToolChanged(tool: Tool): void;
  onStatus(text: string): void;
  openNodalLoadDialog(nodeId: string): void;
  openMemberLoadDialog(memberId: string): void;
  openContextMenu(clientX: number, clientY: number, target: ContextTarget): void;
  getSupportKind(): SupportKind;
  getMaterialId(): string;
  getSectionTypeId(): string;
}

const BACKGROUND: readonly [number, number, number, number] = [0.973, 0.98, 0.988, 1];

export class Editor {
  readonly camera = new Camera();
  tool: Tool = "select";
  diagramMode: DiagramMode = "deformed";
  deformationScale = 1;
  /** Model editing/selection is available only in Draw / Edit. */
  readOnly = false;
  /** True when the read-only view is Solver / Results (allows result picking). */
  resultsMode = false;

  /** Only nodes and members are selectable (supports/loads resolve to them). */
  selectedNodeId: string | null = null;
  selectedMemberId: string | null = null;
  hoveredNodeId: string | null = null;
  hoveredMemberId: string | null = null;
  liveDraw: LiveDraw | null = null;

  private readonly gl: GLRenderer;
  private readonly overlay: TextOverlay;
  private raf = 0;
  private renderTimestamps: number[] = [];
  private lastFrameMs = 0;
  private panState: {
    x: number;
    y: number;
    startX: number;
    startY: number;
    moved: boolean;
    canSelectResult: boolean;
    /** Select-mode pan: a stationary click clears the current selection. */
    clearSelectionIfClick: boolean;
  } | null = null;
  private drawStart: editing.Point | null = null;
  /** True after the first click of click-click member drawing (awaiting end point). */
  private memberPendingClick = false;
  /** Source node selected for the Move Node tool (awaiting a destination click). */
  private moveSourceId: string | null = null;
  private dragNode: {
    nodeId: string;
    original: { x: number; y: number };
    moved: boolean;
    startScreen: { x: number; y: number };
  } | null = null;
  private dragSupport: {
    nodeId: string;
    kind: SupportKind;
    original: { x: number; y: number };
    moved: boolean;
    startScreen: { x: number; y: number };
  } | null = null;
  private spaceDown = false;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    private readonly host: EditorHost,
  ) {
    this.gl = new GLRenderer(canvas);
    this.overlay = new TextOverlay(overlayCanvas);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onContextMenu);
    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("keyup", this.onKeyUp);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.camera.width = width;
    this.camera.height = height;
    const dpr = window.devicePixelRatio || 1;
    this.gl.resize(width, height, dpr);
    this.overlay.resize(width, height, dpr);
    this.requestRender();
  }

  requestRender(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  /** Live render statistics for the technical status readout. */
  getRenderStats(): RenderStats {
    const now = performance.now();
    this.pruneRenderTimestamps(now);
    return {
      fps: this.renderTimestamps.length > 0 ? this.renderTimestamps.length : null,
      lastFrameMs: this.lastFrameMs,
      width: this.camera.width,
      height: this.camera.height,
      dpr: window.devicePixelRatio || 1,
      scale: this.camera.scale,
    };
  }

  private pruneRenderTimestamps(now: number): void {
    const cutoff = now - 1000;
    while (this.renderTimestamps.length > 0 && this.renderTimestamps[0]! < cutoff) {
      this.renderTimestamps.shift();
    }
  }

  render(): void {
    const start = performance.now();
    const project = this.host.getProject();
    const validation = validateProject(project);
    const scene = buildScene({
      project,
      camera: this.camera,
      // Grid, labels and loads are always displayed in the editor.
      showGrid: true,
      selectedNodeId: this.selectedNodeId,
      selectedMemberId: this.selectedMemberId,
      selectedSupportNodeId: null,
      selectedRigidGroup: null,
      selectedResultMemberId: this.resultsMode ? this.selectedMemberId : null,
      selectedResultReactionNodeId: this.resultsMode ? this.selectedNodeId : null,
      hoveredNodeId: this.hoveredNodeId,
      hoveredMemberId: this.hoveredMemberId,
      hoveredRigidArc: null,
      validation,
      liveDraw: this.liveDraw,
      results: this.host.getResults(),
      diagramMode: this.diagramMode,
      deformationScale: this.deformationScale,
      showLabels: true,
      showLoads: true,
    });
    const texts = scene.filter((p): p is TextPrimitive => p.kind === "text");
    this.gl.render(scene, this.camera, BACKGROUND);
    this.overlay.render(texts, this.camera);
    const end = performance.now();
    this.lastFrameMs = end - start;
    this.renderTimestamps.push(end);
    this.pruneRenderTimestamps(end);
    this.updateGridJump(project);
  }

  private updateGridJump(project: Project): void {
    const element = document.getElementById("grid-jump");
    if (!element) return;
    const step = this.camera.gridStep();
    const unit = project.options.units.lengthUnit;
    const display = Number(toDisplayLength(step, unit).toPrecision(4));
    element.textContent = `Grid: ${display} ${lengthUnitLabel(unit)}`;
    element.dataset.gridStep = String(step);
  }

  private screenPoint(event: MouseEvent | WheelEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private worldPoint(event: MouseEvent | WheelEvent): editing.Point {
    return this.camera.screenToWorld(this.screenPoint(event));
  }

  private tolerance(pixels = 12): number {
    return pixels / this.camera.scale;
  }

  /** Resolve snap targets: existing vertices first, then the adaptive grid. */
  private snapResult(world: editing.Point, excludeNodeId?: string): editing.SnapResult {
    const project = this.host.getProject();
    return editing.snapPointForEdit(
      project,
      world,
      this.tolerance(12),
      this.camera.gridStep(),
      excludeNodeId,
    );
  }

  /** Snap is always enabled: existing vertices first, then the adaptive grid. */
  private snapPoint(world: editing.Point, excludeNodeId?: string): editing.Point {
    return this.snapResult(world, excludeNodeId).point;
  }

  /** Keep hover highlighting and the cursor in sync with the resolved pointer target. */
  private setHover(nodeId: string | null, memberId: string | null): void {
    const changed = nodeId !== this.hoveredNodeId || memberId !== this.hoveredMemberId;
    this.hoveredNodeId = nodeId;
    this.hoveredMemberId = memberId;
    this.canvas.style.cursor =
      this.tool === "pan" ? "grab" : nodeId || memberId ? "pointer" : "default";
    if (changed) this.requestRender();
  }

  /** Resolve a canvas click to the model node/member that owns it. */
  private hitModelTarget(
    project: Project,
    world: editing.Point,
  ): { nodeId: string | null; memberId: string | null } {
    const node = hitNode(project, world, this.camera, 12);
    if (node) return { nodeId: node.id, memberId: null };
    const support = hitSupport(project, world, this.camera, 16);
    if (support) return { nodeId: support.nodeId, memberId: null };
    const load = hitLoad(project, world, this.camera, 8);
    if (load) {
      return load.kind === "nodal"
        ? { nodeId: load.nodeId, memberId: null }
        : { nodeId: null, memberId: load.memberId };
    }
    const arc = hitRigidArc(project, world, this.camera, 6);
    if (arc) return { nodeId: arc.nodeId, memberId: null };
    const member = hitMember(project, world, this.camera, 8);
    if (member) return { nodeId: null, memberId: member.member.id };
    return { nodeId: null, memberId: null };
  }

  /** Pick the result target under the canvas point (reaction/node/member). */
  private selectResultAt(world: editing.Point): void {
    const project = this.host.getProject();
    const results = this.host.getResults();
    if (results) {
      const reaction = hitReaction(project, results, world, this.camera, 10);
      if (reaction) {
        this.setSelection(reaction.nodeId, null);
        return;
      }
    }
    const node = hitNode(project, world, this.camera, 12);
    if (node) {
      this.setSelection(node.id, null);
      return;
    }
    const member = hitMember(project, world, this.camera, 10);
    if (member) {
      this.setSelection(null, member.member.id);
      return;
    }
    if (results && this.diagramMode === "deformed") {
      const deformed = hitDeformedMember(
        project,
        results,
        this.deformationScale,
        world,
        this.camera,
        10,
      );
      if (deformed) {
        this.setSelection(null, deformed.member.id);
        return;
      }
    }
    this.setSelection(null, null);
  }

  /**
   * Start a Select-mode pan gesture on a non-member/node target. Dragging pans
   * the view; a stationary click either clears the selection (empty canvas) or
   * keeps the target that was selected on pointer down (loads / rigid arcs).
   */
  private beginSelectPan(event: PointerEvent, clearSelectionIfClick = true): void {
    this.panState = {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      canSelectResult: false,
      clearSelectionIfClick,
    };
    this.canvas.setPointerCapture(event.pointerId);
  }

  private onPointerDown = (event: PointerEvent) => {
    const world = this.worldPoint(event);
    if (event.button === 1 || this.tool === "pan" || this.spaceDown) {
      this.panState = {
        x: event.clientX,
        y: event.clientY,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        canSelectResult:
          this.resultsMode && this.tool === "pan" && event.button === 0 && !this.spaceDown,
        clearSelectionIfClick: false,
      };
      this.canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    const project = this.host.getProject();

    if (this.tool === "select") {
      // Selection works in every tab (click = select, drag empty = pan).
      const node = hitNode(project, world, this.camera, 12);
      if (node) {
        this.setSelection(node.id, null);
        // Dragging a node moves it (even outside Draw / Edit; the host prompts
        // before clearing results and switches to Draw / Edit when needed).
        this.dragNode = {
          nodeId: node.id,
          original: { x: node.x, y: node.y },
          moved: false,
          startScreen: this.screenPoint(event),
        };
        this.canvas.setPointerCapture(event.pointerId);
        return;
      }
      // In Solver / Results a reaction arrow picks its support node.
      if (this.resultsMode) {
        const results = this.host.getResults();
        if (results) {
          const reaction = hitReaction(project, results, world, this.camera, 10);
          if (reaction) {
            this.setSelection(reaction.nodeId, null);
            return;
          }
        }
      }
      const support = hitSupport(project, world, this.camera, 16);
      if (support) {
        // Clicking a support selects its node (supports are node properties).
        this.setSelection(support.nodeId, null);
        if (!this.readOnly) {
          const supportNode = project.nodes.find((n) => n.id === support.nodeId);
          if (supportNode) {
            this.dragSupport = {
              nodeId: support.nodeId,
              kind: support.kind,
              original: { x: supportNode.x, y: supportNode.y },
              moved: false,
              startScreen: this.screenPoint(event),
            };
            this.canvas.setPointerCapture(event.pointerId);
          }
        }
        return;
      }
      const load = hitLoad(project, world, this.camera, 8);
      if (load) {
        if (load.kind === "nodal") {
          // Clicking a nodal load selects its node (loads are node properties).
          this.setSelection(load.nodeId, null);
        } else {
          // Clicking a member load selects its member.
          this.setSelection(null, load.memberId);
        }
        // Loads are not member/node drag targets: dragging pans the view.
        this.beginSelectPan(event, false);
        return;
      }
      const arc = hitRigidArc(project, world, this.camera, 6);
      if (arc) {
        this.setSelection(arc.nodeId, null);
        // Rigid-group arcs are not member/node drag targets: dragging pans.
        this.beginSelectPan(event, false);
        return;
      }
      const member = hitMember(project, world, this.camera, this.resultsMode ? 10 : 8);
      if (member) {
        this.setSelection(null, member.member.id);
        return;
      }
      if (this.resultsMode && this.diagramMode === "deformed") {
        const results = this.host.getResults();
        if (results) {
          const deformed = hitDeformedMember(
            project,
            results,
            this.deformationScale,
            world,
            this.camera,
            10,
          );
          if (deformed) {
            this.setSelection(null, deformed.member.id);
            return;
          }
        }
      }
      // Dragging empty canvas in Select mode pans the view; a stationary click
      // (no drag) clears the current selection on pointer up.
      this.beginSelectPan(event);
      return;
    }

    if (this.readOnly) {
      this.host.onStatus("Switch to Draw / Edit to modify the model.");
      return;
    }

    if (this.tool === "move-node") {
      if (!this.moveSourceId) {
        const node = hitNode(project, world, this.camera, 12);
        if (!node) {
          this.host.onStatus(
            "Move node: click a node to move, then click its new position. Esc cancels.",
          );
          return;
        }
        this.moveSourceId = node.id;
        this.setSelection(node.id, null);
        this.host.onStatus("Move node: click the destination point. Esc cancels.");
        this.requestRender();
        return;
      }
      const source = project.nodes.find((n) => n.id === this.moveSourceId);
      if (!source) {
        this.moveSourceId = null;
        this.liveDraw = null;
        this.host.onStatus("Move node: click a node to move. Esc cancels.");
        this.requestRender();
        return;
      }
      const target = this.snapPoint(world, source.id);
      if (editing.distance(source, target) <= this.tolerance(6)) {
        this.host.onStatus("Click a different point to move the node. Esc cancels.");
        return;
      }
      const nodeId = source.id;
      this.moveSourceId = null;
      this.liveDraw = null;
      this.setHover(null, null);
      this.setTool("select");
      this.setSelection(nodeId, null);
      this.host.moveNodeTo(nodeId, target.x, target.y);
      this.requestRender();
      return;
    }

    if (this.tool === "delete") {
      const target = this.hitModelTarget(project, world);
      if (target.memberId) {
        const memberId = target.memberId;
        this.host.mutate((p) => editing.removeMember(p, memberId));
        if (this.selectedMemberId === memberId) this.setSelection(null, null);
        this.host.onStatus("Deleted member");
        this.requestRender();
        return;
      }
      if (target.nodeId) {
        const nodeId = target.nodeId;
        this.host.mutate((p) => editing.removeNode(p, nodeId));
        if (this.selectedNodeId === nodeId) this.setSelection(null, null);
        this.host.onStatus("Deleted node");
        this.requestRender();
        return;
      }
      this.host.onStatus("Click a node or member to delete. Press Esc to return to Select.");
      return;
    }

    if (this.tool === "member") {
      const point = this.snapPoint(world);
      if (this.memberPendingClick && this.drawStart) {
        // Second click of click-click member drawing: finish the member.
        const start = this.drawStart;
        if (editing.distance(start, point) <= this.tolerance(6)) {
          this.host.onStatus("Click a different point to finish the member. Esc cancels.");
          return;
        }
        this.drawStart = null;
        this.memberPendingClick = false;
        this.liveDraw = null;
        this.addMemberBetweenPoints(start, point);
        this.host.onStatus("Member drawn. Click the end point to draw another member. Esc returns to Select.");
        this.requestRender();
        return;
      }
      this.drawStart = point;
      this.memberPendingClick = false;
      this.liveDraw = { from: point, to: point, length: 0, angleDeg: 0, nearestDistance: 0 };
      this.canvas.setPointerCapture(event.pointerId);
      return;
    }

    if (this.tool === "support") {
      const kind = this.host.getSupportKind();
      // Clicking an existing node places the support on it.
      const existingNode = hitNode(project, world, this.camera, 12);
      if (existingNode) {
        this.host.mutate((p) => {
          const node = p.nodes.find((n) => n.id === existingNode.id);
          if (node) node.support = kind;
        });
        return;
      }
      // Otherwise create a new node at the clicked point (splitting a member if
      // clicked mid-span) and place the support on that new node.
      const memberHit = editing.findMemberNear(project, world, this.tolerance(8));
      const point = memberHit ? memberHit.point : this.snapPoint(world);
      this.host.mutate((p) => {
        const node = editing.ensureNodeAt(p, point, this.tolerance(12));
        node.support = kind;
      });
      return;
    }

    if (this.tool === "nodal-load") {
      const node = hitNode(project, world, this.camera, 14);
      if (node) this.host.openNodalLoadDialog(node.id);
      else this.host.onStatus("Click a node to add a nodal load.");
      return;
    }

    if (this.tool === "member-load") {
      const member = hitMember(project, world, this.camera, 10);
      if (member) this.host.openMemberLoadDialog(member.member.id);
      else this.host.onStatus("Click a member to add or edit its load model.");
      return;
    }
  };


  private onPointerMove = (event: PointerEvent) => {
    if (this.panState) {
      const dx = event.clientX - this.panState.x;
      const dy = event.clientY - this.panState.y;
      if (
        !this.panState.moved &&
        Math.hypot(event.clientX - this.panState.startX, event.clientY - this.panState.startY) >= 3
      ) {
        this.panState.moved = true;
      }
      this.panState.x = event.clientX;
      this.panState.y = event.clientY;
      this.camera.pan(dx, dy);
      this.requestRender();
      return;
    }
    const world = this.worldPoint(event);
    const project = this.host.getProject();

    if (this.dragSupport) {
      if (!this.dragSupport.moved) {
        const screen = this.screenPoint(event);
        const movedPx = Math.hypot(
          screen.x - this.dragSupport.startScreen.x,
          screen.y - this.dragSupport.startScreen.y,
        );
        if (movedPx < 4) return;
        this.dragSupport.moved = true;
        this.host.onStatus("Dragging support — drop it on a node or member to move it.");
      }
      const snap = this.snapResult(world);
      const end = snap.point;
      const length = editing.distance(this.dragSupport.original, end);
      const angleDeg = directionToAngle(
        end.x - this.dragSupport.original.x,
        end.y - this.dragSupport.original.y,
      );
      this.liveDraw = {
        from: this.dragSupport.original,
        to: end,
        length,
        angleDeg,
        nearestDistance: nearestNodeDistance(project, end, this.dragSupport.nodeId),
      };
      this.setHover(snap.node?.id ?? null, null);
      this.requestRender();
      return;
    }

    if (this.dragNode) {
      if (!this.dragNode.moved) {
        const screen = this.screenPoint(event);
        const movedPx = Math.hypot(
          screen.x - this.dragNode.startScreen.x,
          screen.y - this.dragNode.startScreen.y,
        );
        if (movedPx < 4) return;
        this.dragNode.moved = true;
      }
      // Exclude the dragged node itself so it never snaps to its own old spot;
      // another node under the pointer is highlighted as the merge target.
      const snap = this.snapResult(world, this.dragNode.nodeId);
      editing.setNodePosition(project, this.dragNode.nodeId, snap.point.x, snap.point.y);
      this.setHover(snap.node?.id ?? null, null);
      this.requestRender();
      return;
    }

    if (this.tool === "move-node" && this.moveSourceId) {
      const source = project.nodes.find((n) => n.id === this.moveSourceId);
      if (source) {
        const snap = this.snapResult(world, source.id);
        const end = snap.point;
        const length = editing.distance(source, end);
        const angleDeg = directionToAngle(end.x - source.x, end.y - source.y);
        this.liveDraw = {
          from: { x: source.x, y: source.y },
          to: end,
          length,
          angleDeg,
          nearestDistance: nearestNodeDistance(project, end, source.id),
        };
        this.setHover(snap.node?.id ?? null, null);
        this.requestRender();
        return;
      }
      this.moveSourceId = null;
      this.liveDraw = null;
    }

    if (this.drawStart) {
      const snap = this.snapResult(world);
      const end = snap.point;
      const length = editing.distance(this.drawStart, end);
      const angleDeg = directionToAngle(end.x - this.drawStart.x, end.y - this.drawStart.y);
      this.liveDraw = {
        from: this.drawStart,
        to: end,
        length,
        angleDeg,
        nearestDistance: nearestNodeDistance(project, end),
      };
      this.setHover(snap.node?.id ?? null, null);
      this.requestRender();
      return;
    }

    // Snapping tools show exactly what a click will snap to (node-first), not
    // unrelated selectable members; other tools show their click/selection target.
    if (this.tool === "member" || this.tool === "support" || this.tool === "move-node") {
      const snap = this.snapResult(world);
      this.setHover(snap.node?.id ?? null, null);
      return;
    }

    // Hovering resolves supports/loads to their owning node or member.
    // Selection highlighting is available on every ribbon tab.
    const target = this.hitModelTarget(project, world);
    this.setHover(target.nodeId, target.memberId);
  };

  private onPointerUp = (event: PointerEvent) => {
    if (this.panState) {
      const pan = this.panState;
      this.panState = null;
      if (pan.canSelectResult && !pan.moved) {
        this.selectResultAt(this.worldPoint(event));
      } else if (pan.clearSelectionIfClick && !pan.moved) {
        this.setSelection(null, null);
      }
      return;
    }
    if (this.dragSupport) {
      const drag = this.dragSupport;
      this.dragSupport = null;
      this.liveDraw = null;
      const target = this.snapPoint(this.worldPoint(event));
      const tolerance = this.tolerance(12);
      if (drag.moved && editing.distance(target, drag.original) > tolerance) {
        this.host.mutate((p) => {
          const source = p.nodes.find((n) => n.id === drag.nodeId);
          if (source) delete source.support;
          const node = editing.ensureNodeAt(p, target, tolerance);
          node.support = drag.kind;
          editing.removeOrphanNodes(p);
        });
        this.host.onStatus("Support moved.");
      } else {
        this.host.onStatus("");
      }
      this.requestRender();
      return;
    }
    if (this.dragNode) {
      const drag = this.dragNode;
      this.dragNode = null;
      if (drag.moved) {
        // Re-snap from the release position so a drop directly on another node
        // deterministically lands on it and merges.
        const project = this.host.getProject();
        const snapped = this.snapPoint(this.worldPoint(event), drag.nodeId);
        editing.setNodePosition(project, drag.nodeId, snapped.x, snapped.y);
        this.host.commitNodeMove(drag.nodeId, drag.original);
      }
      this.requestRender();
      return;
    }
    if (this.drawStart) {
      if (this.memberPendingClick) return;
      const start = this.drawStart;
      const world = this.worldPoint(event);
      const end = this.snapPoint(world);
      if (editing.distance(start, end) > this.tolerance(6)) {
        this.drawStart = null;
        this.memberPendingClick = false;
        this.liveDraw = null;
        this.addMemberBetweenPoints(start, end);
      } else {
        // Simple click: keep the start point and wait for the second click.
        this.memberPendingClick = true;
        this.liveDraw = { from: start, to: start, length: 0, angleDeg: 0, nearestDistance: 0 };
        this.host.onStatus(
          "Member: click the end point to finish. Esc cancels and returns to Select.",
        );
      }
      this.requestRender();
      return;
    }
  };

  private addMemberBetweenPoints(start: editing.Point, end: editing.Point): void {
    const materialId = this.host.getMaterialId();
    const sectionTypeId = this.host.getSectionTypeId();
    const tolerance = this.tolerance(12);
    this.host.mutate((p) => {
      editing.addMemberBetween(p, start, end, materialId, sectionTypeId, tolerance);
    });
  }


  private onPointerLeave = () => {
    this.setHover(null, null);
  };

  private onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
    this.camera.zoomAt(this.screenPoint(event), factor);
    this.requestRender();
  };

  private onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    const world = this.worldPoint(event);
    if (this.readOnly) {
      this.host.openContextMenu(event.clientX, event.clientY, {
        world,
        nodeId: null,
        memberId: null,
        supportKind: null,
        rigidArc: null,
      });
      return;
    }
    const project = this.host.getProject();
    const support = hitSupport(project, world, this.camera, 16);
    const node = support ? null : hitNode(project, world, this.camera, 12);
    const load = support || node ? null : hitLoad(project, world, this.camera, 8);
    const arc = support || node || load ? null : hitRigidArc(project, world, this.camera, 6);
    const member = support || node || load || arc ? null : hitMember(project, world, this.camera, 8);
    let nodeId = support?.nodeId ?? node?.id ?? arc?.nodeId ?? null;
    let memberId = member?.member.id ?? null;
    if (load) {
      if (load.kind === "nodal") nodeId = load.nodeId;
      else memberId = load.memberId;
    }
    if (memberId) this.setSelection(null, memberId);
    else if (nodeId) this.setSelection(nodeId, null);
    else this.setSelection(null, null);
    this.host.openContextMenu(event.clientX, event.clientY, {
      // Adding a node/support/load snaps to an existing node first, then the
      // grid (never raw float screen→world coords). Splitting uses the raw point.
      world: memberId ? world : this.snapPoint(world),
      nodeId,
      memberId,
      supportKind: support?.kind ?? null,
      rigidArc: arc ? { nodeId: arc.nodeId, groupIndex: arc.groupIndex } : null,
    });
  };

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // Esc cancels whatever operation is active and returns to the default
      // tool: Select in Draw / Edit, Pan in File and Solver / Results.
      if (this.isTypingTarget(event.target) && event.target instanceof HTMLElement) {
        event.target.blur();
      }
      this.dragNode = null;
      this.dragSupport = null;
      this.panState = null;
      this.drawStart = null;
      this.memberPendingClick = false;
      this.liveDraw = null;
      this.moveSourceId = null;
      if (this.tool !== "select") this.setTool("select");
      this.setSelection(null, null);
      this.host.onStatus("Select tool");
      return;
    }
    if (this.isTypingTarget(event.target)) return;
    if (event.code === "Space") {
      this.spaceDown = true;
      event.preventDefault();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      // Delete works on every ribbon tab; the host confirms before clearing
      // results and switches to Draw / Edit when the model was read-only.
      if (this.selectedNodeId || this.selectedMemberId) {
        event.preventDefault();
        this.deleteSelection();
      }
    }
  };

  private onKeyUp = (event: KeyboardEvent) => {
    if (event.code === "Space") this.spaceDown = false;
  };

  setSelection(nodeId: string | null, memberId: string | null): void {
    this.selectedNodeId = nodeId;
    this.selectedMemberId = memberId;
    this.host.onSelectionChanged(nodeId, memberId);
    this.requestRender();
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.drawStart = null;
    this.memberPendingClick = false;
    this.liveDraw = null;
    // Move Node uses the current node selection as its source when available.
    this.moveSourceId = tool === "move-node" ? this.selectedNodeId : null;
    this.hoveredNodeId = null;
    this.hoveredMemberId = null;
    this.canvas.style.cursor = tool === "pan" ? "grab" : "default";
    this.host.onToolChanged(tool);
    this.requestRender();
  }

  /** Start drawing a member from an existing point (context-menu "Draw member from here"). */
  startMemberFrom(point: editing.Point): void {
    this.setTool("member");
    this.drawStart = { x: point.x, y: point.y };
    this.memberPendingClick = true;
    this.liveDraw = {
      from: this.drawStart,
      to: this.drawStart,
      length: 0,
      angleDeg: 0,
      nearestDistance: 0,
    };
    this.host.onStatus(
      "Member: click the end point to finish. Esc cancels and returns to Select.",
    );
    this.requestRender();
  }

  deleteSelection(): void {
    const nodeId = this.selectedNodeId;
    const memberId = this.selectedMemberId;
    if (!nodeId && !memberId) return;
    this.host.mutate((p) => {
      if (memberId) editing.removeMember(p, memberId);
      else if (nodeId) editing.removeNode(p, nodeId);
    });
    this.setSelection(null, null);
  }

  zoomToFit(): void {
    const project = this.host.getProject();
    if (project.nodes.length > 0) {
      this.camera.fitToPoints(project.nodes);
    } else {
      this.camera.centerX = 0;
      this.camera.centerY = 0;
      this.camera.scale = 80;
    }
    this.requestRender();
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    document.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("keyup", this.onKeyUp);
    if (this.raf) cancelAnimationFrame(this.raf);
  }
}

