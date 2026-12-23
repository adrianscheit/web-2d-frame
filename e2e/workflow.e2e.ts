import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

/** Dismiss the startup welcome dialog with its close button. */
async function dismissWelcome(page: Page): Promise<void> {
  const welcome = page.locator(".modal");
  await expect(welcome).toBeVisible();
  await welcome.getByRole("button", { name: "Close dialog" }).click();
  await expect(welcome).toBeHidden();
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
        members: [
          { id: "M1", nodeI: "N1", nodeJ: "N2", materialId: "steel-S235", sectionTypeId: "HEA200" },
        ],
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

  await page.locator('[data-tool="member"]').click();
  await page.mouse.move(cx - halfSpan, cy);
  await page.mouse.down();
  await page.mouse.move(cx + halfSpan, cy, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");

  // Pin at the left node, roller at the right node.
  await page.locator('[data-tool="support"]').click();
  await page.mouse.click(cx - halfSpan, cy);
  await page.locator('[data-prop="default-support"]').selectOption("roller");
  await page.mouse.click(cx + halfSpan, cy);

  // Member load on the member (10 kN/m downward from the top, default -90°).
  await page.locator('[data-tool="member-load"]').click();
  await page.mouse.click(cx, cy);
  const loadModal = page.locator(".modal");
  await expect(loadModal).toBeVisible();
  await expect(loadModal.locator('[data-prop="member-load-angle"]')).toHaveValue("-90");
  await loadModal.locator('[data-prop="member-load-magnitude"]').fill("10");
  await loadModal.getByRole("button", { name: /Save load/ }).click();
  await expect(loadModal).toBeHidden();
  // The active tool stays active across tabs; return to Select before inspecting.
  await page.keyboard.press("Escape");

  // Solve (Solver and Results are merged into one tab).
  await page.locator('[data-tab="results"]').click();
  await page.getByRole("button", { name: /Run Solver/ }).click();

  // Results view is active; no save prompt is shown.
  await expect(page.locator(".ribbon__tab.is-active")).toContainText("Results", {
    timeout: 10_000,
  });
  await expect(page.locator(".modal")).toHaveCount(0);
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

  // Dragging a node moves it (in Results this asks before clearing results).
  const midY = resultBox.y + resultBox.height / 2;
  await page.mouse.move(rightNodeX, midY);
  await page.mouse.down();
  await page.mouse.move(rightNodeX - 30, midY, { steps: 4 });
  await page.mouse.up();
  const moveConfirm = page.locator(".modal");
  await expect(moveConfirm).toContainText(/Clear results/i);
  await moveConfirm.getByRole("button", { name: "Cancel" }).click();
  await expect(moveConfirm).toBeHidden();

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
    members: [
      {
        id: "M1",
        nodeI: "N1",
        nodeJ: "N2",
        materialId: "steel-S235",
        sectionTypeId: "HEA200",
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

test("context menu, Draw/Edit selection and undo/redo", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Draw a member.
  await page.locator('[data-tool="member"]').click();
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");

  // Right-click the member → context menu → split at midpoint.
  await page.mouse.click(cx, cy, { button: "right" });
  const menu = page.locator(".context-menu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Delete member");
  await menu.getByRole("menuitem", { name: /Split member here/ }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator("#status-bar")).toContainText("3 nodes · 2 members");

  // Undo via keyboard shortcut restores the single member.
  await page.keyboard.press("Control+z");
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");

  // Right-click a node → set pin support.
  await page.mouse.click(cx - 160, cy, { button: "right" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: /Set pin support/ }).click();
  await expect(menu).toBeHidden();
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

  // The context menu is the same on every tab (File here) and never offers Zoom fit.
  await page.locator('[data-tab="file"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.mouse.click(cx, cy, { button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Delete member");
  await expect(menu).not.toContainText("Zoom fit");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));

  // Right-click a node → "Draw member from here" starts the member at that node.
  await page.mouse.click(cx - 160, cy, { button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu).not.toContainText("Undo");
  await expect(menu).not.toContainText("Redo");
  await menu.getByRole("menuitem", { name: /Draw member from here/ }).click();
  await expect(menu).toBeHidden();
  await page.mouse.move(cx + 160, cy - 120, { steps: 4 });
  await page.mouse.click(cx + 160, cy - 120);
  await expect(page.locator("#status-bar")).toContainText("3 nodes · 2 members");

  // With a non-default tool active, the context menu starts with Cancel (Esc),
  // which cancels, deselects and returns to Select like pressing Esc.
  await page.keyboard.press("Escape");
  await page.locator('[data-tool="member"]').click();
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(cx + 260, cy - 140, { button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu.locator(".context-menu__item").first()).toContainText("Cancel (Esc)");
  await expect(menu).not.toContainText("Add node here");
  await menu.getByRole("menuitem", { name: /Cancel \(Esc\)/ }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#properties-panel")).toBeHidden();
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
  await expect(ribbon.locator('[data-prop="ribbon-default-material"]')).toBeVisible();
  await expect(ribbon.locator('[data-prop="ribbon-default-section"]')).toBeVisible();
  await expect(ribbon).toContainText("Support");
  await expect(ribbon).toContainText("Loads");
  // Rigid groups are managed in the Properties panel, not the ribbon.
  await expect(ribbon).not.toContainText("Rigid Groups");
  await expect(ribbon.locator('[data-tool="rigid-add"]')).toHaveCount(0);
  await expect(ribbon.locator('[data-tool="rigid-remove"]')).toHaveCount(0);
  await expect(ribbon).not.toContainText("Family");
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
  await page.locator('[data-tool="member"]').click();
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-tool="member"]')).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('[data-tool="select"]')).toHaveCount(0);
  await expect(page.locator("#status-bar")).toContainText("Select tool");
});

test("member label selection, node drag, support editing and rigid group properties", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Draw an L-shape: horizontal member + vertical member from the right node.
  await page.locator('[data-tool="member"]').click();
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

  // With a member selected, clicking Member Load opens its dialog immediately.
  await page.locator('[data-tool="member-load"]').click();
  const loadModal = page.locator(".modal");
  await expect(loadModal).toBeVisible();
  await expect(loadModal.locator('[data-prop="member-load-angle"]')).toHaveValue("-90");
  await loadModal.getByRole("button", { name: "Cancel" }).click();
  await expect(loadModal).toBeHidden();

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

  // Nodes move by default in Select.
  await page.mouse.click(cx - 160, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
  const yBefore = await panel.locator('[data-prop="node-y"]').inputValue();
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 160, cy - 40, { steps: 5 });
  await page.mouse.up();
  const yAfter = await panel.locator('[data-prop="node-y"]').inputValue();
  expect(yAfter).not.toBe(yBefore);

  // Support is selectable through its node and its type is editable in Properties.
  await page.locator('[data-tool="support"]').click();
  await page.mouse.click(cx - 160, cy - 40);
  await expect(page.locator("#status-bar")).toContainText("1 supports");
  await page.keyboard.press("Escape");
  await page.mouse.click(cx - 160, cy - 40 + 16);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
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
  await page.locator('[data-tool="member"]').click();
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
  await page.locator('[data-tool="member"]').click();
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

  for (const tool of ["member", "support", "nodal-load", "member-load", "move-node", "delete"]) {
    const button = page.locator(`[data-tool="${tool}"]`);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#status-bar")).toContainText("Select tool");
  }
});

test("Support tool places supports on existing nodes and creates new nodes on empty space", async ({ page }) => {
  await page.goto("/");
  await dismissWelcome(page);
  await page.locator('[data-tab="draw"]').click();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  const box = await page.locator("#viewport").boundingBox();
  if (!box) throw new Error("Canvas has no bounding box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Draw a member first.
  await page.locator('[data-tool="member"]').click();
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator("#status-bar")).toContainText("2 nodes · 1 members");

  // Clicking empty space with the Support tool creates a new node with the support.
  await page.locator('[data-tool="support"]').click();
  await page.mouse.click(cx + 260, cy - 140);
  await expect(page.locator("#status-bar")).toContainText("3 nodes · 1 members · 1 supports");
  await expect(page.locator('[data-tool="support"]')).toHaveAttribute("aria-pressed", "true");

  // Clicking an existing node places the support on that node without adding a node.
  await page.mouse.click(cx - 160, cy);
  await expect(page.locator("#status-bar")).toContainText("3 nodes · 1 members · 2 supports");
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
    await page.locator('[data-tool="member"]').click();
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

test("properties panel, load selection and movable support", async ({ page }) => {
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
  await page.locator('[data-tool="member"]').click();
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await page.mouse.click(cx, cy);
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Member/);
  await expect(panel.locator('[data-prop="member-material"]')).toHaveValue("steel-S235");
  await expect(panel.locator('[data-prop="member-section"]')).toHaveValue("HEA200");
  await panel.locator('[data-prop="member-section"]').selectOption("HEA300");
  await expect(panel.locator('[data-prop="member-section"]')).toHaveValue("HEA300");

  // Add a member load, then select the load by clicking its rectangle.
  await page.locator('[data-tool="member-load"]').click();
  await page.mouse.click(cx, cy);
  const loadModal = page.locator(".modal");
  await expect(loadModal).toBeVisible();
  await loadModal.locator('[data-prop="member-load-magnitude"]').fill("10");
  await loadModal.getByRole("button", { name: /Save load/ }).click();
  await expect(loadModal).toBeHidden();

  // Opening the load dialog from a selected member leaves the default Select tool active.
  await page.mouse.click(cx, cy - 12); // inside the transparent UDL rectangle selects the member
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

  // Add a pin support, then drag the support symbol to the right node in Select.
  await page.locator('[data-tool="support"]').click();
  await page.mouse.click(cx - 160, cy);
  await expect(page.locator("#status-bar")).toContainText("1 supports");
  await page.keyboard.press("Escape");
  await page.mouse.move(cx - 160, cy + 20); // support symbol below the left node
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator("#status-bar")).toContainText("1 supports");

  // Right-click right node → support is there (Remove support available).
  const menu = page.locator(".context-menu");
  await page.mouse.click(cx + 160, cy, { button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Remove support");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  // Right-click left node → no support there.
  await page.mouse.click(cx - 160, cy, { button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu).not.toContainText("Remove support");
  await page.keyboard.press("Escape");

  // Right-click empty space → only "Draw member from here" (no add-element entries).
  await page.mouse.click(cx + 260, cy - 140, { button: "right" });
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Draw member from here");
  await expect(menu).not.toContainText("Add pin support here");
  await expect(menu).not.toContainText("Add roller support here");
  await expect(menu).not.toContainText("Add fixed support here");
  await expect(menu).not.toContainText("Add nodal load here");
  await expect(menu).not.toContainText("Add node here");
  await expect(menu).not.toContainText("Undo");
  await expect(menu).not.toContainText("Redo");
  await page.keyboard.press("Escape");
});

test("File menu Materials & Sections summary dialog shows lengths and masses", async ({ page }) => {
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
  await expect(summaryModal).toContainText("Materials & Sections Summary");
  // Single 4 m HEA 200 / S235 member: 7850 × 5.38e-3 × 4 = 168.93 kg.
  await expect(summaryModal.locator('[data-section-id="HEA200"][data-material-id="steel-S235"]')).toContainText(
    "168.93 kg",
  );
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
  await page.locator('[data-tool="member"]').click();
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
  };
  const materialIds = saved.materials.map((m) => m.id);
  expect(materialIds).toContain("steel-S235");
  expect(materialIds).toContain("steel-S355");
  expect(saved.materials.find((m) => m.id === "steel-S235")?.E).toBe(200e9);
  expect(materialIds).not.toContain("steel-S420");
  expect(saved.sectionTypes.map((s) => s.id)).toContain("HEA200");
  expect(saved.sectionTypes.map((s) => s.id)).not.toContain("RHS100x100x5");
});

test("File menu imports materials and sections from another project file", async ({ page }) => {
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
      }),
    ),
  });

  await expect(page.locator("#status-bar")).toContainText(
    "Imported 1 material(s) and 1 section(s) from other.json",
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
  await page.locator('[data-tool="member"]').click();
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
  await expect(page.locator('[data-tool="move-node"]')).toHaveAttribute("aria-pressed", "false");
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

test("drag and drop onto another node merges nodes and keeps selection", async ({ page }) => {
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

  await page.locator('[data-tool="member"]').click();
  await page.mouse.move(cx - 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy, { steps: 5 });
  await page.mouse.up();
  await expect(status).toContainText("2 nodes · 1 members");

  await page.keyboard.press("Escape");
  // Drag the right node onto the left node: they merge and the dragged node
  // (still selected) survives.
  await page.mouse.move(cx + 160, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 160, cy, { steps: 8 });
  await page.mouse.up();
  await expect(status).toContainText("1 nodes");
  await expect(status).toContainText("0 members");
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-prop-badge="selected"]')).toContainText(/Selected: Node/);
});

