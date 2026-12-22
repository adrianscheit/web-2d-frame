/** Separate Materials and Sections library dialogs (built-ins + project custom entries). */
import type { Material, Project, SectionShape, SectionType } from "../core/model/types.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import {
  materialOrigin,
  nextId,
  sectionOrigin,
  usedMaterialIds,
  usedSectionTypeIds,
  type LibraryOrigin,
} from "../core/model/editing.ts";
import { button, el, field, numberInput, select, textInput } from "./dom.ts";
import { alertDialog, type ModalHost } from "./modal.ts";

/** Format a display value without float artifacts (e.g. 53.800000000000004). */
function formatNumber(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(12))) : "";
}

function badges(origin: LibraryOrigin, used: boolean): HTMLElement {
  const container = el("span", { class: "lib-badges" });
  if (used) {
    container.append(
      el("span", {
        class: "lib-badge lib-badge--used",
        text: "✓ used",
        title: "Used by at least one member in this project.",
      }),
    );
  }
  if (origin === "customized") {
    container.append(
      el("span", {
        class: "lib-badge lib-badge--customized",
        text: "customized",
        title: "Customized project copy — overrides the built-in default.",
      }),
    );
  } else if (origin === "custom") {
    container.append(
      el("span", {
        class: "lib-badge lib-badge--custom",
        text: "custom",
        title: "Project-defined item extending the built-in library.",
      }),
    );
  }
  return container;
}

function itemButton(
  label: string,
  title: string,
  dataAction: string,
  itemId: string,
  onClick: () => void,
): HTMLButtonElement {
  return button(label, onClick, {
    class: "btn btn--small",
    title,
    attrs: { "data-action": dataAction, "data-id": itemId },
  });
}

const MATERIAL_DEFAULTS = { E: 210000, strength: 275, density: 7850 };

