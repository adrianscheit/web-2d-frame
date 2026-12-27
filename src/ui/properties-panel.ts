/**
 * Side properties panel. Visible on every ribbon tab whenever a node or member
 * is selected; hidden when nothing is selected. Shows editable model properties
 * and, when results exist, a results section with member diagrams or node
 * reaction/displacement data on top.
 */
import type {
  Family,
  Material,
  Member,
  MemberLoadDistribution,
  Node,
  Project,
  SectionType,
  SupportKind,
} from "../core/model/types.ts";
import { DEFAULT_LOAD_ANGLE_DEG } from "../core/model/types.ts";
import { familyLabel } from "../core/model/families.ts";
import type { SolverResult } from "../core/model/results.ts";
import type { ValidationReport } from "../core/validator/validator.ts";
import { computeIndicativeChecks } from "../core/checks/indicative.ts";
import { angleToDirection, directionToAngle } from "../core/model/angles.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import {
  incidentMembers,
  memberLoadValues,
  resolvedGroups,
  rigidGroupsEffective,
  type MemberLoadValues,
} from "../core/model/editing.ts";
import { button, el, field, numberInput, select } from "./dom.ts";
import { MEMBER_LOAD_DISTRIBUTION_OPTIONS } from "./load-distributions.ts";
import {
  memberDiagramPoints,
  renderDiagramSvg,
  type ResultDiagramKind,
} from "./result-diagrams.ts";
import {
  cleanDisplayNumber,
  distributedUnitLabel,
  forceUnitLabel,
  formatForce,
  formatLength,
  formatMass,
  formatMoment,
  formatStress,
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
  results: SolverResult | null;
  /** Live validation report; issues for the selected node/member are shown in the panel. */
  validation?: ValidationReport | null;
  selectedNodeId: string | null;
  selectedMemberId: string | null;
  onMemberFamily(memberId: string, familyId: string): void;
  onMemberLoad(memberId: string, values: MemberLoadValues | null): void;
  onNodeMove(nodeId: string, x: number, y: number): void;
  onSupportKind(nodeId: string, kind: SupportKind | null): void;
  onNodalLoad(nodeId: string, values: NodalLoadValues | null): void;
  onDeleteNode(nodeId: string): void;
  onDeleteMember(memberId: string): void;
  onSplitMember(memberId: string): void;
  onMemberAngleAtNode(nodeId: string, memberId: string, angleDeg: number): void;
  onMemberLengthAtNode(nodeId: string, memberId: string, length: number): void;
  onAddToRigidGroup(nodeId: string, groupIndex: number, memberId: string): void;
  onRemoveFromRigidGroup(nodeId: string, groupIndex: number, memberId: string): void;
  onRemoveMemberRigidConnections(memberId: string): void;
  onCreateRigidGroup(nodeId: string, memberIds: string[]): void;
  onBreakRigidGroups(nodeId: string): void;
  onConnectAllRigid(nodeId: string): void;
  /** Close the panel by clearing the current selection. */
  onClose(): void;
}

function header(
  title: string,
  badge: string,
  selected: boolean,
  onClose: () => void,
): HTMLElement {
  return el(
    "div",
    { class: "props-header" },
    el(
      "div",
      { class: "props-header__row" },
      el("h2", { class: "props-title", text: title }),
      button("✕", onClose, {
        class: "props-close",
        title: "Close properties panel (clear selection)",
        attrs: {
          "aria-label": "Close properties panel",
          "data-action": "props-close",
        },
      }),
    ),
    el("span", {
      class: `props-badge ${selected ? "props-badge--selected" : "props-badge--default"}`,
      text: badge,
      attrs: { "data-prop-badge": selected ? "selected" : "default" },
    }),
  );
}

