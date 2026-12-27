import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

/** Dismiss the startup welcome dialog with its close button. */
async function dismissWelcome(page: Page): Promise<void> {
  const welcome = page.locator(".modal");
  await expect(welcome).toBeVisible();
  await welcome.getByRole("button", { name: "Close dialog" }).click();
  await expect(welcome).toBeHidden();
}

/**
 * Activate the Member tool. New projects start without families, so the
 * Families Manager opens automatically; define a family there and confirm.
 */
async function selectMemberTool(page: Page): Promise<void> {
  await page.locator('[data-tool="member"]').click();
  const modal = page.locator(".modal");
  if (await modal.isVisible().catch(() => false)) {
    await modal.locator('[data-action="add-family"]').click();
    await modal.getByRole("button", { name: "Done" }).click();
    await expect(modal).toBeHidden();
  }
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");
}

test("welcome dialog: New selects Draw/Edit", async ({ page }) => {
  await page.goto("/");
  const welcome = page.locator(".modal");
  await expect(welcome).toContainText("Welcome to Frame2D");
  await expect(welcome).toContainText(/No cookies/i);
  await expect(welcome).toContainText(/stays in this browser/i);
  await welcome.locator('[data-action="welcome-new"]').click();
  await expect(welcome).toBeHidden();
  await expect(page.locator(".ribbon__tab.is-active")).toContainText("Draw / Edit");
  await expect(page.locator("#status-bar")).toContainText("New project created");
});

test("welcome dialog: Load example opens the model in Draw/Edit", async ({ page }) => {
  await page.goto("/");
  const welcome = page.locator(".modal");
  await welcome.locator('[data-action="welcome-example"]').click();
  const exampleModal = page.locator(".modal");
  await expect(exampleModal).toContainText("Load Example");
  await exampleModal.locator('[data-action="example-simply-supported-beam"]').click();
  await expect(exampleModal).toBeHidden();
  await expect(page.locator(".ribbon__tab.is-active")).toContainText("Draw / Edit");
  await expect(page.locator("#status-bar")).toContainText("Loaded example: Simply supported beam");
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");
});

test("welcome dialog: Open file without results selects Draw/Edit", async ({ page }) => {
  await page.goto("/");
  const welcome = page.locator(".modal");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await welcome.locator('[data-action="welcome-open"]').click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: "beam.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        name: "Unsolved beam",
        nodes: [
          { id: "N1", x: 0, y: 0, support: "pin" },
          { id: "N2", x: 4, y: 0, support: "roller" },
        ],
        families: [
          { id: "family-1", materialId: "steel-S235", sectionTypeId: "HEA200", color: "#1e293b" },
        ],
        members: [{ id: "M1", nodeI: "N1", nodeJ: "N2", familyId: "family-1" }],
      }),
    ),
  });
  await expect(page.locator(".modal")).toBeHidden();
  await expect(page.locator(".ribbon__tab.is-active")).toContainText("Draw / Edit");
  await expect(page.locator("#status-bar")).toContainText("Loaded beam.json");
});

