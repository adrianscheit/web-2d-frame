/** Dialogs for editing nodal and member loads (SI in/out, display units shown). */
import type { Project } from "../core/model/types.ts";
import { el, field, modalActions, numberInput } from "./dom.ts";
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

/** Edit a nodal load (inputs/outputs in SI; shown in display units). */
export function openNodalLoadDialog(
  host: ModalHost,
  project: Project,
  nodeId: string,
  existing: NodalLoadInput,
): Promise<NodalLoadInput | null> {
  return new Promise((resolve) => {
    let result: NodalLoadInput | null = null;
    const forceUnit = project.options.forceUnit;
    const fxInput = numberInput(toDisplayForce(existing.fx, forceUnit));
    const fyInput = numberInput(toDisplayForce(existing.fy, forceUnit));
    const mzInput = numberInput(toDisplayMoment(existing.mz, forceUnit));
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", { class: "modal__text", text: `Nodal load at ${nodeId} (positive X right, positive Y up).` }),
      field(`Fx (${forceUnitLabel(forceUnit)})`, fxInput),
      field(`Fy (${forceUnitLabel(forceUnit)})`, fyInput),
      field(`Mz (${momentUnitLabel(forceUnit)})`, mzInput),
      modalActions(
        () => {
          const fx = fromDisplayForce(Number(fxInput.value), forceUnit);
          const fy = fromDisplayForce(Number(fyInput.value), forceUnit);
          const mz = fromDisplayMoment(Number(mzInput.value), forceUnit);
          if (![fx, fy, mz].every(Number.isFinite)) {
            void alertDialog(host, "Invalid input", "Please enter finite numbers.");
            return;
          }
          result = { fx, fy, mz };
          handle.close();
        },
        () => handle.close(),
        "Save load",
      ),
    );
    const handle = host.open({ title: "⬇️ Nodal Load", content, onClose: () => resolve(result) });
  });
}

/** Edit a uniform member load (qy in global Y; negative = downward). */
export function openMemberLoadDialog(
  host: ModalHost,
  project: Project,
  memberId: string,
  existingQy: number,
): Promise<number | null> {
  return new Promise((resolve) => {
    let result: number | null = null;
    const forceUnit = project.options.forceUnit;
    const qyInput = numberInput(toDisplayDistributed(existingQy, forceUnit));
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", {
        class: "modal__text",
        text: `Uniform load on ${memberId} in global Y (negative = downward). Use 0 to remove.`,
      }),
      field(`q (${distributedUnitLabel(forceUnit)})`, qyInput),
      modalActions(
        () => {
          const qy = fromDisplayDistributed(Number(qyInput.value), forceUnit);
          if (!Number.isFinite(qy)) {
            void alertDialog(host, "Invalid input", "Please enter a finite number.");
            return;
          }
          result = qy;
          handle.close();
        },
        () => handle.close(),
        "Save load",
      ),
    );
    const handle = host.open({ title: "📉 Member Uniform Load", content, onClose: () => resolve(result) });
  });
}