function familySelect(
  project: Project,
  value: string,
  onChange: (id: string) => void,
  prop: string,
): HTMLSelectElement {
  const materialNames = new Map(
    mergeMaterials(project.materials).map((m) => [m.id, m.name] as const),
  );
  const sectionNames = new Map(
    mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s.name] as const),
  );
  return select(
    project.families.map((family) => ({
      value: family.id,
      label: familyLabel(
        family,
        materialNames.get(family.materialId) ?? family.materialId,
        sectionNames.get(family.sectionTypeId) ?? family.sectionTypeId,
      ),
    })),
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

function propsRow(label: string, value: string, valueAttrs: Record<string, string> = {}): HTMLElement {
  return el(
    "div",
    { class: "props-row" },
    el("span", { class: "props-label", text: label }),
    el("span", { class: "props-value", text: value, attrs: valueAttrs }),
  );
}

function passBadge(ok: boolean): HTMLElement {
  return el("span", {
    class: `result-check ${ok ? "result-check--ok" : "result-check--bad"}`,
    text: ok ? "✓ OK" : "✕ FAIL",
  });
}

/**
 * Validation section for the selected node or member. Issues are attached to
 * the model item via `nodeId` / `memberId`; messages never expose technical ids.
 */
function renderValidationSection(
  container: HTMLElement,
  ctx: PropertiesContext,
  kind: "node" | "member",
  id: string,
): void {
  const issues = (ctx.validation?.issues ?? []).filter((issue) =>
    kind === "node" ? issue.nodeId === id : issue.memberId === id,
  );
  const section = el("div", {
    class: "validation-section",
    attrs: { "data-validation-section": kind },
  });
  section.append(el("h3", { class: "props-section-title", text: "Validation" }));
  if (issues.length === 0) {
    section.append(
      el("p", {
        class: "props-note validation-issue--ok",
        attrs: { "data-validation-ok": "true" },
        text: kind === "node" ? "✓ No issues at this node." : "✓ No issues for this member.",
      }),
    );
  } else {
    for (const issue of issues) {
      section.append(
        el(
          "div",
          {
            class: `validation-issue validation-issue--${issue.severity}`,
            attrs: {
              "data-validation-code": issue.code,
              "data-validation-severity": issue.severity,
            },
          },
          el("span", {
            class: "validation-issue__icon",
            text: issue.severity === "error" ? "✕" : "⚠",
            attrs: { "aria-hidden": "true" },
          }),
          el("span", { class: "validation-issue__message", text: issue.message }),
        ),
      );
    }
  }
  container.append(section);
}

function renderMemberResultsSection(
  container: HTMLElement,
  ctx: PropertiesContext,
  member: Member,
  results: SolverResult,
): void {
  const memberResult = results.members.find((m) => m.memberId === member.id);
  if (!memberResult) return;
  const { forceUnit, lengthUnit, stressUnit } = ctx.project.options.units;
  const maxDeflection = memberResult.displacement?.reduce(
    (max, point) => Math.max(max, Math.hypot(point.ux, point.uy)),
    0,
  );

  const section = el("div", {
    class: "result-section result-section--member",
    attrs: { "data-result-section": "member" },
  });
  section.append(el("h3", { class: "props-section-title", text: "Result · Member" }));
  section.append(
    propsRow("Length", formatLength(memberResult.length, lengthUnit)),
    propsRow("Max |N|", formatForce(memberResult.maxAbsAxial, forceUnit)),
    propsRow("Max |T|", formatForce(memberResult.maxAbsShear, forceUnit)),
    propsRow("Max |M|", formatMoment(memberResult.maxAbsMoment, forceUnit)),
  );
  if (maxDeflection !== undefined) {
    section.append(propsRow("Max |δ|", formatLength(maxDeflection, lengthUnit, 4)));
  }

  // Local end forces [N_i, V_i, M_i, N_j, V_j, M_j] in SI.
  if (memberResult.endForces.length === 6) {
    const ef = memberResult.endForces;
    section.append(el("h3", { class: "props-section-title", text: "End forces (I → J)" }));
    section.append(
      propsRow("N_I / N_J", `${formatForce(ef[0]!, forceUnit)} / ${formatForce(ef[3]!, forceUnit)}`),
      propsRow("V_I / V_J", `${formatForce(ef[1]!, forceUnit)} / ${formatForce(ef[4]!, forceUnit)}`),
      propsRow("M_I / M_J", `${formatMoment(ef[2]!, forceUnit)} / ${formatMoment(ef[5]!, forceUnit)}`),
    );
  }

  // Indicative checks (educational only, same numbers as the canvas labels).
  const check = computeIndicativeChecks(ctx.project, results).members.find(
    (item) => item.memberId === member.id,
  );
  if (check) {
    section.append(
      el("h3", { class: "props-section-title", text: "Indicative checks" }),
      propsRow("σN", formatStress(check.axialStress, stressUnit)),
      propsRow("σM", formatStress(check.bendingStress, stressUnit)),
      propsRow("Utilization", `${(check.utilization * 100).toFixed(1)} %`),
      el(
        "div",
        { class: "props-row" },
        el("span", {
          class: "props-label",
          text: check.bucklingChi !== undefined ? "Stress / buckling" : "Stress",
        }),
        passBadge(check.stressOk),
      ),
    );
    if (check.bucklingChi !== undefined) {
      section.append(
        propsRow("Buckling χ", check.bucklingChi.toFixed(3)),
        propsRow(
          "Buckling utilization",
          `${((check.bucklingUtilization ?? 0) * 100).toFixed(1)} %`,
        ),
      );
    }
    section.append(
      propsRow(
        "δ / limit",
        `${formatLength(check.maxDeflection, lengthUnit, 4)} ≤ ${formatLength(check.deflectionLimit, lengthUnit, 4)}`,
      ),
      el(
        "div",
        { class: "props-row" },
        el("span", { class: "props-label", text: "Deflection (L/250)" }),
        passBadge(check.deflectionOk),
      ),
      el("p", {
        class: "props-note",
        attrs: { "data-prop": "indicative-checks-note" },
        text: "⚠️ Educational only — not a Eurocode design check. Elastic stress (|N|/A + |M|/W) is compared with fy (or fck for concrete) without partial factors; compression adds a simplified EC3 §6.3.1 in-plane buckling reduction (L_cr = L); deflection is total displacement vs. L/250. Load combinations, shear, lateral-torsional, second-order and concrete design checks are not included.",
      }),
    );
  }

  // Full member diagrams (all four responses, independent of canvas diagram mode).
  section.append(
    el("h3", { class: "props-section-title", text: "Diagrams" }),
    el("p", {
      class: "props-note",
      text: "Diagrams are normalized to a consistent orientation (left → right, vertical bottom → top); hover a diagram for exact values.",
    }),
  );
  const diagrams: {
    kind: ResultDiagramKind;
    title: string;
    formatValue: (v: number) => string;
  }[] = [
    { kind: "axial", title: "Axial N", formatValue: (v) => formatForce(v, forceUnit) },
    { kind: "shear", title: "Shear T", formatValue: (v) => formatForce(v, forceUnit) },
    { kind: "moment", title: "Moment M", formatValue: (v) => formatMoment(v, forceUnit) },
    {
      kind: "displacement",
      title: "Displacement δ",
      formatValue: (v) => formatLength(v, lengthUnit, 4),
    },
  ];
  const nodeI = ctx.project.nodes.find((n) => n.id === member.nodeI);
  const nodeJ = ctx.project.nodes.find((n) => n.id === member.nodeJ);
  const axis = nodeI && nodeJ ? { nodeI, nodeJ } : undefined;
  for (const diagram of diagrams) {
    const points = memberDiagramPoints(diagram.kind, memberResult, axis);
    const wrapper = el("div", {
      class: "result-diagram",
      attrs: { "data-result-diagram-block": diagram.kind },
    });
    const tooltip = el("div", {
      class: "result-diagram__tooltip",
      attrs: { "data-result-tooltip": "true", "aria-hidden": "true" },
    });
    tooltip.hidden = true;
    wrapper.append(
      el("div", { class: "result-diagram__header" }, el("span", { text: diagram.title })),
      renderDiagramSvg(diagram.title, diagram.kind, points, {
        formatValue: diagram.formatValue,
        formatS: (s) => formatLength(s, lengthUnit),
        tooltip,
      }),
      tooltip,
    );
    section.append(wrapper);
  }
  container.append(section);
}

function renderNodeResultsSection(
  container: HTMLElement,
  ctx: PropertiesContext,
  node: Node,
  results: SolverResult,
): boolean {
  const reaction = results.reactions.find((r) => r.nodeId === node.id);
  const displacement = results.displacements.find((d) => d.nodeId === node.id);
  if (!reaction && !displacement) return false;
  const { forceUnit, lengthUnit } = ctx.project.options.units;
  const section = el("div", {
    class: "result-section result-section--node",
    attrs: { "data-result-section": "node" },
  });
  section.append(el("h3", { class: "props-section-title", text: "Result · Node" }));

  if (reaction) {
    section.append(
      el("h3", { class: "props-section-title", text: "Reaction" }),
      propsRow("Fx", formatForce(reaction.fx, forceUnit)),
      propsRow("Fy", formatForce(reaction.fy, forceUnit)),
      propsRow("Mz", formatMoment(reaction.mz, forceUnit)),
    );
  } else {
    section.append(el("p", { class: "props-note", text: "No support reaction at this node." }));
  }
  if (displacement) {
    section.append(
      el("h3", { class: "props-section-title", text: "Displacement" }),
      propsRow("Ux", formatLength(displacement.ux, lengthUnit, 4)),
      propsRow("Uy", formatLength(displacement.uy, lengthUnit, 4)),
      propsRow("Rz", `${((displacement.rz * 180) / Math.PI).toFixed(3)}°`),
    );
  }

  // Member-end forces at this node: useful for tracing force flow at joints.
  const incident = incidentMembers(ctx.project, node.id);
  const memberResultById = new Map(results.members.map((m) => [m.memberId, m] as const));
  const rows: HTMLElement[] = [];
  for (const member of incident) {
    const mr = memberResultById.get(member.id);
    if (!mr || mr.endForces.length !== 6) continue;
    const atI = member.nodeI === node.id;
    const offset = atI ? 0 : 3;
    const condition = atI ? "I" : "J";
    const detail = `N ${formatForce(mr.endForces[offset]!, forceUnit)} · V ${formatForce(mr.endForces[offset + 1]!, forceUnit)} · M ${formatMoment(mr.endForces[offset + 2]!, forceUnit)}`;
    rows.push(
      el(
        "div",
        { class: "props-member-row", attrs: { "data-connected-member-result": member.id } },
        el("span", { class: "props-label", text: `Member end ${condition}` }),
        el("span", { class: "props-value", text: detail }),
      ),
    );
  }
  if (rows.length > 0) {
    section.append(
      el("h3", { class: "props-section-title", text: "Connected member end forces" }),
      el("p", { class: "props-note", text: "At this node: local end forces N · V · M." }),
      el("div", { class: "props-member-list" }, ...rows),
    );
  }
  container.append(section);
  return true;
}

/** Rigid status of a member end at a node (a rigid group needs at least 2 ends). */
function memberEndRigidity(
  project: Project,
  nodeId: string,
  memberId: string,
): { rigid: boolean; groupSize: number } {
  const group = resolvedGroups(project, nodeId).find((item) => item.includes(memberId));
  if (!group || group.length < 2) return { rigid: false, groupSize: group?.length ?? 0 };
  return { rigid: true, groupSize: group.length };
}

function renderMemberRigidSection(
  container: HTMLElement,
  ctx: PropertiesContext,
  member: Member,
): void {
  const rigidCount =
    (memberEndRigidity(ctx.project, member.nodeI, member.id).rigid ? 1 : 0) +
    (memberEndRigidity(ctx.project, member.nodeJ, member.id).rigid ? 1 : 0);
  const [statusKey, statusText] =
    rigidCount === 2
      ? (["both", "Rigid on both ends"] as const)
      : rigidCount === 1
        ? (["one", "Rigid on one end"] as const)
        : (["none", "Not rigid (hinged at both ends)"] as const);
  container.append(
    el("h3", { class: "props-section-title", text: "Rigid connections" }),
    el("p", {
      class: "props-note",
      text: "A member end is rigidly connected to other members at its node, or hinged (rotates independently).",
    }),
    el(
      "div",
      { class: "rigid-props-row" },
      el("span", { class: "props-label", text: "Rigidity" }),
      el("span", {
        class: "props-value",
        text: statusText,
        attrs: { "data-prop": "member-rigid-status", "data-rigid-status": statusKey },
      }),
    ),
  );
  if (rigidCount > 0) {
    container.append(
      el(
        "div",
        { class: "props-actions" },
        button(
          "🔓 Remove rigid connections",
          () => ctx.onRemoveMemberRigidConnections(member.id),
          {
            class: "btn btn--small",
            title:
              "Release both member ends from their rigid groups (the member becomes hinged at both ends).",
            attrs: { "data-action": "member-rigid-remove" },
          },
        ),
      ),
    );
  }
}

function renderMemberProperties(container: HTMLElement, ctx: PropertiesContext, member: Member): void {
  container.classList.add("properties-panel--selected");
  const nodeI = ctx.project.nodes.find((n) => n.id === member.nodeI);
  const nodeJ = ctx.project.nodes.find((n) => n.id === member.nodeJ);
  const length = nodeI && nodeJ ? Math.hypot(nodeJ.x - nodeI.x, nodeJ.y - nodeI.y) : 0;
  const family = ctx.project.families.find((f) => f.id === member.familyId);
  const material = family
    ? mergeMaterials(ctx.project.materials).find((m) => m.id === family.materialId)
    : undefined;
  const section = family
    ? mergeSectionTypes(ctx.project.sectionTypes).find((s) => s.id === family.sectionTypeId)
    : undefined;
  // SI: kg = density (kg/m³) × area (m²) × length (m).
  const mass = material && section ? material.density * section.A * length : null;
  const forceUnit = ctx.project.options.units.forceUnit;

  const famSelect = familySelect(
    ctx.project,
    member.familyId,
    (id) => ctx.onMemberFamily(member.id, id),
    "member-family",
  );

  const current = memberLoadValues(member.load) ?? {
    magnitude: 0,
    angle: DEFAULT_LOAD_ANGLE_DEG,
    distribution: "uniform" as MemberLoadDistribution,
  };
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

  container.append(header("Properties", "Selected: Member", true, ctx.onClose));
  renderValidationSection(container, ctx, "member", member.id);
  if (ctx.results) renderMemberResultsSection(container, ctx, member, ctx.results);
  container.append(
    field("Family", famSelect),
    propsRow("Material", material?.name ?? "—", { "data-prop": "member-material" }),
    propsRow("Section", section?.name ?? "—", { "data-prop": "member-section" }),
    el(
      "div",
      { class: "props-row" },
      el("span", { class: "props-label", text: "Length" }),
      el("span", { class: "props-value", text: formatLength(length, ctx.project.options.units.lengthUnit) }),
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
  );
  renderMemberRigidSection(container, ctx, member);
  container.append(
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
  length: number;
}

function describeMemberAtNode(
  project: Project,
  node: Node,
  member: Member,
  families: Map<string, Family>,
  materials: Map<string, Material>,
  sections: Map<string, SectionType>,
): MemberAtNodeInfo | null {
  const otherId = member.nodeI === node.id ? member.nodeJ : member.nodeI;
  const other = project.nodes.find((n) => n.id === otherId);
  if (!other) return null;
  const angle = directionToAngle(other.x - node.x, other.y - node.y);
  const length = Math.hypot(other.x - node.x, other.y - node.y);
  const family = families.get(member.familyId);
  const materialName = family
    ? materials.get(family.materialId)?.name ?? "Unknown material"
    : "Unknown material";
  const sectionName = family
    ? sections.get(family.sectionTypeId)?.name ?? "Unknown section"
    : "Unknown section";
  return {
    description: `${familyLabel(family, materialName, sectionName)} · ${formatLength(length, project.options.units.lengthUnit, 2)}`,
    angle,
    length,
  };
}

function renderConnectedMembersSection(
  container: HTMLElement,
  ctx: PropertiesContext,
  node: Node,
): void {
  const project = ctx.project;
  const incident = incidentMembers(project, node.id);
  const families = new Map(project.families.map((f) => [f.id, f] as const));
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
      text: "Change an angle to rotate the member around this node, or its length to move only the other end.",
    }),
  );
  const unit = project.options.units.lengthUnit;
  const list = el("div", { class: "props-member-list" });
  for (const member of incident) {
    const info = describeMemberAtNode(project, node, member, families, materials, sections);
    if (!info) continue;
    const angleText = info.angle.toFixed(2);
    const angleInput = numberInput(Number(angleText), {
      "data-prop": "connected-member-angle",
    });
    angleInput.addEventListener("change", () => {
      const value = Number(angleInput.value);
      if (Number.isFinite(value)) ctx.onMemberAngleAtNode(node.id, member.id, value);
    });
    const lengthInput = numberInput(cleanDisplayNumber(toDisplayLength(info.length, unit)), {
      "data-prop": "connected-member-length",
    });
    lengthInput.addEventListener("change", () => {
      const value = fromDisplayLength(Number(lengthInput.value), unit);
      if (Number.isFinite(value) && value > 0) {
        ctx.onMemberLengthAtNode(node.id, member.id, value);
      }
    });
    const row = el(
      "div",
      { class: "props-member-row", attrs: { "data-connected-member": member.id } },
      el("span", { class: "props-label", text: info.description }),
      el("span", { class: "props-label", text: "∠ (°)" }),
      angleInput,
      el("span", { class: "props-label", text: `L (${lengthUnitLabel(unit)})` }),
      lengthInput,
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
  if (!rigidGroupsEffective(node)) {
    container.append(
      el("p", {
        class: "props-note",
        text: "Fixed support constrains all rotations — rigid groups at this node have no effect. Stored groups are kept and become active again with a pin or roller support.",
      }),
    );
    return;
  }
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
  const families = new Map(project.families.map((f) => [f.id, f] as const));
  const materials = new Map(mergeMaterials(project.materials).map((m) => [m.id, m] as const));
  const sections = new Map(mergeSectionTypes(project.sectionTypes).map((s) => [s.id, s] as const));
  const describe = (member: Member): MemberAtNodeInfo | null =>
    describeMemberAtNode(project, node, member, families, materials, sections);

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
  const unit = ctx.project.options.units.lengthUnit;
  const forceUnit = ctx.project.options.units.forceUnit;
  const xInput = numberInput(cleanDisplayNumber(toDisplayLength(node.x, unit)), {
    "data-prop": "node-x",
  });
  const yInput = numberInput(cleanDisplayNumber(toDisplayLength(node.y, unit)), {
    "data-prop": "node-y",
  });
  const applyCoordinates = () => {
    const x = fromDisplayLength(Number(xInput.value), unit);
    const y = fromDisplayLength(Number(yInput.value), unit);
    if (Number.isFinite(x) && Number.isFinite(y)) ctx.onNodeMove(node.id, x, y);
  };
  xInput.addEventListener("change", applyCoordinates);
  yInput.addEventListener("change", applyCoordinates);

  const supportKind = supportKindSelect(
    node.support ?? "none",
    (value) => ctx.onSupportKind(node.id, value === "none" ? null : value),
    "support-kind",
  );

  const nodal = node.load;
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

  container.append(header("Properties", "Selected: Node", true, ctx.onClose));
  renderValidationSection(container, ctx, "node", node.id);
  if (ctx.results) renderNodeResultsSection(container, ctx, node, ctx.results);
  container.append(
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