test("draw → support → load → solve → results workflow", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await expect(page.locator("#worker-status")).toHaveText(/Solver worker v.+ ready/, {
    timeout: 10_000,
  });

  // Draw a 4 m horizontal member (compute the canvas box after the ribbon
  // switches to the taller Draw tab so the camera is resized first).
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const halfSpan = 160; // 2 m at the default 80 px/m scale

  await selectMemberTool(page);
  await page.mouse.move(cx - halfSpan, cy);
  await page.mouse.down();
  await page.mouse.move(cx + halfSpan, cy, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");

  // Supports and loads are edited in the Properties panel (Select tool).
  await page.keyboard.press("Escape");
  const panel = page.locator("#properties-panel");
  // Pin at the left node, roller at the right node.
  await page.mouse.click(cx - halfSpan, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText("Selected: Node");
  await panel.locator('[data-prop="support-kind"]').selectOption("pin");
  await expect(page.locator("#status-bar")).toContainText("1 supports");
  await page.mouse.click(cx + halfSpan, cy);
  await panel.locator('[data-prop="support-kind"]').selectOption("roller");
  await expect(page.locator("#status-bar")).toContainText("2 supports");

  // Member load on the member (10 kN/m downward from the top, default -90°).
  await page.mouse.click(cx, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText("Selected: Member");
  await expect(panel.locator('[data-prop="member-load-angle"]')).toHaveValue("-90");
  await panel.locator('[data-prop="member-load-magnitude"]').fill("10");
  await panel.locator('[data-prop="member-load-magnitude"]').press("Enter");
  await expect(panel.locator('[data-prop="member-load-magnitude"]')).toHaveValue("10");
  // Right-click cancels like Esc: deselects and returns to the Select tool.
  await page.mouse.click(cx + 260, cy - 140, { button: "right" });
  await expect(panel).toBeHidden();

  // Run Solver lives in the editor (viewport corner) while there are no results.
  await expect(page.locator("#run-solver")).toBeVisible();
  await expect(page.locator("#ribbon-panel").getByRole("button", { name: /Run Solver/ })).toHaveCount(0);

  // Opening Results without results runs the solver automatically.
  await page.locator('[data-tab="results"]').click();

  // Results view is active; no save prompt is shown.
  await expect(page.locator(".ribbon__tab.is-active")).toContainText("Results", {
    timeout: 10_000,
  });
  await expect(page.locator(".modal")).toHaveCount(0);
  // Results lock the model view: Run Solver is hidden while results exist.
  await expect(page.locator("#run-solver")).toBeHidden();
  // Deformed shape is the default diagram; "None" and the Reactions toggle are gone.
  await expect(page.locator('[data-diagram="deformed"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-diagram="none"]')).toHaveCount(0);
  await expect(page.locator('[data-toggle="reactions"]')).toHaveCount(0);
  await expect(page.locator('[data-toggle="deformed"]')).toHaveCount(0);
  await expect(
    page.locator(".ribbon-group__title").filter({ hasText: /^Reactions$/ }),
  ).toHaveCount(0);
  await expect(page.locator('[data-diagram="moment"]')).toBeVisible();
  await page.locator('[data-diagram="moment"]').click();
  await expect(page.locator('[data-diagram="moment"]')).toHaveAttribute("aria-pressed", "true");

  // Nothing selected yet → properties panel is hidden; clicking a member in
  // Results selects it and shows its results + diagrams at the top of the panel.
  await expect(page.locator("#properties-panel")).toBeHidden();
  const resultBox = await page.locator("#viewport").boundingBox();
  if (!resultBox) throw new Error("Canvas has no bounding box");
  await page.mouse.click(resultBox.x + resultBox.width / 2, resultBox.y + resultBox.height / 2);
  const resultPanel = page.locator("#properties-panel");
  await expect(resultPanel).toBeVisible();
  await expect(resultPanel).toContainText("Selected: Member");
  await expect(resultPanel.locator('[data-result-section="member"]')).toBeVisible();
  await expect(resultPanel).toContainText("Result · Member");
  await expect(resultPanel).toContainText(/Max \|M\|/);
  for (const diagram of ["axial", "shear", "moment", "displacement"]) {
    await expect(resultPanel.locator(`svg[data-result-diagram="${diagram}"]`)).toBeVisible();
  }
  // Hovering a diagram shows the hovered position/value in a tooltip.
  const axialBlock = resultPanel.locator('[data-result-diagram-block="axial"]');
  await axialBlock.locator("svg").hover();
  const diagramTooltip = axialBlock.locator("[data-result-tooltip]");
  await expect(diagramTooltip).toBeVisible();
  await expect(diagramTooltip).toContainText(/cm ·/);
  await expect(axialBlock.locator('[data-hover-guide="true"]')).toHaveAttribute("visibility", "visible");
  // Selecting a node shows its reaction/displacement results and end forces.
  // The post-solve Zoom Fit uses 15% padding on each side; the member spans 4 m.
  const fitScale = Math.min((resultBox.width * 0.7) / 4, resultBox.height * 0.7);
  const rightNodeX = resultBox.x + resultBox.width / 2 + 2 * fitScale;
  await page.mouse.click(rightNodeX, resultBox.y + resultBox.height / 2);
  await expect(resultPanel).toContainText("Selected: Node");
  await expect(resultPanel.locator('[data-result-section="node"]')).toBeVisible();
  await expect(resultPanel).toContainText("Result · Node");
  await expect(resultPanel).toContainText("Connected member end forces");

  // Indicative Checks is a diagram option printed on member labels (no dialog/table).
  await page.locator('[data-diagram="checks"]').click();
  await expect(page.locator('[data-diagram="checks"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".modal")).toHaveCount(0);
  await expect(page.locator("table.checks-table")).toHaveCount(0);

  // Editing with existing results asks for confirmation.
  await page.locator('[data-tab="draw"]').click();
  await page.mouse.click(cx, cy);
  await page.keyboard.press("Delete");
  const confirmModal = page.locator(".modal");
  await expect(confirmModal).toContainText(/Clear results/i);
  await confirmModal.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmModal).toBeHidden();
  await expect(page.locator("#status-bar")).toContainText("1 members");
});

test("project options merge display units and solver settings", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);

  await page.locator('[data-tab="file"]').click();
  await page.getByRole("button", { name: /Project Options/ }).click();
  const optionsModal = page.locator(".modal");
  await expect(optionsModal).toBeVisible();
  // Solver settings live in Project Options; self-weight is enabled by default.
  await expect(optionsModal.locator('[data-prop="solver-g"]')).toHaveValue("9.81");
  await expect(optionsModal.locator('[data-prop="solver-self-weight"]')).toBeChecked();
  await optionsModal.locator("select").first().selectOption("mm");
  await optionsModal.getByRole("button", { name: "Apply" }).click();
  await expect(optionsModal).toBeHidden();
  await expect(page.locator("#status-bar")).toContainText("mm");

  // Solver Settings were removed from the Solver/Results tab.
  await page.locator('[data-tab="results"]').click();
  await expect(page.getByRole("button", { name: /Solver Settings/ })).toHaveCount(0);
  // The Results tab has no Run Solver button; it lives in the editor below Zoom Fit.
  await expect(page.locator("#ribbon-panel").getByRole("button", { name: /Run Solver/ })).toHaveCount(0);
  await expect(page.locator("#run-solver")).toBeVisible();
  // Without results, every Diagrams button (and the deformed-shape scale) is disabled.
  for (const mode of ["axial", "shear", "moment", "displacement", "checks", "deformed"]) {
    await expect(page.locator(`[data-diagram="${mode}"]`)).toBeDisabled();
  }
  await expect(page.locator('[data-control="deformation-scale"]')).toBeDisabled();
});

test("opening a solved project jumps straight to the Results view", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="file"]').click();

  const solvedProject = {
    schemaVersion: 1,
    name: "Solved demo",
    nodes: [
      { id: "N1", x: 0, y: 0, support: "pin" },
      { id: "N2", x: 4, y: 0, support: "roller", load: { fx: 0, fy: -5000, mz: 0 } },
    ],
    families: [
      { id: "family-1", materialId: "steel-S235", sectionTypeId: "HEA200", color: "#1e293b" },
    ],
    members: [
      {
        id: "M1",
        nodeI: "N1",
        nodeJ: "N2",
        familyId: "family-1",
        load: { q: 1000, angle: -90, distribution: "uniform" },
      },
    ],
    materials: [],
    sectionTypes: [],
    results: {
      solverVersion: "0.2.0",
      solvedAt: "2026-01-01T00:00:00.000Z",
      displacements: [],
      reactions: [],
      members: [],
      maxDisplacement: 0,
      warnings: [],
    },
  };

  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Load/ }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: "solved_demo.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(solvedProject)),
  });

  await expect(page.locator("#status-bar")).not.toContainText(/Read-only|Editable/);
  await expect(page.locator(".ribbon__tab.is-active")).toContainText("Results");
});

