/** Pure formatting for the right-aligned live technical status readout. */
export interface RenderStats {
  /** Rendered frames in the last second, or null when the renderer is idle. */
  fps: number | null;
  /** Duration of the most recent frame (scene build + WebGL draw + text overlay) in ms. */
  lastFrameMs: number;
  /** Canvas CSS width in px. */
  width: number;
  /** Canvas CSS height in px. */
  height: number;
  /** Device pixel ratio used for the backing store. */
  dpr: number;
  /** Viewport zoom in screen pixels per metre. */
  scale: number;
}

function formatDpr(dpr: number): string {
  return Number.isInteger(dpr) ? String(dpr) : dpr.toFixed(1);
}

/** Build the live technical readout items shown on the right of the status bar. */
export function formatTechStatus(hardwareAcceleration: boolean, stats: RenderStats | null): string[] {
  // Unicode has no dedicated microchip emoji; the desktop computer is the
  // closest hardware icon and keeps rendering consistent across platforms.
  const items = [`🖥️ Hardware acceleration ${hardwareAcceleration ? "✅" : "❌"}`];
  if (!stats) return items;
  items.push(stats.fps === null ? "⚡ Idle" : `⚡ ${Math.round(stats.fps)} FPS`);
  items.push(`⏱ ${stats.lastFrameMs.toFixed(1)} ms`);
  items.push(`🖼 ${Math.round(stats.width)}×${Math.round(stats.height)} @${formatDpr(stats.dpr)}x`);
  items.push(`🔍 ${stats.scale.toFixed(1)} px/m`);
  return items;
}
