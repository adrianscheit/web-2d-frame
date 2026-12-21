/** Standard application dialogs (project options, solver settings, progress). */
import type { Project, SolverSettings } from "../core/model/types.ts";
import { checkbox, el, field, modalActions, numberInput, select, textInput } from "./dom.ts";
import { alertDialog, confirmDialog, type ModalHost } from "./modal.ts";

/** Project Options: display units (presentation only). */
export function openProjectOptions(host: ModalHost, project: Project): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    const lengthSelect = select(
      [
        { value: "m", label: "m" },
        { value: "mm", label: "mm" },
        { value: "in", label: "in" },
      ],
      project.options.lengthUnit,
      (value) => {
        project.options.lengthUnit = value;
      },
    );
    const forceSelect = select(
      [
        { value: "N", label: "N" },
        { value: "kN", label: "kN" },
      ],
      project.options.forceUnit,
      (value) => {
        project.options.forceUnit = value;
      },
    );
    const stressSelect = select(
      [
        { value: "Pa", label: "Pa" },
        { value: "MPa", label: "MPa" },
      ],
      project.options.stressUnit,
      (value) => {
        project.options.stressUnit = value;
      },
    );
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", { class: "modal__text", text: "Display units (project data stays in SI internally)." }),
      field("Length", lengthSelect),
      field("Force", forceSelect),
      field("Stress", stressSelect),
      modalActions(
        () => {
          result = true;
          handle.close();
        },
        () => handle.close(),
      ),
    );
    const handle = host.open({ title: "⚙️ Project Options", content, onClose: () => resolve(result) });
  });
}

/** Solver Settings: gravity constant g and self-weight toggle. */
export function openSolverSettings(host: ModalHost, project: Project): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    const gInput = numberInput(project.solver.g, { min: "0.001", step: "0.01" });
    const selfWeight = checkbox("Include member self-weight (density × A × g)", project.solver.includeSelfWeight);
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", { class: "modal__text", text: "Simulation parameters. Changing these clears existing results." }),
      field("Gravity constant g (m/s²)", gInput),
      selfWeight.label,
      modalActions(
        () => {
          const g = Number(gInput.value);
          if (!Number.isFinite(g) || g <= 0) {
            void alertDialog(host, "Invalid input", "Gravity constant g must be a positive number.");
            return;
          }
          const next: SolverSettings = { g, includeSelfWeight: selfWeight.input.checked };
          project.solver = next;
          result = true;
          handle.close();
        },
        () => handle.close(),
      ),
    );
    const handle = host.open({ title: "⚙️ Solver Settings", content, onClose: () => resolve(result) });
  });
}

export interface ProgressDialogHandle {
  update(progress: number, stage: string): void;
  close(): void;
}

/** Non-dismissible progress modal shown while the solver runs in the worker. */
export function openProgressDialog(host: ModalHost, title = "Solving…"): ProgressDialogHandle {
  const bar = el("div", { class: "progress__bar" });
  const fill = el("div", { class: "progress__fill" });
  bar.append(fill);
  const stageText = el("p", { class: "progress__stage", text: "Starting…" });
  const content = el(
    "div",
    { class: "modal__stack" },
    el("p", { class: "modal__text", text: "The editor is paused while the solver runs in a WebWorker." }),
    bar,
    stageText,
  );
  const handle = host.open({ title: `⏳ ${title}`, content, dismissible: false });
  return {
    update(progress: number, stage: string) {
      const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
      fill.style.width = `${pct}%`;
      stageText.textContent = `${stage} (${pct}%)`;
    },
    close() {
      handle.close();
    },
  };
}

/** Prompt for a filename when saving a solved project copy. */
export function openSaveSolvedPrompt(host: ModalHost, defaultName: string): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const input = textInput(defaultName);
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", {
        class: "modal__text",
        text: "Save a copy of the solved project (input + results)?",
      }),
      field("Filename", input),
      modalActions(
        () => {
          const name = input.value.trim();
          if (!name) return;
          result = name.endsWith(".json") ? name : `${name}.json`;
          handle.close();
        },
        () => handle.close(),
        "💾 Save copy",
      ),
    );
    const handle = host.open({ title: "💾 Save Solved Project", content, onClose: () => resolve(result) });
  });
}

export { confirmDialog, alertDialog };