test("results view options persist in project defaults between solver runs", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="file"]').click();

  const project = {
    schemaVersion: 1,
    name: "View options demo",
    nodes: [
      { id: "N1", x: 0, y: 0, support: "pin" },
      { id: "N2", x: 4, y: 0, support: "roller" },
    ],
    families: [
      { id: "family-1", materialId: "steel-S235", sectionTypeId: "HEA200", color: "#1e293b" },
    ],
    members: [
      {
        id: "M1",
        nodeI: "N1",
        nodeJ: "N2",
        familyId: "family-1",
        load: { q: 1000, angle: -90, distribution: "uniform" },
      },
    ],
    materials: [],
    sectionTypes: [],
  };
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Load/ }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: "view-defaults.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  // A project without results opens in Draw / Edit.
  await expect(page.locator(".ribbon__tab.is-active")).toContainText("Draw / Edit");

  // Opening Results runs the solver automatically.
  await page.locator('[data-tab="results"]').click();
  await expect(page.locator('[data-diagram="deformed"]')).toHaveAttribute("aria-pressed", "true", {
    timeout: 10_000,
  });
  await expect(page.locator("#run-solver")).toBeHidden();
  // Choose a custom deformation scale (only editable in Deformed Shape mode),
  // then switch to a non-default diagram.
  const scaleInput = page.locator('[data-control="deformation-scale"]');
  await scaleInput.fill("42");
  await scaleInput.blur();
  await page.locator('[data-diagram="moment"]').click();
  await expect(page.locator('[data-diagram="moment"]')).toHaveAttribute("aria-pressed", "true");

  // Changing a solver setting clears the results (with confirmation).
  await page.locator('[data-tab="file"]').click();
  await page.getByRole("button", { name: /Project Options/ }).click();
  const optionsModal = page.locator(".modal");
  await optionsModal.locator('[data-prop="solver-g"]').fill("9.8");
  await optionsModal.getByRole("button", { name: "Apply" }).click();
  const confirmModal = page.locator(".modal").filter({ hasText: "Clear results?" });
  await confirmModal.getByRole("button", { name: "Apply & clear" }).click();
  await expect(page.locator(".modal")).toHaveCount(0);
  await expect(page.locator("#run-solver")).toBeVisible();

  // Re-running the solver keeps the last results-view options.
  await page.locator('[data-tab="results"]').click();
  await expect(page.locator('[data-diagram="moment"]')).toHaveAttribute("aria-pressed", "true", {
    timeout: 10_000,
  });
  await expect(page.locator('[data-control="deformation-scale"]')).toHaveValue("42");
  await expect(page.locator("#run-solver")).toBeHidden();

  // The view options are saved in the project's options.defaults.
  await page.locator('[data-tab="file"]').click();
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#ribbon-panel").getByRole("button", { name: /💾 Save/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error("Save download has no path");
  const saved = JSON.parse(await readFile(path, "utf8")) as {
    options: { defaults: { diagramMode: string; deformationScale: number | null } };
  };
  expect(saved.options.defaults.diagramMode).toBe("moment");
  expect(saved.options.defaults.deformationScale).toBe(42);
});

test("right-click cancels, Draw/Edit selection and undo/redo", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const panel = page.locator("#properties-panel");

  // Draw a member.
  await selectMemberTool(page);
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");

  // Right-click has no context menu: it cancels the active tool like Esc.
  await page.mouse.click(cx + 260, cy - 140, { button: "right" });
  await expect(page.locator(".context-menu")).toHaveCount(0);
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#status-bar")).toContainText("Select tool");

  // Select the member → split at midpoint from Properties.
  await page.mouse.click(cx, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText("Selected: Member");
  await panel.getByRole("button", { name: /Split at midpoint/ }).click();
  await expect(page.locator("#status-bar")).toContainText("3 nodes · 2 members");
  // Undo via keyboard shortcut restores the single member.
  await page.keyboard.press("Control+z");
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");

  // Select the left node → set pin support in Properties.
  await page.mouse.click(cx - 160, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText("Selected: Node");
  await panel.locator('[data-prop="support-kind"]').selectOption("pin");
  await expect(page.locator("#status-bar")).toContainText("1 supports");

  // Select is the implicit default tool (no ribbon button); Move Node is the Edit tool.
  await expect(page.locator('[data-tool="select"]')).toHaveCount(0);
  await expect(page.locator('[data-tool="pan"]')).toHaveCount(0);
  await expect(page.locator('[data-tool="move"]')).toHaveCount(0);
  await expect(page.locator('[data-tool="move-node"]')).toHaveCount(1);
  await page.locator('[data-action="undo"]').click();
  await expect(page.locator("#status-bar")).toContainText("0 supports");
  await page.locator('[data-action="redo"]').click();
  await expect(page.locator("#status-bar")).toContainText("1 supports");
  await page.locator('[data-action="undo"]').click();
  await expect(page.locator("#status-bar")).toContainText("0 supports");

  // Right-click works as cancel on every tab (File here) and clears selection.
  await page.mouse.click(cx, cy);
  await expect(panel).toBeVisible();
  await page.locator('[data-tab="file"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.mouse.click(cx, cy, { button: "right" });
  await expect(page.locator(".context-menu")).toHaveCount(0);
  await expect(panel).toBeHidden();
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));

  // With a non-default tool active, right-click cancels, deselects and returns to Select.
  await selectMemberTool(page);
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(cx + 260, cy - 140, { button: "right" });
  await expect(page.locator(".context-menu")).toHaveCount(0);
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "false");
  await expect(panel).toBeHidden();

  // Leaving Draw / Edit cancels the active Member / Move Node / Delete function.
  await selectMemberTool(page);
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-tab="file"]').click();
  await page.locator('[data-tab="draw"]').click();
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "false");
  await page.locator('[data-tool="move-node"]').click();
  await expect(page.locator('[data-tool="move-node"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-tab="results"]').click();
  await page.locator('[data-tab="draw"]').click();
  await expect(page.locator('[data-tool="move-node"]')).toHaveAttribute("aria-pressed", "false");
});