export function openMaterialsDialog(host: ModalHost, project: Project): Promise<boolean> {
  return new Promise((resolve) => {
    let changed = false;
    let editingId: string | null = null;
    let editingStandard: string | undefined;
    let editingStrengthField: "fy" | "fck" = "fy";

    const used = usedMaterialIds(project);
    const list = el("div", { class: "lib-list" });

    const name = textInput("", { placeholder: "e.g. S275", "data-prop": "material-name" });
    const E = numberInput(MATERIAL_DEFAULTS.E, {
      placeholder: "E (MPa)",
      "data-prop": "material-E",
    });
    const strength = numberInput(MATERIAL_DEFAULTS.strength, {
      placeholder: "fy / fck (MPa)",
      "data-prop": "material-strength",
    });
    const strengthLabel = el("span", { class: "field__label", text: "fy / fck (MPa)" });
    const strengthField = el("label", { class: "field" }, strengthLabel, strength);
    const density = numberInput(MATERIAL_DEFAULTS.density, {
      placeholder: "density (kg/m³)",
      "data-prop": "material-density",
    });

    const cancelEdit = () => {
      editingId = null;
      editingStandard = undefined;
      editingStrengthField = "fy";
      name.value = "";
      E.value = String(MATERIAL_DEFAULTS.E);
      strength.value = String(MATERIAL_DEFAULTS.strength);
      density.value = String(MATERIAL_DEFAULTS.density);
      strengthLabel.textContent = "fy / fck (MPa)";
      addButton.textContent = "➕ Add material";
      addButton.title = "Add this material to the project library.";
      cancelEditButton.hidden = true;
    };

    const startEdit = (material: Material) => {
      const projectEntry = project.materials.find((m) => m.id === material.id);
      const source = projectEntry ?? material;
      editingId = material.id;
      editingStandard = source.standard;
      editingStrengthField = source.fck !== undefined && source.fy === undefined ? "fck" : "fy";
      name.value = source.name;
      E.value = formatNumber(source.E / 1e6);
      const strengthValue = editingStrengthField === "fck" ? source.fck : source.fy;
      strength.value = formatNumber((strengthValue ?? 0) / 1e6);
      density.value = String(source.density);
      strengthLabel.textContent = editingStrengthField === "fck" ? "fck (MPa)" : "fy (MPa)";
      addButton.textContent = "💾 Save changes";
      addButton.title = `Save changes to ${material.name} as a project entry.`;
      cancelEditButton.hidden = false;
    };

    const renderList = () => {
      list.replaceChildren();
      for (const material of mergeMaterials(project.materials)) {
        const existing = project.materials.find((m) => m.id === material.id);
        const origin = existing ? materialOrigin(existing) : "builtin";
        const strengthValue = material.fy ?? material.fck;
        list.append(
          el(
            "div",
            {
              class: "lib-item",
              attrs: {
                "data-material-id": material.id,
                "data-origin": origin,
                "data-used": String(used.has(material.id)),
              },
            },
            el(
              "div",
              { class: "lib-item__head" },
              el("strong", { text: material.name }),
              badges(origin, used.has(material.id)),
            ),
            el("span", {
              class: "lib-item__meta",
              text: `E=${(material.E / 1e9).toFixed(1)} GPa${
                strengthValue ? `, f=${(strengthValue / 1e6).toFixed(0)} MPa` : ""
              }, ρ=${material.density} kg/m³`,
            }),
            el(
              "div",
              { class: "lib-item__actions" },
              itemButton(
                "✏️ Edit",
                `Edit ${material.name}. Editing a built-in creates a customized project entry.`,
                "edit-material",
                material.id,
                () => startEdit(material),
              ),
              ...(origin === "customized"
                ? [
                    itemButton(
                      "↺ Reset to default",
                      `Remove the project customization and restore the built-in ${material.name}.`,
                      "reset-material",
                      material.id,
                      () => {
                        project.materials = project.materials.filter((m) => m.id !== material.id);
                        if (editingId === material.id) cancelEdit();
                        changed = true;
                        renderList();
                      },
                    ),
                  ]
                : []),
            ),
          ),
        );
      }
    };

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
        const strengthPa = strengthValue * 1e6;
        const entry: Material = {
          id: editingId ?? nextId("custom-material-", project.materials.map((m) => m.id)),
          name: matName,
          ...(editingStandard !== undefined
            ? { standard: editingStandard }
            : editingId === null
              ? { standard: "custom" }
              : {}),
          E: eValue * 1e6,
          ...(editingStrengthField === "fck" ? { fck: strengthPa } : { fy: strengthPa }),
          density: densityValue,
        };
        const index = project.materials.findIndex((m) => m.id === entry.id);
        if (materialOrigin(entry) === "builtin") {
          // Editing back to the exact built-in values removes the project override.
          if (index >= 0) {
            project.materials.splice(index, 1);
            changed = true;
          }
        } else {
          if (index >= 0) project.materials[index] = entry;
          else project.materials.push(entry);
          changed = true;
        }
        cancelEdit();
        renderList();
      },
      { class: "btn btn--small", title: "Add this material to the project library." },
    );
    const cancelEditButton = button("Cancel edit", () => cancelEdit(), {
      class: "btn btn--small",
      title: "Discard the current edit.",
      attrs: { "data-action": "cancel-edit-material" },
    });
    cancelEditButton.hidden = true;

    const content = el(
      "div",
      { class: "modal__stack lib-dialog" },
      el("p", {
        class: "modal__text",
        text: "Built-in materials are the base library; project entries extend it (custom) or override it (customized). ✓ used marks items referenced by members. Saving embeds used built-ins and keeps all custom/customized project items.",
      }),
      el("h3", { text: "🧱 Materials" }),
      list,
      el(
        "div",
        { class: "lib-form" },
        field("Name", name),
        field("E (MPa)", E),
        strengthField,
        field("Density (kg/m³)", density),
      ),
      el("div", { class: "lib-form-actions" }, addButton, cancelEditButton),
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
      width: "660px",
      onClose: () => resolve(changed),
    });
  });
}

const SECTION_DEFAULTS = { A: 28.5, Iz: 1940, Wz: 194 };

