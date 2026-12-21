/** Material & Family Library dialog (built-ins + project-embedded custom entries). */
import type { Project, SectionShape } from "../core/model/types.ts";
import { mergeFamilies, mergeSectionTypes } from "../core/families/library.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { nextId } from "../core/model/editing.ts";
import { button, el, field, numberInput, select, textInput } from "./dom.ts";
import { alertDialog, type ModalHost } from "./modal.ts";

export function openLibraryDialog(host: ModalHost, project: Project): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    const materialsList = el("div", { class: "lib-list" });
    const familiesList = el("div", { class: "lib-list" });
    const sectionFamilySelect = el("select", { class: "input" });
    let selectedFamilyId = "";

    const renderLists = () => {
      materialsList.replaceChildren();
      for (const material of mergeMaterials(project.materials)) {
        const strength = material.fy ?? material.fck;
        materialsList.append(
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

      familiesList.replaceChildren();
      const families = mergeFamilies(project.families);
      const sections = mergeSectionTypes(project.sectionTypes);
      for (const family of families) {
        const familySections = sections.filter((s) => s.familyId === family.id);
        familiesList.append(
          el(
            "div",
            { class: "lib-family" },
            el("strong", { text: `${family.name} (${family.shape})` }),
            ...familySections.map((section) =>
              el("div", {
                class: "lib-item__meta",
                text: `${section.name} — A=${(section.A * 1e4).toFixed(1)} cm², Iz=${(section.Iz * 1e8).toFixed(0)} cm⁴`,
              }),
            ),
          ),
        );
      }

      sectionFamilySelect.replaceChildren();
      for (const family of families) {
        const option = el("option", { text: family.name });
        option.value = family.id;
        if (family.id === selectedFamilyId) option.selected = true;
        sectionFamilySelect.append(option);
      }
      if (!selectedFamilyId && families[0]) selectedFamilyId = families[0].id;
      sectionFamilySelect.value = selectedFamilyId;
    };

    const matName = textInput("", { placeholder: "e.g. S275" });
    const matE = numberInput(210000, { placeholder: "E (MPa)" });
    const matStrength = numberInput(275, { placeholder: "fy / fck (MPa)" });
    const matDensity = numberInput(7850, { placeholder: "density (kg/m³)" });
    const addMaterial = button(
      "➕ Add material",
      () => {
        const name = matName.value.trim();
        const E = Number(matE.value);
        const strength = Number(matStrength.value);
        const density = Number(matDensity.value);
        if (!name || !(E > 0) || !(strength > 0) || !(density >= 0)) {
          void alertDialog(host, "Invalid material", "Enter a name, positive E/strength and non-negative density.");
          return;
        }
        const id = nextId("custom-material-", project.materials.map((m) => m.id));
        project.materials.push({ id, name, standard: "custom", E: E * 1e6, fy: strength * 1e6, density });
        renderLists();
      },
      { class: "btn btn--small" },
    );

    const famName = textInput("", { placeholder: "e.g. IPE" });
    const famShape = select<SectionShape>(
      [
        { value: "I", label: "I" },
        { value: "RHS", label: "RHS" },
        { value: "RECT", label: "RECT" },
      ],
      "I",
      () => {},
    );
    const addFamily = button(
      "➕ Add family",
      () => {
        const name = famName.value.trim();
        if (!name) {
          void alertDialog(host, "Invalid family", "Enter a family name.");
          return;
        }
        const id = nextId("custom-family-", project.families.map((f) => f.id));
        project.families.push({ id, name, shape: famShape.value as SectionShape });
        selectedFamilyId = id;
        renderLists();
      },
      { class: "btn btn--small" },
    );

    const secName = textInput("", { placeholder: "e.g. IPE 200" });
    const secA = numberInput(28.5, { placeholder: "A (cm²)" });
    const secIz = numberInput(1940, { placeholder: "Iz (cm⁴)" });
    const secWz = numberInput(194, { placeholder: "Wz (cm³)" });
    const addSection = button(
      "➕ Add section",
      () => {
        const name = secName.value.trim();
        const A = Number(secA.value);
        const Iz = Number(secIz.value);
        const Wz = Number(secWz.value);
        if (!name || !(A > 0) || !(Iz > 0) || !(Wz > 0) || !selectedFamilyId) {
          void alertDialog(host, "Invalid section", "Enter a name and positive A, Iz, Wz.");
          return;
        }
        const id = nextId("custom-section-", project.sectionTypes.map((s) => s.id));
        project.sectionTypes.push({
          id,
          familyId: selectedFamilyId,
          name,
          A: A * 1e-4,
          Iz: Iz * 1e-8,
          Wz: Wz * 1e-6,
          dimensions: {},
        });
        renderLists();
      },
      { class: "btn btn--small" },
    );

    sectionFamilySelect.addEventListener("change", () => {
      selectedFamilyId = sectionFamilySelect.value;
    });

    const content = el(
      "div",
      { class: "modal__stack lib-dialog" },
      el("p", {
        class: "modal__text",
        text: "Used and custom materials/families are embedded in the project JSON. SI values are stored internally.",
      }),
      el("h3", { text: "🧱 Materials" }),
      materialsList,
      el(
        "div",
        { class: "lib-form" },
        field("Name", matName),
        field("E (MPa)", matE),
        field("fy / fck (MPa)", matStrength),
        field("Density (kg/m³)", matDensity),
      ),
      addMaterial,
      el("h3", { text: "📐 Families & Sections" }),
      familiesList,
      el("div", { class: "lib-form" }, field("Family name", famName), field("Shape", famShape)),
      addFamily,
      el(
        "div",
        { class: "lib-form" },
        field("Family", sectionFamilySelect),
        field("Section name", secName),
        field("A (cm²)", secA),
        field("Iz (cm⁴)", secIz),
        field("Wz (cm³)", secWz),
      ),
      addSection,
      el(
        "div",
        { class: "modal__actions" },
        el("button", {
          class: "btn btn--primary",
          text: "Done",
          attrs: { type: "button" },
          on: {
            click: () => {
              result = true;
              handle.close();
            },
          },
        }),
      ),
    );

    renderLists();
    const handle = host.open({
      title: "🗂️ Material & Family Library",
      content,
      width: "720px",
      onClose: () => resolve(result),
    });
  });
}
