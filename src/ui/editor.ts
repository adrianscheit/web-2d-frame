/**
 * Interactive WebGL2 canvas editor: pan/zoom, adaptive grid snapping, drawing
 * members (with mid-span splitting), supports, loads, node dragging and rigid
 * connection group drag interactions.
 */
import type { Project, SupportKind } from "../core/model/types.ts";
import type { SolverResult } from "../core/model/results.ts";
import { validateProject } from "../core/validator/validator.ts";
import * as editing from "../core/model/editing.ts";
import { Camera } from "../renderer/camera.ts";
import { GLRenderer } from "../renderer/gl-renderer.ts";
import { TextOverlay } from "../renderer/overlay.ts";
import { buildScene, type DiagramMode, type LiveDraw } from "../renderer/scene.ts";
import type { TextPrimitive } from "../renderer/primitives.ts";
import {
  hitLoad,
  hitMember,
  hitNode,
  hitRigidArc,
  hitSupport,
  nearestNodeDistance,
  type RigidArcHit,
} from "./hit-test.ts";

export type Tool =
  | "select"
  | "pan"
  | "member"
  | "support"
  | "nodal-load"
  | "member-load"
  | "rigid-add"
  | "rigid-remove";

export interface RigidGroupSelection {
  nodeId: string;
  groupIndex: number;
}

export interface ContextTarget {
  world: { x: number; y: number };
  nodeId: string | null;
  memberId: string | null;
  loadIndex: number | null;
  supportKind: SupportKind | null;
  rigidArc: RigidArcHit | null;
}

export interface EditorHost {
  getProject(): Project;
  getResults(): SolverResult | null;
  mutate(fn: (project: Project) => void): void;
  commitNodeMove(nodeId: string, original: { x: number; y: number }): void;
  onSelectionChanged(
    nodeId: string | null,
    memberId: string | null,
    loadIndex: number | null,
    supportNodeId?: string | null,
    rigidGroup?: RigidGroupSelection | null,
  ): void;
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
  snapEnabled = true;
  diagramMode: DiagramMode = "none";
  showDeformed = true;
  showReactions = true;
  deformationScale = 1;
  readOnly = false;

  selectedNodeId: string | null = null;
  selectedMemberId: string | null = null;
  selectedLoadIndex: number | null = null;
  selectedSupportNodeId: string | null = null;
  selectedRigidGroup: RigidGroupSelection | null = null;
  hoveredNodeId: string | null = null;
  hoveredMemberId: string | null = null;
  hoveredLoadIndex: number | null = null;
  hoveredRigidArc: RigidArcHit | null = null;
  liveDraw: LiveDraw | null = null;