export function openSectionsDialog(host: ModalHost, project: Project): Promise<boolean> {
  return new Promise((resolve) => {
    let changed = false;
    let editingId: string | null = null;
    let editingDimensions: Record<string, number> = {};
    let editingShape: SectionShape | null = null;

    const used = usedSectionTypeIds(project);
    const list = el("div", { class: "lib-list" });

    const name = textInput("", { placeholder: "e.g. IPE 200", "data-prop": "section-name" });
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
    const A = numberInput(SECTION_DEFAULTS.A, { placeholder: "A (cm²)", "data-prop": "section-A" });
    const Iz = numberInput(SECTION_DEFAULTS.Iz, {
      placeholder: "Iz (cm⁴)",
      "data-prop": "section-Iz",
    });
    const Wz = numberInput(SECTION_DEFAULTS.Wz, {
      placeholder: "Wz (cm³)",
      "data-prop": "section-Wz",
    });

    const cancelEdit = () => {
      editingId = null;
      editingDimensions = {};
      editingShape = null;
      name.value = "";
      shape.value = "I";
      A.value = String(SECTION_DEFAULTS.A);
      Iz.value = String(SECTION_DEFAULTS.Iz);
      Wz.value = String(SECTION_DEFAULTS.Wz);
      addButton.textContent = "➕ Add section";
      addButton.title = "Add this section to the project library.";
      cancelEditButton.hidden = true;
    };

    const startEdit = (section: SectionType) => {
      const projectEntry = project.sectionTypes.find((s) => s.id === section.id);
      const source = projectEntry ?? section;
      editingId = section.id;
      editingDimensions = { ...source.dimensions };
      editingShape = source.shape;
      name.value = source.name;
      shape.value = source.shape;
      A.value = formatNumber(source.A * 1e4);
      Iz.value = formatNumber(source.Iz * 1e8);
      Wz.value = formatNumber(source.Wz * 1e6);
      addButton.textContent = "💾 Save changes";
      addButton.title = `Save changes to ${section.name} as a project entry.`;
      cancelEditButton.hidden = false;
    };

    const renderList = () => {
      list.replaceChildren();
      for (const section of mergeSectionTypes(project.sectionTypes)) {
        const existing = project.sectionTypes.find((s) => s.id === section.id);
        const origin = existing ? sectionOrigin(existing) : "builtin";
        list.append(
          el(
            "div",
            {
              class: "lib-item",
              attrs: {
                "data-section-id": section.id,
                "data-origin": origin,
                "data-used": String(used.has(section.id)),
              },
            },
            el(
              "div",
              { class: "lib-item__head" },
              el("strong", { text: `${section.name} (${section.shape})` }),
              badges(origin, used.has(section.id)),
            ),
            el("span", {
              class: "lib-item__meta",
              text: `A=${(section.A * 1e4).toFixed(1)} cm², Iz=${(section.Iz * 1e8).toFixed(0)} cm⁴, Wz=${(section.Wz * 1e6).toFixed(0)} cm³`,
            }),
            el(
              "div",
              { class: "lib-item__actions" },
              itemButton(
                "✏️ Edit",
                `Edit ${section.name}. Editing a built-in creates a customized project entry.`,
                "edit-section",
                section.id,
                () => startEdit(section),
              ),
              ...(origin === "customized"
                ? [
                    itemButton(
                      "↺ Reset to default",
                      `Remove the project customization and restore the built-in ${section.name}.`,
                      "reset-section",
                      section.id,
                      () => {
                        project.sectionTypes = project.sectionTypes.filter(
                          (s) => s.id !== section.id,
                        );
                        if (editingId === section.id) cancelEdit();
                        changed = true;
                        renderList();
                      },
                    ),
                  ]
                : []),
            ),
          ),
        );
      }
    };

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
        const nextShape = shape.value as SectionShape;
        const entry: SectionType = {
          id: editingId ?? nextId("custom-section-", project.sectionTypes.map((s) => s.id)),
          name: sectionName,
          shape: nextShape,
          A: area * 1e-4,
          Iz: inertia * 1e-8,
          Wz: modulus * 1e-6,
          dimensions:
            editingId && editingShape === nextShape ? { ...editingDimensions } : {},
        };
        const index = project.sectionTypes.findIndex((s) => s.id === entry.id);
        if (sectionOrigin(entry) === "builtin") {
          // Editing back to the exact built-in values removes the project override.
          if (index >= 0) {
            project.sectionTypes.splice(index, 1);
            changed = true;
          }
        } else {
          if (index >= 0) project.sectionTypes[index] = entry;
          else project.sectionTypes.push(entry);
          changed = true;
        }
        cancelEdit();
        renderList();
      },
      { class: "btn btn--small", title: "Add this section to the project library." },
    );
    const cancelEditButton = button("Cancel edit", () => cancelEdit(), {
      class: "btn btn--small",
      title: "Discard the current edit.",
      attrs: { "data-action": "cancel-edit-section" },
    });
    cancelEditButton.hidden = true;

    const content = el(
      "div",
      { class: "modal__stack lib-dialog" },
      el("p", {
        class: "modal__text",
        text: "Built-in sections are the base library; project entries extend it (custom) or override it (customized). ✓ used marks sections referenced by members. Saving embeds used built-ins and keeps all custom/customized project items.",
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
      el("div", { class: "lib-form-actions" }, addButton, cancelEditButton),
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
