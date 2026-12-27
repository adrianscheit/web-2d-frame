/**
 * Interactive WebGL2 canvas editor: pan/zoom, adaptive grid snapping, drawing
 * members (with mid-span splitting), supports, loads and node dragging.
 */
import type { Project } from "../core/model/types.ts";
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
} from "./hit-test.ts";
import { lengthUnitLabel, toDisplayLength } from "./units.ts";
import type { RenderStats } from "./status-tech.ts";

export type Tool = "select" | "pan" | "member" | "move-node" | "delete";

export interface RigidGroupSelection {
  nodeId: string;
  groupIndex: number;
}

export interface EditorHost {
  getProject(): Project;
  getResults(): SolverResult | null;
  mutate(fn: (project: Project) => void): void;
  moveNodeTo(nodeId: string, x: number, y: number): void;
  onSelectionChanged(nodeId: string | null, memberId: string | null): void;
  onToolChanged(tool: Tool): void;
  onStatus(text: string): void;
  getFamilyId(): string;
  /** Whether newly drawn members should be rigidly connected at both ends. */
  getMemberRigidBothEnds(): boolean;
}

const BACKGROUND: readonly [number, number, number, number] = [0.973, 0.98, 0.988, 1];

export class Editor {
  readonly camera = new Camera();
  tool: Tool = "select";
  diagramMode: DiagramMode = "deformed";
  deformationScale = 1;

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
  /** Active touch pointers on the canvas, used for two-finger pinch zoom. */
  private readonly activeTouches = new Map<number, { x: number; y: number }>();
  private pinchState: { distance: number; centerX: number; centerY: number } | null = null;
  private drawStart: editing.Point | null = null;
  /** True when the member start point snapped to an existing node (not the grid). */
  private drawStartSnapped = false;
  /** True after the first click of click-click member drawing (awaiting end point). */
  private memberPendingClick = false;
  /** Source node selected for the Move Node tool (awaiting a destination click). */
  private moveSourceId: string | null = null;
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
    canvas.addEventListener("pointercancel", this.onPointerCancel);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onContextMenu);
    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("keyup", this.onKeyUp);
    // The editor owns pinch zoom: never let the browser zoom the app (menus etc.).
    document.addEventListener("touchmove", this.onDocumentTouchMove, { passive: false });
    document.addEventListener("gesturestart", this.onGesture);
    document.addEventListener("gesturechange", this.onGesture);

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
    const results = this.host.getResults();
    const scene = buildScene({
      project,
      camera: this.camera,
      // Grid, labels and loads are always displayed in the editor.
      showGrid: true,
      selectedNodeId: this.selectedNodeId,
      selectedMemberId: this.selectedMemberId,
      selectedSupportNodeId: null,
      selectedRigidGroup: null,
      selectedResultMemberId: results ? this.selectedMemberId : null,
      selectedResultReactionNodeId: results ? this.selectedNodeId : null,
      hoveredNodeId: this.hoveredNodeId,
      hoveredMemberId: this.hoveredMemberId,
      hoveredRigidArc: null,
      validation,
      liveDraw: this.liveDraw,
      results,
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

  /**
   * Replace the live draw preview only when it actually changed (value
   * comparison). Returns true when the caller needs to request a render.
   */
  private updateLiveDraw(next: LiveDraw | null): boolean {
    const prev = this.liveDraw;
    if (prev === next) return false;
    if (
      prev &&
      next &&
      prev.from.x === next.from.x &&
      prev.from.y === next.from.y &&
      prev.to.x === next.to.x &&
      prev.to.y === next.to.y &&
      prev.length === next.length &&
      prev.angleDeg === next.angleDeg &&
      (prev.fromGrid ?? false) === (next.fromGrid ?? false) &&
      (prev.toGrid ?? false) === (next.toGrid ?? false) &&
      (prev.dimensionGuides ?? false) === (next.dimensionGuides ?? false) &&
      (prev.preview ?? true) === (next.preview ?? true) &&
      (prev.dimensionText ?? true) === (next.dimensionText ?? true)
    ) {
      return false;
    }
    this.liveDraw = next;
    return true;
  }

  /** Keep hover highlighting and the cursor in sync with the resolved pointer target. */
  private setHover(nodeId: string | null, memberId: string | null): void {
    const changed = nodeId !== this.hoveredNodeId || memberId !== this.hoveredMemberId;
    this.hoveredNodeId = nodeId;
    this.hoveredMemberId = memberId;
    this.updateCursor();
    if (changed) this.requestRender();
  }

  /**
   * Cursor reflects the live interaction state: grabbing while a pan gesture is
   * in progress, grab when panning is armed (Pan tool / Space held), pointer
   * over a selectable target, otherwise the default arrow.
   */
  private updateCursor(): void {
    let cursor: string;
    if (this.panState) cursor = "grabbing";
    else if (this.tool === "pan" || this.spaceDown) cursor = "grab";
    else cursor = this.hoveredNodeId || this.hoveredMemberId ? "pointer" : "default";
    this.canvas.style.cursor = cursor;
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
    this.capturePointer(event.pointerId);
    this.updateCursor();
  }

  private capturePointer(pointerId: number): void {
    try {
      this.canvas.setPointerCapture(pointerId);
    } catch {
      // Synthetic or already released pointers cannot be captured.
    }
  }

  /** Recompute the two-finger pinch baseline from the active touches. */
  private beginPinch(): void {
    const points = [...this.activeTouches.values()];
    const a = points[0];
    const b = points[1];
    if (!a || !b) {
      this.pinchState = null;
      return;
    }
    this.pinchState = {
      distance: Math.hypot(b.x - a.x, b.y - a.y),
      centerX: (a.x + b.x) / 2,
      centerY: (a.y + b.y) / 2,
    };
  }

  /** Abort any in-progress drag or draw when a two-finger pinch takes over. */
  private cancelDragForPinch(): void {
    this.panState = null;
    this.drawStart = null;
    this.drawStartSnapped = false;
    this.memberPendingClick = false;
    this.liveDraw = null;
    this.hoveredNodeId = null;
    this.hoveredMemberId = null;
    this.updateCursor();
    this.requestRender();
  }

  /** Zoom and pan the camera for the current two-finger pinch positions. */
  private updatePinch(): void {
    const points = [...this.activeTouches.values()];
    const a = points[0];
    const b = points[1];
    if (!a || !b) return;
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const centerX = (a.x + b.x) / 2;
    const centerY = (a.y + b.y) / 2;
    const prev = this.pinchState;
    this.pinchState = { distance, centerX, centerY };
    if (!prev || prev.distance <= 0 || distance <= 0) return;
    const rect = this.canvas.getBoundingClientRect();
    this.camera.zoomAt(
      { x: centerX - rect.left, y: centerY - rect.top },
      distance / prev.distance,
    );
    this.camera.pan(centerX - prev.centerX, centerY - prev.centerY);
    this.requestRender();
  }

  private onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "touch") {
      this.activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.activeTouches.size >= 2) {
        // Two-finger pinch zoom takes over from any single-finger gesture.
        event.preventDefault();
        this.cancelDragForPinch();
        this.beginPinch();
        return;
      }
    }
    const world = this.worldPoint(event);
    if (event.button === 1 || this.tool === "pan" || this.spaceDown) {
      this.panState = {
        x: event.clientX,
        y: event.clientY,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
        canSelectResult: this.tool === "pan" && event.button === 0 && !this.spaceDown,
        clearSelectionIfClick: false,
      };
      this.capturePointer(event.pointerId);
      this.updateCursor();
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    const project = this.host.getProject();

    if (this.tool === "select") {
      // Selection works in every tab: click = select, drag = pan (anywhere in
      // the editor); a stationary click on empty canvas clears the selection.
      const node = hitNode(project, world, this.camera, 12);
      if (node) {
        this.setSelection(node.id, null);
        this.beginSelectPan(event, false);
        return;
      }
      // With results, a reaction arrow picks its support node.
      const results = this.host.getResults();
      if (results) {
        const reaction = hitReaction(project, results, world, this.camera, 10);
        if (reaction) {
          this.setSelection(reaction.nodeId, null);
          this.beginSelectPan(event, false);
          return;
        }
      }
      const support = hitSupport(project, world, this.camera, 16);
      if (support) {
        // Clicking a support selects its node (supports are node properties).
        this.setSelection(support.nodeId, null);
        this.beginSelectPan(event, false);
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
        this.beginSelectPan(event, false);
        return;
      }
      const arc = hitRigidArc(project, world, this.camera, 6);
      if (arc) {
        this.setSelection(arc.nodeId, null);
        this.beginSelectPan(event, false);
        return;
      }
      const member = hitMember(project, world, this.camera, 8);
      if (member) {
        this.setSelection(null, member.member.id);
        this.beginSelectPan(event, false);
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
          this.beginSelectPan(event, false);
          return;
        }
      }
      // Dragging empty canvas in Select mode pans the view; a stationary click
      // (no drag) clears the current selection on pointer up.
      this.beginSelectPan(event);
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
      // The Move Node tool stays active so more nodes can be moved in a row.
      this.setSelection(nodeId, null);
      this.host.moveNodeTo(nodeId, target.x, target.y);
      this.host.onStatus(
        "Node moved — Move node: click a node to move, then click its new position. Esc cancels.",
      );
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
      const snap = this.snapResult(world);
      const point = snap.point;
      if (this.memberPendingClick && this.drawStart) {
        // Second click of click-click member drawing: finish the member.
        const start = this.drawStart;
        if (editing.distance(start, point) <= this.tolerance(6)) {
          this.host.onStatus("Click a different point to finish the member. Esc cancels.");
          return;
        }
        this.drawStart = null;
        this.drawStartSnapped = false;
        this.memberPendingClick = false;
        this.liveDraw = null;
        this.addMemberBetweenPoints(start, point);
        this.host.onStatus("Member drawn. Click the end point to draw another member. Esc returns to Select.");
        this.requestRender();
        return;
      }
      this.drawStart = point;
      this.drawStartSnapped = snap.node !== null;
      this.memberPendingClick = false;
      this.liveDraw = {
        from: point,
        to: point,
        length: 0,
        angleDeg: 0,
        fromGrid: !this.drawStartSnapped,
        dimensionGuides: true,
        preview: false,
        dimensionText: false,
      };
      this.capturePointer(event.pointerId);
      return;
    }
  };


  private onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "touch" && this.activeTouches.has(event.pointerId)) {
      this.activeTouches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (this.activeTouches.size >= 2) {
      event.preventDefault();
      this.updatePinch();
      return;
    }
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
      if (dx !== 0 || dy !== 0) {
        this.camera.pan(dx, dy);
        this.requestRender();
      }
      return;
    }
    const world = this.worldPoint(event);
    const project = this.host.getProject();

    if (this.tool === "move-node" && this.moveSourceId) {
      const source = project.nodes.find((n) => n.id === this.moveSourceId);
      if (source) {
        const snap = this.snapResult(world, source.id);
        const end = snap.point;
        const length = editing.distance(source, end);
        const angleDeg = directionToAngle(end.x - source.x, end.y - source.y);
        // Move Node shows the same length preview as Member drawing, plus
        // auto-dimensions when the destination is on the grid (not a node).
        const liveChanged = this.updateLiveDraw({
          from: { x: source.x, y: source.y },
          to: end,
          length,
          angleDeg,
          fromGrid: false,
          toGrid: snap.node === null,
          dimensionGuides: true,
        });
        this.setHover(snap.node?.id ?? null, null);
        if (liveChanged) this.requestRender();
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
      const liveChanged = this.updateLiveDraw({
        from: this.drawStart,
        to: end,
        length,
        angleDeg,
        fromGrid: !this.drawStartSnapped,
        toGrid: snap.node === null,
        dimensionGuides: true,
      });
      this.setHover(snap.node?.id ?? null, null);
      if (liveChanged) this.requestRender();
      return;
    }

    // Snapping tools show exactly what a click will snap to (node-first), not
    // unrelated selectable members; other tools show their click/selection target.
    if (this.tool === "member") {
      // Before the first click, already show auto-dimensions for the hovered
      // snap point when it lies on the grid (not on an existing node).
      const snap = this.snapResult(world);
      const point = snap.point;
      const liveChanged = this.updateLiveDraw({
        from: point,
        to: point,
        length: 0,
        angleDeg: 0,
        fromGrid: snap.node === null,
        dimensionGuides: true,
        preview: false,
        dimensionText: false,
      });
      this.setHover(snap.node?.id ?? null, null);
      if (liveChanged) this.requestRender();
      return;
    }
    if (this.tool === "move-node") {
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
    if (event.pointerType === "touch") {
      this.activeTouches.delete(event.pointerId);
      if (this.activeTouches.size >= 2) {
        this.beginPinch();
        return;
      }
      if (this.pinchState) {
        this.pinchState = null;
        if (this.activeTouches.size === 1) {
          // Keep panning with the remaining finger; never treat the release as a click.
          const [remaining] = [...this.activeTouches.values()];
          if (remaining) {
            this.panState = {
              x: remaining.x,
              y: remaining.y,
              startX: remaining.x,
              startY: remaining.y,
              moved: true,
              canSelectResult: false,
              clearSelectionIfClick: false,
            };
            this.updateCursor();
          }
        }
        return;
      }
    }
    if (this.panState) {
      const pan = this.panState;
      this.panState = null;
      this.updateCursor();
      if (pan.canSelectResult && !pan.moved) {
        this.selectResultAt(this.worldPoint(event));
      } else if (pan.clearSelectionIfClick && !pan.moved) {
        this.setSelection(null, null);
      }
      return;
    }
    if (this.drawStart) {
      if (this.memberPendingClick) return;
      const start = this.drawStart;
      const world = this.worldPoint(event);
      const end = this.snapPoint(world);
      if (editing.distance(start, end) > this.tolerance(6)) {
        this.drawStart = null;
        this.drawStartSnapped = false;
        this.memberPendingClick = false;
        this.liveDraw = null;
        this.addMemberBetweenPoints(start, end);
      } else {
        // Simple click: keep the start point and wait for the second click.
        this.memberPendingClick = true;
        this.liveDraw = {
          from: start,
          to: start,
          length: 0,
          angleDeg: 0,
          fromGrid: !this.drawStartSnapped,
          dimensionGuides: true,
          preview: false,
          dimensionText: false,
        };
        this.host.onStatus(
          "Member: click the end point to finish. Esc cancels and returns to Select.",
        );
      }
      this.requestRender();
      return;
    }
  };

  private addMemberBetweenPoints(start: editing.Point, end: editing.Point): void {
    const familyId = this.host.getFamilyId();
    if (!familyId) return;
    const rigidBothEnds = this.host.getMemberRigidBothEnds();
    const tolerance = this.tolerance(12);
    this.host.mutate((p) => {
      editing.addMemberBetween(p, start, end, familyId, tolerance, rigidBothEnds);
    });
  }


  private onPointerLeave = (event: PointerEvent) => {
    if (event.pointerType === "touch") {
      this.activeTouches.delete(event.pointerId);
      if (this.activeTouches.size >= 2) this.beginPinch();
      else this.pinchState = null;
    }
    if (!this.drawStart && this.tool === "member") {
      if (this.updateLiveDraw(null)) this.requestRender();
    }
    this.setHover(null, null);
  };

  private onPointerCancel = (event: PointerEvent) => {
    if (event.pointerType === "touch") {
      this.activeTouches.delete(event.pointerId);
      if (this.activeTouches.size >= 2) this.beginPinch();
      else this.pinchState = null;
    }
    this.panState = null;
    this.drawStart = null;
    this.drawStartSnapped = false;
    this.memberPendingClick = false;
    this.liveDraw = null;
    this.updateCursor();
    this.requestRender();
  };

  private onDocumentTouchMove = (event: TouchEvent) => {
    // Prevent browser pinch-zoom of the app itself; single-finger scrolling in
    // menus/dialogs stays available.
    if (event.touches.length > 1) event.preventDefault();
  };

  private onGesture = (event: Event) => {
    // iOS Safari gesture events would otherwise zoom the whole app.
    event.preventDefault();
  };

  private onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
    this.camera.zoomAt(this.screenPoint(event), factor);
    this.requestRender();
  };

  private onContextMenu = (event: MouseEvent) => {
    // Right-click cancels the active operation exactly like pressing Esc.
    event.preventDefault();
    this.cancelOperation();
  };

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // Esc cancels whatever operation is active and returns to the Select tool.
      if (this.isTypingTarget(event.target) && event.target instanceof HTMLElement) {
        event.target.blur();
      }
      this.cancelOperation();
      return;
    }
    if (this.isTypingTarget(event.target)) return;
    if (event.code === "Space") {
      this.spaceDown = true;
      this.updateCursor();
      event.preventDefault();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      // The host confirms before clearing results.
      if (this.selectedNodeId || this.selectedMemberId) {
        event.preventDefault();
        this.deleteSelection();
      }
    }
  };

  private onKeyUp = (event: KeyboardEvent) => {
    if (event.code === "Space") {
      this.spaceDown = false;
      this.updateCursor();
    }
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
    this.drawStartSnapped = false;
    this.memberPendingClick = false;
    this.liveDraw = null;
    // Move Node uses the current node selection as its source when available.
    this.moveSourceId = tool === "move-node" ? this.selectedNodeId : null;
    this.hoveredNodeId = null;
    this.hoveredMemberId = null;
    this.updateCursor();
    this.host.onToolChanged(tool);
    this.requestRender();
  }

  /**
   * Cancel any active tool/operation, deselect and return to the Select tool.
   * Used by Esc and by right-click.
   */
  cancelOperation(): void {
    this.panState = null;
    this.drawStart = null;
    this.drawStartSnapped = false;
    this.memberPendingClick = false;
    this.liveDraw = null;
    this.moveSourceId = null;
    if (this.tool !== "select") this.setTool("select");
    this.setSelection(null, null);
    this.updateCursor();
    this.host.onStatus("Select tool");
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
    document.removeEventListener("touchmove", this.onDocumentTouchMove);
    document.removeEventListener("gesturestart", this.onGesture);
    document.removeEventListener("gesturechange", this.onGesture);
    if (this.raf) cancelAnimationFrame(this.raf);
  }
}

