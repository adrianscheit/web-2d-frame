/**
 * Side properties panel: shows defaults for new elements when nothing is
 * selected, or the full editable properties of the selected node / member /
 * support / load. The header badge and styling clearly distinguish the two.
 */
import type { Load, Member, Node, Project, SupportKind } from "../core/model/types.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/families/library.ts";
import { button, el, field, numberInput, select } from "./dom.ts";
import {
  distributedUnitLabel,
  forceUnitLabel,
  formatLength,
  fromDisplayDistributed,
  fromDisplayForce,
  fromDisplayLength,
  fromDisplayMoment,
  lengthUnitLabel,
  momentUnitLabel,
  toDisplayDistributed,
  toDisplayForce,
  toDisplayLength,
  toDisplayMoment,
} from "./units.ts";

export interface NodalLoadValues {
  fx: number;
  fy: number;
  mz: number;
}

export interface PropertiesContext {
  project: Project;
  selectedNodeId: string | null;
  selectedMemberId: string | null;
  selectedLoadIndex: number | null;
  defaults: { materialId: string; sectionTypeId: string; supportKind: SupportKind };
  onDefaultMaterial(id: string): void;
  onDefaultSection(id: string): void;
  onDefaultSupport(kind: SupportKind): void;
  onMemberMaterial(memberId: string, materialId: string): void;
  onMemberSection(memberId: string, sectionTypeId: string): void;
  onMemberUdl(memberId: string, qy: number): void;
  onNodeMove(nodeId: string, x: number, y: number): void;
  onNodeSupport(nodeId: string, kind: SupportKind | null): void;
  onEditNodalLoad(nodeId: string): void;
  onRemoveNodalLoad(nodeId: string): void;
  onDeleteNode(nodeId: string): void;
  onDeleteMember(memberId: string): void;
  onDeleteLoad(index: number): void;
  onUpdateNodalLoad(index: number, values: NodalLoadValues): void;
  onUpdateMemberLoad(index: number, qy: number): void;
  onSplitMember(memberId: string): void;
}

function header(title: string, badge: string, selected: boolean): HTMLElement {
  return el(
    "div",
    { class: "props-header" },
    el("h2", { class: "props-title", text: title }),
    el("span", {
      class: `props-badge ${selected ? "props-badge--selected" : "props-badge--default"}`,
      text: badge,
      attrs: { "data-prop-badge": selected ? "selected" : "default" },
    }),
  );
}

function supportSelect(
  value: SupportKind | "none",
  includeNone: boolean,
  onChange: (value: SupportKind | "none") => void,
  prop: string,
): HTMLSelectElement {
  const options: { value: SupportKind | "none"; label: string }[] = [
    { value: "pin", label: "Pin" },
    { value: "roller", label: "Roller" },
    { value: "fixed", label: "Fixed" },
  ];
  if (includeNone) options.unshift({ value: "none", label: "None" });
  return select(options, value, onChange, { "data-prop": prop });
}

function renderDefaultProperties(container: HTMLElement, ctx: PropertiesContext): void {
  container.classList.remove("properties-panel--selected");
  const materials = mergeMaterials(ctx.project.materials);
  const sections = mergeSectionTypes(ctx.project.sectionTypes);
  const materialSelect = select(
    materials.map((m) => ({ value: m.id, label: m.name })),
    ctx.defaults.materialId,
    (value) => ctx.onDefaultMaterial(value),
    { "data-prop": "default-material" },
  );
  const sectionSelect = select(
    sections.map((s) => ({ value: s.id, label: s.name })),
    ctx.defaults.sectionTypeId,
    (value) => ctx.onDefaultSection(value),
    { "data-prop": "default-section" },
  );
  const defaultSupport = supportSelect(
    ctx.defaults.supportKind,
    false,
    (value) => {
      if (value !== "none") ctx.onDefaultSupport(value);
    },
    "default-support",
  );
  container.append(
    header("Properties", "Default (new elements)", false),
    el("p", {
      class: "props-note",
      text: "These values apply to newly drawn elements. Select a node, member, support or load to edit it.",
    }),
    field("Material", materialSelect),
    field("Section", sectionSelect),
    field("Support kind", defaultSupport),
  );
}

