/**
 * Presentation-only unit conversion (AGENTIC.md §2).
 *
 * The domain model, project JSON and solver are strictly SI. These helpers are
 * used ONLY by the UI to display/edit values in the user's chosen units.
 */
import type { ProjectOptions } from "../core/model/types.ts";

export type LengthUnit = ProjectOptions["lengthUnit"];
export type ForceUnit = ProjectOptions["forceUnit"];
export type StressUnit = ProjectOptions["stressUnit"];

const MM_PER_M = 1000;
const M_PER_INCH = 0.0254;

export function toDisplayLength(meters: number, unit: LengthUnit): number {
  if (unit === "mm") return meters * MM_PER_M;
  if (unit === "in") return meters / M_PER_INCH;
  return meters;
}

export function fromDisplayLength(value: number, unit: LengthUnit): number {
  if (unit === "mm") return value / MM_PER_M;
  if (unit === "in") return value * M_PER_INCH;
  return value;
}

export function toDisplayForce(newtons: number, unit: ForceUnit): number {
  return unit === "kN" ? newtons / 1000 : newtons;
}

export function fromDisplayForce(value: number, unit: ForceUnit): number {
  return unit === "kN" ? value * 1000 : value;
}

export function toDisplayStress(pascals: number, unit: StressUnit): number {
  return unit === "MPa" ? pascals / 1e6 : pascals;
}

export function fromDisplayStress(value: number, unit: StressUnit): number {
  return unit === "MPa" ? value * 1e6 : value;
}

export function toDisplayMoment(newtonMetres: number, unit: ForceUnit): number {
  return toDisplayForce(newtonMetres, unit);
}

export function fromDisplayMoment(value: number, unit: ForceUnit): number {
  return fromDisplayForce(value, unit);
}

export function toDisplayDistributed(newtonsPerMetre: number, unit: ForceUnit): number {
  return toDisplayForce(newtonsPerMetre, unit);
}

export function fromDisplayDistributed(value: number, unit: ForceUnit): number {
  return fromDisplayForce(value, unit);
}

export function lengthUnitLabel(unit: LengthUnit): string {
  return unit;
}

export function forceUnitLabel(unit: ForceUnit): string {
  return unit;
}

export function stressUnitLabel(unit: StressUnit): string {
  return unit;
}

export function momentUnitLabel(unit: ForceUnit): string {
  return unit === "kN" ? "kN·m" : "N·m";
}

export function distributedUnitLabel(unit: ForceUnit): string {
  return unit === "kN" ? "kN/m" : "N/m";
}

export function formatLength(meters: number, unit: LengthUnit, digits = 3): string {
  return `${toDisplayLength(meters, unit).toFixed(digits)} ${unit}`;
}

export function formatForce(newtons: number, unit: ForceUnit, digits = 2): string {
  return `${toDisplayForce(newtons, unit).toFixed(digits)} ${unit}`;
}

export function formatMoment(newtonMetres: number, unit: ForceUnit, digits = 2): string {
  return `${toDisplayMoment(newtonMetres, unit).toFixed(digits)} ${momentUnitLabel(unit)}`;
}

export function formatStress(pascals: number, unit: StressUnit, digits = 1): string {
  return `${toDisplayStress(pascals, unit).toFixed(digits)} ${unit}`;
}

/** Mass is always shown in SI kilograms (density kg/m³ × area m² × length m). */
export function formatMass(kilograms: number, digits = 2): string {
  return `${kilograms.toFixed(digits)} kg`;
}