test("ribbon groups, File library, tooltips and Esc returns to Select", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  const ribbon = page.locator("#ribbon-panel");

  // Materials and Sections libraries live in the File tab.
  await page.locator('[data-tab="file"]').click();
  await ribbon.locator('[data-action="materials"]').click();
  await expect(page.locator(".modal")).toContainText("Materials");
  await page.locator(".modal").getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".modal")).toBeHidden();
  await ribbon.locator('[data-action="sections"]').click();
  await expect(page.locator(".modal")).toContainText("Sections");
  await page.locator(".modal").getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".modal")).toBeHidden();

  await page.locator('[data-tab="draw"]').click();
  await expect(ribbon).not.toContainText("Select & Pan");
  await expect(ribbon.locator('[data-tool="select"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-tool="pan"]')).toHaveCount(0);
  await expect(ribbon).toContainText("Member");
  await expect(ribbon.locator('[data-prop="ribbon-default-family"]')).toBeVisible();
  await expect(ribbon.locator('[data-action="families-manager"]')).toBeVisible();
  // Support and Loads live in the Properties panel, not in the Draw/Edit ribbon.
  await expect(ribbon).not.toContainText("Support");
  await expect(ribbon).not.toContainText("Loads");
  await expect(ribbon.locator('[data-tool="support"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-tool="nodal-load"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-tool="member-load"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-prop="default-support"]')).toHaveCount(0);
  // Rigid groups are managed in the Properties panel, not the ribbon.
  await expect(ribbon).not.toContainText("Rigid Groups");
  await expect(ribbon.locator('[data-tool="rigid-add"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-tool="rigid-remove"]')).toHaveCount(0);
  await expect(ribbon).toContainText("Family");
  await expect(ribbon.locator('[data-tool="move"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-tool="move-node"]')).toHaveCount(1);
  await expect(ribbon.locator('[data-toggle="grid"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-toggle="labels"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-toggle="loads"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-toggle="snap"]')).toHaveCount(0);
  await expect(ribbon).not.toContainText("🎯 Zoom Fit");
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("title", /draw/i);

  // Properties panel appears on every tab while something is selected (and is
  // hidden with no selection); grid jump and Zoom Fit live in the viewport corner.
  await expect(page.locator("#grid-jump")).toContainText(/Grid:/);
  await expect(page.locator("#zoom-fit")).toBeVisible();
  await expect(page.locator("#properties-panel")).toBeHidden();
  await page.locator('[data-tab="file"]').click();
  await expect(page.locator("#properties-panel")).toBeHidden();
  await page.locator('[data-tab="draw"]').click();
  await expect(page.locator("#properties-panel")).toBeHidden();
  await expect(page.locator('[data-tab="solver"]')).toHaveCount(0);

  // Esc cancels the active tool and returns to the implicit Select tool.
  await selectMemberTool(page);
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('[data-tool="select"]')).toHaveCount(0);
  await expect(page.locator("#status-bar")).toContainText("Select tool");
});

test("member label selection, click selection, support editing and rigid group properties", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Draw an L-shape: horizontal member + vertical member from the right node.
  await selectMemberTool(page);
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(cx + 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy - 120, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator("#status-bar")).toContainText("3 nodes · 2 members");

  const panel = page.locator("#properties-panel");
  // Member material/section label above the midpoint selects the member.
  await page.keyboard.press("Escape"); // return to the default Select tool
  await page.mouse.click(cx, cy - 12);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  await expect(panel).not.toContainText(/\bM1\b|\bN1\b/);

  // Clicking the rigid-group circle around the right vertex selects that node.
  await page.mouse.click(cx + 160 - 12, cy - 12);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  await expect(panel.locator('[data-prop="node-x"]')).toHaveCount(1);
  await expect(panel.locator('[data-rigid-group]')).toHaveCount(1);
  // Removing one member breaks the group: a rigid group needs at least 2 members.
  await panel.locator('[data-action="rigid-remove-member"]').first().click();
  await expect(panel.locator('[data-rigid-group]')).toHaveCount(0);
  // With 2 non-rigid members, the Create rigid group button appears.
  await expect(panel.locator('[data-action="rigid-create-group"]')).toBeVisible();
  await panel.locator('[data-action="rigid-create-group"]').click();
  await expect(panel.locator('[data-rigid-group]')).toHaveCount(1);

  // Clicking a node selects it; dragging on it pans the view instead of moving it.
  await page.mouse.click(cx - 160, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  const yBefore = await panel.locator('[data-prop="node-y"]').inputValue();
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 160, cy - 40, { steps: 5 });
  await page.mouse.move(cx - 160, cy, { steps: 5 }); // pan back to the start
  await page.mouse.up();
  const yAfter = await panel.locator('[data-prop="node-y"]').inputValue();
  expect(yAfter).toBe(yBefore);

  // Supports are set in the Properties panel of the selected node.
  await page.mouse.click(cx - 160, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  await panel.locator('[data-prop="support-kind"]').selectOption("pin");
  await expect(page.locator("#status-bar")).toContainText("1 supports");
  await panel.locator('[data-prop="support-kind"]').selectOption("fixed");
  await expect(panel.locator('[data-prop="support-kind"]')).toHaveValue("fixed");
});