function renderMemberProperties(container: HTMLElement, ctx: PropertiesContext, member: Member): void {
  container.classList.add("properties-panel--selected");
  const materials = mergeMaterials(ctx.project.materials);
  const sections = mergeSectionTypes(ctx.project.sectionTypes);
  const materialSelect = select(
    materials.map((m) => ({ value: m.id, label: m.name })),
    member.materialId,
    (value) => ctx.onMemberMaterial(member.id, value),
    { "data-prop": "member-material" },
  );
  const sectionSelect = select(
    sections.map((s) => ({ value: s.id, label: s.name })),
    member.sectionTypeId,
    (value) => ctx.onMemberSection(member.id, value),
    { "data-prop": "member-section" },
  );
  const nodeI = ctx.project.nodes.find((n) => n.id === member.nodeI);
  const nodeJ = ctx.project.nodes.find((n) => n.id === member.nodeJ);
  const length = nodeI && nodeJ ? Math.hypot(nodeJ.x - nodeI.x, nodeJ.y - nodeI.y) : 0;
  const udl = ctx.project.loads.find((l) => l.kind === "member-udl" && l.memberId === member.id);
  const qy = udl && udl.kind === "member-udl" ? udl.qy : 0;
  const unit = ctx.project.options.forceUnit;
  const qyInput = numberInput(toDisplayDistributed(qy, unit), { "data-prop": "member-udl" });
  qyInput.addEventListener("change", () => {
    const value = fromDisplayDistributed(Number(qyInput.value), unit);
    if (Number.isFinite(value)) ctx.onMemberUdl(member.id, value);
  });
  container.append(
    header("Properties", `Selected: Member ${member.id}`, true),
    field("Material", materialSelect),
    field("Section", sectionSelect),
    el(
      "div",
      { class: "props-row" },
      el("span", { class: "props-label", text: "Length" }),
      el("span", { class: "props-value", text: formatLength(length, ctx.project.options.lengthUnit) }),
    ),
    field(`Uniform load q (${distributedUnitLabel(unit)})`, qyInput),
    el(
      "div",
      { class: "props-actions" },
      button("✂️ Split at midpoint", () => ctx.onSplitMember(member.id), { class: "btn btn--small" }),
      button("🗑️ Delete member", () => ctx.onDeleteMember(member.id), { class: "btn btn--small" }),
    ),
  );
}

function renderNodeProperties(container: HTMLElement, ctx: PropertiesContext, node: Node): void {
  container.classList.add("properties-panel--selected");
  const unit = ctx.project.options.lengthUnit;
  const xInput = numberInput(toDisplayLength(node.x, unit), { "data-prop": "node-x" });
  const yInput = numberInput(toDisplayLength(node.y, unit), { "data-prop": "node-y" });
  const applyCoordinates = () => {
    const x = fromDisplayLength(Number(xInput.value), unit);
    const y = fromDisplayLength(Number(yInput.value), unit);
    if (Number.isFinite(x) && Number.isFinite(y)) ctx.onNodeMove(node.id, x, y);
  };
  xInput.addEventListener("change", applyCoordinates);
  yInput.addEventListener("change", applyCoordinates);

  const support = ctx.project.supports.find((s) => s.nodeId === node.id);
  const nodeSupport = supportSelect(
    support ? support.kind : "none",
    true,
    (value) => ctx.onNodeSupport(node.id, value === "none" ? null : value),
    "node-support",
  );
  const nodal = ctx.project.loads.find((l) => l.kind === "nodal" && l.nodeId === node.id);

  container.append(
    header("Properties", `Selected: Node ${node.id}`, true),
    field(`X (${lengthUnitLabel(unit)})`, xInput),
    field(`Y (${lengthUnitLabel(unit)})`, yInput),
    field("Support", nodeSupport),
  );
  if (nodal) {
    container.append(
      el(
        "div",
        { class: "props-actions" },
        button("⬇️ Edit nodal load…", () => ctx.onEditNodalLoad(node.id), { class: "btn btn--small" }),
        button("🗑️ Remove load", () => ctx.onRemoveNodalLoad(node.id), { class: "btn btn--small" }),
      ),
    );
  } else {
    container.append(
      el(
        "div",
        { class: "props-actions" },
        button("⬇️ Add nodal load…", () => ctx.onEditNodalLoad(node.id), { class: "btn btn--small" }),
      ),
    );
  }
  container.append(
    el(
      "div",
      { class: "props-actions" },
      button("🗑️ Delete node", () => ctx.onDeleteNode(node.id), { class: "btn btn--small" }),
    ),
  );
}

