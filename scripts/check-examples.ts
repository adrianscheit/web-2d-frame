/**
 * Project / example checker (CLI diagnostic, strict SI).
 *
 * Usage:
 *   bun run check-examples                    # check every built-in example
 *   bun run check-examples path/to/file.json  # check one or more project files
 *
 * For each project it prints the model size, validator issues, solver outcome
 * and indicative checks (stress + deflection). Exits non-zero when a project
 * fails to load, has validator errors, cannot be solved or fails a check.
 */
import { readFile } from "node:fs/promises";
import { parseProjectJson } from "../src/core/schema/schema.ts";
import { validateProject } from "../src/core/validator/validator.ts";
import { computeIndicativeChecks } from "../src/core/checks/indicative.ts";
import { analyzeProject } from "../src/solver/analyze.ts";
import type { Project } from "../src/core/model/types.ts";
import { EXAMPLES } from "../src/ui/examples.ts";

interface CheckTarget {
  label: string;
  load: () => Project | Promise<Project>;
}

const MAX_REPORTED_MEMBERS = 10;

function meters(value: number): string {
  return `${value.toFixed(5)} m`;
}

function count(value: number, singular: string, plural = `${singular}s`): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

function checkProject(target: CheckTarget, project: Project): boolean {
  let failed = false;

  const supports = project.nodes.filter((node) => node.support).length;
  console.log(`\n=== ${target.label} ===`);
  console.log(
    `  ${project.name}: ${count(project.nodes.length, "node")}, ` +
      `${count(project.members.length, "member")}, ${count(supports, "support")}, ` +
      count(project.families.length, "family", "families"),
  );

  const validator = validateProject(project);
  for (const issue of validator.issues) {
    const where = issue.memberId
      ? ` (member ${issue.memberId})`
      : issue.nodeId
        ? ` (node ${issue.nodeId})`
        : "";
    console.log(`  ${issue.severity === "error" ? "✗" : "!"} validator [${issue.code}] ${issue.message}${where}`);
  }
  if (validator.errors.length > 0) failed = true;
  console.log(
    `  validator: ${validator.isValid ? "OK" : "FAILED"} ` +
      `(${validator.errors.length} errors, ${validator.warnings.length} warnings)`,
  );

  let result;
  try {
    result = analyzeProject(project);
  } catch (error) {
    console.log(`  ✗ solver failed: ${(error as Error).message}`);
    return true;
  }
  console.log(
    `  solver: OK — max displacement ${meters(result.maxDisplacement)} ` +
      `(${count(result.displacements.length, "node")}, ${count(result.reactions.length, "reaction")})`,
  );

  const checks = computeIndicativeChecks(project, result);
  const failing = checks.members.filter((member) => !member.stressOk || !member.deflectionOk);
  if (failing.length > 0) failed = true;
  console.log(
    `  checks: stress ${checks.allStressOk ? "OK" : "FAILED"}, ` +
      `deflection ${checks.allDeflectionOk ? "OK" : "FAILED"}, ` +
      `max utilization ${checks.maxUtilization.toFixed(3)}`,
  );
  for (const member of failing.slice(0, MAX_REPORTED_MEMBERS)) {
    const parts: string[] = [];
    if (!member.stressOk) parts.push(`stress util ${member.utilization.toFixed(3)}`);
    if (!member.deflectionOk) {
      parts.push(
        `deflection ${meters(member.maxDeflection)} > limit ${meters(member.deflectionLimit)}`,
      );
    }
    console.log(`  ✗ ${member.memberId}: ${parts.join(", ")}`);
  }
  if (failing.length > MAX_REPORTED_MEMBERS) {
    console.log(`  ... and ${failing.length - MAX_REPORTED_MEMBERS} more failing members`);
  }

  return failed;
}

const args = process.argv.slice(2);
const targets: CheckTarget[] =
  args.length === 0
    ? EXAMPLES.map((example) => ({
        label: `${example.id} — ${example.name}`,
        load: () => example.create(),
      }))
    : args.map((path) => ({
        label: path,
        load: async () => parseProjectJson(await readFile(path, "utf8")),
      }));

let failed = false;
for (const target of targets) {
  let project: Project;
  try {
    project = await target.load();
  } catch (error) {
    console.log(`\n=== ${target.label} ===`);
    console.log(`  ✗ could not load project: ${(error as Error).message}`);
    failed = true;
    continue;
  }
  if (checkProject(target, project)) failed = true;
}

console.log("");
if (failed) {
  console.log(`FAILED (${targets.length} project${targets.length === 1 ? "" : "s"} checked)`);
  process.exitCode = 1;
} else {
  console.log(`OK (${targets.length} project${targets.length === 1 ? "" : "s"} checked)`);
}
