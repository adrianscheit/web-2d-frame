import { describe, expect, test } from "bun:test";
import { validateProject } from "../validator/validator.ts";
import { addMember, addNode, addSupport, makeProject, simplySupportedBeam } from "../../test/fixtures.ts";

describe("validateProject", () => {
  test("accepts a valid simply supported beam", () => {
    const report = validateProject(simplySupportedBeam(4));
    expect(report.isValid).toBe(true);
    expect(report.errors).toHaveLength(0);
  });

  test("flags a dangling member end as a warning", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 8, 0);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addSupport(p, "n1", "fixed");
    // n3 is a free end (dangling), n2 is an interior node.
    const report = validateProject(p);
    expect(report.warnings.some((w) => w.code === "dangling-end" && w.nodeId === "n3")).toBe(true);
  });

  test("flags missing supports as an error", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addMember(p, "m1", "n1", "n2");
    const report = validateProject(p);
    expect(report.errors.some((e) => e.code === "no-supports")).toBe(true);
    expect(report.isValid).toBe(false);
  });

  test("flags an unsupported island", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 0, 5);
    addNode(p, "n4", 4, 5);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n3", "n4");
    addSupport(p, "n1", "fixed");
    const report = validateProject(p);
    expect(report.errors.some((e) => e.code === "unsupported-island")).toBe(true);
  });

  test("flags missing family and family material/section references", () => {
    const p = simplySupportedBeam(4);
    p.members[0]!.familyId = "missing-family";
    let report = validateProject(p);
    expect(report.errors.some((e) => e.code === "member-missing-family")).toBe(true);

    p.members[0]!.familyId = p.families[0]!.id;
    p.families[0]!.materialId = "missing-material";
    p.families[0]!.sectionTypeId = "missing-section";
    report = validateProject(p);
    expect(report.errors.some((e) => e.code === "family-missing-material")).toBe(true);
    expect(report.errors.some((e) => e.code === "family-missing-section")).toBe(true);
  });

  test("flags duplicate family ids and identity conflicts", () => {
    const dup = simplySupportedBeam(4);
    dup.families.push({ ...dup.families[0]! });
    expect(validateProject(dup).errors.some((e) => e.code === "duplicate-family")).toBe(true);

    // Same unnamed material + section with another id is an identity conflict.
    const p = simplySupportedBeam(4);
    p.families.push({ ...p.families[0]!, id: "family-2", color: "#1d4ed8" });
    let report = validateProject(p);
    expect(report.errors.some((e) => e.code === "family-identity-conflict")).toBe(true);

    // Same material + section is allowed when each family has a unique name.
    const q = simplySupportedBeam(4);
    const base = q.families[0]!;
    q.families = [
      { ...base, id: "f-top", name: "Top chord", color: "#1d4ed8" },
      { ...base, id: "f-bottom", name: "Bottom chord", color: "#047857" },
    ];
    report = validateProject(q);
    expect(report.errors.some((e) => e.code === "family-identity-conflict")).toBe(false);
  });

  test("flags zero-length members", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 0, 0);
    addMember(p, "m1", "n1", "n2");
    addSupport(p, "n1", "fixed");
    const report = validateProject(p);
    expect(report.errors.some((e) => e.code === "zero-length-member")).toBe(true);
  });

  test("warns about non-incident members in rigid groups", () => {
    const p = simplySupportedBeam(4);
    p.nodes.find((n) => n.id === "n1")!.rigidGroups = [["ghost-member"]];
    const report = validateProject(p);
    expect(report.warnings.some((w) => w.code === "rigid-group-non-incident")).toBe(true);
  });

  test("warns that rigid groups have no effect at a fixed support", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 4);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addSupport(p, "n2", "fixed");
    p.nodes.find((n) => n.id === "n2")!.rigidGroups = [["m1", "m2"]];
    const report = validateProject(p);
    expect(report.warnings.some((w) => w.code === "rigid-group-ignored" && w.nodeId === "n2")).toBe(true);
  });

  test("does not warn about rigid groups at pin or roller supports", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n2", 4, 0);
    addNode(p, "n3", 4, 4);
    addMember(p, "m1", "n1", "n2");
    addMember(p, "m2", "n2", "n3");
    addSupport(p, "n2", "roller");
    p.nodes.find((n) => n.id === "n2")!.rigidGroups = [["m1", "m2"]];
    const report = validateProject(p);
    expect(report.warnings.some((w) => w.code === "rigid-group-ignored")).toBe(false);
  });

  test("flags duplicate node ids", () => {
    const p = makeProject();
    addNode(p, "n1", 0, 0);
    addNode(p, "n1", 1, 0);
    const report = validateProject(p);
    expect(report.errors.some((e) => e.code === "duplicate-node")).toBe(true);
  });

  test("messages never expose technical node or member ids", () => {
    const p = makeProject();
    addNode(p, "node-secret-1", 0, 0);
    addNode(p, "node-secret-2", 4, 0);
    addNode(p, "node-secret-3", 8, 0);
    addMember(p, "member-secret-1", "node-secret-1", "node-secret-2");
    addMember(p, "member-secret-2", "node-secret-2", "node-secret-3");
    addSupport(p, "node-secret-1", "fixed");
    p.nodes.find((n) => n.id === "node-secret-2")!.rigidGroups = [
      ["member-secret-1", "ghost-secret"],
    ];
    const report = validateProject(p);
    expect(report.issues.length).toBeGreaterThan(0);
    for (const issue of report.issues) {
      expect(issue.message).not.toContain("secret");
      expect(issue.message).not.toContain(issue.nodeId ?? "\u0000");
      expect(issue.message).not.toContain(issue.memberId ?? "\u0000");
    }
  });
});
