/** Separate Materials and Sections library dialogs (built-ins + project custom entries). */
import type { Project, SectionShape } from "../core/model/types.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { nextId } from "../core/model/editing.ts";
import { button, el, field, numberInput, select, textInput } from "./dom.ts";
import { alertDialog, type ModalHost } from "./modal.ts";

export function openMaterialsDialog(host: ModalHost, project: Project): Promise<boolean> {
  return new Promise((resolve) => {
    let changed = false;
    const list = el("div", { class: "lib-list" });
    const renderList = () => {
      list.replaceChildren();
      for (const material of mergeMaterials(project.materials)) {
        const strength = material.fy ?? material.fck;
        list.append(
          el(
            "div",
            { class: "lib-item" },
            el("strong", { text: material.name }),
            el("span", {
              class: "lib-item__meta",
              text: `E=${(material.E / 1e9).toFixed(1)} GPa${
                strength ? `, f=${(strength / 1e6).toFixed(0)} MPa` : ""
              }, ρ=${material.density} kg/m³`,
            }),
          ),
        );
      }
    };

    const name = textInput("", { placeholder: "e.g. S275" });
    const E = numberInput(210000, { placeholder: "E (MPa)" });
    const strength = numberInput(275, { placeholder: "fy / fck (MPa)" });
    const density = numberInput(7850, { placeholder: "density (kg/m³)" });
    const addButton = button(
      "➕ Add material",
      () => {
        const matName = name.value.trim();
        const eValue = Number(E.value);
        const strengthValue = Number(strength.value);
        const densityValue = Number(density.value);
        if (!matName || !(eValue > 0) || !(strengthValue > 0) || !(densityValue >= 0)) {
          void alertDialog(
            host,
            "Invalid material",
            "Enter a name, positive E/strength and non-negative density.",
          );
          return;
        }
        const id = nextId("custom-material-", project.materials.map((m) => m.id));
        project.materials.push({
          id,
          name: matName,
          standard: "custom",
          E: eValue * 1e6,
          fy: strengthValue * 1e6,
          density: densityValue,
        });
        changed = true;
        renderList();
      },
      { class: "btn btn--small", title: "Add this material to the project library." },
    );

    const content = el(
      "div",
      { class: "modal__stack lib-dialog" },
      el("p", {
        class: "modal__text",
        text: "Built-in and custom materials. Used and custom materials are embedded in the project JSON. SI values are stored internally.",
      }),
      el("h3", { text: "🧱 Materials" }),
      list,
      el(
        "div",
        { class: "lib-form" },
        field("Name", name),
        field("E (MPa)", E),
        field("fy / fck (MPa)", strength),
        field("Density (kg/m³)", density),
      ),
      addButton,
      el(
        "div",
        { class: "modal__actions" },
        el("button", {
          class: "btn btn--primary",
          text: "Done",
          attrs: { type: "button" },
          on: {
            click: () => {
              handle.close();
            },
          },
        }),
      ),
    );

    renderList();
    const handle = host.open({
      title: "🧱 Materials",
      content,
      width: "640px",
      onClose: () => resolve(changed),
    });
  });
}

export function openSectionsDialog(host: ModalHost, project: Project): Promise<boolean> {
  return new Promise((resolve) => {
    let changed = false;
    const list = el("div", { class: "lib-list" });
    const renderList = () => {
      list.replaceChildren();
      for (const section of mergeSectionTypes(project.sectionTypes)) {
        list.append(
          el(
            "div",
            { class: "lib-item" },
            el("strong", { text: `${section.name} (${section.shape})` }),
            el("span", {
              class: "lib-item__meta",
              text: `A=${(section.A * 1e4).toFixed(1)} cm², Iz=${(section.Iz * 1e8).toFixed(0)} cm⁴, Wz=${(section.Wz * 1e6).toFixed(0)} cm³`,
            }),
          ),
        );
      }
    };

    const name = textInput("", { placeholder: "e.g. IPE 200" });
    const shape = select<SectionShape>(
      [
        { value: "I", label: "I (I-beam / H-section)" },
        { value: "RHS", label: "RHS (hollow / box)" },
        { value: "RECT", label: "RECT (solid rectangle)" },
      ],
      "I",
      () => {},
      { "data-prop": "section-shape" },
    );
    const A = numberInput(28.5, { placeholder: "A (cm²)" });
    const Iz = numberInput(1940, { placeholder: "Iz (cm⁴)" });
    const Wz = numberInput(194, { placeholder: "Wz (cm³)" });
    const addButton = button(
      "➕ Add section",
      () => {
        const sectionName = name.value.trim();
        const area = Number(A.value);
        const inertia = Number(Iz.value);
        const modulus = Number(Wz.value);
        if (!sectionName || !(area > 0) || !(inertia > 0) || !(modulus > 0)) {
          void alertDialog(host, "Invalid section", "Enter a name and positive A, Iz, Wz.");
          return;
        }
        const id = nextId("custom-section-", project.sectionTypes.map((s) => s.id));
        project.sectionTypes.push({
          id,
          name: sectionName,
          shape: shape.value as SectionShape,
          A: area * 1e-4,
          Iz: inertia * 1e-8,
          Wz: modulus * 1e-6,
          dimensions: {},
        });
        changed = true;
        renderList();
      },
      { class: "btn btn--small", title: "Add this section to the project library." },
    );

    const content = el(
      "div",
      { class: "modal__stack lib-dialog" },
      el("p", {
        class: "modal__text",
        text: "Built-in and custom section types. Used and custom sections are embedded in the project JSON. SI values are stored internally.",
      }),
      el("h3", { text: "📐 Sections" }),
      list,
      el(
        "div",
        { class: "lib-form" },
        field("Section name", name),
        field("Shape", shape),
        field("A (cm²)", A),
        field("Iz (cm⁴)", Iz),
        field("Wz (cm³)", Wz),
      ),
      addButton,
      el(
        "div",
        { class: "modal__actions" },
        el("button", {
          class: "btn btn--primary",
          text: "Done",
          attrs: { type: "button" },
          on: {
            click: () => {
              handle.close();
            },
          },
        }),
      ),
    );

    renderList();
    const handle = host.open({
      title: "📐 Sections",
      content,
      width: "700px",
      onClose: () => resolve(changed),
    });
  });
}