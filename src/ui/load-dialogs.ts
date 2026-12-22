/** Dialogs for editing nodal and member loads (SI in/out, display units shown). */
import type { MemberLoadDistribution, Project } from "../core/model/types.ts";
import { DEFAULT_LOAD_ANGLE_DEG } from "../core/model/types.ts";
import { el, field, modalActions, numberInput, select } from "./dom.ts";
import { alertDialog, type ModalHost } from "./modal.ts";
import {
  distributedUnitLabel,
  forceUnitLabel,
  fromDisplayDistributed,
  fromDisplayForce,
  fromDisplayMoment,
  momentUnitLabel,
  toDisplayDistributed,
  toDisplayForce,
  toDisplayMoment,
} from "./units.ts";

export interface NodalLoadInput {
  fx: number;
  fy: number;
  mz: number;
}

export interface MemberLoadDialogInput {
  magnitude: number;
  angleDeg: number;
  distribution: MemberLoadDistribution;
}

/** Edit a nodal load via magnitude + direction angle (outputs SI components). */
export function openNodalLoadDialog(
  host: ModalHost,
  project: Project,
  nodeId: string,
  existing: NodalLoadInput,
): Promise<NodalLoadInput | null> {
  return new Promise((resolve) => {
    let result: NodalLoadInput | null = null;
    const forceUnit = project.options.forceUnit;
    const existingMag = Math.hypot(existing.fx, existing.fy);
    const existingAngle =
      existingMag > 0
        ? (Math.atan2(existing.fy, existing.fx) * 180) / Math.PI
        : DEFAULT_LOAD_ANGLE_DEG;
    const magInput = numberInput(toDisplayForce(existingMag, forceUnit), { "data-prop": "nodal-magnitude" });
    const angleInput = numberInput(Number(existingAngle.toFixed(2)), { "data-prop": "nodal-angle" });
    const mzInput = numberInput(toDisplayMoment(existing.mz, forceUnit), { "data-prop": "nodal-mz" });
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", {
        class: "modal__text",
        text: "Nodal load at the selected vertex. Positive magnitude with -90° acts downward from the top.",
      }),
      field(`Magnitude (${forceUnitLabel(forceUnit)})`, magInput),
      field("Angle (°)", angleInput),
      el("p", {
        class: "props-note",
        text: "0° = +X right, 90° = +Y up, -90° = downward from the top.",
      }),
      field(`Moment Mz (${momentUnitLabel(forceUnit)})`, mzInput),
      modalActions(
        () => {
          const magnitude = fromDisplayForce(Number(magInput.value), forceUnit);
          const angleDeg = Number(angleInput.value);
          const mz = fromDisplayMoment(Number(mzInput.value), forceUnit);
          if (![magnitude, angleDeg, mz].every(Number.isFinite)) {
            void alertDialog(host, "Invalid input", "Please enter finite numbers.");
            return;
          }
          const rad = (angleDeg * Math.PI) / 180;
          result = { fx: magnitude * Math.cos(rad), fy: magnitude * Math.sin(rad), mz };
          handle.close();
        },
        () => handle.close(),
        "Save load",
      ),
    );
    const handle = host.open({ title: "⬇️ Nodal Load", content, onClose: () => resolve(result) });
  });
}

/** Edit a member load model: magnitude, direction angle and distribution. */
export function openMemberLoadDialog(
  host: ModalHost,
  project: Project,
  memberId: string,
  existing: MemberLoadDialogInput,
): Promise<MemberLoadDialogInput | null> {
  return new Promise((resolve) => {
    let result: MemberLoadDialogInput | null = null;
    const forceUnit = project.options.forceUnit;
    const magInput = numberInput(toDisplayDistributed(existing.magnitude, forceUnit), {
      "data-prop": "member-load-magnitude",
    });
    const angleInput = numberInput(existing.angleDeg, { "data-prop": "member-load-angle" });
    const distributionSelect = select<MemberLoadDistribution>(
      [
        { value: "uniform", label: "Uniform (normal)" },
        { value: "linear", label: "Linear (q at start → 0)" },
        { value: "triangular", label: "Triangular (0 → q at end)" },
      ],
      existing.distribution,
      () => {},
      { "data-prop": "member-load-distribution" },
    );
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", {
        class: "modal__text",
        text: "Member load model for the selected member. Positive magnitude with -90° acts downward from the top. Use magnitude 0 to remove.",
      }),
      field(`Magnitude (${distributedUnitLabel(forceUnit)})`, magInput),
      field("Angle (°)", angleInput),
      field("Distribution", distributionSelect),
      modalActions(
        () => {
          const magnitude = fromDisplayDistributed(Number(magInput.value), forceUnit);
          const angleDeg = Number(angleInput.value);
          if (![magnitude, angleDeg].every(Number.isFinite)) {
            void alertDialog(host, "Invalid input", "Please enter finite numbers.");
            return;
          }
          result = {
            magnitude,
            angleDeg,
            distribution: distributionSelect.value as MemberLoadDistribution,
          };
          handle.close();
        },
        () => handle.close(),
        "Save load",
      ),
    );
    const handle = host.open({ title: "📉 Member Load", content, onClose: () => resolve(result) });
  });
}
