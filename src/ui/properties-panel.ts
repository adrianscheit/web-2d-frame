/**
 * Side properties panel (left side) for defaults and the selected element:
 * nodes, members, supports, loads, and rigid groups. No technical ids are
 * shown to the user.
 */
import type {
  Load,
  Member,
  MemberLoadDistribution,
  Node,
  Project,
  SupportKind,
} from "../core/model/types.ts";
import { DEFAULT_LOAD_ANGLE_DEG } from "../core/model/types.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import {
  incidentMembers,
  memberLoadValues,
  resolvedGroups,
  type MemberLoadValues,
} from "../core/model/editing.ts";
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
  selectedSupportNodeId: string | null;
  selectedRigidGroup: { nodeId: string; groupIndex: number } | null;
  defaults: { materialId: string; sectionTypeId: string };
  onDefaultMaterial(id: string): void;
  onDefaultSection(id: string): void;
  onMemberMaterial(memberId: string, materialId: string): void;
  onMemberSection(memberId: string, sectionTypeId: string): void;
  onMemberLoad(memberId: string, values: MemberLoadValues | null): void;
  onNodeMove(nodeId: string, x: number, y: number): void;
  onSupportKind(nodeId: string, kind: SupportKind | null): void;
  onEditNodalLoad(nodeId: string): void;
  onRemoveNodalLoad(nodeId: string): void;
  onDeleteNode(nodeId: string): void;
  onDeleteMember(memberId: string): void;
  onDeleteLoad(index: number): void;
  onUpdateNodalLoad(index: number, values: NodalLoadValues): void;
  onUpdateMemberLoad(index: number, values: MemberLoadValues | null): void;
  onSplitMember(memberId: string): void;
  onMemberAngleAtNode(nodeId: string, memberId: string, angleDeg: number): void;
  onAddToRigidGroup(nodeId: string, groupIndex: number, memberId: string): void;
  onRemoveFromRigidGroup(nodeId: string, memberId: string): void;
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

function materialSelect(
  project: Project,
  value: string,
  onChange: (id: string) => void,
  prop: string,
): HTMLSelectElement {
  return select(
    mergeMaterials(project.materials).map((m) => ({ value: m.id, label: m.name })),
    value,
    onChange,
    { "data-prop": prop },
  );
}

function sectionSelect(
  project: Project,
  value: string,
  onChange: (id: string) => void,
  prop: string,
): HTMLSelectElement {
  return select(
    mergeSectionTypes(project.sectionTypes).map((s) => ({ value: s.id, label: s.name })),
    value,
    onChange,
    { "data-prop": prop },
  );
}

function distributionSelect(
  value: MemberLoadDistribution,
  onChange: (value: MemberLoadDistribution) => void,
  prop: string,
): HTMLSelectElement {
  return select<MemberLoadDistribution>(
    [
      { value: "uniform", label: "Uniform (normal)" },
      { value: "linear", label: "Linear (q at start → 0)" },
      { value: "triangular", label: "Triangular (0 → q at end)" },
    ],
    value,
    onChange,
    { "data-prop": prop },
  );
}

function supportKindSelect(
  value: SupportKind | "none",
  onChange: (value: SupportKind | "none") => void,
  prop: string,
): HTMLSelectElement {
  return select<SupportKind | "none">(
    [
      { value: "none", label: "None" },
      { value: "pin", label: "Pin" },
      { value: "roller", label: "Roller" },
      { value: "fixed", label: "Fixed" },
    ],
    value,
    onChange,
    { "data-prop": prop },
  );
}

function renderDefaultProperties(container: HTMLElement, ctx: PropertiesContext): void {
  container.classList.remove("properties-panel--selected");
  container.append(
    header("Properties", "Default (new elements)", false),
    el("p", {
      class: "props-note",
      text: "These material and section values apply to newly drawn elements (members).",
    }),
    field(
      "Material",
      materialSelect(
        ctx.project,
        ctx.defaults.materialId,
        (id) => ctx.onDefaultMaterial(id),
        "default-material",
      ),
    ),
    field(
      "Section",
      sectionSelect(
        ctx.project,
        ctx.defaults.sectionTypeId,
        (id) => ctx.onDefaultSection(id),
        "default-section",
      ),
    ),
  );
}

