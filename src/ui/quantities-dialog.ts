/** Read-only "Materials & Sections" takeoff dialog (total lengths and masses). */
import type { Project } from "../core/model/types.ts";
import { computeQuantitySummary } from "../core/model/quantities.ts";
import { el } from "./dom.ts";
import { formatLength, formatMass } from "./units.ts";
import type { ModalHost } from "./modal.ts";

function headCell(text: string): HTMLElement {
  return el("th", { class: "takeoff-table__head", text });
}

/** Open the Materials and Sections summary (lengths + masses per section/material). */
export function openQuantitiesDialog(host: ModalHost, project: Project): void {
  const summary = computeQuantitySummary(project);
  const lengthUnit = project.options.units.lengthUnit;
  const formatMassValue = (mass: number | null): string =>
    mass === null ? "—" : formatMass(mass);

  const content = el("div", { class: "modal__stack takeoff-dialog" });
  content.append(
    el("p", {
      class: "modal__text",
      text: "Total member lengths and masses (density × area × length). Lengths use the project display unit; masses are shown in kg.",
    }),
  );

  if (summary.sections.length === 0) {
    content.append(
      el("p", {
        class: "modal__text",
        text: "No members in the project yet — draw members to see the materials and sections summary.",
      }),
    );
  } else {
    // --- by section and material ---
    const sectionHead = el(
      "tr",
      {},
      headCell("Section"),
      headCell("Material"),
      headCell("Members"),
      headCell(`Total length (${lengthUnit})`),
      headCell("Total mass (kg)"),
    );
    const sectionBody = el("tbody");

    for (const section of summary.sections) {
      for (const row of section.rows) {
        sectionBody.append(
          el(
            "tr",
            {
              attrs: {
                "data-section-id": row.sectionTypeId,
                "data-material-id": row.materialId,
              },
            },
            el("td", { text: row.sectionName }),
            el("td", { text: row.materialName }),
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
      if (section.rows.length > 1) {
        sectionBody.append(
          el(
            "tr",
            {
              class: "takeoff-table__subtotal",
              attrs: { "data-section-total": section.sectionTypeId },
            },
            el("td", { text: `${section.sectionName} — total`, attrs: { colspan: "2" } }),
            el("td", { text: String(section.memberCount) }),
            el("td", {
              text: formatLength(section.totalLength, lengthUnit),
              attrs: { "data-prop": "takeoff-section-length" },
            }),
            el("td", {
              text: formatMassValue(section.totalMass),
              attrs: { "data-prop": "takeoff-section-mass" },
            }),
          ),
        );
      }
    }

    const sectionFoot = el(
      "tfoot",
      {},
      el(
        "tr",
        { class: "takeoff-table__total", attrs: { "data-prop": "takeoff-total-row" } },
        el("td", { text: "Project total", attrs: { colspan: "2" } }),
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
      el("h3", { text: "By section and material" }),
      el(
        "div",
        { class: "takeoff-table-wrap" },
        el(
          "table",
          { class: "takeoff-table" },
          el("thead", {}, sectionHead),
          sectionBody,
          sectionFoot,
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
    title: "📊 Materials & Sections Summary",
    content,
    width: "760px",
  });
}
