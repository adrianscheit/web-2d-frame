/**
 * Small inline SVG diagrams for the Properties panel, showing the complete
 * internal-force response of a selected member (N, T, M and displacement).
 *
 * Pure chart geometry lives in exported functions so it can be unit tested
 * without a DOM; DOM construction only happens in `renderDiagramSvg`.
 */
import type { DiagramPoint, MemberResult } from "../core/model/results.ts";
import {
  canonicalMemberDiagramPoints,
  type MemberAxis,
  type MemberDiagramKind,
} from "../core/model/member-diagrams.ts";

export type ResultDiagramKind = MemberDiagramKind;
export type { MemberAxis };

export interface DiagramChartPoint {
  x: number;
  y: number;
}

export interface DiagramInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface DiagramValuePoint extends DiagramChartPoint {
  s: number;
  value: number;
}

export interface DiagramChartGeometry {
  points: DiagramValuePoint[];
  /** SVG path for the filled diagram (baseline + curve). */
  areaPath: string;
  /** SVG path for the diagram curve. */
  linePath: string;
  zeroY: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  minValue: number;
  maxValue: number;
  /** Peak value by absolute magnitude and its chart position. */
  peakValue: number;
  peakS: number;
  peakPoint: DiagramValuePoint;
  maxPoint: DiagramValuePoint;
  minPoint: DiagramValuePoint;
}

export const DIAGRAM_SVG_WIDTH = 260;
export const DIAGRAM_SVG_HEIGHT = 116;
/** Room around the plot area for value labels (top/bottom) and axis labels. */
export const DIAGRAM_INSETS: DiagramInsets = { left: 16, right: 16, top: 26, bottom: 30 };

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
  insets: DiagramInsets = DIAGRAM_INSETS,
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
  const plotLeft = insets.left;
  const plotRight = Math.max(plotLeft + 1, width - insets.right);
  const plotTop = insets.top;
  const plotBottom = Math.max(plotTop + 1, height - insets.bottom);
  const innerWidth = plotRight - plotLeft;
  const innerHeight = plotBottom - plotTop;
  const zeroY = plotTop + innerHeight / 2;
  const scaleY = innerHeight / 2 / scaleValue;

  let peak = points[0]!;
  let maxSample = points[0]!;
  let minSample = points[0]!;
  const chartPoints: DiagramValuePoint[] = points.map((point) => {
    const x = plotLeft + (point.s / sMax) * innerWidth;
    const y = zeroY - point.value * scaleY;
    if (Math.abs(point.value) > Math.abs(peak.value)) peak = point;
    if (point.value > maxSample.value) maxSample = point;
    if (point.value < minSample.value) minSample = point;
    return { x, y, s: point.s, value: point.value };
  });

  const fmt = (value: number) => value.toFixed(2);
  const linePath = chartPoints
    .map((point, index) => `${index === 0 ? "M" : "L"} ${fmt(point.x)} ${fmt(point.y)}`)
    .join(" ");
  const first = chartPoints[0]!;
  const last = chartPoints[chartPoints.length - 1]!;
  const areaPath = `M ${fmt(first.x)} ${fmt(zeroY)} ${linePath.replace(/^M/, "L")} L ${fmt(last.x)} ${fmt(zeroY)} Z`;

  const project = (sample: DiagramPoint): DiagramValuePoint => ({
    x: plotLeft + (sample.s / sMax) * innerWidth,
    y: zeroY - sample.value * scaleY,
    s: sample.s,
    value: sample.value,
  });
  const peakPoint = project(peak);

  return {
    points: chartPoints,
    areaPath,
    linePath,
    zeroY,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    minValue,
    maxValue,
    peakValue: peak.value,
    peakS: peak.s,
    peakPoint,
    maxPoint: project(maxSample),
    minPoint: project(minSample),
  };
}

/**
 * Sampled diagram points for a result diagram kind of a member result.
 *
 * When `axis` is provided the points are normalized to the canonical member
 * orientation (left → right, or bottom → top for vertical members) so the
 * diagrams and their signs do not depend on the direction the member was
 * drawn. Displacement values are then the signed transverse deflection along
 * the canonical normal; without an axis the displacement magnitude is used.
 */