function renderMemberProperties(container: HTMLElement, ctx: PropertiesContext, member: Member): void {
  container.classList.add("properties-panel--selected");
  const matSelect = materialSelect(
    ctx.project,
    member.materialId,
    (id) => ctx.onMemberMaterial(member.id, id),
    "member-material",
  );
  const secSelect = sectionSelect(
    ctx.project,
    member.sectionTypeId,
    (id) => ctx.onMemberSection(member.id, id),
    "member-section",
  );
  const nodeI = ctx.project.nodes.find((n) => n.id === member.nodeI);
  const nodeJ = ctx.project.nodes.find((n) => n.id === member.nodeJ);
  const length = nodeI && nodeJ ? Math.hypot(nodeJ.x - nodeI.x, nodeJ.y - nodeI.y) : 0;

  const existingLoad = ctx.project.loads.find(
    (l) => l.kind === "member-udl" && l.memberId === member.id,
  );
  const current = (existingLoad && memberLoadValues(existingLoad)) ?? {
    magnitude: 0,
    angle: DEFAULT_LOAD_ANGLE_DEG,
    distribution: "uniform" as MemberLoadDistribution,
  };
  const forceUnit = ctx.project.options.forceUnit;
  const magInput = numberInput(toDisplayDistributed(current.magnitude, forceUnit), {
    "data-prop": "member-load-magnitude",
  });
  const angleInput = numberInput(current.angle, { "data-prop": "member-load-angle" });
  let distributionSelectEl!: HTMLSelectElement;
  const applyLoad = () => {
    const magnitude = fromDisplayDistributed(Number(magInput.value), forceUnit);
    const angle = Number(angleInput.value);
    if (!Number.isFinite(magnitude) || !Number.isFinite(angle)) return;
    const next: MemberLoadValues = {
      magnitude,
      angle,
      distribution: distributionSelectEl.value as MemberLoadDistribution,
    };
    ctx.onMemberLoad(member.id, next.magnitude === 0 ? null : next);
  };
  distributionSelectEl = distributionSelect(current.distribution, applyLoad, "member-load-distribution");
  magInput.addEventListener("change", applyLoad);
  angleInput.addEventListener("change", applyLoad);

  container.append(
    header("Properties", "Selected: Member", true),
    field("Material", matSelect),
    field("Section", secSelect),
    el(
      "div",
      { class: "props-row" },
      el("span", { class: "props-label", text: "Length" }),
      el("span", { class: "props-value", text: formatLength(length, ctx.project.options.lengthUnit) }),
    ),
    el("h3", { class: "props-section-title", text: "Member load model" }),
    field(`Magnitude (${distributedUnitLabel(forceUnit)})`, magInput),
    field("Angle (°)", angleInput),
    field("Distribution", distributionSelectEl),
    el("p", {
      class: "props-note",
      text: "0° = +X right, 90° = +Y up, -90° = downward from the top. Magnitude 0 removes the load.",
    }),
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
  const supportKind = supportKindSelect(
    support?.kind ?? "none",
    (value) => ctx.onSupportKind(node.id, value === "none" ? null : value),
    "node-support-kind",
  );
  const nodal = ctx.project.loads.find((l) => l.kind === "nodal" && l.nodeId === node.id);

  container.append(
    header("Properties", "Selected: Node", true),
    field(`X (${lengthUnitLabel(unit)})`, xInput),
    field(`Y (${lengthUnitLabel(unit)})`, yInput),
    field("Support", supportKind),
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

function renderSupportProperties(container: HTMLElement, ctx: PropertiesContext, node: Node): void {
  container.classList.add("properties-panel--selected");
  const support = ctx.project.supports.find((s) => s.nodeId === node.id);
  if (!support) {
    container.append(
      header("Properties", "Selected: Support", true),
      el("p", { class: "props-note", text: "This support no longer exists." }),
    );
    return;
  }
  const unit = ctx.project.options.lengthUnit;
  const kindSelect = supportKindSelect(
    support.kind,
    (value) => ctx.onSupportKind(node.id, value === "none" ? null : value),
    "support-kind",
  );
  container.append(
    header("Properties", "Selected: Support", true),
    el("p", {
      class: "props-note",
      text: "Support type is configured per vertex and can be changed at any time.",
    }),
    field("Support type", kindSelect),
    el(
      "div",
      { class: "props-row" },
      el("span", { class: "props-label", text: "Location" }),
      el("span", {
        class: "props-value",
        text: `(${toDisplayLength(node.x, unit).toFixed(2)}, ${toDisplayLength(node.y, unit).toFixed(2)}) ${lengthUnitLabel(unit)}`,
      }),
    ),
    el(
      "div",
      { class: "props-actions" },
      button(
        "🗑️ Remove support",
        () => ctx.onSupportKind(node.id, null),
        { class: "btn btn--small" },
      ),
    ),
  );
}

function renderRigidGroupProperties(
  container: HTMLElement,
  ctx: PropertiesContext,
  selection: { nodeId: string; groupIndex: number },
): void {
  container.classList.add("properties-panel--selected");
  const project = ctx.project;
  const node = project.nodes.find((n) => n.id === selection.nodeId);
  const group = resolvedGroups(project, selection.nodeId)[selection.groupIndex];
  container.append(header("Properties", "Selected: Rigid group", true));
  if (!node || !group) {
    container.append(
      el("p", { class: "props-note", text: "This rigid group no longer exists." }),
    );
    return;
  }
  const materials = new Map(mergeMaterials(project.materials).map((m) => [m.id, m] as const));
  const sections = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s] as const));
  const describe = (member: Member): { description: string; angle: number; length: number } | null => {
    const otherId = member.nodeI === node.id ? member.nodeJ : member.nodeI;
    const other = project.nodes.find((n) => n.id === otherId);
    if (!other) return null;
    const angle = (Math.atan2(other.y - node.y, other.x - node.x) * 180) / Math.PI;
    const length = Math.hypot(other.x - node.x, other.y - node.y);
    const material = materials.get(member.materialId)?.name ?? "Unknown material";
    const section = sections.get(member.sectionTypeId)?.name ?? "Unknown section";
    return {
      description: `${material} · ${section} · ${formatLength(length, project.options.lengthUnit, 2)}`,
      angle,
      length,
    };
  };

  container.append(
    el("p", {
      class: "props-note",
      text: "Rigidly connected member ends at this vertex. Angles are editable (changes rotate the member end around this vertex).",
    }),
  );
  for (const memberId of group) {
    const member = project.members.find((m) => m.id === memberId);
    if (!member) continue;
    const info = describe(member);
    if (!info) continue;
    const angleInput = numberInput(Number(info.angle.toFixed(2)), {
      "data-prop": "rigid-group-angle",
    });
    angleInput.addEventListener("change", () => {
      const value = Number(angleInput.value);
      if (Number.isFinite(value)) ctx.onMemberAngleAtNode(node.id, member.id, value);
    });
    const item = el(
      "div",
      { class: "rigid-props-item" },
      el("span", { class: "props-label", text: info.description }),
      el(
        "div",
        { class: "rigid-props-row" },
        el("span", { class: "props-label", text: "Angle (°)" }),
        angleInput,
      ),
    );
    if (group.length > 1) {
      item.append(
        button(
          "➖ Remove from group",
          () => ctx.onRemoveFromRigidGroup(node.id, memberId),
          { class: "btn btn--small" },
        ),
      );
    }
    container.append(item);
  }

  const available = incidentMembers(project, node.id).filter((m) => !group.includes(m.id));
  if (available.length > 0) {
    const addSelect = select(
      [
        { value: "", label: "➕ Add member end to this group…" },
        ...available
          .map((m) => {
            const info = describe(m);
            return info ? { value: m.id, label: `${info.description} at ${info.angle.toFixed(0)}°` } : null;
          })
          .filter((o): o is { value: string; label: string } => o !== null),
      ],
      "",
      (value) => {
        if (value) ctx.onAddToRigidGroup(node.id, selection.groupIndex, value);
      },
      { "data-action": "rigid-add-member" },
    );
    container.append(addSelect);
  }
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
    const magnitude = Math.hypot(load.fx, load.fy);
    const angleDeg =
      magnitude > 0 ? (Math.atan2(load.fy, load.fx) * 180) / Math.PI : DEFAULT_LOAD_ANGLE_DEG;
    const magInput = numberInput(toDisplayForce(magnitude, unit), {
      "data-prop": "load-magnitude",
    });
    const angleInput = numberInput(Number(angleDeg.toFixed(2)), { "data-prop": "load-angle" });
    const mzInput = numberInput(toDisplayMoment(load.mz, unit), { "data-prop": "load-mz" });
    const apply = () => {
      const mag = fromDisplayForce(Number(magInput.value), unit);
      const angle = Number(angleInput.value);
      const mz = fromDisplayMoment(Number(mzInput.value), unit);
      if (![mag, angle, mz].every(Number.isFinite)) return;
      const rad = (angle * Math.PI) / 180;
      ctx.onUpdateNodalLoad(index, { fx: mag * Math.cos(rad), fy: mag * Math.sin(rad), mz });
    };
    magInput.addEventListener("change", apply);
    angleInput.addEventListener("change", apply);
    mzInput.addEventListener("change", apply);
    container.append(
      header("Properties", "Selected: Nodal load", true),
      field(`Magnitude (${forceUnitLabel(unit)})`, magInput),
      field("Angle (°)", angleInput),
      el("p", {
        class: "props-note",
        text: "0° = +X right, 90° = +Y up, -90° = downward from the top.",
      }),
      field(`Mz (${momentUnitLabel(unit)})`, mzInput),
      el(
        "div",
        { class: "props-actions" },
        button("🗑️ Delete load", () => ctx.onDeleteLoad(index), { class: "btn btn--small" }),
      ),
    );
  } else {
    const values = memberLoadValues(load) ?? {
      magnitude: 0,
      angle: DEFAULT_LOAD_ANGLE_DEG,
      distribution: "uniform" as MemberLoadDistribution,
    };
    const magInput = numberInput(toDisplayDistributed(values.magnitude, unit), {
      "data-prop": "load-magnitude",
    });
    const angleInput = numberInput(values.angle, { "data-prop": "load-angle" });
    let distributionSelectEl!: HTMLSelectElement;
    const apply = () => {
      const magnitude = fromDisplayDistributed(Number(magInput.value), unit);
      const angle = Number(angleInput.value);
      if (!Number.isFinite(magnitude) || !Number.isFinite(angle)) return;
      const next: MemberLoadValues = {
        magnitude,
        angle,
        distribution: distributionSelectEl.value as MemberLoadDistribution,
      };
      ctx.onUpdateMemberLoad(index, magnitude === 0 ? null : next);
    };
    distributionSelectEl = distributionSelect(values.distribution, apply, "load-distribution");
    magInput.addEventListener("change", apply);
    angleInput.addEventListener("change", apply);
    container.append(
      header("Properties", "Selected: Uniform load", true),
      field(`Magnitude (${distributedUnitLabel(unit)})`, magInput),
      field("Angle (°)", angleInput),
      field("Distribution", distributionSelectEl),
      el("p", {
        class: "props-note",
        text: "0° = +X right, 90° = +Y up, -90° = downward from the top. Magnitude 0 removes the load.",
      }),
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

  if (ctx.selectedRigidGroup) {
    renderRigidGroupProperties(container, ctx, ctx.selectedRigidGroup);
    return;
  }
  if (ctx.selectedSupportNodeId) {
    const supportNode = project.nodes.find((n) => n.id === ctx.selectedSupportNodeId);
    if (supportNode) {
      renderSupportProperties(container, ctx, supportNode);
      return;
    }
  }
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
