/**
 * 2D canvas overlay used for text labels (node ids, dimensions, load values,
 * diagram values, reactions). Kept separate from the WebGL2 geometry layer.
 */
import type { Camera } from "./camera.ts";
import type { TextPrimitive } from "./primitives.ts";

export class TextOverlay {
  private readonly ctx: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas is unavailable");
    this.ctx = ctx;
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  render(texts: readonly TextPrimitive[], camera: Camera): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, camera.width, camera.height);
    for (const label of texts) {
      const screen = camera.worldToScreen(label.position);
      const fontSize = label.size ?? 12;
      ctx.font = `${label.bold ? "600 " : ""}${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.fillStyle = label.color;
      ctx.textAlign = label.align ?? "center";
      const baseline = label.baseline ?? "middle";
      ctx.textBaseline = baseline;
      const lines = label.text.split("\n");
      const lineHeight = fontSize * 1.25;
      const blockHeight = (lines.length - 1) * lineHeight;
      const startY =
        baseline === "middle" ? -blockHeight / 2 : baseline === "bottom" ? -blockHeight : 0;
      ctx.save();
      ctx.translate(screen.x, screen.y);
      if (label.rotation) ctx.rotate(label.rotation);
      for (let i = 0; i < lines.length; i++) {
        ctx.fillStyle = label.lineColors?.[i] ?? label.color;
        ctx.fillText(lines[i]!, 0, startY + i * lineHeight);
      }
      ctx.restore();
    }
  }
}
