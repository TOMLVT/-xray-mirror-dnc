// WebGL2 renderer for a packed anatomy atlas: one vertex/index buffer for the
// whole body, one draw call per structure, colour-ID picking, X-ray ghosting,
// an "X-ray film" style that matches the mirror, and a clipping plane for
// sectional views. Based on the Open Anatomy Atlas renderer (MIT).
import type { AtlasElement, Rgb } from "../data/model";

export type RenderStyle = "solid" | "film";
export type ViewName = "front" | "back" | "left" | "right";

/** Mesh data ready for the GPU. Quantised positions are decoded in the vertex shader. */
export interface AtlasGeometry {
  positions: Float32Array | Uint16Array;
  /** Components per vertex in `positions` (3 for float, 4 for quantised). */
  positionSize: 3 | 4;
  normals: Int16Array | Int8Array;
  normalSize: 3 | 4;
  indices: Uint32Array;
  /** Quantisation box: position = min + q * extent (q in 0..1). Absent for float positions. */
  quant?: { min: number[]; extent: number[] };
}

export interface Camera {
  yaw: number;
  pitch: number;
  dist: number;
  target: [number, number, number];
  fov: number;
}

/** Movement and colour of one mesh in a clinical film (see film/). Lengths in metres. */
export interface ElementFx {
  /** Scale about this point (a beating heart, a collapsing lung). */
  pivot: [number, number, number];
  scale: number;
  shift: [number, number, number];
  /** Above 0: the shift grows from none at the pivot's height to full this far below it (a bent trachea). */
  shear: number;
  /** Grow along the surface normals (distended veins, a stomach filling with air). */
  inflate: number;
  tint: Rgb;
  tintAmount: number;
  /** Tint only within this radius of a point: [x, y, z, r]. r = 0 tints the whole mesh. */
  spot: [number, number, number, number];
  /** Brightness in the film look. */
  boost: number;
  /** Pulses of light running away from (1) or towards (-1) flowFrom; 0 for none. */
  flow: number;
}

/** One thing on a board: some meshes with a matrix of their own (see board/). Later ones lie over earlier ones. */
export interface SceneItem {
  els: readonly number[];
  mvp: Float32Array;
  eye: number[];
  alpha: number;
  /** One colour for all of it; null for the colours of the meshes. */
  color: Rgb | null;
  /** Meshes with another colour than the one they have in the body. */
  tints: ReadonlyMap<number, Rgb>;
  /** Seen through, this faintly; the next one is painted over it. */
  ghost?: number;
}

/** A detached 3D copy placed beside the body in the main 3D view (see clones.ts). */
export interface ExtraItem {
  els: readonly number[];
  /** Column-major 4x4 model matrix placing the meshes in world space. */
  model: Float32Array;
  /** Transform a world-space camera eye into this item's mesh-local space for lighting. */
  localEye: (eye: readonly number[]) => [number, number, number];
  /** Highlighted in the selection colour. */
  selected: boolean;
  /** Optional per-mesh textbook colour overrides (e.g. split-plan layer colours). */
  tints?: ReadonlyMap<number, Rgb>;
}

const VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
uniform mat4 uVP;
uniform vec3 uQMin;
uniform vec3 uQExt;
uniform vec4 uPivot;
uniform vec4 uShift;
uniform float uInflate;
out vec3 vN;
out vec3 vW;
void main() {
  vec3 p = uQMin + aPos * uQExt;
  float bend = uShift.w > 0.0 ? clamp((uPivot.y - p.y) / uShift.w, 0.0, 1.0) : 1.0;
  p = uPivot.xyz + (p - uPivot.xyz) * uPivot.w + uShift.xyz * bend;
  if (uInflate != 0.0) p += normalize(aNor) * uInflate;
  vN = aNor;
  vW = p;
  gl_Position = uVP * vec4(p, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vN;
in vec3 vW;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uSel;
uniform vec3 uSelColor;
uniform vec3 uEye;
uniform vec4 uClip;
uniform bool uClipOn;
uniform int uStyle;
uniform float uGain;
uniform float uBoost;
uniform vec4 uSpot;
uniform float uFlow;
uniform vec4 uFlowFrom;
out vec4 o;
void main() {
  if (uClipOn && dot(vec4(vW, 1.0), uClip) > 0.0) discard;
  vec3 N = normalize(vN);
  vec3 V = normalize(uEye - vW);
  if (dot(N, V) < 0.0) N = -N;               // tolerate inconsistent winding
  float sel = uSel;
  if (uSpot.w > 0.0) sel *= 1.0 - smoothstep(uSpot.w * 0.55, uSpot.w, distance(vW, uSpot.xyz));
  if (uStyle == 1) {
    // X-ray film: grazing surfaces glow, like the mirror's additive shader.
    float f = 1.0 - abs(dot(N, V));
    float glow = (0.05 + 0.85 * pow(f, 2.4)) * uGain * uBoost;
    vec3 tint = mix(vec3(0.70, 0.86, 1.0), uColor, 0.28);
    vec3 c = tint * glow;
    c = mix(c, uSelColor * (0.35 + f) * uBoost, sel * 0.85);
    if (uFlow != 0.0) {
      float w = fract(distance(vW, uFlowFrom.xyz) * 9.0 - uFlow * uFlowFrom.w);
      c += mix(tint, uSelColor, sel) * pow(w, 5.0) * 0.9;
    }
    o = vec4(c, 1.0);
    return;
  }
  vec3 L1 = normalize(V + vec3(0.35, 0.65, 0.15));
  vec3 L2 = normalize(vec3(-0.5, 0.35, -0.7));
  float d = max(dot(N, L1), 0.0) * 0.72 + max(dot(N, L2), 0.0) * 0.22;
  float hemi = 0.5 + 0.5 * N.y;
  vec3 amb = mix(vec3(0.15, 0.17, 0.20), vec3(0.30, 0.30, 0.29), hemi);
  vec3 H = normalize(L1 + V);
  float s = pow(max(dot(N, H), 0.0), 40.0) * 0.16;
  vec3 c = uColor * (amb + d) + s;
  if (uClipOn && !gl_FrontFacing) c *= 0.72;  // cut faces read darker
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.2);
  c = mix(c, uSelColor, sel * 0.30) + sel * rim * uSelColor * 0.85;
  o = vec4(c, uAlpha);
}`;

const PICK_FS = `#version 300 es
precision highp float;
in vec3 vN;
in vec3 vW;
uniform vec3 uColor;
uniform vec4 uClip;
uniform bool uClipOn;
out vec4 o;
void main() {
  if (uClipOn && dot(vec4(vW, 1.0), uClip) > 0.0) discard;
  o = vec4(uColor, 1.0);
}`;

interface Program {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error("Could not create shader");
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "Shader error");
  return s;
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const p = gl.createProgram();
  if (!p) throw new Error("Could not create program");
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "Link error");
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    if (info) u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

// ---- tiny column-major mat4 helpers ----
type Mat4 = Float32Array;
function perspective(fovy: number, aspect: number, near: number, far: number): Mat4 {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}
function lookAt(eye: number[], center: number[], up: number[]): Mat4 {
  let zx = eye[0] - center[0];
  let zy = eye[1] - center[1];
  let zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx;
  m[1] = yx;
  m[2] = zx;
  m[4] = xy;
  m[5] = yy;
  m[6] = zy;
  m[8] = xz;
  m[9] = yz;
  m[10] = zz;
  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[15] = 1;
  return m;
}
function multiply(a: Mat4, b: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

const reduceMotion = (): boolean => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Camera basis vectors in world space: screen right, screen up, and view forward. */
export function cameraBasis(yaw: number, pitch: number): {
  right: [number, number, number];
  up: [number, number, number];
  forward: [number, number, number];
} {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return {
    right: [cy, 0, -sy],
    up: [-sp * sy, cp, -sp * cy],
    forward: [-cp * sy, -sp, -cp * cy],
  };
}

/** Where the view's centre is from a point, along the screen's axes; and the centre that is there once the view has turned. */
function fromPoint({ yaw, pitch, target: t }: Pick<Camera, "yaw" | "pitch" | "target">, p: readonly number[]): [number, number, number] {
  const { right, up, forward } = cameraBasis(yaw, pitch);
  const d = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
  return [right, up, forward].map((a) => d[0] * a[0] + d[1] * a[1] + d[2] * a[2]) as [number, number, number];
}
function atPoint({ yaw, pitch }: Pick<Camera, "yaw" | "pitch">, p: readonly number[], at: readonly number[]): [number, number, number] {
  const { right, up, forward } = cameraBasis(yaw, pitch);
  return [0, 1, 2].map((i) => p[i] + right[i] * at[0] + up[i] * at[1] + forward[i] * at[2]) as [number, number, number];
}

/**
 * Zoom a camera by `factor` while keeping the focal-plane point under `(offsetX, offsetY)`
 * (in CSS pixels from viewport centre) stationary on screen.
 */
export function zoomCameraAt(
  cam: Camera,
  factor: number,
  offsetX: number,
  offsetY: number,
  viewHeight: number,
  minDist: number,
  maxDist: number,
): { dist: number; target: [number, number, number] } {
  const oldDist = cam.dist;
  const newDist = Math.max(minDist, Math.min(maxDist, oldDist * factor));
  const target: [number, number, number] = [cam.target[0], cam.target[1], cam.target[2]];
  if (newDist === oldDist || viewHeight <= 0) return { dist: newDist, target };
  const deltaS = (2 * (oldDist - newDist) * Math.tan(cam.fov / 2)) / viewHeight;
  const { right, up } = cameraBasis(cam.yaw, cam.pitch);
  target[0] += (right[0] * offsetX - up[0] * offsetY) * deltaS;
  target[1] += (right[1] * offsetX - up[1] * offsetY) * deltaS;
  target[2] += (right[2] * offsetX - up[2] * offsetY) * deltaS;
  return { dist: newDist, target };
}

export class AtlasRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  readonly camera: Camera = { yaw: 0, pitch: 0.05, dist: 3, target: [0, 0.9, 0], fov: (40 * Math.PI) / 180 };
  readonly clip = { on: false, plane: [0, -1, 0, 1] as number[] };
  xray = false;
  style: RenderStyle = "solid";
  filmGain = 1;
  selColor: Rgb = [0.56, 0.86, 0.8];
  background: Rgb = [0.118, 0.145, 0.18];
  visible = new Uint8Array(0);
  selected = new Uint8Array(0);
  colors = new Float32Array(0);
  onFrame: (() => void) | null = null;
  /** Per-mesh movement and colour while a clinical film plays; null otherwise. */
  fx: (ElementFx | undefined)[] | null = null;
  /** Moves each mesh by its own [x, y, z] in metres (a structure taken apart into layers); null otherwise. */
  offsets: Float32Array | null = null;
  /** Groups of meshes painted one over the other, back to front, whatever their depth; null otherwise. */
  stack: number[][] | null = null;
  /** Groups painted over the stack, each as solid as its alpha says: a layer on its way to the front. */
  over: { els: number[]; alpha: number }[] = [];
  /** Per mesh [x, y, z, s]: drawn s times its size about that point; null for none. */
  swell: Float32Array | null = null;
  /** Per mesh, how brightly it glows in the film look (1 as usual); null for all as usual. */
  glow: Float32Array | null = null;
  /** What lies on the board that is open, back to front; null while the body is shown. */
  scene: SceneItem[] | null = null;
  /** Detached 3D copies rendered alongside the body in world space; null when none. */
  extras: ExtraItem[] | null = null;
  /** Parts of the picture kept clear of the body, under those copies, in CSS pixels: the ground of frames. */
  panels: { x: number; y: number; w: number; h: number }[] = [];
  /** Pixels at the top of the view that something lies over: `frame` keeps a box clear of them. */
  headroom: () => number = () => 0;
  /** The middle of what is shown, for turning it in place; null: about the view's centre. */
  middle: () => readonly number[] | null = () => null;
  /** What the view last turned about; "home" on the way back to the start, null when it was simply put somewhere. */
  pivot: readonly number[] | "home" | null = null;
  /** Called before each picture, to bring `offsets` in line with the camera. */
  beforeDraw: (() => void) | null = null;
  /** Where blood flows from, and how far the pulses have run. */
  flowFrom: [number, number, number, number] = [0, 0, 0, 0];

  private readonly main: Program;
  private readonly pickProg: Program;
  private current: Program | null = null;
  private n = 0;
  private elements: AtlasElement[] = [];
  private sceneBox: number[] | null = null;
  private quant = { min: [0, 0, 0], extent: [1, 1, 1] };
  private vao: WebGLVertexArrayObject | null = null;
  private buffers: WebGLBuffer[] = [];
  private dirty = true;
  private anim: { from: Camera; to: Camera; t0: number | null; dur: number; about?: readonly number[] } | null = null;
  private fbo: WebGLFramebuffer | null = null;
  private rbC: WebGLRenderbuffer | null = null;
  private rbD: WebGLRenderbuffer | null = null;
  private fboSize = "";

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error("webgl2");
    this.gl = gl;
    this.main = program(gl, VS, FS);
    this.pickProg = program(gl, VS, PICK_FS);
    new ResizeObserver(() => this.requestRender()).observe(canvas);
    const loop = (t: number): void => {
      if (this.anim) this.stepAnim(t);
      if (this.dirty) this.renderNow();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** The colour behind the model: the page's, or near black as on a film. */
  get ground(): Rgb {
    return this.style === "film" ? [0.012, 0.02, 0.035] : this.background;
  }

  get count(): number {
    return this.n;
  }

  requestRender(): void {
    this.dirty = true;
  }

  /** Draw at once, so a change of the canvas's size never shows the old picture stretched. */
  renderNow(): void {
    this.dirty = false;
    this.beforeDraw?.();
    this.draw();
    this.onFrame?.();
  }

  setAtlas(elements: AtlasElement[], bbox: number[], geo: AtlasGeometry): void {
    const gl = this.gl;
    if (this.vao) {
      gl.deleteVertexArray(this.vao);
      for (const b of this.buffers) gl.deleteBuffer(b);
    }
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const pb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, pb);
    gl.bufferData(gl.ARRAY_BUFFER, geo.positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    if (geo.positions instanceof Uint16Array) gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, geo.positionSize * 2, 0);
    else gl.vertexAttribPointer(0, 3, gl.FLOAT, false, geo.positionSize * 4, 0);
    const nb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, nb);
    gl.bufferData(gl.ARRAY_BUFFER, geo.normals, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    if (geo.normals instanceof Int8Array) gl.vertexAttribPointer(1, 3, gl.BYTE, true, geo.normalSize, 0);
    else gl.vertexAttribPointer(1, 3, gl.SHORT, true, geo.normalSize * 2, 0);
    const ib = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.buffers = [pb, nb, ib];
    this.quant = geo.quant ?? { min: [0, 0, 0], extent: [1, 1, 1] };

    this.fx = null;
    this.offsets = null;
    this.stack = null;
    this.over = [];
    this.swell = this.glow = null;
    this.elements = elements;
    this.n = elements.length;
    this.visible = new Uint8Array(this.n).fill(1);
    this.selected = new Uint8Array(this.n);
    this.colors = new Float32Array(this.n * 3);
    this.sceneBox = bbox;
    this.frame(bbox, false, true);
  }

  setColor(i: number, rgb: Rgb): void {
    this.colors.set(rgb, i * 3);
  }

  // ---- camera ----
  private eye(cam: Camera = this.camera): [number, number, number] {
    const { yaw, pitch, dist, target } = cam;
    return [
      target[0] + dist * Math.cos(pitch) * Math.sin(yaw),
      target[1] + dist * Math.sin(pitch),
      target[2] + dist * Math.cos(pitch) * Math.cos(yaw),
    ];
  }

  private matrices(): { vp: Mat4; eye: number[] } {
    const eye = this.eye();
    const aspect = Math.max(1e-3, this.canvas.width / Math.max(1, this.canvas.height));
    const d = this.camera.dist;
    const proj = perspective(this.camera.fov, aspect, Math.max(0.001, d * 0.02), d * 20 + 10);
    const view = lookAt(eye, this.camera.target, [0, 1, 0]);
    return { vp: multiply(proj, view), eye };
  }

  /** Spin what is shown where it stands (360°, no tilt). */
  orbit(dx: number): void {
    this.tilt(dx, 0, this.middle());
  }

  /** Turn the body sideways and look from above or below; `about` stays where it is on the screen, or else the view's centre. */
  tilt(dx: number, dy: number, about: readonly number[] | null = null): void {
    this.anim = null;
    const t = this.camera.target;
    this.pivot = about ?? [...t];
    const at = about && fromPoint(this.camera, about);
    this.camera.yaw -= dx * 0.006;
    this.camera.pitch = Math.max(-1.45, Math.min(1.45, this.camera.pitch + dy * 0.006));
    if (about) this.camera.target = atPoint(this.camera, about, at!);
    this.requestRender();
  }

  /**
   * Vertical range the view centre may slide through (head to feet of what is shown).
   * Null: the whole scene.
   */
  slideRange: [number, number] | null = null;

  private heightRange(): [number, number] {
    if (this.slideRange) return this.slideRange;
    const b = this.sceneBox;
    return b ? [b[1], b[4]] : [-1e9, 1e9];
  }

  /** Slide the body up or down under a fixed view centre; dy in screen pixels, moving with the pointer. */
  slide(dy: number): void {
    this.anim = null;
    const s = (2 * this.camera.dist * Math.tan(this.camera.fov / 2)) / Math.max(1, this.canvas.clientHeight);
    this.setHeight(this.camera.target[1] + dy * s);
  }

  setHeight(y: number): void {
    this.anim = null;
    const [lo, hi] = this.heightRange();
    this.camera.target[1] = Math.max(lo, Math.min(hi, y));
    this.requestRender();
  }

  /** Where the view centre is between the bottom (0) and the top (1) of the slide range. */
  heightFraction(): number {
    const [lo, hi] = this.heightRange();
    return hi > lo ? Math.max(0, Math.min(1, (this.camera.target[1] - lo) / (hi - lo))) : 0.5;
  }

  pan(dx: number, dy: number): void {
    this.anim = null;
    const { yaw, pitch, dist, fov } = this.camera;
    const s = (2 * dist * Math.tan(fov / 2)) / Math.max(1, this.canvas.clientHeight);
    const { right, up } = cameraBasis(yaw, pitch);
    const t = this.camera.target;
    t[0] += (-right[0] * dx + up[0] * dy) * s;
    t[1] += (-right[1] * dx + up[1] * dy) * s;
    t[2] += (-right[2] * dx + up[2] * dy) * s;
    this.requestRender();
  }

  /** World point on the camera's focal plane (through `target`) under a client coordinate. */
  screenToFocalWorld(clientX: number, clientY: number): [number, number, number] {
    const r = this.canvas.getBoundingClientRect();
    const ox = clientX - r.left - r.width / 2;
    const oy = clientY - r.top - r.height / 2;
    const s = (2 * this.camera.dist * Math.tan(this.camera.fov / 2)) / Math.max(1, r.height);
    const { right, up } = cameraBasis(this.camera.yaw, this.camera.pitch);
    const t = this.camera.target;
    return [
      t[0] + (right[0] * ox - up[0] * oy) * s,
      t[1] + (right[1] * ox - up[1] * oy) * s,
      t[2] + (right[2] * ox - up[2] * oy) * s,
    ];
  }

  /** World units (metres) per CSS pixel at `worldPoint`'s depth along the view axis. */
  worldPerPixel(worldPoint?: readonly number[]): number {
    const { yaw, pitch, dist, fov } = this.camera;
    let depth = dist;
    if (worldPoint) {
      const { forward } = cameraBasis(yaw, pitch);
      const eye = this.eye();
      const d = (worldPoint[0] - eye[0]) * forward[0] + (worldPoint[1] - eye[1]) * forward[1] + (worldPoint[2] - eye[2]) * forward[2];
      depth = Math.max(0.05, d);
    }
    return (2 * depth * Math.tan(fov / 2)) / Math.max(1, this.canvas.clientHeight);
  }

  /** Convert a screen pixel delta `(dx, dy)` to a world-space translation at `worldPoint`'s depth. */
  screenDeltaToWorld(dx: number, dy: number, worldPoint?: readonly number[]): [number, number, number] {
    const { yaw, pitch } = this.camera;
    const { right, up } = cameraBasis(yaw, pitch);
    const s = this.worldPerPixel(worldPoint);
    return [
      (right[0] * dx - up[0] * dy) * s,
      (right[1] * dx - up[1] * dy) * s,
      (right[2] * dx - up[2] * dy) * s,
    ];
  }

  /** The usual field of view, which saved cameras are measured in. */
  private readonly baseFov = (40 * Math.PI) / 180;

  /** The distance that shows as much through the present lens as `dist` does through the usual one. */
  distAt(dist: number): number {
    return (dist * Math.tan(this.baseFov / 2)) / Math.tan(this.camera.fov / 2);
  }

  /**
   * Change the lens and step back or forth so the picture keeps its size. A long lens (small angle)
   * shows things placed side by side from the same direction; without an angle, the usual lens.
   */
  setLens(fov = this.baseFov): void {
    const k = Math.tan(this.camera.fov / 2) / Math.tan(fov / 2);
    for (const cam of this.anim ? [this.camera, this.anim.from, this.anim.to] : [this.camera]) {
      cam.fov = fov;
      cam.dist *= k;
    }
    this.requestRender();
  }

  zoom(factor: number): void {
    this.anim = null;
    const size = this.sceneBox ? Math.max(this.sceneBox[4] - this.sceneBox[1], 0.1) : 2;
    this.camera.dist = Math.max(this.distAt(size * 0.01), Math.min(this.distAt(size * 8), this.camera.dist * factor));
    this.requestRender();
  }

  /** Zoom towards a client coordinate on the canvas instead of staying locked to the viewport centre. */
  zoomAt(factor: number, clientX: number, clientY: number): void {
    this.anim = null;
    const size = this.sceneBox ? Math.max(this.sceneBox[4] - this.sceneBox[1], 0.1) : 2;
    const r = this.canvas.getBoundingClientRect();
    const ox = clientX - r.left - r.width / 2;
    const oy = clientY - r.top - r.height / 2;
    const next = zoomCameraAt(this.camera, factor, ox, oy, Math.max(1, r.height), this.distAt(size * 0.01), this.distAt(size * 8));
    this.camera.dist = next.dist;
    this.camera.target = next.target;
    this.requestRender();
  }

  view(name: ViewName): void {
    const yaw = { front: 0, back: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[name];
    const to = this.goal; // a move still under way keeps its zoom and place
    const mid = this.middle();
    if (!mid) {
      this.animateTo({ ...to, yaw, pitch: 0.02, target: [...to.target] });
      this.pivot = [...to.target];
      return;
    }
    const about = [mid[0], to.target[1], mid[2]];
    const at = fromPoint(to, about);
    this.animateTo({ ...to, yaw, pitch: 0.02, target: atPoint({ yaw, pitch: 0.02 }, about, at) });
    this.pivot = about;
    if (this.anim) this.anim.about = about;
  }

  /** On the way to somewhere. */
  get moving(): boolean {
    return this.anim !== null;
  }

  /** How far off a box standing upright fills the height and width of the view, seen from a side. */
  fitDistance(b: number[], yaw: number): number {
    const aspect = Math.max(0.3, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    const hx = (b[3] - b[0]) / 2;
    const hy = Math.max(0.01, (b[4] - b[1]) / 2);
    const hz = (b[5] - b[2]) / 2;
    const sy = Math.abs(Math.sin(yaw));
    const cy = Math.abs(Math.cos(yaw));
    const width = cy * hx + sy * hz; // half-width across the view
    const depth = sy * hx + cy * hz; // half-depth along it: the near face sits this much closer
    const tanV = Math.tan(this.camera.fov / 2);
    return Math.max(hy / tanV, width / (tanV * aspect)) * 1.01 + depth;
  }

  /** Orbit-camera goal so the box fills the view. */
  /**
   * Move the camera to show box b. By default the box's bounding sphere fits, so nothing leaves the
   * view while it turns. `tight` fits the box as seen from the current side instead: a standing body
   * then fills the height of the view, head to feet.
   */
  frame(b: number[] | null, animate = true, tight = false, start?: { yaw: number; pitch: number }): void {
    if (!b) return;
    const from = start ?? this.camera;
    const c: [number, number, number] = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
    const r = Math.max(0.01, Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2);
    const aspect = Math.max(0.3, this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight));
    const fit = Math.min(this.camera.fov, 2 * Math.atan(Math.tan(this.camera.fov / 2) * aspect));
    const near = tight ? this.fitDistance(b, from.yaw) : (r / Math.sin(fit / 2)) * 1.02;
    // Fit the part below what covers the top, then look higher by half of the rest, so that the box sinks into it.
    const height = Math.max(1, this.canvas.clientHeight);
    const covered = Math.min(0.4, this.headroom() / height);
    const dist = near / (1 - covered);
    c[1] += covered * dist * Math.tan(this.camera.fov / 2) * Math.cos(from.pitch);
    const goal: Camera = { ...this.camera, yaw: from.yaw, pitch: from.pitch, dist, target: c };
    if (animate) this.animateTo(goal);
    else {
      this.pivot = null;
      Object.assign(this.camera, goal);
      this.requestRender();
    }
    if (start) this.pivot = "home";
  }

  /** Where the camera is, or is on its way to. */
  get goal(): Camera {
    return this.anim?.to ?? this.camera;
  }

  /** Put the camera somewhere at once, stopping any move under way. */
  jump(to: Omit<Camera, "fov">): void {
    this.anim = null;
    this.pivot = null;
    Object.assign(this.camera, to, { target: [...to.target] });
    this.requestRender();
  }

  animateTo(goal: Camera, dur = 420): void {
    this.pivot = null;
    if (reduceMotion()) {
      Object.assign(this.camera, goal);
      this.anim = null;
      this.requestRender();
      return;
    }
    let dyaw = goal.yaw - this.camera.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.anim = {
      from: { ...this.camera, target: [...this.camera.target] },
      to: { ...goal, yaw: this.camera.yaw + dyaw },
      t0: null,
      dur,
    };
    this.requestRender();
  }

  private stepAnim(t: number): void {
    const a = this.anim!;
    if (a.t0 === null) a.t0 = t;
    const k = Math.min(1, (t - a.t0) / a.dur);
    const e = 1 - Math.pow(1 - k, 3);
    const L = (x: number, y: number): number => x + (y - x) * e;
    this.camera.yaw = L(a.from.yaw, a.to.yaw);
    this.camera.pitch = L(a.from.pitch, a.to.pitch);
    this.camera.dist = L(a.from.dist, a.to.dist);
    if (a.about) {
      const [p, q] = [fromPoint(a.from, a.about), fromPoint(a.to, a.about)];
      this.camera.target = atPoint(this.camera, a.about, [L(p[0], q[0]), L(p[1], q[1]), L(p[2], q[2])]);
    } else this.camera.target = [L(a.from.target[0], a.to.target[0]), L(a.from.target[1], a.to.target[1]), L(a.from.target[2], a.to.target[2])];
    if (k >= 1) this.anim = null;
    this.dirty = true;
  }

  // ---- drawing ----
  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.fboSize = "";
    }
  }

  private setCommon(prog: Program, vp: Mat4, eye: number[]): void {
    const gl = this.gl;
    gl.useProgram(prog.p);
    gl.uniformMatrix4fv(prog.u.uVP, false, vp);
    gl.uniform4fv(prog.u.uClip, this.clip.plane);
    gl.uniform1i(prog.u.uClipOn, this.clip.on ? 1 : 0);
    gl.uniform3fv(prog.u.uQMin, this.quant.min);
    gl.uniform3fv(prog.u.uQExt, this.quant.extent);
    if (prog.u.uEye) gl.uniform3fv(prog.u.uEye, eye);
    if (prog.u.uSelColor) gl.uniform3fv(prog.u.uSelColor, this.selColor);
    if (prog.u.uFlowFrom) gl.uniform4fv(prog.u.uFlowFrom, this.flowFrom);
    this.current = prog;
    this.clearFx(prog.u);
  }

  private clearFx(u: Program["u"]): void {
    const gl = this.gl;
    gl.uniform4f(u.uPivot, 0, 0, 0, 1);
    gl.uniform4f(u.uShift, 0, 0, 0, 0);
    gl.uniform1f(u.uInflate, 0);
    if (!u.uSelColor) return;
    gl.uniform1f(u.uBoost, 1);
    gl.uniform4f(u.uSpot, 0, 0, 0, 0);
    gl.uniform1f(u.uFlow, 0);
  }

  private drawEl(i: number): void {
    const gl = this.gl;
    const e = this.elements[i];
    const f = this.fx?.[i];
    if (!f) {
      const d = this.offsets;
      const z = this.swell;
      if (d) gl.uniform4f(this.current!.u.uShift, d[i * 3], d[i * 3 + 1], d[i * 3 + 2], 0);
      if (z) gl.uniform4f(this.current!.u.uPivot, z[i * 4], z[i * 4 + 1], z[i * 4 + 2], z[i * 4 + 3]);
      gl.drawElements(gl.TRIANGLES, e.n, gl.UNSIGNED_INT, e.o * 4);
      if (d) gl.uniform4f(this.current!.u.uShift, 0, 0, 0, 0);
      if (z) gl.uniform4f(this.current!.u.uPivot, 0, 0, 0, 1);
      return;
    }
    const u = this.current!.u;
    gl.uniform4f(u.uPivot, f.pivot[0], f.pivot[1], f.pivot[2], f.scale);
    gl.uniform4f(u.uShift, f.shift[0], f.shift[1], f.shift[2], f.shear);
    gl.uniform1f(u.uInflate, f.inflate);
    const shaded = Boolean(u.uSelColor);
    if (shaded) {
      gl.uniform1f(u.uBoost, f.boost);
      gl.uniform4fv(u.uSpot, f.spot);
      gl.uniform1f(u.uFlow, f.flow);
      gl.uniform1f(u.uSel, f.tintAmount);
      gl.uniform3fv(u.uSelColor, f.tint);
    }
    gl.drawElements(gl.TRIANGLES, e.n, gl.UNSIGNED_INT, e.o * 4);
    this.clearFx(u);
    if (shaded) {
      gl.uniform1f(u.uSel, 0);
      gl.uniform3fv(u.uSelColor, this.selColor);
    }
  }

  draw(): void {
    const gl = this.gl;
    this.resize();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const bg = this.ground;
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.n || !this.vao) return;
    const { vp, eye } = this.matrices();
    const u = this.main.u;
    this.setCommon(this.main, vp, eye);
    gl.uniform1i(u.uStyle, 0);
    gl.uniform1f(u.uGain, this.filmGain);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);
    if (this.scene) {
      this.drawPanels();
      this.drawScene(this.scene);
      gl.bindVertexArray(null);
      return;
    }

    const anySel = this.selected.some(Boolean);
    if (this.style === "film") {
      this.drawFilm(anySel);
      this.drawBeside(vp, eye, true);
      gl.bindVertexArray(null);
      return;
    }

    const ghostOthers = this.xray && anySel;
    if (this.stack && !this.xray) {
      for (const els of this.stack) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        this.drawSolid(els, anySel);
      }
      for (const { els, alpha } of this.over) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        if (alpha >= 1) {
          this.drawSolid(els, anySel);
          continue;
        }
        // Its depth first, so that only its front surface is blended in.
        gl.colorMask(false, false, false, false);
        this.drawSolid(els, false);
        gl.colorMask(true, true, true, true);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        this.drawSolid(els, false, alpha);
        gl.disable(gl.BLEND);
        gl.depthFunc(gl.LESS);
      }
      this.drawBeside(vp, eye, false);
      gl.bindVertexArray(null);
      return;
    }
    this.drawSolid(this.all(), anySel);
    if (this.xray) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.enable(gl.CULL_FACE);
      gl.uniform1f(u.uAlpha, ghostOthers ? 0.1 : 0.22);
      gl.uniform1f(u.uSel, 0);
      for (let i = 0; i < this.n; i++) {
        if (!this.visible[i] || (ghostOthers && this.selected[i])) continue;
        gl.uniform3fv(u.uColor, this.colors.subarray(i * 3, i * 3 + 3));
        this.drawEl(i);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
    }
    this.drawBeside(vp, eye, false);
    gl.bindVertexArray(null);
  }

  private all(): number[] {
    return Array.from({ length: this.n }, (_, i) => i);
  }

  private drawSolid(els: readonly number[], anySel: boolean, alpha = 1): void {
    const gl = this.gl;
    const u = this.main.u;
    gl.uniform1f(u.uAlpha, alpha);
    for (const i of els) {
      if (!this.visible[i]) continue;
      if (this.xray && !(anySel && this.selected[i])) continue;
      gl.uniform3fv(u.uColor, this.colors.subarray(i * 3, i * 3 + 3));
      gl.uniform1f(u.uSel, this.selected[i] ? 1 : 0);
      this.drawEl(i);
    }
    if (!anySel || this.xray) return;
    // Show the hidden parts of the selection faintly through whatever covers them.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.depthFunc(gl.GREATER);
    gl.uniform1f(u.uAlpha, 0.38);
    gl.uniform1f(u.uSel, 1);
    gl.uniform3fv(u.uColor, this.selColor);
    for (const i of els) if (this.visible[i] && this.selected[i]) this.drawEl(i);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /** The ground of the frames: plain rectangles of the picture. */
  private drawPanels(): void {
    const gl = this.gl;
    if (this.panels.length) {
      const k = this.canvas.width / Math.max(1, this.canvas.clientWidth);
      // A little lighter than the ground of the picture.
      const light = this.ground[1] > 0.5 ? 0.6 : 0.05;
      const [r, g, b] = this.ground.map((v) => v + (1 - v) * light);
      gl.clearColor(r, g, b, 1);
      gl.enable(gl.SCISSOR_TEST);
      for (const p of this.panels) {
        const x = Math.round(p.x * k);
        const y = Math.round(this.canvas.height - (p.y + p.h) * k);
        const w = Math.max(0, Math.round(p.w * k));
        const h = Math.max(0, Math.round(p.h * k));
        if (!w || !h) continue;
        const rad = Math.min(Math.round(12 * k), Math.floor(w / 2), Math.floor(h / 2));
        if (rad <= 1) {
          gl.scissor(x, y, w, h);
          gl.clear(gl.COLOR_BUFFER_BIT);
          continue;
        }
        if (h > rad * 2) {
          gl.scissor(x, y + rad, w, h - rad * 2);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        for (let i = 0; i < rad; i++) {
          const dy = rad - (i + 0.5);
          const dx = Math.round(rad - Math.sqrt(Math.max(0, rad * rad - dy * dy)));
          const sw = w - dx * 2;
          if (sw <= 0) continue;
          gl.scissor(x + dx, y + i, sw, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.scissor(x + dx, y + h - 1 - i, sw, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }
      gl.disable(gl.SCISSOR_TEST);
    }
  }

  private drawBeside(vp: Mat4, eye: number[], film: boolean): void {
    this.drawPanels();
    if (this.extras?.length) this.drawExtras(vp, eye, film);
  }

  /** Detached 3D copies placed beside the body in world space. Their cards lie over the picture, and so does what is on them. */
  private drawExtras(vp: Mat4, eye: number[], film: boolean): void {
    const items = this.extras;
    if (!items?.length) return;
    const gl = this.gl;
    const u = this.main.u;
    gl.uniform1i(u.uClipOn, 0);
    if (film) {
      gl.uniform1i(u.uStyle, 1);
      gl.uniform1f(u.uAlpha, 1);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
    } else {
      gl.uniform1i(u.uStyle, 0);
      gl.uniform1f(u.uAlpha, 1);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    for (const it of items) {
      if (!film) gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(u.uVP, false, multiply(vp, it.model));
      gl.uniform3fv(u.uEye, it.localEye(eye));
      gl.uniform1f(u.uSel, it.selected ? 1 : 0);
      for (const i of it.els) {
        if (film) gl.uniform1f(u.uGain, this.filmGain * this.density(i));
        gl.uniform3fv(u.uColor, it.tints?.get(i) ?? this.colors.subarray(i * 3, i * 3 + 3));
        this.drawEl(i);
      }
    }
    if (film) {
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.uniform1i(u.uStyle, 0);
    }
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uEye, eye);
    gl.uniform1i(u.uClipOn, this.clip.on ? 1 : 0);
  }

  /** The things on a board, each with its own depth, so that one lies wholly over the other. */
  private drawScene(items: readonly SceneItem[]): void {
    const gl = this.gl;
    const u = this.main.u;
    const film = this.style === "film";
    gl.uniform1i(u.uClipOn, 0);
    gl.uniform1i(u.uStyle, film ? 1 : 0);
    gl.uniform1f(u.uSel, 0);
    const paint = (it: SceneItem): void => {
      for (const i of it.els) {
        if (film) gl.uniform1f(u.uGain, this.filmGain * it.alpha * this.density(i));
        gl.uniform3fv(u.uColor, it.color ?? it.tints.get(i) ?? this.colors.subarray(i * 3, i * 3 + 3));
        this.drawEl(i);
      }
    };
    for (const it of items) {
      gl.uniformMatrix4fv(u.uVP, false, it.mvp);
      gl.uniform3fv(u.uEye, it.eye);
      if (film || this.xray || it.ghost) {
        gl.enable(gl.BLEND);
        if (film) {
          gl.disable(gl.DEPTH_TEST);
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.uniform1f(u.uAlpha, 1);
        } else {
          gl.clear(gl.DEPTH_BUFFER_BIT);
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          gl.enable(gl.CULL_FACE);
          gl.uniform1f(u.uAlpha, it.ghost ?? 0.3 * it.alpha);
        }
        gl.depthMask(false);
        paint(it);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST);
        continue;
      }
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(u.uAlpha, it.alpha);
      if (it.alpha >= 1) {
        paint(it);
        continue;
      }
      // Its depth first, so that only its front surface is blended in.
      gl.colorMask(false, false, false, false);
      paint(it);
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      paint(it);
      gl.disable(gl.BLEND);
      gl.depthFunc(gl.LESS);
    }
    gl.uniform1i(u.uStyle, 0);
  }

  /** Things in solid colours, on clear ground or one of a colour: the small pictures. Rows run from the top. */
  snapshot(items: readonly SceneItem[], width: number, height = width, ground: Rgb | null = null): ImageData | null {
    const gl = this.gl;
    if (!this.n || !this.vao) return null;
    const fbo = gl.createFramebuffer();
    const buffers = [gl.createRenderbuffer(), gl.createRenderbuffer()];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    for (const [k, format, spot] of [[0, gl.RGBA8, gl.COLOR_ATTACHMENT0], [1, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffers[k]);
      gl.renderbufferStorage(gl.RENDERBUFFER, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, spot, gl.RENDERBUFFER, buffers[k]);
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(...(ground ?? [0, 0, 0]), ground ? 1 : 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.vao);
    this.setCommon(this.main, items[0].mvp, items[0].eye);
    // Whatever moves or glows on the page has no part in it.
    const { style, xray, fx, offsets, swell } = this;
    Object.assign(this, { style: "solid", xray: false, fx: null, offsets: null, swell: null });
    this.drawScene(items);
    Object.assign(this, { style, xray, fx, offsets, swell });
    const px = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    for (const b of buffers) gl.deleteRenderbuffer(b);
    const out = new ImageData(width, height);
    const row = width * 4;
    for (let y = 0; y < height; y++) out.data.set(px.subarray((height - 1 - y) * row, (height - y) * row), y * row);
    return out;
  }

  /** Bone reads brightest on a radiograph, soft tissue faintest. */
  private density(i: number): number {
    const { t } = this.elements[i];
    return t === "bone" ? 1 : t === "cartilage" || t === "ligament" ? 0.55 : t === "skin" || t === "fascia" ? 0.12 : 0.3;
  }

  /** Additive "radiograph" look: every visible surface glows at grazing angles. */
  private drawFilm(anySel: boolean): void {
    const gl = this.gl;
    const u = this.main.u;
    gl.uniform1i(u.uStyle, 1);
    gl.uniform1f(u.uAlpha, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform1f(u.uSel, 0);
    const dim = anySel ? 0.55 : 1;
    gl.uniform1f(u.uGain, this.filmGain * dim);
    for (let i = 0; i < this.n; i++) {
      if (!this.visible[i] || this.selected[i]) continue;
      gl.uniform1f(u.uGain, this.filmGain * dim * this.density(i) * (this.glow?.[i] ?? 1));
      gl.uniform3fv(u.uColor, this.colors.subarray(i * 3, i * 3 + 3));
      this.drawEl(i);
    }
    if (anySel) {
      gl.uniform1f(u.uSel, 1);
      gl.uniform1f(u.uGain, this.filmGain);
      gl.uniform3fv(u.uColor, this.selColor);
      for (let i = 0; i < this.n; i++) if (this.visible[i] && this.selected[i]) this.drawEl(i);
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.uniform1i(u.uStyle, 0);
  }

  /** Element index under the given client coordinates, or -1 (ignores detached clones). */
  pick(clientX: number, clientY: number): number {
    const hit = this.pickHit(clientX, clientY);
    return hit?.kind === "body" ? hit.mesh : -1;
  }

  /** Hit test returning either a body mesh or a detached 3D clone under the client coordinates. */
  pickHit(clientX: number, clientY: number, allVisible = false): { kind: "body"; mesh: number } | { kind: "extra"; index: number } | null {
    if (!this.n || !this.vao) return null;
    this.resize();
    const W = this.canvas.width;
    const H = this.canvas.height;
    const rect = this.canvas.getBoundingClientRect();
    const x = Math.floor((clientX - rect.left) * (W / rect.width));
    const y = Math.floor((rect.bottom - clientY) * (H / rect.height));
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    const px = this.readIds(x, y, 1, 1, allVisible);
    const id = px[0] | (px[1] << 8) | (px[2] << 16);
    if (id <= 0) return null;
    if (id <= this.n) return { kind: "body", mesh: id - 1 };
    const idx = id - this.n - 1;
    return this.extras && idx < this.extras.length ? { kind: "extra", index: idx } : null;
  }

  /**
   * What lies on the board under a place on the page, or within `slack` pixels of it: its number in the scene, and
   * the mesh. Thin vessels and nerves are easier to take hold of that way.
   */
  pickScene(clientX: number, clientY: number, slack = 4): { item: number; mesh: number } | null {
    if (!this.scene?.length || !this.n || !this.vao) return null;
    this.resize();
    const { width: W, height: H } = this.canvas;
    const rect = this.canvas.getBoundingClientRect();
    const k = W / rect.width;
    const x = Math.floor((clientX - rect.left) * k);
    const y = Math.floor((rect.bottom - clientY) * k);
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    const r = Math.round(slack * k);
    const [x0, y0] = [Math.max(0, x - r), Math.max(0, y - r)];
    const [w, h] = [Math.min(W, x + r + 1) - x0, Math.min(H, y + r + 1) - y0];
    const px = this.readIds(x0, y0, w, h);
    let id = 0;
    let near = Infinity;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const o = (j * w + i) * 4;
        const v = px[o] | (px[o + 1] << 8) | (px[o + 2] << 16);
        const d = Math.hypot(x0 + i - x, y0 + j - y);
        if (v && d < near && d <= r + 0.5) [id, near] = [v, d];
      }
    }
    for (let item = 0; id > 0 && item < this.scene.length; item++) {
      const { els } = this.scene[item];
      if (id <= els.length) return { item, mesh: els[id - 1] };
      id -= els.length;
    }
    return null;
  }

  /** Which element is in front at every place on the canvas, in CSS pixels (-1 for none). */
  idMap(): (x: number, y: number) => number {
    if (!this.n || !this.vao) return () => -1;
    this.resize();
    const W = this.canvas.width;
    const H = this.canvas.height;
    const px = this.readIds(0, 0, W, H);
    const kx = W / this.canvas.clientWidth;
    const ky = H / this.canvas.clientHeight;
    return (cx, cy) => {
      const x = Math.floor(cx * kx);
      const y = H - 1 - Math.floor(cy * ky);
      if (x < 0 || y < 0 || x >= W || y >= H) return -1;
      const i = (y * W + x) * 4;
      return (px[i] | (px[i + 1] << 8) | (px[i + 2] << 16)) - 1;
    };
  }

  /** Draw every visible element in a colour that is its number, and read a part of that picture. */
  private readIds(x: number, y: number, w: number, h: number, allVisible = false): Uint8Array {
    const gl = this.gl;
    const W = this.canvas.width;
    const H = this.canvas.height;
    if (!this.fbo || this.fboSize !== `${W}x${H}`) {
      if (this.fbo) {
        gl.deleteFramebuffer(this.fbo);
        gl.deleteRenderbuffer(this.rbC);
        gl.deleteRenderbuffer(this.rbD);
      }
      this.fbo = gl.createFramebuffer();
      this.rbC = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.rbC);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, W, H);
      this.rbD = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.rbD);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.rbC);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.rbD);
      this.fboSize = `${W}x${H}`;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    const { vp, eye } = this.matrices();
    this.setCommon(this.pickProg, vp, eye);
    gl.bindVertexArray(this.vao);
    const anySel = this.selected.some(Boolean);
    const id = new Float32Array(3);
    if (this.scene) {
      // Counted through all the things on the board: the same mesh may be there more than once.
      let k = 0;
      gl.uniform1i(this.pickProg.u.uClipOn, 0);
      for (const it of this.scene) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(this.pickProg.u.uVP, false, it.mvp);
        for (const i of it.els) {
          k++;
          id[0] = (k & 255) / 255;
          id[1] = ((k >> 8) & 255) / 255;
          id[2] = ((k >> 16) & 255) / 255;
          gl.uniform3fv(this.pickProg.u.uColor, id);
          this.drawEl(i);
        }
      }
    }
    const layers = this.scene ? [] : this.stack && !this.xray ? [...this.stack, ...this.over.filter((g) => g.alpha > 0.5).map((g) => g.els)] : [this.all()];
    for (const els of layers) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      for (const i of els) {
        if (!this.visible[i]) continue;
        if (!allVisible && this.xray && anySel && !this.selected[i]) continue; // in X-ray, only solid structures are clickable
        const k = i + 1;
        id[0] = (k & 255) / 255;
        id[1] = ((k >> 8) & 255) / 255;
        id[2] = ((k >> 16) & 255) / 255;
        gl.uniform3fv(this.pickProg.u.uColor, id);
        this.drawEl(i);
      }
    }
    if (!this.scene && this.extras?.length) {
      gl.uniform1i(this.pickProg.u.uClipOn, 0);
      for (let ei = 0; ei < this.extras.length; ei++) {
        const it = this.extras[ei];
        gl.clear(gl.DEPTH_BUFFER_BIT);
        const k = this.n + 1 + ei;
        id[0] = (k & 255) / 255;
        id[1] = ((k >> 8) & 255) / 255;
        id[2] = ((k >> 16) & 255) / 255;
        gl.uniformMatrix4fv(this.pickProg.u.uVP, false, multiply(vp, it.model));
        gl.uniform3fv(this.pickProg.u.uColor, id);
        for (const i of it.els) this.drawEl(i);
      }
    }
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return px;
  }

  /** Where the viewer stands, in metres. */
  get viewer(): [number, number, number] {
    return this.eye();
  }

  /** The line of sight through a place on the page (client coordinates). */
  ray(clientX: number, clientY: number): { from: [number, number, number]; dir: [number, number, number] } {
    const from = this.eye();
    const r = this.canvas.getBoundingClientRect();
    const tan = Math.tan(this.camera.fov / 2);
    const x = (((clientX - r.left) / r.width) * 2 - 1) * tan * (this.canvas.width / Math.max(1, this.canvas.height));
    const y = (1 - ((clientY - r.top) / r.height) * 2) * tan;
    const { yaw, pitch } = this.camera;
    const f = [-Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw)];
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const up = [-Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch) * Math.cos(yaw)];
    const d = [0, 1, 2].map((a) => f[a] + right[a] * x + up[a] * y);
    const k = 1 / Math.hypot(d[0], d[1], d[2]);
    return { from, dir: [d[0] * k, d[1] * k, d[2] * k] };
  }

  /** World point -> CSS pixel position inside the canvas, or null when behind the camera. */
  project(p: number[]): [number, number] | null {
    const { vp } = this.matrices();
    const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
    const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
    const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    if (w <= 0) return null;
    return [((x / w) * 0.5 + 0.5) * this.canvas.clientWidth, (1 - ((y / w) * 0.5 + 0.5)) * this.canvas.clientHeight];
  }
}