function renderLoadProperties(
  container: HTMLElement,
  ctx: PropertiesContext,
  load: Load,
  index: number,
): void {
  container.classList.add("properties-panel--selected");
  const unit = ctx.project.options.forceUnit;
  if (load.kind === "nodal") {
    const fxInput = numberInput(toDisplayForce(load.fx, unit), { "data-prop": "load-fx" });
    const fyInput = numberInput(toDisplayForce(load.fy, unit), { "data-prop": "load-fy" });
    const mzInput = numberInput(toDisplayMoment(load.mz, unit), { "data-prop": "load-mz" });
    const apply = () => {
      const fx = fromDisplayForce(Number(fxInput.value), unit);
      const fy = fromDisplayForce(Number(fyInput.value), unit);
      const mz = fromDisplayMoment(Number(mzInput.value), unit);
      if ([fx, fy, mz].every(Number.isFinite)) ctx.onUpdateNodalLoad(index, { fx, fy, mz });
    };
    fxInput.addEventListener("change", apply);
    fyInput.addEventListener("change", apply);
    mzInput.addEventListener("change", apply);
    container.append(
      header("Properties", `Selected: Nodal load on ${load.nodeId}`, true),
      field(`Fx (${forceUnitLabel(unit)})`, fxInput),
      field(`Fy (${forceUnitLabel(unit)})`, fyInput),
      field(`Mz (${momentUnitLabel(unit)})`, mzInput),
      el(
        "div",
        { class: "props-actions" },
        button("🗑️ Delete load", () => ctx.onDeleteLoad(index), { class: "btn btn--small" }),
      ),
    );
  } else {
    const qyInput = numberInput(toDisplayDistributed(load.qy, unit), { "data-prop": "load-qy" });
    qyInput.addEventListener("change", () => {
      const qy = fromDisplayDistributed(Number(qyInput.value), unit);
      if (Number.isFinite(qy)) ctx.onUpdateMemberLoad(index, qy);
    });
    container.append(
      header("Properties", `Selected: Uniform load on ${load.memberId}`, true),
      field(`q (${distributedUnitLabel(unit)})`, qyInput),
      el("p", { class: "props-note", text: "Global Y; negative = downward." }),
      el(
        "div",
        { class: "props-actions" },
        button("🗑️ Delete load", () => ctx.onDeleteLoad(index), { class: "btn btn--small" }),
      ),
    );
  }
}

export function renderPropertiesPanel(container: HTMLElement, ctx: PropertiesContext): void {
  container.replaceChildren();
  const { project } = ctx;
  const load = ctx.selectedLoadIndex !== null ? project.loads[ctx.selectedLoadIndex] : undefined;
  const member = ctx.selectedMemberId
    ? project.members.find((m) => m.id === ctx.selectedMemberId)
    : undefined;
  const node = ctx.selectedNodeId ? project.nodes.find((n) => n.id === ctx.selectedNodeId) : undefined;

  if (load && ctx.selectedLoadIndex !== null) {
    renderLoadProperties(container, ctx, load, ctx.selectedLoadIndex);
    return;
  }
  if (member) {
    renderMemberProperties(container, ctx, member);
    return;
  }
  if (node) {
    renderNodeProperties(container, ctx, node);
    return;
  }
  renderDefaultProperties(container, ctx);
}

