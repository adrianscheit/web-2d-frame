/**
 * Minimal raw WebGL2 renderer for 2D scene primitives.
 *
 * All geometry is converted to screen-space triangles (thick lines become
 * quads) and drawn in a single batched draw call. Text is rendered by the
 * separate 2D overlay canvas (`overlay.ts`).
 */
import type { Camera } from "./camera.ts";
import type { Color, Primitive, Vec2 } from "./primitives.ts";

const FLOATS_PER_VERTEX = 6; // x, y, r, g, b, a

const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
in vec4 aColor;
out vec4 vColor;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
  vColor = aColor;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;
void main() {
  outColor = vColor;
}`;

export class GLRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly buffer: WebGLBuffer;
  private readonly aPos: number;
  private readonly aColor: number;
  private vertices: number[] = [];

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("WebGL2 is unavailable");
    this.gl = gl;

    const program = gl.createProgram();
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Shader link failed: ${gl.getProgramInfoLog(program) ?? ""}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.program = program;
    this.aPos = gl.getAttribLocation(program, "aPos");
    this.aColor = gl.getAttribLocation(program, "aColor");

    const buffer = gl.createBuffer();
    if (!buffer) throw new Error("Could not create WebGL buffer");
    this.buffer = buffer;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  render(scene: readonly Primitive[], camera: Camera, background: Color): void {
    const gl = this.gl;
    this.vertices = [];

    for (const primitive of scene) {
      switch (primitive.kind) {
        case "line":
          this.pushSegment(primitive.a, primitive.b, primitive.width, primitive.color, camera);
          break;
        case "polyline": {
          const pts = primitive.points;
          const count = primitive.closed ? pts.length : pts.length - 1;
          for (let i = 0; i < count; i++) {
            const a = pts[i]!;
            const b = pts[(i + 1) % pts.length]!;
            this.pushSegment(a, b, primitive.width, primitive.color, camera);
          }
          break;
        }
        case "polygon":
          this.pushPolygon(primitive.points, primitive.color, camera);
          break;
        case "circle":
          this.pushCircle(
            primitive.center,
            primitive.radius,
            primitive.color,
            primitive.width,
            primitive.fill === true,
            camera,
          );
          break;
        case "arc":
          this.pushArc(
            primitive.center,
            primitive.radius,
            primitive.startAngle,
            primitive.endAngle,
            primitive.color,
            primitive.width,
            camera,
          );
          break;
        case "text":
          break;
      }
    }

    gl.clearColor(background[0], background[1], background[2], background[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.vertices.length === 0) return;

    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.vertices), gl.DYNAMIC_DRAW);

    const stride = FLOATS_PER_VERTEX * 4;
    gl.enableVertexAttribArray(this.aPos);
    gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.aColor);
    gl.vertexAttribPointer(this.aColor, 4, gl.FLOAT, false, stride, 2 * 4);

    gl.drawArrays(gl.TRIANGLES, 0, this.vertices.length / FLOATS_PER_VERTEX);
  }

  private pushVertex(screen: Vec2, color: Color, camera: Camera): void {
    const clipX = (screen.x / camera.width) * 2 - 1;
    const clipY = 1 - (screen.y / camera.height) * 2;
    this.vertices.push(clipX, clipY, color[0], color[1], color[2], color[3]);
  }

  private pushTriangle(a: Vec2, b: Vec2, c: Vec2, color: Color, camera: Camera): void {
    this.pushVertex(a, color, camera);
    this.pushVertex(b, color, camera);
    this.pushVertex(c, color, camera);
  }

  private pushSegment(aWorld: Vec2, bWorld: Vec2, width: number, color: Color, camera: Camera): void {
    const a = camera.worldToScreen(aWorld);
    const b = camera.worldToScreen(bWorld);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    const half = Math.max(0.5, width / 2);
    const nx = (-dy / len) * half;
    const ny = (dx / len) * half;
    const p1 = { x: a.x + nx, y: a.y + ny };
    const p2 = { x: a.x - nx, y: a.y - ny };
    const p3 = { x: b.x + nx, y: b.y + ny };
    const p4 = { x: b.x - nx, y: b.y - ny };
    this.pushTriangle(p1, p2, p3, color, camera);
    this.pushTriangle(p3, p2, p4, color, camera);
  }

  private pushPolygon(points: readonly Vec2[], color: Color, camera: Camera): void {
    if (points.length < 3) return;
    const screen = points.map((p) => camera.worldToScreen(p));
    const first = screen[0]!;
    for (let i = 1; i < screen.length - 1; i++) {
      this.pushTriangle(first, screen[i]!, screen[i + 1]!, color, camera);
    }
  }

  private pushCircle(
    center: Vec2,
    radius: number,
    color: Color,
    width: number,
    fill: boolean,
    camera: Camera,
  ): void {
    const segments = 24;
    const points: Vec2[] = [];
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      points.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) });
    }
    if (fill) {
      this.pushPolygon(points, color, camera);
    } else {
      for (let i = 0; i < segments; i++) {
        this.pushSegment(points[i]!, points[(i + 1) % segments]!, width, color, camera);
      }
    }
  }

  private pushArc(
    center: Vec2,
    radius: number,
    startAngle: number,
    endAngle: number,
    color: Color,
    width: number,
    camera: Camera,
  ): void {
    const sweep = endAngle - startAngle;
    const screenRadius = radius * camera.scale;
    const segments = Math.max(4, Math.min(64, Math.ceil((Math.abs(sweep) * screenRadius) / 8)));
    let prev: Vec2 | null = null;
    for (let i = 0; i <= segments; i++) {
      const angle = startAngle + (sweep * i) / segments;
      const point = {
        x: center.x + radius * Math.cos(angle),
        y: center.y + radius * Math.sin(angle),
      };
      if (prev) this.pushSegment(prev, point, width, color, camera);
      prev = point;
    }
  }
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "";
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed: ${log}`);
  }
  return shader;
}