export function memberDiagramPoints(
  kind: ResultDiagramKind,
  member: MemberResult,
  axis?: MemberAxis,
): DiagramPoint[] {
  if (axis) return canonicalMemberDiagramPoints(kind, member, axis);
  if (kind === "axial") return member.axial;
  if (kind === "shear") return member.shear;
  if (kind === "moment") return member.moment;
  return (member.displacement ?? []).map((point) => ({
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
  /** Formats values (with display units) for labels and the hover tooltip. */
  formatValue(value: number): string;
  /** Formats position `s` along the member (defaults to metres). */
  formatS?(s: number): string;
  /** Optional HTML tooltip element shown while hovering the chart. */
  tooltip?: HTMLElement;
  width?: number;
  height?: number;
}

/** Wire pointer hover on the chart to a guide line, marker and HTML tooltip. */
function attachDiagramHover(
  svg: SVGSVGElement,
  geometry: DiagramChartGeometry,
  options: DiagramSvgOptions,
  guide: SVGLineElement,
  marker: SVGCircleElement,
): void {
  const tooltip = options.tooltip;
  if (!tooltip) return;
  const formatS = options.formatS ?? ((s: number) => `${s.toFixed(2)} m`);
  const hide = () => {
    guide.setAttribute("visibility", "hidden");
    marker.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
  };
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("pointermove", (event) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const viewWidth = svg.viewBox.baseVal.width || DIAGRAM_SVG_WIDTH;
    const viewX = ((event.clientX - rect.left) / rect.width) * viewWidth;
    let best = geometry.points[0]!;
    let bestDistance = Infinity;
    for (const point of geometry.points) {
      const distance = Math.abs(point.x - viewX);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = point;
      }
    }
    guide.setAttribute("x1", best.x.toFixed(2));
    guide.setAttribute("x2", best.x.toFixed(2));
    guide.setAttribute("visibility", "visible");
    marker.setAttribute("cx", best.x.toFixed(2));
    marker.setAttribute("cy", best.y.toFixed(2));
    marker.setAttribute("visibility", "visible");
    tooltip.textContent = `${formatS(best.s)} · ${options.formatValue(best.value)}`;
    tooltip.hidden = false;
    const host = tooltip.offsetParent instanceof HTMLElement ? tooltip.offsetParent : svg.parentElement;
    const hostRect = host?.getBoundingClientRect() ?? rect;
    const localX = event.clientX - hostRect.left;
    const localY = event.clientY - hostRect.top;
    tooltip.style.left = `${Math.max(4, Math.min(hostRect.width - 4, localX))}px`;
    tooltip.style.top = `${Math.max(4, localY - 28)}px`;
    tooltip.style.transform =
      localX < hostRect.width / 2 ? "translateX(0)" : "translateX(-100%)";
  });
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

  // Transparent surface so hover events fire across the whole chart.
  svg.append(
    svgEl("rect", {
      x: "0",
      y: "0",
      width: String(width),
      height: String(height),
      fill: "transparent",
      "pointer-events": "all",
      "data-hover-surface": "true",
    }),
  );
  // Zero baseline + small end ticks.
  svg.append(
    svgEl("line", {
      x1: geometry.plotLeft.toFixed(2),
      y1: geometry.zeroY.toFixed(2),
      x2: geometry.plotRight.toFixed(2),
      y2: geometry.zeroY.toFixed(2),
      stroke: "#94a3b8",
      "stroke-width": "0.75",
      "stroke-dasharray": "2 2",
    }),
  );
  for (const x of [geometry.plotLeft, geometry.plotRight]) {
    svg.append(
      svgEl("line", {
        x1: x.toFixed(2),
        y1: (geometry.zeroY - 3).toFixed(2),
        x2: x.toFixed(2),
        y2: (geometry.zeroY + 3).toFixed(2),
        stroke: "#64748b",
        "stroke-width": "0.9",
      }),
    );
  }
  // Filled area + curve.
  svg.append(svgEl("path", { d: geometry.areaPath, fill: color, "fill-opacity": "0.16" }));
  svg.append(
    svgEl("path", {
      d: geometry.linePath,
      fill: "none",
      stroke: color,
      "stroke-width": "1.6",
      "stroke-linejoin": "round",
    }),
  );

  const addText = (
    value: string,
    x: number,
    y: number,
    attrs: Record<string, string>,
  ): void => {
    const node = svgEl("text", {
      x: x.toFixed(2),
      y: y.toFixed(2),
      "font-size": "8.5",
      ...attrs,
    });
    node.textContent = value;
    svg.append(node);
  };

  // Zero reference label.
  addText("0", geometry.plotLeft - 3, geometry.zeroY + 3, {
    "text-anchor": "end",
    "font-size": "7.5",
    fill: "#64748b",
  });

  // Max / min value annotations, kept inside the SVG bounds.
  const labelX = (x: number): number =>
    Math.max(geometry.plotLeft + 24, Math.min(geometry.plotRight - 24, x));
  const hasPositive = geometry.maxValue > 1e-12;
  const hasNegative = geometry.minValue < -1e-12;
  if (!hasPositive && !hasNegative) {
    addText(options.formatValue(0), (geometry.plotLeft + geometry.plotRight) / 2, geometry.zeroY - 4, {
      "text-anchor": "middle",
      "font-weight": "600",
      fill: "#0f172a",
    });
  }
  if (hasPositive) {
    const maxPoint = geometry.maxPoint;
    svg.append(
      svgEl("circle", {
        cx: maxPoint.x.toFixed(2),
        cy: maxPoint.y.toFixed(2),
        r: "2.2",
        fill: color,
      }),
    );
    addText(options.formatValue(maxPoint.value), labelX(maxPoint.x), Math.max(10, maxPoint.y - 7), {
      "text-anchor": "middle",
      "font-weight": "700",
      fill: "#0f172a",
    });
  }
  if (hasNegative) {
    const minPoint = geometry.minPoint;
    svg.append(
      svgEl("circle", {
        cx: minPoint.x.toFixed(2),
        cy: minPoint.y.toFixed(2),
        r: "2.2",
        fill: color,
      }),
    );
    addText(
      options.formatValue(minPoint.value),
      labelX(minPoint.x),
      Math.min(height - 15, minPoint.y + 11),
      { "text-anchor": "middle", "font-weight": "700", fill: "#0f172a" },
    );
  }

  // Axis labels: canonical start, mid-span and end positions along the member.
  // End labels stay neutral so they remain correct for either drawn direction.
  const formatS = options.formatS ?? ((s: number) => `${s.toFixed(2)} m`);
  const sMax = geometry.points[geometry.points.length - 1]!.s;
  const axisY = height - 5;
  addText(formatS(0), geometry.plotLeft, axisY, {
    "text-anchor": "start",
    "font-size": "7.5",
    fill: "#64748b",
  });
  addText(`s = ${formatS(sMax / 2)}`, (geometry.plotLeft + geometry.plotRight) / 2, axisY, {
    "text-anchor": "middle",
    "font-size": "7.5",
    fill: "#64748b",
  });
  addText(formatS(sMax), geometry.plotRight, axisY, {
    "text-anchor": "end",
    "font-size": "7.5",
    fill: "#64748b",
  });

  // Hover guide line + marker + tooltip.
  const guide = svgEl("line", {
    x1: "0",
    y1: geometry.plotTop.toFixed(2),
    x2: "0",
    y2: geometry.plotBottom.toFixed(2),
    stroke: "#0f172a",
    "stroke-width": "0.9",
    "stroke-dasharray": "3 2",
    visibility: "hidden",
    "pointer-events": "none",
    "data-hover-guide": "true",
  });
  const marker = svgEl("circle", {
    r: "3",
    fill: color,
    stroke: "#ffffff",
    "stroke-width": "1.2",
    visibility: "hidden",
    "pointer-events": "none",
    "data-hover-marker": "true",
  });
  svg.append(guide, marker);
  attachDiagramHover(svg, geometry, options, guide, marker);
  return svg;
}
