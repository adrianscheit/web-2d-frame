/**
 * Side properties panel (left side, Draw / Edit tab only). Only two things are
 * selectable: a node (which owns its support and nodal load properties) and a
 * member (which owns its load model). No technical ids are shown.
 */
import type {
  Material,
  Member,
  MemberLoadDistribution,
  Node,
  Project,
  SectionType,
  SupportKind,
} from "../core/model/types.ts";
import { DEFAULT_LOAD_ANGLE_DEG } from "../core/model/types.ts";
import { angleToDirection, directionToAngle } from "../core/model/angles.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import {
  incidentMembers,
  memberLoadValues,
  resolvedGroups,
  type MemberLoadValues,
} from "../core/model/editing.ts";
import { button, el, field, numberInput, select } from "./dom.ts";
import { MEMBER_LOAD_DISTRIBUTION_OPTIONS } from "./load-distributions.ts";
import {
  distributedUnitLabel,
  forceUnitLabel,
  formatLength,
  formatMass,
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
  onMemberMaterial(memberId: string, materialId: string): void;
  onMemberSection(memberId: string, sectionTypeId: string): void;
  onMemberLoad(memberId: string, values: MemberLoadValues | null): void;
  onNodeMove(nodeId: string, x: number, y: number): void;
  onSupportKind(nodeId: string, kind: SupportKind | null): void;
  onNodalLoad(nodeId: string, values: NodalLoadValues | null): void;
  onDeleteNode(nodeId: string): void;
  onDeleteMember(memberId: string): void;
  onSplitMember(memberId: string): void;
  onMemberAngleAtNode(nodeId: string, memberId: string, angleDeg: number): void;
  onAddToRigidGroup(nodeId: string, groupIndex: number, memberId: string): void;
  onRemoveFromRigidGroup(nodeId: string, groupIndex: number, memberId: string): void;
  onCreateRigidGroup(nodeId: string, memberIds: string[]): void;
  onBreakRigidGroups(nodeId: string): void;
  onConnectAllRigid(nodeId: string): void;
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
    MEMBER_LOAD_DISTRIBUTION_OPTIONS,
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
    { "data-prop": prop, "data-node-support-kind": "true" },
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
  const material = mergeMaterials(ctx.project.materials).find((m) => m.id === member.materialId);
  const section = mergeSectionTypes(ctx.project.sectionTypes).find(
    (s) => s.id === member.sectionTypeId,
  );
  // SI: kg = density (kg/m³) × area (m²) × length (m).
  const mass = material && section ? material.density * section.A * length : null;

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
    el(
      "div",
      { class: "props-row" },
      el("span", { class: "props-label", text: "Mass" }),
      el("span", {
        class: "props-value",
        text: mass === null ? "—" : formatMass(mass),
        attrs: { "data-prop": "member-mass" },
      }),
    ),
    el("h3", { class: "props-section-title", text: "Member load" }),
    field(`Magnitude (${distributedUnitLabel(forceUnit)})`, magInput),
    field("Angle (°)", angleInput),
    field("Distribution", distributionSelectEl),
    el("p", {
      class: "props-note",
      text: "0° = right, 90° = up, 180° = left, 270°/−90° = down. Magnitude 0 removes the load.",
    }),
    el(
      "div",
      { class: "props-actions" },
      button("✂️ Split at midpoint", () => ctx.onSplitMember(member.id), { class: "btn btn--small" }),
      button("🗑️ Delete member", () => ctx.onDeleteMember(member.id), { class: "btn btn--small" }),
    ),
  );
}


interface MemberAtNodeInfo {
  description: string;
  angle: number;
}

function describeMemberAtNode(
  project: Project,
  node: Node,
  member: Member,
  materials: Map<string, Material>,
  sections: Map<string, SectionType>,
): MemberAtNodeInfo | null {
  const otherId = member.nodeI === node.id ? member.nodeJ : member.nodeI;
  const other = project.nodes.find((n) => n.id === otherId);
  if (!other) return null;
  const angle = directionToAngle(other.x - node.x, other.y - node.y);
  const length = Math.hypot(other.x - node.x, other.y - node.y);
  const material = materials.get(member.materialId)?.name ?? "Unknown material";
  const section = sections.get(member.sectionTypeId)?.name ?? "Unknown section";
  return {
    description: `${material} · ${section} · ${formatLength(length, project.options.lengthUnit, 2)}`,
    angle,
  };
}