test("node properties list connected members with editable angles; rigid group angles are display-only", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // L-shape sharing the right node.
  await selectMemberTool(page);
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(cx + 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy - 120, { steps: 5 });
  await page.mouse.up();

  // Select the shared node.
  await page.keyboard.press("Escape");
  await page.mouse.click(cx + 160 - 12, cy - 12);
  const panel = page.locator("#properties-panel");
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  await expect(panel).toContainText("Connected members");
  await expect(panel.locator("[data-connected-member]")).toHaveCount(2);

  // Connected-member angles and lengths are always editable inputs, even inside a rigid group.
  await expect(panel.locator('input[data-prop="connected-member-angle"]')).toHaveCount(2);
  await expect(panel.locator('input[data-prop="connected-member-length"]')).toHaveCount(2);
  // Rigid-group angles are display-only spans (never editable).
  await expect(panel.locator('input[data-prop="rigid-group-angle"]')).toHaveCount(0);
  await expect(panel.locator('[data-prop="rigid-group-angle"]')).toHaveCount(2);
  await expect(panel.locator('[data-prop="rigid-group-angle"]').first()).toHaveJSProperty(
    "tagName",
    "SPAN",
  );

  // Editing a connected-member angle rotates (moves) that member around the node.
  const angleInput = panel.locator('input[data-prop="connected-member-angle"]').first();
  await angleInput.fill("0");
  await angleInput.press("Enter");
  await expect(panel.locator('input[data-prop="connected-member-angle"]').first()).toHaveValue("0");

  // Breaking the rigid group keeps the connected-member angles editable and
  // reveals the Create rigid group button (2 non-rigid members).
  await panel.locator('[data-action="rigid-break-all"]').click();
  await expect(panel.locator("[data-rigid-group]")).toHaveCount(0);
  await expect(panel.locator('input[data-prop="connected-member-angle"]')).toHaveCount(2);
  await expect(panel.locator('[data-action="rigid-create-group"]')).toBeVisible();
});

test("Member tool supports click-click drawing and Esc cancels", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  const panel = page.locator("#properties-panel");

  // First click sets the start point; nothing is drawn yet.
  await selectMemberTool(page);
  await expect(page.locator("#status-bar")).toContainText("Member:");
  await page.mouse.click(cx - 160, cy);
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#status-bar")).toContainText("0 nodes · 0 members");
  await page.mouse.move(cx, cy, { steps: 3 });
  await expect(page.locator("#status-bar")).toContainText("0 nodes · 0 members");

  // Second click sets the end point and draws the member between the two clicks.
  await page.mouse.click(cx + 160, cy);
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");

  // Starting a second member and pressing Esc cancels it without drawing.
  await page.mouse.click(cx, cy - 120);
  await page.mouse.move(cx, cy + 120, { steps: 3 });
  await page.keyboard.press("Escape");
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "false");

  // Esc returned to the default Select tool, so clicking the member selects it.
  await page.mouse.click(cx, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
});

test("clicking the active function again returns to Select", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();

  // New projects have no families yet; define one so the Member tool can activate.
  await page.locator("#ribbon-panel").locator('[data-action="families-manager"]').click();
  const familiesModal = page.locator(".modal");
  await familiesModal.locator('[data-action="add-family"]').click();
  await familiesModal.getByRole("button", { name: "Done" }).click();
  await expect(familiesModal).toBeHidden();

  for (const tool of ["member", "move-node", "delete"]) {
    const button = page.locator(`[data-tool="${tool}"]`);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#status-bar")).toContainText("Select tool");
  }
});

test("new project has no families and Member opens Families Manager automatically", async ({
  page,
}) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  const ribbon = page.locator("#ribbon-panel");
  const modal = page.locator(".modal");

  // New projects have no families, so the default family selector is disabled.
  await expect(ribbon.locator('[data-prop="ribbon-default-family"]')).toBeDisabled();
  await expect(ribbon.locator('[data-prop="ribbon-default-family"]')).toContainText(
    "No families yet",
  );
  await expect(ribbon.locator('[data-prop="ribbon-member-rigid-both-ends"]')).toBeChecked();

  // Selecting Member opens the Families Manager. Closing it without a family
  // deactivates the Member function (stays on Select).
  await page.locator('[data-tool="member"]').click();
  await expect(modal).toBeVisible();
  await expect(modal).toContainText("Families Manager");
  await modal.getByRole("button", { name: "Done" }).click();
  await expect(modal).toBeHidden();
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#status-bar")).toContainText("Member tool needs a family");

  // Defining a family preselects it as default and activates the Member tool.
  await page.locator('[data-tool="member"]').click();
  await expect(modal).toBeVisible();
  await modal.locator('[data-action="add-family"]').click();
  await modal.getByRole("button", { name: "Done" }).click();
  await expect(modal).toBeHidden();
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");
  await expect(ribbon.locator('[data-prop="ribbon-default-family"]')).toBeEnabled();
  await expect(ribbon.locator('[data-prop="ribbon-default-family"]')).toHaveValue("family-1");
});

