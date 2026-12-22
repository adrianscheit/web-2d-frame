/**
 * Small inline SVG diagrams for the Properties panel, showing the complete
 * internal-force response of a selected member (N, T, M and displacement).
 *
 * Pure chart geometry lives in exported functions so it can be unit tested
 * without a DOM; DOM construction only happens in `renderDiagramSvg`.
 */
import type { DiagramPoint, MemberDisplacementPoint, MemberResult } from "../core/model/results.ts";

export type ResultDiagramKind = "axial" | "shear" | "moment" | "displacement";

export interface DiagramChartPoint {
  x: number;
  y: number;
}

export interface DiagramChartGeometry {
  points: DiagramChartPoint[];
  /** SVG path for the filled diagram (baseline + curve). */
  areaPath: string;
  /** SVG path for the diagram curve. */
  linePath: string;
  zeroY: number;
  pad: number;
  minValue: number;
  maxValue: number;
  /** Peak value by absolute magnitude and its chart position. */
  peakValue: number;
  peakS: number;
  peakPoint: DiagramChartPoint;
}

export const DIAGRAM_SVG_WIDTH = 240;
export const DIAGRAM_SVG_HEIGHT = 72;
export const DIAGRAM_CHART_PAD = 8;

export const RESULT_DIAGRAM_COLORS: Record<ResultDiagramKind, string> = {
  axial: "#1a8c59",
  shear: "#2673d9",
  moment: "#bf3f8c",
  displacement: "#0d99b3",
};

/**
 * Project sampled `{ s, value }` points into an SVG chart. `s` runs along the
 * member; values are centered about a zero baseline. Returns `null` when there
 * is nothing usable to draw.
 */
export function buildDiagramChartGeometry(
  points: readonly DiagramPoint[],
  width = DIAGRAM_SVG_WIDTH,
  height = DIAGRAM_SVG_HEIGHT,
  pad = DIAGRAM_CHART_PAD,
): DiagramChartGeometry | null {
  if (points.length === 0) return null;
  const sMax = points.reduce((max, point) => Math.max(max, point.s), 0) || 1;
  let maxAbs = 0;
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (const point of points) {
    maxAbs = Math.max(maxAbs, Math.abs(point.value));
    minValue = Math.min(minValue, point.value);
    maxValue = Math.max(maxValue, point.value);
  }
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) return null;
  const scaleValue = maxAbs > 0 ? maxAbs : 1;
  const innerWidth = Math.max(1, width - 2 * pad);
  const innerHeight = Math.max(1, height - 2 * pad);
  const zeroY = pad + innerHeight / 2;
  const scaleY = innerHeight / 2 / scaleValue;

  let peak = points[0]!;
  const chartPoints = points.map((point) => {
    const x = pad + (point.s / sMax) * innerWidth;
    const y = zeroY - point.value * scaleY;
    if (Math.abs(point.value) > Math.abs(peak.value)) peak = point;
    return { x, y };
  });

  const fmt = (value: number) => value.toFixed(2);
  const linePath = chartPoints
    .map((point, index) => `${index === 0 ? "M" : "L"} ${fmt(point.x)} ${fmt(point.y)}`)
    .join(" ");
  const first = chartPoints[0]!;
  const last = chartPoints[chartPoints.length - 1]!;
  const areaPath = `M ${fmt(first.x)} ${fmt(zeroY)} ${linePath.replace(/^M/, "L")} L ${fmt(last.x)} ${fmt(zeroY)} Z`;

  const peakX = pad + (peak.s / sMax) * innerWidth;
  const peakPoint = { x: peakX, y: zeroY - peak.value * scaleY };

  return {
    points: chartPoints,
    areaPath,
    linePath,
    zeroY,
    pad,
    minValue,
    maxValue,
    peakValue: peak.value,
    peakS: peak.s,
    peakPoint,
  };
}

/** Sampled diagram points for a result diagram kind of a member result. */
export function memberDiagramPoints(
  kind: ResultDiagramKind,
  member: MemberResult,
): DiagramPoint[] {
  if (kind === "axial") return member.axial;
  if (kind === "shear") return member.shear;
  if (kind === "moment") return member.moment;
  return (member.displacement ?? []).map((point: MemberDisplacementPoint) => ({
    s: point.s,
    value: Math.hypot(point.ux, point.uy),
  }));
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

export interface DiagramSvgOptions {
  /** Formats values (with display units) for the peak annotation. */
  formatValue(value: number): string;
  width?: number;
  height?: number;
}

/** Build an accessible inline SVG chart for a member result diagram. */
export function renderDiagramSvg(
  title: string,
  kind: ResultDiagramKind,
  points: readonly DiagramPoint[],
  options: DiagramSvgOptions,
): SVGSVGElement {
  const width = options.width ?? DIAGRAM_SVG_WIDTH;
  const height = options.height ?? DIAGRAM_SVG_HEIGHT;
  const color = RESULT_DIAGRAM_COLORS[kind];
  const svg = svgEl("svg", {
    class: "result-diagram__svg",
    viewBox: `0 0 ${width} ${height}`,
    width: String(width),
    height: String(height),
    role: "img",
    "aria-label": title,
    "data-result-diagram": kind,
  });

  const geometry = buildDiagramChartGeometry(points, width, height);
  if (!geometry) {
    const empty = svgEl("text", {
      x: String(width / 2),
      y: String(height / 2),
      "text-anchor": "middle",
      "font-size": "9",
      fill: "#64748b",
    });
    empty.textContent = "No data";
    svg.append(empty);
    return svg;
  }

  // Zero baseline.
  svg.append(
    svgEl("line", {
      x1: String(geometry.pad),
      y1: geometry.zeroY.toFixed(2),
      x2: String(width - geometry.pad),
      y2: geometry.zeroY.toFixed(2),
      stroke: "#94a3b8",
      "stroke-width": "0.75",
      "stroke-dasharray": "2 2",
    }),
  );
  // Filled area + curve.
  svg.append(svgEl("path", { d: geometry.areaPath, fill: color, "fill-opacity": "0.16" }));
  svg.append(
    svgEl("path", {
      d: geometry.linePath,
      fill: "none",
      stroke: color,
      "stroke-width": "1.5",
      "stroke-linejoin": "round",
    }),
  );
  // Peak marker + value annotation.
  if (Math.abs(geometry.peakValue) > 1e-12) {
    svg.append(
      svgEl("circle", {
        cx: geometry.peakPoint.x.toFixed(2),
        cy: geometry.peakPoint.y.toFixed(2),
        r: "2",
        fill: color,
      }),
    );
    const above = geometry.peakValue >= 0;
    const label = svgEl("text", {
      x: Math.min(width - geometry.pad, Math.max(geometry.pad, geometry.peakPoint.x)).toFixed(2),
      y: (geometry.peakPoint.y + (above ? -4 : 9)).toFixed(2),
      "text-anchor": "middle",
      "font-size": "8.5",
      "font-weight": "600",
      fill: "#0f172a",
    });
    label.textContent = options.formatValue(geometry.peakValue);
    svg.append(label);
  }
  return svg;
}