  private readonly gl: GLRenderer;
  private readonly overlay: TextOverlay;
  private raf = 0;
  private panState: { x: number; y: number } | null = null;
  private drawStart: editing.Point | null = null;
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
  private rigidDrag: {
    memberId: string;
    mode: "rigid-add" | "rigid-remove";
    targetMemberId: string | null;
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

  render(): void {
    const project = this.host.getProject();
    const validation = validateProject(project);
    const scene = buildScene({
      project,
      camera: this.camera,
      // Grid, labels and loads are always displayed in the editor.
      showGrid: true,
      selectedNodeId: this.selectedNodeId,
      selectedMemberId: this.selectedMemberId,
      selectedLoadIndex: this.selectedLoadIndex,
      selectedSupportNodeId: this.selectedSupportNodeId,
      selectedRigidGroup: this.selectedRigidGroup,
      hoveredNodeId: this.hoveredNodeId,
      hoveredMemberId: this.hoveredMemberId,
      hoveredLoadIndex: this.hoveredLoadIndex,
      hoveredRigidArc: this.hoveredRigidArc,
      validation,
      liveDraw: this.liveDraw,
      results: this.host.getResults(),
      diagramMode: this.diagramMode,
      showDeformed: this.showDeformed,
      showReactions: this.showReactions,
      deformationScale: this.deformationScale,
      showLabels: true,
      showLoads: true,
    });
    const texts = scene.filter((p): p is TextPrimitive => p.kind === "text");
    this.gl.render(scene, this.camera, BACKGROUND);
    this.overlay.render(texts, this.camera);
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

  private snapPoint(world: editing.Point): editing.Point {
    const project = this.host.getProject();
    const node = editing.findNodeNear(project, world, this.tolerance(12));
    if (node) return { x: node.x, y: node.y };
    if (!this.snapEnabled) return world;
    const step = this.camera.gridStep();
    return {
      x: Math.round(world.x / step) * step,
      y: Math.round(world.y / step) * step,
    };
  }

  private onPointerDown = (event: PointerEvent) => {
    const world = this.worldPoint(event);
    if (event.button === 1 || this.tool === "pan" || this.spaceDown) {
      this.panState = { x: event.clientX, y: event.clientY };
      this.canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    const project = this.host.getProject();

    if (this.tool === "select") {
      const node = hitNode(project, world, this.camera, 12);
      if (node) {
        this.setSelection(node.id, null, null);
        if (!this.readOnly) {
          this.dragNode = {
            nodeId: node.id,
            original: { x: node.x, y: node.y },
            moved: false,
            startScreen: this.screenPoint(event),
          };
          this.canvas.setPointerCapture(event.pointerId);
        }
        return;
      }
      const support = hitSupport(project, world, this.camera, 16);
      if (support) {
        this.setSelection(null, null, null, support.nodeId, null);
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
      const arc = hitRigidArc(project, world, this.camera, 6);
      if (arc) {
        this.setSelection(null, null, null, null, {
          nodeId: arc.nodeId,
          groupIndex: arc.groupIndex,
        });
        return;
      }
      const member = hitMember(project, world, this.camera, 8);
      if (member) {
        this.setSelection(null, member.member.id, null);
        return;
      }
      const load = hitLoad(project, world, this.camera, 8);
      if (load) {
        this.setSelection(null, null, load.index);
        return;
      }
      this.setSelection(null, null, null);
      return;
    }

    if (this.readOnly) {
      this.host.onStatus("Results view is read-only — switch to Draw to edit.");
      return;
    }

    if (this.tool === "member") {
      const start = this.snapPoint(world);
      this.drawStart = start;
      this.liveDraw = { from: start, to: start, length: 0, angleDeg: 0, nearestDistance: 0 };
      this.canvas.setPointerCapture(event.pointerId);
      return;
    }

    if (this.tool === "support") {
      const point = this.snapPoint(world);
      const kind = this.host.getSupportKind();
      const tolerance = this.tolerance(12);
      this.host.mutate((p) => {
        const node = editing.ensureNodeAt(p, point, tolerance);
        p.supports = p.supports.filter((s) => s.nodeId !== node.id);
        p.supports.push({ nodeId: node.id, kind });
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

    if (this.tool === "rigid-add" || this.tool === "rigid-remove") {
      const member = hitMember(project, world, this.camera, 10);
      if (!member) {
        this.host.onStatus("Click and drag a member onto another member with a common vertex.");
        return;
      }
      this.rigidDrag = {
        memberId: member.member.id,
        mode: this.tool,
        targetMemberId: null,
      };
      this.canvas.setPointerCapture(event.pointerId);
      this.host.onStatus(
        this.tool === "rigid-add"
          ? "Dragging member — drop it onto another member sharing a vertex to connect them rigidly."
          : "Dragging member — drop it onto another member sharing a vertex to disconnect them (hinge).",
      );
    }
  };


  private onPointerMove = (event: PointerEvent) => {
    if (this.panState) {
      const dx = event.clientX - this.panState.x;
      const dy = event.clientY - this.panState.y;
      this.panState = { x: event.clientX, y: event.clientY };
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
      const end = this.snapPoint(world);
      const length = editing.distance(this.dragSupport.original, end);
      const angleDeg =
        (Math.atan2(end.y - this.dragSupport.original.y, end.x - this.dragSupport.original.x) * 180) /
        Math.PI;
      this.liveDraw = {
        from: this.dragSupport.original,
        to: end,
        length,
        angleDeg,
        nearestDistance: nearestNodeDistance(project, end),
      };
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
      const snapped = this.snapPoint(world);
      editing.moveNode(project, this.dragNode.nodeId, snapped.x, snapped.y);
      this.requestRender();
      return;
    }

    if (this.drawStart) {
      const end = this.snapPoint(world);
      const length = editing.distance(this.drawStart, end);
      const angleDeg = (Math.atan2(end.y - this.drawStart.y, end.x - this.drawStart.x) * 180) / Math.PI;
      this.liveDraw = {
        from: this.drawStart,
        to: end,
        length,
        angleDeg,
        nearestDistance: nearestNodeDistance(project, end),
      };
      this.requestRender();
      return;
    }

    if (this.rigidDrag) {
      const hit = hitMember(project, world, this.camera, 10);
      const targetMemberId =
        hit && hit.member.id !== this.rigidDrag.memberId ? hit.member.id : null;
      this.rigidDrag.targetMemberId = targetMemberId;
      this.hoveredMemberId = targetMemberId;
      this.canvas.style.cursor = targetMemberId ? "pointer" : "crosshair";
      this.requestRender();
      return;
    }

    const node = hitNode(project, world, this.camera, 12);
    const member = node ? null : hitMember(project, world, this.camera, 8);
    const load = !node && !member ? hitLoad(project, world, this.camera, 8) : null;
    const arc = !node && !member && !load ? hitRigidArc(project, world, this.camera, 6) : null;
    const changed =
      (node?.id ?? null) !== this.hoveredNodeId ||
      (member?.member.id ?? null) !== this.hoveredMemberId ||
      (load?.index ?? null) !== this.hoveredLoadIndex ||
      (arc?.nodeId ?? null) !== (this.hoveredRigidArc?.nodeId ?? null) ||
      (arc?.groupIndex ?? null) !== (this.hoveredRigidArc?.groupIndex ?? null);
    this.hoveredNodeId = node?.id ?? null;
    this.hoveredMemberId = member?.member.id ?? null;
    this.hoveredLoadIndex = load?.index ?? null;
    this.hoveredRigidArc = arc;
    this.canvas.style.cursor =
      this.tool === "pan" ? "grab" : node || load || arc ? "pointer" : member ? "crosshair" : "default";
    if (changed) this.requestRender();
  };

  private onPointerUp = (event: PointerEvent) => {
    if (this.panState) {
      this.panState = null;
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
          p.supports = p.supports.filter((s) => s.nodeId !== drag.nodeId);
          const node = editing.ensureNodeAt(p, target, tolerance);
          p.supports = p.supports.filter((s) => s.nodeId !== node.id);
          p.supports.push({ nodeId: node.id, kind: drag.kind });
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
      if (drag.moved) this.host.commitNodeMove(drag.nodeId, drag.original);
      this.requestRender();
      return;
    }
    if (this.drawStart) {
      const start = this.drawStart;
      this.drawStart = null;
      this.liveDraw = null;
      const end = this.snapPoint(this.worldPoint(event));
      if (editing.distance(start, end) > this.tolerance(6)) {
        const materialId = this.host.getMaterialId();
        const sectionTypeId = this.host.getSectionTypeId();
        const tolerance = this.tolerance(12);
        this.host.mutate((p) => {
          editing.addMemberBetween(p, start, end, materialId, sectionTypeId, tolerance);
        });
      }
      this.requestRender();
      return;
    }
    if (this.rigidDrag) {
      const drag = this.rigidDrag;
      this.rigidDrag = null;
      this.hoveredMemberId = null;
      const project = this.host.getProject();
      const source = project.members.find((m) => m.id === drag.memberId);
      const target = drag.targetMemberId
        ? project.members.find((m) => m.id === drag.targetMemberId)
        : undefined;
      if (!source || !target) {
        this.host.onStatus("Rigid group operation cancelled — drop onto another member sharing a vertex.");
        this.requestRender();
        return;
      }
      const sharedNodeId =
        [source.nodeI, source.nodeJ].find((id) => id === target.nodeI || id === target.nodeJ) ?? null;
      if (!sharedNodeId) {
        this.host.onStatus(
          "❌ Error: both members must share a common vertex to modify a rigid group.",
        );
        this.requestRender();
        return;
      }
      if (drag.mode === "rigid-add") {
        const sourceId = source.id;
        const targetId = target.id;
        this.host.mutate((p) => editing.addPairToRigidGroup(p, sharedNodeId, sourceId, targetId));
        this.host.onStatus("✅ Member ends connected in a rigid group.");
      } else {
        const sourceId = source.id;
        const targetId = target.id;
        this.host.mutate((p) =>
          editing.removePairFromRigidGroup(p, sharedNodeId, sourceId, targetId),
        );
        this.host.onStatus("✅ Member ends disconnected (hinged).");
      }
      this.requestRender();
    }
  };


  private onPointerLeave = () => {
    this.hoveredNodeId = null;
    this.hoveredMemberId = null;
    this.hoveredLoadIndex = null;
    this.hoveredRigidArc = null;
    this.requestRender();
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
    const project = this.host.getProject();
    const support = hitSupport(project, world, this.camera, 16);
    const node = support ? null : hitNode(project, world, this.camera, 12);
    const member = support || node ? null : hitMember(project, world, this.camera, 8);
    const load = support || node || member ? null : hitLoad(project, world, this.camera, 8);
    const arc = support || node || member || load ? null : hitRigidArc(project, world, this.camera, 6);
    const nodeId = support?.nodeId ?? node?.id ?? null;
    if (support) this.setSelection(null, null, null, support.nodeId, null);
    else if (node) this.setSelection(node.id, null, null);
    else if (arc) {
      this.setSelection(null, null, null, null, {
        nodeId: arc.nodeId,
        groupIndex: arc.groupIndex,
      });
    } else if (member) this.setSelection(null, member.member.id, null);
    else if (load) this.setSelection(null, null, load.index);
    this.host.openContextMenu(event.clientX, event.clientY, {
      world,
      nodeId,
      memberId: member?.member.id ?? null,
      loadIndex: load?.index ?? null,
      supportKind: support?.kind ?? null,
      rigidArc: arc,
    });
  };

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // Esc cancels whatever operation is active and returns to Select.
      if (this.isTypingTarget(event.target) && event.target instanceof HTMLElement) {
        event.target.blur();
      }
      this.dragNode = null;
      this.dragSupport = null;
      this.panState = null;
      if (this.tool !== "select") this.setTool("select");
      else {
        this.drawStart = null;
        this.liveDraw = null;
        this.rigidDrag = null;
        this.hoveredRigidArc = null;
      }
      this.setSelection(null, null, null);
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
      if (this.readOnly) return;
      if (
        this.selectedNodeId ||
        this.selectedMemberId ||
        this.selectedSupportNodeId ||
        this.selectedLoadIndex !== null
      ) {
        event.preventDefault();
        this.deleteSelection();
      }
    }
  };

  private onKeyUp = (event: KeyboardEvent) => {
    if (event.code === "Space") this.spaceDown = false;
  };

  setSelection(
    nodeId: string | null,
    memberId: string | null,
    loadIndex: number | null = null,
    supportNodeId: string | null = null,
    rigidGroup: RigidGroupSelection | null = null,
  ): void {
    this.selectedNodeId = nodeId;
    this.selectedMemberId = memberId;
    this.selectedLoadIndex = loadIndex;
    this.selectedSupportNodeId = supportNodeId;
    this.selectedRigidGroup = rigidGroup;
    this.host.onSelectionChanged(nodeId, memberId, loadIndex, supportNodeId, rigidGroup);
    this.requestRender();
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.drawStart = null;
    this.liveDraw = null;
    this.rigidDrag = null;
    this.hoveredRigidArc = null;
    this.canvas.style.cursor = tool === "pan" ? "grab" : "default";
    this.host.onToolChanged(tool);
    this.requestRender();
  }

  deleteSelection(): void {
    if (this.readOnly) return;
    const nodeId = this.selectedNodeId;
    const memberId = this.selectedMemberId;
    const loadIndex = this.selectedLoadIndex;
    const supportNodeId = this.selectedSupportNodeId;
    if (loadIndex !== null) {
      this.host.mutate((p) => {
        p.loads.splice(loadIndex, 1);
      });
      this.setSelection(null, null, null);
      return;
    }
    if (supportNodeId && !nodeId && !memberId) {
      this.host.mutate((p) => {
        p.supports = p.supports.filter((s) => s.nodeId !== supportNodeId);
      });
      this.setSelection(null, null, null);
      return;
    }
    if (!nodeId && !memberId) return;
    this.host.mutate((p) => {
      if (memberId) editing.removeMember(p, memberId);
      else if (nodeId) editing.removeNode(p, nodeId);
    });
    this.setSelection(null, null, null);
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