test("member defaults for new members are saved in project options", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await selectMemberTool(page);
  await page.keyboard.press("Escape");

  // Uncheck the rigid-both-ends checkbox and save the project.
  const ribbon = page.locator("#ribbon-panel");
  const rigidCheckbox = ribbon.locator('[data-prop="ribbon-member-rigid-both-ends"]');
  await rigidCheckbox.uncheck();
  await expect(rigidCheckbox).not.toBeChecked();

  await page.locator('[data-tab="file"]').click();
  const downloadPromise = page.waitForEvent("download");
  await ribbon.getByRole("button", { name: /💾 Save/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error("Save download has no path");
  const saved = JSON.parse(await readFile(path, "utf8")) as {
    options: {
      defaults: {
        defaultFamilyId: string | null;
        memberRigidBothEnds: boolean;
        diagramMode: string;
        deformationScale: number | null;
      };
    };
  };
  expect(saved.options.defaults).toEqual({
    defaultFamilyId: "family-1",
    memberRigidBothEnds: false,
    diagramMode: "deformed",
    deformationScale: null,
  });

  // Loading the file restores the saved checkbox state and default family.
  const chooserPromise = page.waitForEvent("filechooser");
  await ribbon.getByRole("button", { name: /📂 Load/ }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: "defaults.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await page.locator('[data-tab="draw"]').click();
  await expect(ribbon.locator('[data-prop="ribbon-member-rigid-both-ends"]')).not.toBeChecked();
  await expect(ribbon.locator('[data-prop="ribbon-default-family"]')).toHaveValue("family-1");
});

test("Delete tool deletes immediately and selection works on every tab", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  const drawMember = async () => {
    await selectMemberTool(page);
    await page.mouse.move(cx - 160, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 160, cy, { steps: 5 });
    await page.mouse.up();
  };
  const panel = page.locator("#properties-panel");

  await drawMember();
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");

  // Selection and the properties panel work on every tab.
  await page.keyboard.press("Escape");
  await page.mouse.click(cx, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  await page.locator('[data-tab="file"]').click();
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  await page.mouse.click(cx, cy);
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);

  // Delete with a selection removes it immediately and does not activate Delete mode.
  await page.locator('[data-tab="draw"]').click();
  await page.mouse.click(cx, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  await page.locator("#ribbon-panel").getByRole("button", { name: /Delete/ }).click();
  await expect(page.locator("#status-bar")).toContainText("0 nodes · 0 members");
  await expect(page.locator('[data-tool="select"]')).toHaveCount(0);
  await expect(page.locator('[data-tool="delete"]')).toHaveAttribute("aria-pressed", "false");

  // With nothing selected, Delete becomes an operation: clicking a member deletes it.
  await drawMember();
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");
  await page.locator('[data-tool="delete"]').click();
  await expect(page.locator('[data-tool="delete"]')).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(cx, cy);
  await expect(page.locator("#status-bar")).toContainText("0 nodes · 0 members");

  // Clicking empty space is an invalid target for Delete: stay in Delete mode.
  await page.mouse.click(cx + 260, cy - 140);
  await expect(page.locator('[data-tool="delete"]')).toHaveAttribute("aria-pressed", "true");
  // Esc returns to the default Select tool.
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-tool="delete"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#status-bar")).toContainText("Select tool");
});

test("properties panel, load selection and support editing", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // No properties panel when nothing is selected.
  const panel = page.locator("#properties-panel");
  await expect(panel).toBeHidden();

  // Draw a member and select it → panel switches to selected-member mode.
  await selectMemberTool(page);
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await page.mouse.click(cx, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  await expect(panel.locator('[data-prop="member-family"]')).toHaveValue("family-1");
  await expect(panel.locator('[data-prop="member-material"]')).toHaveText("S235");
  await expect(panel.locator('[data-prop="member-section"]')).toHaveText("HEA 200");

  // Editing the family's section updates every member using it automatically.
  await page.locator("#ribbon-panel").locator('[data-action="families-manager"]').click();
  const familiesModal = page.locator(".modal");
  await familiesModal
    .locator('[data-family-id="family-1"]')
    .locator('[data-action="edit-family"]')
    .click();
  await familiesModal.locator('[data-prop="family-section"]').selectOption("HEA300");
  await familiesModal.getByRole("button", { name: /Save changes/ }).click();
  await familiesModal.getByRole("button", { name: "Done" }).click();
  await expect(familiesModal).toBeHidden();
  await expect(panel.locator('[data-prop="member-section"]')).toHaveText("HEA 300");
  // The panel is refreshed from the same selection, so select the member again.
  await page.mouse.click(cx, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  await expect(panel.locator('[data-prop="member-section"]')).toHaveText("HEA 300");

  // Add a member load in the Properties panel (10 kN/m downward, default -90°).
  await panel.locator('[data-prop="member-load-magnitude"]').fill("10");
  await panel.locator('[data-prop="member-load-magnitude"]').press("Enter");
  await expect(panel.locator('[data-prop="member-load-magnitude"]')).toHaveValue("10");
  await expect(panel.locator('[data-prop="member-load-angle"]')).toHaveValue("-90");

  // Clicking inside the transparent UDL rectangle selects the member, keeping its load editable.
  await page.mouse.click(cx, cy - 12);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  await expect(panel.locator('[data-prop="member-load-magnitude"]')).toHaveValue("10");
  await expect(panel.locator('[data-prop="member-load-angle"]')).toHaveValue("-90");
  await panel.locator('[data-prop="member-load-magnitude"]').fill("20");
  await panel.locator('[data-prop="member-load-magnitude"]').press("Enter");
  await expect(panel.locator('[data-prop="member-load-magnitude"]')).toHaveValue("20");
  // A zero magnitude removes the member load, while the member stays selected.
  await panel.locator('[data-prop="member-load-magnitude"]').fill("0");
  await panel.locator('[data-prop="member-load-magnitude"]').press("Enter");
  await expect(panel.locator('[data-prop="member-load-magnitude"]')).toHaveValue("0");

  // Add a pin support in the left node's Properties.
  await page.mouse.click(cx - 160, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  await panel.locator('[data-prop="support-kind"]').selectOption("pin");
  await expect(page.locator("#status-bar")).toContainText("1 supports");

  // Dragging on the support symbol pans the view (net-zero pan here) and never
  // moves the support or node.
  await page.mouse.move(cx - 160, cy + 20);
  await page.mouse.down();
  await page.mouse.move(cx - 120, cy + 60, { steps: 4 });
  await page.mouse.move(cx - 160, cy + 20, { steps: 4 });
  await page.mouse.up();
  await page.mouse.click(cx - 160, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  await expect(panel.locator('[data-prop="support-kind"]')).toHaveValue("pin");
  await page.mouse.click(cx + 160, cy);
  await expect(panel.locator('[data-prop="support-kind"]')).toHaveValue("none");

  // Right-clicking never opens a context menu: it cancels like Esc and clears selection.
  await page.mouse.click(cx + 260, cy - 140, { button: "right" });
  await expect(page.locator(".context-menu")).toHaveCount(0);
  await expect(panel).toBeHidden();
});

test("File menu Families & Materials summary dialog shows lengths and masses", async ({ page }) => {
  await page.goto("/");
  const welcome = page.locator(".modal");
  await welcome.locator('[data-action="welcome-example"]').click();
  const exampleModal = page.locator(".modal");
  await exampleModal.locator('[data-action="example-simply-supported-beam"]').click();
  await expect(exampleModal).toBeHidden();

  await page.locator('[data-tab="file"]').click();
  await page.locator("#ribbon-panel").locator('[data-action="quantities"]').click();
  const summaryModal = page.locator(".modal");
  await expect(summaryModal).toBeVisible();
  await expect(summaryModal).toContainText("Families & Materials Summary");
  await expect(summaryModal).toContainText("By family");
  // Single 4 m HEA 200 / S235 member: 7850 × 5.38e-3 × 4 = 168.93 kg.
  const familyRow = summaryModal.locator('[data-family-id="family-1"]');
  await expect(familyRow).toContainText("S235 · HEA 200");
  await expect(familyRow.locator('[data-family-swatch="family-1"]')).toBeVisible();
  await expect(familyRow).toHaveAttribute("data-family-color", "#1e293b");
  await expect(familyRow).toContainText("168.93 kg");
  await expect(summaryModal.locator('[data-prop="takeoff-total-length"]')).toHaveText("400.000 cm");
  await expect(summaryModal.locator('[data-prop="takeoff-total-mass"]')).toHaveText("168.93 kg");
  // Per-material breakdown: material name, member count and total mass only.
  await expect(summaryModal).toContainText("By material");
  const materialRow = summaryModal.locator('[data-material-summary-id="steel-S235"]');
  await expect(materialRow).toContainText("S235");
  await expect(materialRow.locator("td").nth(1)).toHaveText("1");
  await expect(materialRow.locator('[data-prop="takeoff-material-mass"]')).toHaveText("168.93 kg");
  await summaryModal.getByRole("button", { name: "Done" }).click();
  await expect(summaryModal).toBeHidden();
});

test("member mass is shown in properties and empty-canvas drag pans in Select mode", async ({
  page,
}) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Draw a 4 m horizontal member (default camera scale is 80 px/m).
  await selectMemberTool(page);
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await page.mouse.click(cx, cy);

  const panel = page.locator("#properties-panel");
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  // HEA200 (A = 5.38e-3 m²) × S235 (7850 kg/m³) × 4 m = 168.93 kg.
  await expect(panel.locator('[data-prop="member-mass"]')).toHaveText("168.93 kg");

  // Dragging empty canvas in Select mode pans the view instead of only clearing.
  await page.mouse.move(cx + 250, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 130, cy, { steps: 6 });
  await page.mouse.up();
  // The pan moved the content 120 px to the left: the old right end is now
  // empty canvas, while the member's new midpoint sits at cx - 120.
  await page.mouse.click(cx + 160, cy);
  await expect(panel).toBeHidden();
  await page.mouse.click(cx - 120, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
});


test("library dialogs mark used items, allow editing built-ins and keep customized items on save", async ({
  page,
}) => {
  await page.goto("/");
  const welcome = page.locator(".modal");
  await welcome.locator('[data-action="welcome-example"]').click();
  const exampleModal = page.locator(".modal");
  await exampleModal.locator('[data-action="example-simply-supported-beam"]').click();
  await expect(exampleModal).toBeHidden();

  await page.locator('[data-tab="file"]').click();
  await page.locator("#ribbon-panel").locator('[data-action="materials"]').click();
  const modal = page.locator(".modal");
  await expect(modal).toBeVisible();

  // S235 is used by the beam, S355/S420 are not.
  await expect(modal.locator('[data-material-id="steel-S235"]')).toHaveAttribute("data-used", "true");
  await expect(modal.locator('[data-material-id="steel-S235"]')).toContainText("used");
  await expect(modal.locator('[data-material-id="steel-S355"]')).toHaveAttribute("data-used", "false");
  await expect(modal.locator('[data-material-id="steel-S355"]')).toHaveAttribute("data-origin", "builtin");

  // Edit the used built-in S235 → customized project override.
  await modal.locator('[data-material-id="steel-S235"]').locator('[data-action="edit-material"]').click();
  await expect(modal.locator('[data-prop="material-E"]')).toHaveValue("210000");
  await modal.locator('[data-prop="material-E"]').fill("200000");
  await modal.getByRole("button", { name: /Save changes/ }).click();
  await expect(modal.locator('[data-material-id="steel-S235"]')).toHaveAttribute("data-origin", "customized");
  await expect(modal.locator('[data-material-id="steel-S235"]')).toContainText("customized");
  await expect(
    modal.locator('[data-material-id="steel-S235"]').locator('[data-action="reset-material"]'),
  ).toBeVisible();

  // Also customize an unused built-in S355 → it must persist in the saved file.
  await modal.locator('[data-material-id="steel-S355"]').locator('[data-action="edit-material"]').click();
  await modal.locator('[data-prop="material-E"]').fill("200000");
  await modal.getByRole("button", { name: /Save changes/ }).click();
  await expect(modal.locator('[data-material-id="steel-S355"]')).toHaveAttribute("data-origin", "customized");
  await modal.getByRole("button", { name: "Done" }).click();
  await expect(modal).toBeHidden();

  // Sections dialog marks the used HEA 200 and lets the user edit it.
  await page.locator("#ribbon-panel").locator('[data-action="sections"]').click();
  const sectionsModal = page.locator(".modal");
  await expect(sectionsModal.locator('[data-section-id="HEA200"]')).toHaveAttribute("data-used", "true");
  await expect(sectionsModal.locator('[data-section-id="HEA200"]')).toContainText("used");
  await expect(sectionsModal.locator('[data-section-id="RHS100x100x5"]')).toHaveAttribute("data-used", "false");
  await sectionsModal.locator('[data-section-id="HEA200"]').locator('[data-action="edit-section"]').click();
  await sectionsModal.locator('[data-prop="section-Wz"]').fill("400");
  await sectionsModal.getByRole("button", { name: /Save changes/ }).click();
  await expect(sectionsModal.locator('[data-section-id="HEA200"]')).toHaveAttribute("data-origin", "customized");
  await sectionsModal.getByRole("button", { name: "Done" }).click();
  await expect(sectionsModal).toBeHidden();

  // Saving embeds used built-ins and keeps customized project items, but skips
  // unused unmodified built-ins.
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#ribbon-panel").getByRole("button", { name: /💾 Save/ }).click();
  const download = await downloadPromise;
  const path = await download.path();
  if (!path) throw new Error("Save download has no path");
  const saved = JSON.parse(await readFile(path, "utf8")) as {
    materials: { id: string; E: number }[];
    sectionTypes: { id: string }[];
    families: { id: string; materialId: string; sectionTypeId: string; color: string }[];
  };
  const materialIds = saved.materials.map((m) => m.id);
  expect(materialIds).toContain("steel-S235");
  expect(materialIds).toContain("steel-S355");
  expect(saved.materials.find((m) => m.id === "steel-S235")?.E).toBe(200e9);
  expect(materialIds).not.toContain("steel-S420");
  expect(saved.sectionTypes.map((s) => s.id)).toContain("HEA200");
  expect(saved.sectionTypes.map((s) => s.id)).not.toContain("RHS100x100x5");
  expect(saved.families).toEqual([
    { id: "family-1", materialId: "steel-S235", sectionTypeId: "HEA200", color: "#1e293b" },
  ]);
});

test("File menu imports materials, sections and families from another project file", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="file"]').click();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.locator("#ribbon-panel").locator('[data-action="import-library"]').click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: "other.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 1,
        name: "Other project",
        nodes: [],
        members: [],
        materials: [
          {
            id: "custom-material-1",
            name: "ImportedMat",
            standard: "custom",
            E: 1e11,
            fy: 2e8,
            density: 1500,
          },
        ],
        sectionTypes: [
          {
            id: "custom-section-1",
            name: "ImportedSec",
            shape: "RECT",
            A: 0.1,
            Iz: 1e-4,
            Wz: 1e-3,
            dimensions: { b: 0.2, h: 0.5 },
          },
        ],
        families: [
          {
            id: "custom-family-1",
            materialId: "custom-material-1",
            sectionTypeId: "custom-section-1",
            color: "#1d4ed8",
            name: "Imported Family",
          },
        ],
      }),
    ),
  });

  await expect(page.locator("#status-bar")).toContainText(
    "Imported 1 material(s), 1 section(s) and 1 family(ies) from other.json",
  );

  await page.locator("#ribbon-panel").locator('[data-action="materials"]').click();
  const materialsModal = page.locator(".modal");
  await expect(materialsModal.locator('[data-material-id="custom-material-1"]')).toContainText(
    "ImportedMat",
  );
  await expect(materialsModal.locator('[data-material-id="custom-material-1"]')).toHaveAttribute(
    "data-origin",
    "custom",
  );
  await materialsModal.getByRole("button", { name: "Done" }).click();
  await expect(materialsModal).toBeHidden();

  await page.locator("#ribbon-panel").locator('[data-action="sections"]').click();
  const sectionsModal = page.locator(".modal");
  await expect(sectionsModal.locator('[data-section-id="custom-section-1"]')).toContainText(
    "ImportedSec",
  );
  await sectionsModal.getByRole("button", { name: "Done" }).click();
  await expect(sectionsModal).toBeHidden();

  // Families are imported too; the Families Manager lives in the Draw/Edit tab.
  await page.locator('[data-tab="draw"]').click();
  await page.locator("#ribbon-panel").locator('[data-action="families-manager"]').click();
  const familiesModal = page.locator(".modal");
  await expect(familiesModal.locator('[data-family-id="custom-family-1"]')).toContainText(
    "Imported Family",
  );
  await expect(familiesModal.locator('[data-family-id="custom-family-1"]')).toHaveAttribute(
    "data-family-color",
    "#1d4ed8",
  );
  await familiesModal.getByRole("button", { name: "Done" }).click();
  await expect(familiesModal).toBeHidden();
});

