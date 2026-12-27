/** Read-only "Families & Materials" takeoff dialog (total lengths and masses). */
import type { Project } from "../core/model/types.ts";
import { computeQuantitySummary } from "../core/model/quantities.ts";
import { el } from "./dom.ts";
import { formatLength, formatMass } from "./units.ts";
import type { ModalHost } from "./modal.ts";

function headCell(text: string): HTMLElement {
  return el("th", { class: "takeoff-table__head", text });
}

/** Open the Families and Materials summary (lengths + masses per family/material). */
export function openQuantitiesDialog(host: ModalHost, project: Project): void {
  const summary = computeQuantitySummary(project);
  const lengthUnit = project.options.units.lengthUnit;
  const formatMassValue = (mass: number | null): string =>
    mass === null ? "—" : formatMass(mass);

  const content = el("div", { class: "modal__stack takeoff-dialog" });
  content.append(
    el("p", {
      class: "modal__text",
      text: "Total member lengths and masses (density × area × length) grouped per family and per material. Lengths use the project display unit; masses are shown in kg.",
    }),
  );

  if (summary.families.length === 0) {
    content.append(
      el("p", {
        class: "modal__text",
        text: "No members in the project yet — draw members to see the families and materials summary.",
      }),
    );
  } else {
    // --- per family ---
    const familyHead = el(
      "tr",
      {},
      headCell("Family"),
      headCell("Material"),
      headCell("Section"),
      headCell("Members"),
      headCell(`Total length (${lengthUnit})`),
      headCell("Total mass (kg)"),
    );
    const familyBody = el("tbody");

    for (const row of summary.families) {
      const swatch = el("span", {
        class: "family-swatch",
        title: `Family colour ${row.color}.`,
        attrs: { "data-family-swatch": row.familyId },
      });
      swatch.style.backgroundColor = row.color;
      familyBody.append(
        el(
          "tr",
          { attrs: { "data-family-id": row.familyId, "data-family-color": row.color } },
          el(
            "td",
            {},
            el(
              "span",
              { class: "family-cell" },
              swatch,
              el("span", {
                text: row.familyLabel,
                attrs: { "data-prop": "takeoff-family-label" },
              }),
            ),
          ),
          el("td", { text: row.materialName }),
          el("td", { text: row.sectionName }),
          el("td", { text: String(row.memberCount) }),
          el("td", {
            text: formatLength(row.totalLength, lengthUnit),
            attrs: { "data-prop": "takeoff-length" },
          }),
          el("td", {
            text: formatMassValue(row.totalMass),
            attrs: { "data-prop": "takeoff-mass" },
          }),
        ),
      );
    }

    const familyFoot = el(
      "tfoot",
      {},
      el(
        "tr",
        { class: "takeoff-table__total", attrs: { "data-prop": "takeoff-total-row" } },
        el("td", { text: "Project total", attrs: { colspan: "3" } }),
        el("td", { text: String(summary.memberCount) }),
        el("td", {
          text: formatLength(summary.totalLength, lengthUnit),
          attrs: { "data-prop": "takeoff-total-length" },
        }),
        el("td", {
          text: formatMassValue(summary.totalMass),
          attrs: { "data-prop": "takeoff-total-mass" },
        }),
      ),
    );

    content.append(
      el("h3", { text: "By family" }),
      el(
        "div",
        { class: "takeoff-table-wrap" },
        el(
          "table",
          { class: "takeoff-table takeoff-table--families" },
          el("thead", {}, familyHead),
          familyBody,
          familyFoot,
        ),
      ),
    );

    // --- by material (material, member count, total mass only) ---
    const materialHead = el(
      "tr",
      {},
      headCell("Material"),
      headCell("Members"),
      headCell("Total mass (kg)"),
    );
    const materialBody = el("tbody");
    for (const material of summary.materials) {
      materialBody.append(
        el(
          "tr",
          { attrs: { "data-material-summary-id": material.materialId } },
          el("td", { text: material.materialName }),
          el("td", { text: String(material.memberCount) }),
          el("td", {
            text: formatMassValue(material.totalMass),
            attrs: { "data-prop": "takeoff-material-mass" },
          }),
        ),
      );
    }

    content.append(
      el("h3", { text: "By material" }),
      el(
        "div",
        { class: "takeoff-table-wrap" },
        el(
          "table",
          { class: "takeoff-table takeoff-table--materials" },
          el("thead", {}, materialHead),
          materialBody,
        ),
      ),
    );
  }

  content.append(
    el(
      "div",
      { class: "modal__actions" },
      el("button", {
        class: "btn btn--primary",
        text: "Done",
        attrs: { type: "button" },
        on: { click: () => handle.close() },
      }),
    ),
  );

  const handle = host.open({
    title: "📊 Families & Materials Summary",
    content,
    width: "820px",
  });
}