function renderConnectedMembersSection(
  container: HTMLElement,
  ctx: PropertiesContext,
  node: Node,
): void {
  const project = ctx.project;
  const incident = incidentMembers(project, node.id);
  const materials = new Map(mergeMaterials(project.materials).map((m) => [m.id, m] as const));
  const sections = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s] as const));

  container.append(el("h3", { class: "props-section-title", text: "Connected members" }));
  if (incident.length === 0) {
    container.append(
      el("p", { class: "props-note", text: "No connected members at this node." }),
    );
    return;
  }
  container.append(
    el("p", {
      class: "props-note",
      text: "Change an angle to move (rotate) the member around this node.",
    }),
  );
  const list = el("div", { class: "props-member-list" });
  for (const member of incident) {
    const info = describeMemberAtNode(project, node, member, materials, sections);
    if (!info) continue;
    const angleText = info.angle.toFixed(2);
    const angleInput = numberInput(Number(angleText), {
      "data-prop": "connected-member-angle",
    });
    angleInput.addEventListener("change", () => {
      const value = Number(angleInput.value);
      if (Number.isFinite(value)) ctx.onMemberAngleAtNode(node.id, member.id, value);
    });
    const row = el(
      "div",
      { class: "props-member-row", attrs: { "data-connected-member": member.id } },
      el("span", { class: "props-label", text: info.description }),
      el("span", { class: "props-label", text: "∠ (°)" }),
      angleInput,
    );
    list.append(row);
  }
  container.append(list);
}

function renderRigidGroupsSection(container: HTMLElement, ctx: PropertiesContext, node: Node): void {
  const project = ctx.project;
  const rawGroups = resolvedGroups(project, node.id);
  // A rigid group must contain at least two member ends to exist.
  const groups = rawGroups
    .map((group, rawIndex) => ({ group, rawIndex }))
    .filter(({ group }) => group.length >= 2);
  container.append(el("h3", { class: "props-section-title", text: "Rigid groups" }));
  if (rawGroups.length === 0) {
    container.append(
      el("p", { class: "props-note", text: "No incident members at this node." }),
    );
    return;
  }
  if (groups.length === 0) {
    container.append(
      el("p", {
        class: "props-note",
        text: "No rigid groups at this node — a rigid group needs at least 2 members. Members rotate independently (hinged).",
      }),
    );
  } else {
    container.append(
      el("p", {
        class: "props-note",
        text: "Members in the same group rotate together. Each group is drawn as a growing full circle around the node.",
      }),
    );
  }
  const materials = new Map(mergeMaterials(project.materials).map((m) => [m.id, m] as const));
  const sections = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s] as const));
  const describe = (member: Member): MemberAtNodeInfo | null =>
    describeMemberAtNode(project, node, member, materials, sections);

  for (let displayIndex = 0; displayIndex < groups.length; displayIndex++) {
    const { group, rawIndex } = groups[displayIndex]!;
    const item = el("div", {
      class: "rigid-props-item",
      attrs: { "data-rigid-group": String(displayIndex) },
    });
    item.append(
      el(
        "div",
        { class: "rigid-props-row" },
        el("span", { class: "props-value", text: `Group ${displayIndex + 1} · circle ${displayIndex + 1}` }),
        el("span", { class: "props-label", text: `${group.length} members` }),
      ),
    );
    for (const memberId of group) {
      const member = project.members.find((m) => m.id === memberId);
      if (!member) continue;
      const info = describe(member);
      if (!info) continue;
      const row = el(
        "div",
        {
          class: "rigid-props-row",
          attrs: { "data-rigid-member": member.id },
        },
        el("span", { class: "props-label", text: info.description }),
        el("span", { class: "props-label", text: "∠ (°)" }),
        // Angles inside a rigid group are display-only: members rotate together.
        el("span", {
          class: "props-value",
          text: info.angle.toFixed(2),
          attrs: { "data-prop": "rigid-group-angle" },
        }),
      );
      if (group.length > 1) {
        row.append(
          button(
            "➖",
            () => ctx.onRemoveFromRigidGroup(node.id, rawIndex, member.id),
            {
              class: "btn btn--small",
              title: "Remove this member from this rigid group (becomes its own group).",
              attrs: { "data-action": "rigid-remove-member" },
            },
          ),
        );
      }
      item.append(row);
    }
    const available = incidentMembers(project, node.id).filter((m) => !group.includes(m.id));
    if (available.length > 0) {
      const addSelect = select(
        [
          { value: "", label: "➕ Add member end to this group…" },
          ...available
            .map((m) => {
              const info = describe(m);
              return info
                ? { value: m.id, label: `${info.description} at ${info.angle.toFixed(0)}°` }
                : null;
            })
            .filter((o): o is { value: string; label: string } => o !== null),
        ],
        "",
        (value) => {
          if (value) ctx.onAddToRigidGroup(node.id, rawIndex, value);
        },
        { "data-action": "rigid-add-member" },
      );
      item.append(addSelect);
    }
    container.append(item);
  }

  const incident = incidentMembers(project, node.id);
  const incidentCount = incident.length;
  const rigidMemberIds = new Set<string>();
  for (const { group } of groups) {
    for (const id of group) rigidMemberIds.add(id);
  }
  const nonRigidIds = incident.map((m) => m.id).filter((id) => !rigidMemberIds.has(id));
  const hasRigidGroup = groups.length > 0;
  const allConnected = groups.length === 1 && groups[0]!.group.length === incidentCount;
  if (hasRigidGroup || incidentCount >= 2) {
    const actions = el("div", { class: "props-actions" });
    if (nonRigidIds.length >= 2) {
      actions.append(
        button(
          "🔗 Create rigid group",
          () => ctx.onCreateRigidGroup(node.id, nonRigidIds),
          {
            class: "btn btn--small",
            title: "Group the currently non-rigid members at this node into a rigid group.",
            attrs: { "data-action": "rigid-create-group" },
          },
        ),
      );
    }
    if (hasRigidGroup) {
      actions.append(
        button("🔓 Break all groups", () => ctx.onBreakRigidGroups(node.id), {
          class: "btn btn--small",
          attrs: { "data-action": "rigid-break-all" },
        }),
      );
    }
    if (hasRigidGroup && incidentCount >= 2 && !allConnected) {
      actions.append(
        button("🔗 Connect all", () => ctx.onConnectAllRigid(node.id), {
          class: "btn btn--small",
          attrs: { "data-action": "rigid-connect-all" },
        }),
      );
    }
    if (actions.childElementCount > 0) container.append(actions);
  }
}

