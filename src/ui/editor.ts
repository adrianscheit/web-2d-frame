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
  | "move"
  | "rigid";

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
  onSelectionChanged(nodeId: string | null, memberId: string | null, loadIndex: number | null): void;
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
  showGrid = true;
  showLabels = true;
  showLoads = true;
  diagramMode: DiagramMode = "none";
  showDeformed = true;
  showReactions = true;
  deformationScale = 1;
  readOnly = false;

  selectedNodeId: string | null = null;
  selectedMemberId: string | null = null;
  selectedLoadIndex: number | null = null;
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
  private dragNode: { nodeId: string; original: { x: number; y: number }; moved: boolean } | null = null;
  private dragSupport: { nodeId: string; kind: SupportKind; original: { x: number; y: number } } | null = null;
  private rigidDrag: {
    nodeId: string;
    memberId: string;
    targetMemberId: string | null;
    targetArc: RigidArcHit | null;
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
      showGrid: this.showGrid,
      selectedNodeId: this.selectedNodeId,
      selectedMemberId: this.selectedMemberId,
      selectedLoadIndex: this.selectedLoadIndex,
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
      showLabels: this.showLabels,
      showLoads: this.showLoads,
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
      const arc = hitRigidArc(project, world, this.camera, 6);
      if (arc) {
        this.setSelection(arc.nodeId, null, null);
        return;
      }
      this.setSelection(null, null, null);
      return;
    }

    if (this.readOnly) {
      this.host.onStatus("Results view is read-only — switch to Draw to edit.");
      return;
    }

    if (this.tool === "move") {
      const support = hitSupport(project, world, this.camera, 16);
      if (support) {
        const node = project.nodes.find((n) => n.id === support.nodeId);
        if (node) {
          this.dragSupport = {
            nodeId: support.nodeId,
            kind: support.kind,
            original: { x: node.x, y: node.y },
          };
          this.canvas.setPointerCapture(event.pointerId);
          this.host.onStatus("Dragging support — drop on a node or member to move it");
        }
        return;
      }
      const node = hitNode(project, world, this.camera, 12);
      if (node) {
        this.dragNode = { nodeId: node.id, original: { x: node.x, y: node.y }, moved: false };
        this.canvas.setPointerCapture(event.pointerId);
      }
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
      else this.host.onStatus("Click a member to add a uniform load.");
      return;
    }

    if (this.tool === "rigid") {
      const node = hitNode(project, world, this.camera, 16);
      if (!node) {
        this.host.onStatus("Drag a member end onto another member or arc at the same node.");
        return;
      }
      const incident = editing.incidentMembers(project, node.id);
      if (incident.length < 2) {
        this.host.onStatus("This node has fewer than two members.");
        return;
      }
      let bestMember = incident[0]!;
      let bestDist = Infinity;
      for (const m of incident) {
        const a = project.nodes.find((n) => n.id === m.nodeI);
        const b = project.nodes.find((n) => n.id === m.nodeJ);
        if (!a || !b) continue;
        const d = editing.projectPointOnSegment(world, a, b).distance;
        if (d < bestDist) {
          bestDist = d;
          bestMember = m;
        }
      }
      this.rigidDrag = { nodeId: node.id, memberId: bestMember.id, targetMemberId: null, targetArc: null };
      this.canvas.setPointerCapture(event.pointerId);
      this.host.onStatus(
        `Dragging ${bestMember.id} — drop on a member/arc at ${node.id} to group, or on empty space to detach`,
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
      const snapped = this.snapPoint(world);
      editing.moveNode(project, this.dragNode.nodeId, snapped.x, snapped.y);
      this.dragNode.moved = true;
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
      const arc = hitRigidArc(project, world, this.camera, 8);
      let targetArc: RigidArcHit | null = null;
      let targetMemberId: string | null = null;
      if (arc && arc.nodeId === this.rigidDrag.nodeId) {
        targetArc = arc;
      } else {
        const hit = hitMember(project, world, this.camera, 10);
        if (
          hit &&
          hit.member.id !== this.rigidDrag.memberId &&
          (hit.member.nodeI === this.rigidDrag.nodeId || hit.member.nodeJ === this.rigidDrag.nodeId)
        ) {
          targetMemberId = hit.member.id;
        }
      }
      this.rigidDrag.targetArc = targetArc;
      this.rigidDrag.targetMemberId = targetMemberId;
      this.hoveredRigidArc = targetArc;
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
      if (editing.distance(target, drag.original) > tolerance) {
        this.host.mutate((p) => {
          p.supports = p.supports.filter((s) => s.nodeId !== drag.nodeId);
          const node = editing.ensureNodeAt(p, target, tolerance);
          p.supports = p.supports.filter((s) => s.nodeId !== node.id);
          p.supports.push({ nodeId: node.id, kind: drag.kind });
          editing.removeOrphanNodes(p);
        });
      }
      this.host.onStatus("");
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
      this.hoveredRigidArc = null;
      if (drag.targetArc) {
        const arc = drag.targetArc;
        this.host.mutate((p) => editing.addToRigidGroup(p, drag.nodeId, arc.groupIndex, drag.memberId));
      } else if (drag.targetMemberId) {
        const target = drag.targetMemberId;
        this.host.mutate((p) => editing.createRigidGroup(p, drag.nodeId, drag.memberId, target));
      } else {
        // Dropped on empty space: detach the member into its own rotational group (hinge).
        this.host.mutate((p) => editing.detachFromRigidGroup(p, drag.nodeId, drag.memberId));
      }
      this.host.onStatus("");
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
    if (nodeId) this.setSelection(nodeId, null, null);
    else if (member) this.setSelection(null, member.member.id, null);
    else if (load) this.setSelection(null, null, load.index);
    else if (arc) this.setSelection(arc.nodeId, null, null);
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
    if (this.isTypingTarget(event.target)) return;
    if (event.code === "Space") {
      this.spaceDown = true;
      event.preventDefault();
      return;
    }
    if (event.key === "Escape") {
      this.drawStart = null;
      this.liveDraw = null;
      this.rigidDrag = null;
      this.hoveredRigidArc = null;
      this.setSelection(null, null, null);
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      if (this.readOnly) return;
      if (this.selectedNodeId || this.selectedMemberId) {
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
  ): void {
    this.selectedNodeId = nodeId;
    this.selectedMemberId = memberId;
    this.selectedLoadIndex = loadIndex;
    this.host.onSelectionChanged(nodeId, memberId, loadIndex);
    this.requestRender();
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.drawStart = null;
    this.liveDraw = null;
    this.rigidDrag = null;
    this.hoveredRigidArc = null;
    this.canvas.style.cursor = tool === "pan" ? "grab" : "default";
    this.requestRender();
  }

  deleteSelection(): void {
    if (this.readOnly) return;
    const nodeId = this.selectedNodeId;
    const memberId = this.selectedMemberId;
    const loadIndex = this.selectedLoadIndex;
    if (loadIndex !== null) {
      this.host.mutate((p) => {
        p.loads.splice(loadIndex, 1);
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