test("Move Node tool moves a selected node by click and merges nodes", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const panel = page.locator("#properties-panel");
  const status = page.locator("#status-bar");

  // Draw a horizontal member between two grid points.
  await selectMemberTool(page);
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await expect(status).toContainText("2 nodes · 1 members");

  // Select the left node, then move it by clicking a destination with Move Node.
  await page.keyboard.press("Escape");
  await page.mouse.click(cx - 160, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  await page.locator('[data-tool="move-node"]').click();
  await expect(page.locator('[data-tool="move-node"]')).toHaveAttribute("aria-pressed", "true");
  await expect(status).toContainText("Move node: click the destination point");
  await page.mouse.click(cx - 160, cy - 80);
  await expect(status).toContainText("Node moved");
  // The Move Node tool stays active after moving a node.
  await expect(page.locator('[data-tool="move-node"]')).toHaveAttribute("aria-pressed", "true");
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  await expect(panel.locator('[data-prop="node-x"]')).toHaveValue("-200");
  await expect(panel.locator('[data-prop="node-y"]')).toHaveValue("100");
  const xValue = await panel.locator('[data-prop="node-x"]').inputValue();
  const yValue = await panel.locator('[data-prop="node-y"]').inputValue();
  expect(xValue.length).toBeLessThan(12);
  expect(yValue.length).toBeLessThan(12);

  // Undo restores the node position.
  await page.keyboard.press("Control+z");
  await expect(status).toContainText("2 nodes · 1 members");

  // Without a selection: click a node to move, then click the other node to merge.
  await page.keyboard.press("Escape");
  await page.locator('[data-tool="move-node"]').click();
  await expect(status).toContainText("Move node: click a node to move");
  await page.mouse.click(cx + 160, cy);
  await expect(status).toContainText("Move node: click the destination point");
  await page.mouse.click(cx - 160, cy);
  await expect(status).toContainText("1 nodes");
  await expect(status).toContainText("0 members");
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
});

test("dragging on a node pans the view instead of moving the node", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const panel = page.locator("#properties-panel");
  const status = page.locator("#status-bar");

  await selectMemberTool(page);
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await expect(status).toContainText("2 nodes · 1 members");

  await page.keyboard.press("Escape");
  // Drag starting on the right node: the view pans 60 px left and the model is unchanged.
  await page.mouse.move(cx + 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 100, cy, { steps: 6 });
  await page.mouse.up();
  await expect(status).toContainText("2 nodes · 1 members");
  // The old right-node position is now empty canvas (click clears the selection).
  await page.mouse.click(cx + 160, cy);
  await expect(panel).toBeHidden();
  // The member midpoint moved 60 px left and is still selectable.
  await page.mouse.click(cx - 60, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
});

