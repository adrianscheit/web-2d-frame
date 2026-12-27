/**
 * Families Manager dialog: add, edit and delete member families.
 *
 * A family couples a material, a section type and a dark display colour. Members
 * reference the family by id, so editing a family's material or section updates
 * every member that uses it automatically.
 */
import type { Family, Project } from "../core/model/types.ts";
import { mergeMaterials } from "../core/materials/library.ts";
import { mergeSectionTypes } from "../core/sections/library.ts";
import {
  FAMILY_COLORS,
  familyLabel,
  findFamilyConflict,
  nextFamilyColor,
  normalizeFamilyName,
} from "../core/model/families.ts";
import { nextId, removeFamily } from "../core/model/editing.ts";
import { button, el, field, select, textInput } from "./dom.ts";
import { alertDialog, confirmDialog, type ModalHost } from "./modal.ts";

function setSelectValue(selectEl: HTMLSelectElement, value: string, fallbackLabel?: string): void {
  if ([...selectEl.options].some((option) => option.value === value)) {
    selectEl.value = value;
    return;
  }
  const option = el("option", { text: fallbackLabel ?? value });
  option.value = value;
  selectEl.append(option);
  selectEl.value = value;
}

export function openFamiliesDialog(host: ModalHost, project: Project): Promise<boolean> {
  return new Promise((resolve) => {
    let changed = false;
    let editingId: string | null = null;

    const materials = mergeMaterials(project.materials);
    const sections = mergeSectionTypes(project.sectionTypes);
    const materialName = new Map(materials.map((m) => [m.id, m.name] as const));
    const sectionName = new Map(sections.map((s) => [s.id, s.name] as const));
    const defaultMaterialId = materialName.has("steel-S235")
      ? "steel-S235"
      : materials[0]?.id ?? "";
    const defaultSectionId = sectionName.has("HEA200") ? "HEA200" : sections[0]?.id ?? "";

    const list = el("div", { class: "lib-list" });

    const nameInput = textInput("", {
      placeholder: "Optional unique name",
      "data-prop": "family-name",
    });
    const materialSelect = select(
      materials.map((m) => ({ value: m.id, label: m.name })),
      defaultMaterialId,
      () => {},
      { "data-prop": "family-material" },
    );
    const sectionSelect = select(
      sections.map((s) => ({ value: s.id, label: s.name })),
      defaultSectionId,
      () => {},
      { "data-prop": "family-section" },
    );
    const colorPreview = el("span", {
      class: "family-swatch family-swatch--form",
      title: "Selected family colour.",
      attrs: { "data-prop": "family-color-preview" },
    });
    const colorSelect = select(
      FAMILY_COLORS.map((color) => ({ value: color.hex, label: color.name })),
      nextFamilyColor(project.families),
      () => updateColorPreview(),
      { "data-prop": "family-color" },
    );

    function updateColorPreview(): void {
      colorPreview.style.backgroundColor = colorSelect.value;
    }

    const addButton = button("➕ Add family", () => {}, {
      class: "btn btn--small",
      title: "Add this family to the project.",
      attrs: { "data-action": "add-family" },
    });
    const cancelEditButton = button("Cancel edit", () => {}, {
      class: "btn btn--small",
      title: "Discard the current edit.",
      attrs: { "data-action": "cancel-edit-family" },
    });
    cancelEditButton.hidden = true;

    const cancelEdit = () => {
      editingId = null;
      nameInput.value = "";
      setSelectValue(materialSelect, defaultMaterialId, "Unknown material");
      setSelectValue(sectionSelect, defaultSectionId, "Unknown section");
      setSelectValue(colorSelect, nextFamilyColor(project.families), "Slate");
      updateColorPreview();
      addButton.textContent = "➕ Add family";
      addButton.title = "Add this family to the project.";
      cancelEditButton.hidden = true;
    };
    cancelEditButton.addEventListener("click", () => cancelEdit());

    const startEdit = (family: Family) => {
      editingId = family.id;
      nameInput.value = family.name ?? "";
      setSelectValue(materialSelect, family.materialId, family.materialId);
      setSelectValue(sectionSelect, family.sectionTypeId, family.sectionTypeId);
      setSelectValue(colorSelect, family.color, family.color);
      updateColorPreview();
      addButton.textContent = "💾 Save changes";
      addButton.title = `Save changes to family ${family.id}.`;
      cancelEditButton.hidden = false;
    };

    const usedCounts = () => {
      const counts = new Map<string, number>();
      for (const member of project.members) {
        counts.set(member.familyId, (counts.get(member.familyId) ?? 0) + 1);
      }
      return counts;
    };

    const deleteFamily = async (family: Family) => {
      const count = project.members.filter((member) => member.familyId === family.id).length;
      if (count > 0) {
        const ok = await confirmDialog(
          host,
          "Delete family",
          `This family is used by ${count} member(s). Deleting it will also delete those members. Continue?`,
          "Delete family",
          "Cancel",
        );
        if (!ok) return;
      }
      removeFamily(project, family.id);
      if (editingId === family.id) cancelEdit();
      changed = true;
      renderList();
    };

    const renderList = () => {
      list.replaceChildren();
      const counts = usedCounts();
      if (project.families.length === 0) {
        list.append(el("p", { class: "props-note", text: "No families yet — add one below." }));
        return;
      }
      for (const family of project.families) {
        const used = (counts.get(family.id) ?? 0) > 0;
        const matName = materialName.get(family.materialId) ?? family.materialId;
        const secName = sectionName.get(family.sectionTypeId) ?? family.sectionTypeId;
        const swatch = el("span", {
          class: "family-swatch",
          title: `Family colour ${family.color}.`,
          attrs: { "data-family-swatch": family.id },
        });
        swatch.style.backgroundColor = family.color;
        const badges = el("span", { class: "lib-badges" });
        if (used) {
          badges.append(
            el("span", {
              class: "lib-badge lib-badge--used",
              text: `✓ used (${counts.get(family.id)})`,
              title: "Used by at least one member in this project.",
            }),
          );
        }
        list.append(
          el(
            "div",
            {
              class: "lib-item",
              attrs: {
                "data-family-id": family.id,
                "data-family-color": family.color,
                "data-family-used": String(used),
              },
            },
            el(
              "div",
              { class: "lib-item__head" },
              swatch,
              el("strong", { text: familyLabel(family, matName, secName) }),
              badges,
            ),
            el("span", {
              class: "lib-item__meta",
              text: `Material: ${matName} · Section: ${secName}${family.name ? ` · Name: ${family.name}` : " · Unnamed"}`,
            }),
            el(
              "div",
              { class: "lib-item__actions" },
              button("✏️ Edit", () => startEdit(family), {
                class: "btn btn--small",
                title: `Edit ${familyLabel(family, matName, secName)}. Changes apply to every member using this family.`,
                attrs: { "data-action": "edit-family", "data-id": family.id },
              }),
              button(
                "🗑️ Delete",
                () => {
                  void deleteFamily(family);
                },
                {
                  class: "btn btn--small",
                  title: `Delete ${familyLabel(family, matName, secName)}.`,
                  attrs: { "data-action": "delete-family", "data-id": family.id },
                },
              ),
            ),
          ),
        );
      }
    };

    addButton.addEventListener("click", () => {
      const customName = normalizeFamilyName(nameInput.value);
      const materialId = materialSelect.value;
      const sectionTypeId = sectionSelect.value;
      const color = colorSelect.value;
      if (!materialId || !sectionTypeId || !FAMILY_COLORS.some((item) => item.hex === color)) {
        void alertDialog(host, "Invalid family", "Choose a material, section and dark colour.");
        return;
      }
      const candidate: Family = {
        id: editingId ?? nextId("family-", project.families.map((item) => item.id)),
        materialId,
        sectionTypeId,
        color,
        ...(customName.length > 0 ? { name: customName } : {}),
      };
      const conflict = findFamilyConflict(project.families, candidate, editingId ?? undefined);
      if (conflict) {
        void alertDialog(
          host,
          "Duplicate family",
          customName.length > 0
            ? `Family name “${customName}” is already used. Choose a unique custom name.`
            : "An unnamed family with this material and section already exists. Enter a unique custom name to add another one.",
        );
        return;
      }
      if (editingId !== null) {
        const index = project.families.findIndex((item) => item.id === editingId);
        if (index >= 0) project.families[index] = candidate;
      } else {
        project.families.push(candidate);
      }
      changed = true;
      cancelEdit();
      renderList();
    });


    const content = el(
      "div",
      { class: "modal__stack lib-dialog" },
      el("p", {
        class: "modal__text",
        text: "A family couples a material, a section and one dark member colour. Members use a family; editing a family's material or section updates every member using it. Names are optional, but two families with the same material and section must each have a unique custom name.",
      }),
      el("h3", { text: "🗂️ Families" }),
      list,
      el(
        "div",
        { class: "lib-form" },
        field("Family name (optional)", nameInput),
        field("Material", materialSelect),
        field("Section", sectionSelect),
        el(
          "label",
          { class: "field", title: "Dark display colour for members in this family." },
          el("span", { class: "field__label", text: "Colour" }),
          el("span", { class: "family-color-field" }, colorPreview, colorSelect),
        ),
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

    updateColorPreview();
    renderList();
    const handle = host.open({
      title: "🗂️ Families Manager",
      content,
      width: "720px",
      onClose: () => resolve(changed),
    });
  });
}