function renderNodeProperties(container: HTMLElement, ctx: PropertiesContext, node: Node): void {
  container.classList.add("properties-panel--selected");
  const unit = ctx.project.options.lengthUnit;
  const forceUnit = ctx.project.options.forceUnit;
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
    "support-kind",
  );

  const nodal = ctx.project.loads.find(
    (l): l is Extract<typeof l, { kind: "nodal" }> => l.kind === "nodal" && l.nodeId === node.id,
  );
  const magnitude = nodal ? Math.hypot(nodal.fx, nodal.fy) : 0;
  const angleDeg =
    nodal && magnitude > 0 ? directionToAngle(nodal.fx, nodal.fy) : DEFAULT_LOAD_ANGLE_DEG;
  const magInput = numberInput(toDisplayForce(magnitude, forceUnit), {
    "data-prop": "node-load-magnitude",
  });
  const angleInput = numberInput(Number(angleDeg.toFixed(2)), { "data-prop": "node-load-angle" });
  const mzInput = numberInput(toDisplayMoment(nodal?.mz ?? 0, forceUnit), {
    "data-prop": "node-load-mz",
  });
  const applyLoad = () => {
    const mag = fromDisplayForce(Number(magInput.value), forceUnit);
    const angle = Number(angleInput.value);
    const mz = fromDisplayMoment(Number(mzInput.value), forceUnit);
    if (![mag, angle, mz].every(Number.isFinite)) return;
    if (mag === 0 && mz === 0) {
      ctx.onNodalLoad(node.id, null);
      return;
    }
    const direction = angleToDirection(angle);
    ctx.onNodalLoad(node.id, { fx: mag * direction.x, fy: mag * direction.y, mz });
  };
  magInput.addEventListener("change", applyLoad);
  angleInput.addEventListener("change", applyLoad);
  mzInput.addEventListener("change", applyLoad);

  container.append(
    header("Properties", "Selected: Node", true),
    field(`X (${lengthUnitLabel(unit)})`, xInput),
    field(`Y (${lengthUnitLabel(unit)})`, yInput),
    field("Support", supportKind),
  );
  renderConnectedMembersSection(container, ctx, node);
  container.append(
    el("h3", { class: "props-section-title", text: "Nodal load" }),
    field(`Force (${forceUnitLabel(forceUnit)})`, magInput),
    field("Angle (°)", angleInput),
    field(`Mz (${momentUnitLabel(forceUnit)})`, mzInput),
    el("p", {
      class: "props-note",
      text: "0° = right, 90° = up, 180° = left, 270°/−90° = down. Zero force and moment removes the load.",
    }),
  );
  if (nodal) {
    container.append(
      el(
        "div",
        { class: "props-actions" },
        button("🗑️ Remove nodal load", () => ctx.onNodalLoad(node.id, null), {
          class: "btn btn--small",
        }),
      ),
    );
  }
  renderRigidGroupsSection(container, ctx, node);
  container.append(
    el(
      "div",
      { class: "props-actions" },
      button("🗑️ Delete node", () => ctx.onDeleteNode(node.id), { class: "btn btn--small" }),
    ),
  );
}

export function renderPropertiesPanel(container: HTMLElement, ctx: PropertiesContext): void {
  container.replaceChildren();
  const { project } = ctx;
  const member = ctx.selectedMemberId
    ? project.members.find((m) => m.id === ctx.selectedMemberId)
    : undefined;
  if (member) {
    renderMemberProperties(container, ctx, member);
    return;
  }
  const node = ctx.selectedNodeId ? project.nodes.find((n) => n.id === ctx.selectedNodeId) : undefined;
  if (node) {
    renderNodeProperties(container, ctx, node);
    return;
  }
  container.classList.remove("properties-panel--selected");
}

