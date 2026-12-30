import { BrailleCanvas } from "../braille.ts";
import { CellBuffer } from "../buffer.ts";
import { STYLE, drawTitle } from "../components/common.ts";
import {
  normalizeAnsiToken,
  normalizeHex,
  type CellStyle,
  type ColorRole,
  type ColorToken,
  type SvgSpec,
  type SvgTexture,
} from "../types.ts";
import { sanitizeText, textWidth, truncateText } from "../width.ts";
import { svgSizeClass, type SvgSizeClass as SizeClass } from "./size.ts";
import { SvgError, parseSvg, type SvgElement } from "./parse.ts";
import { parsePath, type Pt, type SubPath } from "./path.ts";

type Matrix = [number, number, number, number, number, number];


const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function applyMatrix(m: Matrix, x: number, y: number): Pt {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function determinant(m: Matrix): number {
  return Math.abs(m[0] * m[3] - m[1] * m[2]);
}

function parseTransform(value: string | undefined): Matrix {
  if (!value || !value.trim()) return IDENTITY;
  let out: Matrix = IDENTITY;
  let consumed = 0;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(value))) {
    const gap = value.slice(consumed, match.index);
    if (gap.trim() && !/^[\s,]+$/.test(gap)) throw new SvgError(`Invalid transform syntax: ${value}`);
    consumed = match.index + match[0].length;
    const name = match[1];
    const args = (match[2].match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []).map(Number);
    let m: Matrix;
    if (name === "translate" && (args.length === 1 || args.length === 2)) {
      m = [1, 0, 0, 1, args[0], args[1] ?? 0];
    } else if (name === "scale" && (args.length === 1 || args.length === 2)) {
      m = [args[0], 0, 0, args[1] ?? args[0], 0, 0];
    } else if (name === "rotate" && (args.length === 1 || args.length === 3)) {
      const rad = (args[0] * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rot: Matrix = [cos, sin, -sin, cos, 0, 0];
      if (args.length === 3) {
        const [cx, cy] = [args[1], args[2]];
        m = multiply(multiply([1, 0, 0, 1, cx, cy], rot), [1, 0, 0, 1, -cx, -cy]);
      } else m = rot;
    } else if (name === "matrix" && args.length === 6) {
      m = [args[0], args[1], args[2], args[3], args[4], args[5]];
    } else if (name === "skewX" && args.length === 1) {
      m = [1, 0, Math.tan((args[0] * Math.PI) / 180), 1, 0, 0];
    } else if (name === "skewY" && args.length === 1) {
      m = [1, Math.tan((args[0] * Math.PI) / 180), 0, 1, 0, 0];
    } else {
      throw new SvgError(`Unsupported transform: ${match[0]}`);
    }
    out = multiply(out, m);
  }
  if (value.slice(consumed).trim() && !/^[\s,]+$/.test(value.slice(consumed))) {
    throw new SvgError(`Invalid transform syntax: ${value}`);
  }
  return out;
}

const NAMED_COLORS: Record<string, string> = {
  black: "#1e1e1e",
  white: "#f5f5f5",
  red: "#ef4444",
  green: "#22c55e",
  blue: "#3b82f6",
  yellow: "#eab308",
  orange: "#f97316",
  purple: "#a855f7",
  gray: "#9ca3af",
  grey: "#9ca3af",
  cyan: "#06b6d4",
  magenta: "#ec4899",
  lime: "#84cc16",
  teal: "#14b8a6",
  pink: "#f472b6",
  brown: "#a16207",
  silver: "#c0c0c0",
  navy: "#1e3a8a",
  gold: "#fbbf24",
};

const ROLE_COLORS = new Set<ColorRole>([
  "text",
  "muted",
  "faint",
  "accent",
  "axis",
  "grid",
  "border",
  "surface",
  "on-solid",
  "success",
  "warning",
  "danger",
  "info",
  "series-0",
  "series-1",
  "series-2",
  "series-3",
  "series-4",
  "series-5",
]);

function resolvePaint(value: string | undefined): ColorToken | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (!v || v === "none" || v === "transparent") return null;
  if (v === "currentcolor") return "text";
  if (v.startsWith("#")) return (normalizeHex(v) ?? "muted") as ColorToken;
  const ansi = normalizeAnsiToken(v);
  if (ansi) return ansi;
  if (NAMED_COLORS[v]) return NAMED_COLORS[v] as ColorToken;
  const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(v);
  if (rgb) {
    const toHex = (n: string): string => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, "0");
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}` as ColorToken;
  }
  if (ROLE_COLORS.has(v as ColorRole)) return v as ColorRole;
  return "muted";
}

function parseStyleAttr(value: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value) return out;
  for (const part of value.split(";")) {
    const idx = part.indexOf(":");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "fill-opacity", "stroke-opacity", "font-size", "font-weight", "text-anchor", "background"].includes(key)) {
      out[key] = val;
    }
  }
  return out;
}

interface Ctx {
  matrix: Matrix;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dash?: number[];
  opacity: number;
  fillOpacity: number;
  strokeOpacity: number;
  texture?: SvgTexture;
  fontSize: number;
  fontWeight: "normal" | "bold";
  anchor: "start" | "middle" | "end";
  sizeClass?: SizeClass;
  background?: string;
  arrowEnd: boolean;
  arrowStart: boolean;
}

function numberAttr(attrs: Record<string, string>, name: string, fallback?: number): number {
  const raw = attrs[name];
  if (raw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new SvgError(`Missing attribute ${name}`);
  }
  const value = Number(raw.replace(/px$/, "").trim());
  if (!Number.isFinite(value)) throw new SvgError(`Attribute ${name} is not a valid number: ${raw}`);
  return value;
}

function flushNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function lengthAttr(attrs: Record<string, string>, name: string, fallback: number | undefined, reference: number): number {
  const raw = attrs[name];
  if (raw === undefined) {
    if (fallback !== undefined) return fallback;
    throw new SvgError(`Missing attribute ${name}`);
  }
  const trimmed = raw.trim();
  if (trimmed.endsWith("%")) {
    const n = Number(trimmed.slice(0, -1));
    if (Number.isFinite(n)) return (n / 100) * reference;
    throw new SvgError(`Attribute ${name} is not a valid percentage: ${raw}`);
  }
  return numberAttr(attrs, name, fallback);
}

function childCtx(parent: Ctx, el: SvgElement): Ctx {
  const style = parseStyleAttr(el.attrs.style);
  const get = (key: string): string | undefined => style[key] ?? el.attrs[key];
  const ctx: Ctx = { ...parent, matrix: parent.matrix };
  const transformRaw = get("transform");
  if (transformRaw) ctx.matrix = multiply(parent.matrix, parseTransform(transformRaw));
  const fillRaw = get("fill");
  if (fillRaw !== undefined && fillRaw.toLowerCase() !== "inherit") ctx.fill = fillRaw.toLowerCase();
  const strokeRaw = get("stroke");
  if (strokeRaw !== undefined && strokeRaw.toLowerCase() !== "inherit") ctx.stroke = strokeRaw.toLowerCase();
  const sw = get("stroke-width");
  if (sw !== undefined) {
    const n = Number(sw.replace(/px$/, ""));
    if (Number.isFinite(n) && n >= 0) ctx.strokeWidth = n;
  }
  const dashRaw = get("stroke-dasharray");
  if (dashRaw !== undefined) {
    if (dashRaw.trim().toLowerCase() === "none") ctx.dash = undefined;
    else {
      const nums = (dashRaw.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) ?? []).map(Number);
      if (nums.length > 0 && nums.every((n) => Number.isFinite(n) && n >= 0)) ctx.dash = nums;
    }
  }
  const op = get("opacity");
  if (op !== undefined) {
    const n = Number(op);
    if (Number.isFinite(n)) ctx.opacity = parent.opacity * Math.max(0, Math.min(1, n));
  }
  const fop = get("fill-opacity");
  if (fop !== undefined) {
    const n = Number(fop);
    if (Number.isFinite(n)) ctx.fillOpacity = Math.max(0, Math.min(1, n));
  }
  const sop = get("stroke-opacity");
  if (sop !== undefined) {
    const n = Number(sop);
    if (Number.isFinite(n)) ctx.strokeOpacity = Math.max(0, Math.min(1, n));
  }
  const tex = el.attrs["data-texture"];
  if (tex === "density" || tex === "dots" || tex === "solid") ctx.texture = tex;
  const fs = get("font-size");
  if (fs !== undefined) {
    const n = Number(fs.replace(/px$/, ""));
    if (Number.isFinite(n) && n > 0) ctx.fontSize = n;
  }
  const fw = get("font-weight");
  if (fw !== undefined) ctx.fontWeight = fw === "bold" || Number(fw) >= 600 ? "bold" : "normal";
  const anchor = get("text-anchor");
  if (anchor === "start" || anchor === "middle" || anchor === "end") ctx.anchor = anchor;
  const size = el.attrs["data-size"];
  if (size === "small" || size === "normal" || size === "large" || size === "huge") ctx.sizeClass = size;
  const bg = get("background") ?? get("data-bg");
  if (bg !== undefined) ctx.background = bg;
  const me = get("marker-end");
  if (me !== undefined) ctx.arrowEnd = me.trim().toLowerCase() !== "none" && me.trim() !== "";
  const ms = get("marker-start");
  if (ms !== undefined) ctx.arrowStart = ms.trim().toLowerCase() !== "none" && ms.trim() !== "";
  const arrow = el.attrs["data-arrow"];
  if (arrow !== undefined) {
    ctx.arrowStart = arrow === "start" || arrow === "both";
    ctx.arrowEnd = arrow === "end" || arrow === "both";
  }
  return ctx;
}

function shapePoints(el: SvgElement, ctx: Ctx, viewW: number, viewH: number): { paths: SubPath[]; points: Pt[] } {
  const a = el.attrs;
  const transform = (paths: SubPath[]): SubPath[] =>
    paths.map((p) => ({ closed: p.closed, points: p.points.map(([x, y]) => applyMatrix(ctx.matrix, x, y)) }));
  switch (el.tag) {
    case "line": {
      const p1: Pt = [numberAttr(a, "x1", 0), numberAttr(a, "y1", 0)];
      const p2: Pt = [numberAttr(a, "x2", 0), numberAttr(a, "y2", 0)];
      return { paths: transform([{ points: [p1, p2], closed: false }]), points: [p1, p2] };
    }
    case "polyline":
    case "polygon": {
      const nums = (a.points ?? "").match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g)?.map(Number) ?? [];
      if (nums.length < 4 || nums.length % 2 !== 0) throw new SvgError(`${el.tag} points need an even number of coordinates`);
      const pts: Pt[] = [];
      for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
      return {
        paths: transform([{ points: pts, closed: el.tag === "polygon" }]),
        points: pts,
      };
    }
    case "rect": {
      const x = lengthAttr(a, "x", 0, viewW);
      const y = lengthAttr(a, "y", 0, viewH);
      const w = lengthAttr(a, "width", undefined, viewW);
      const h = lengthAttr(a, "height", undefined, viewH);
      if (!(w > 0) || !(h > 0)) throw new SvgError("rect requires positive width and height");
      const rxRaw = a.rx !== undefined ? lengthAttr(a, "rx", 0, viewW) : a.ry !== undefined ? lengthAttr(a, "ry", 0, viewH) : 0;
      const ryRaw = a.ry !== undefined ? lengthAttr(a, "ry", 0, viewH) : rxRaw;
      const rx = Math.max(0, Math.min(Math.abs(rxRaw), w / 2));
      const ry = Math.max(0, Math.min(Math.abs(ryRaw), h / 2));
      let pts: Pt[];
      if (rx === 0 || ry === 0) {
        pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
      } else {
        pts = [];
        const corners: [number, number, number][] = [
          [x + w - rx, y + ry, -Math.PI / 2],
          [x + w - rx, y + h - ry, 0],
          [x + rx, y + h - ry, Math.PI / 2],
          [x + rx, y + ry, Math.PI],
        ];
        for (const [cx, cy, startAngle] of corners) {
          for (let s = 0; s <= 6; s++) {
            const angle = startAngle + (s / 6) * (Math.PI / 2);
            pts.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
          }
        }
      }
      return { paths: transform([{ points: pts, closed: true }]), points: pts };
    }
    case "circle":
    case "ellipse": {
      const cx = numberAttr(a, "cx", 0);
      const cy = numberAttr(a, "cy", 0);
      const rx = el.tag === "circle" ? numberAttr(a, "r") : numberAttr(a, "rx");
      const ry = el.tag === "circle" ? rx : numberAttr(a, "ry");
      if (!(rx > 0) || !(ry > 0)) throw new SvgError(`${el.tag} requires a positive radius`);
      const pts: Pt[] = [];
      const steps = 72;
      for (let s = 0; s < steps; s++) {
        const angle = (s / steps) * Math.PI * 2;
        pts.push([cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
      }
      return { paths: transform([{ points: pts, closed: true }]), points: pts };
    }
    case "path": {
      if (!a.d) throw new SvgError("path is missing the d attribute");
      const parsed = parsePath(a.d);
      const all: Pt[] = parsed.flatMap((p) => p.points);
      return { paths: transform(parsed), points: all };
    }
    default:
      return { paths: [], points: [] };
  }
}

function insideEvenOdd(paths: readonly SubPath[], x: number, y: number): boolean {
  let inside = false;
  for (const path of paths) {
    const pts = path.points;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

const TEXTURE_GLYPHS: Record<SvgTexture, string[]> = {
  density: ["░", "▒", "▓", "█"],
  dots: ["·", "•", "●", "█"],
  solid: ["░", "▓", "█", "█"],
};

function fillGlyph(coverage: number, texture: SvgTexture): string {
  if (coverage < 0.1) return "";
  const idx = texture === "solid" ? (coverage >= 0.45 ? 2 : 0) : coverage >= 0.85 ? 3 : coverage >= 0.6 ? 2 : coverage >= 0.33 ? 1 : 0;
  return TEXTURE_GLYPHS[texture][idx];
}

function angleOf(from: Pt, to: Pt): number {
  return Math.atan2(to[1] - from[1], to[0] - from[0]);
}

function drawSolidPath(canvas: BrailleCanvas, pts: readonly Pt[], closed: boolean, role: ColorToken, width: number): void {
  const offsets: [number, number][] = [];
  for (let k = 0; k < width; k++) offsets.push([Math.floor(k % 2), Math.floor(k / 2)]);
  const segs = pts.length - 1 + (closed && pts.length > 1 ? 1 : 0);
  for (let s = 0; s < segs; s++) {
    const a = pts[s];
    const b = pts[(s + 1) % pts.length];
    for (const [ox, oy] of offsets) canvas.line(a[0] + ox, a[1] + oy, b[0] + ox, b[1] + oy, role);
  }
}

function drawDashedPath(
  canvas: BrailleCanvas,
  pts: readonly Pt[],
  closed: boolean,
  role: ColorToken,
  width: number,
  onPx: number,
  offPx: number,
): void {
  const period = onPx + offPx;
  let travelled = 0;
  const segs = pts.length - 1 + (closed && pts.length > 1 ? 1 : 0);
  const offsets: [number, number][] = [];
  for (let k = 0; k < width; k++) offsets.push([Math.floor(k % 2), Math.floor(k / 2)]);
  for (let s = 0; s < segs; s++) {
    const a = pts[s];
    const b = pts[(s + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    const steps = Math.max(1, Math.ceil(len * 2));
    for (let k = 0; k <= steps; k++) {
      const d = travelled + (len * k) / steps;
      if (d % period <= onPx) {
        const x = a[0] + ((b[0] - a[0]) * k) / steps;
        const y = a[1] + ((b[1] - a[1]) * k) / steps;
        for (const [ox, oy] of offsets) canvas.plot(x + ox, y + oy, role);
      }
    }
    travelled += len;
  }
}

function arrowhead(canvas: BrailleCanvas, tip: Pt, from: Pt, role: ColorToken, width: number, sizePx: number): void {
  const back = angleOf(tip, from);
  const spread = 0.48;
  for (const sign of [-1, 1]) {
    const angle = back + sign * spread;
    const wing: Pt = [tip[0] + Math.cos(angle) * sizePx, tip[1] + Math.sin(angle) * sizePx];
    drawSolidPath(canvas, [tip, wing], false, role, Math.max(1, width - 1));
  }
}

const SUPERSCRIPT: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾",
  a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", i: "ⁱ", j: "ʲ", k: "ᵏ", l: "ˡ", m: "ᵐ",
  n: "ⁿ", o: "ᵒ", p: "ᵖ", r: "ʳ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ", x: "ˣ", y: "ʸ", z: "ᶻ",
};

function toFullwidth(text: string): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (ch === " ") out += "\u3000";
    else if (cp >= 0x21 && cp <= 0x7e) out += String.fromCodePoint(cp + 0xfee0);
    else out += ch;
  }
  return out;
}

function sizedText(text: string, size: SizeClass): { text: string; bold: boolean } {
  const clean = sanitizeText(text);
  if (size === "small") {
    let out = "";
    for (const ch of clean) out += SUPERSCRIPT[ch.toLowerCase()] ?? ch;
    return { text: out, bold: false };
  }
  if (size === "large") return { text: toFullwidth(clean), bold: false };
  if (size === "huge") return { text: toFullwidth(clean), bold: true };
  return { text: clean, bold: false };
}

/**
 * Render an SVG schematic into a CellBuffer.
 *
 * - Strokes: pixel-perfect Bresenham lines on a 2x4-dot Braille canvas. Mapping
 *   the viewBox proportionally onto braille pixels automatically compensates for
 *   the roughly 1:2 terminal cell aspect ratio, so squares stay square.
 * - Fills: coverage-based textures (density / dots / solid) built into cells.
 * - Text: native terminal characters (never bitmap glyphs), with Unicode-based
 *   size variants (small superscripts, large fullwidth, huge fullwidth+bold),
 *   foreground color and optional background color.
 */
export function renderSvg(spec: SvgSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  if (!spec.svg) throw new SvgError("SVG file not loaded yet: resolve src in the TUI/preview adapter before rendering");
  const doc = parseSvg(spec.svg);
  const [vbX, vbY, vbW, vbH] = doc.viewBox;
  // Use the shorter side so label sizes stay readable for wide, square and tall viewBoxes alike.
  const sizeRef = Math.min(vbW, vbH);
  const titleH = spec.title ? 1 : 0;
  // Auto-size to roughly 40–60% of the available line width (chosen from aspect),
  // enforce min/max columns and keep a 2-column edge margin. An explicit spec.cols overrides.
  const SIDE_MARGIN = 2;
  const MIN_AUTO_COLS = 8;
  const MAX_AUTO_COLS = 96;
  const maxFit = Math.max(1, width - SIDE_MARGIN * 2);
  const aspect = vbW / vbH;
  const preferredRatio = aspect >= 1.5 ? 0.6 : aspect <= 0.75 ? 0.4 : 0.5;
  const autoCols = Math.max(
    Math.min(MIN_AUTO_COLS, maxFit),
    Math.min(Math.min(MAX_AUTO_COLS, maxFit), Math.round(width * preferredRatio)),
  );
  const requestedCols = spec.cols ?? autoCols;
  let targetCols = Math.min(width, Math.max(4, requestedCols));
  const rowCap = Math.max(3, Math.min(80, spec.height ?? 40));
  let scale = (targetCols * 2) / vbW;
  let rows = Math.max(1, Math.ceil((vbH * scale) / 4));
  if (rows > rowCap) {
    scale = (rowCap * 4) / vbH;
    rows = rowCap;
  }
  const cols = targetCols;
  const xOffset = Math.max(0, Math.floor((cols * 2 - vbW * scale) / 2));
  const canvas = new BrailleCanvas(cols, rows);
  // Overlay layer in SVG paint order: fills and native text share it, so a later
  // filled face can cover text that was painted before it.
  const layer = new CellBuffer(cols, rows);
  const toPixel = (x: number, y: number): Pt => [(x - vbX) * scale + xOffset, (y - vbY) * scale];

  const rootCtx: Ctx = {
    matrix: IDENTITY,
    fill: "none",
    // SVG has NO implicit palette colour (the automatic palette is a Plot feature):
    // omitted stroke follows currentColor / plain text colour. Set stroke explicitly
    // (role name or hex) on elements that should be coloured.
    stroke: "currentcolor",
    strokeWidth: 1,
    opacity: 1,
    fillOpacity: 1,
    strokeOpacity: 1,
    fontSize: Math.max(1, sizeRef * 0.09),
    fontWeight: "normal",
    anchor: "start",
    arrowEnd: false,
    arrowStart: false,
  };

  const paintFill = (paths: readonly SubPath[], ctx: Ctx, texture: SvgTexture, color: ColorToken): void => {
    const opacity = ctx.opacity * ctx.fillOpacity;
    if (opacity <= 0.01) return;
    const pixelPaths = paths.map((p) => ({ closed: true, points: p.points.map(([x, y]) => toPixel(x, y)) }));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pixelPaths) {
      for (const [x, y] of p.points) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const c0 = Math.max(0, Math.floor(minX / 2));
    const c1 = Math.min(cols - 1, Math.floor(maxX / 2));
    const r0 = Math.max(0, Math.floor(minY / 4));
    const r1 = Math.min(rows - 1, Math.floor(maxY / 4));
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        let hits = 0;
        for (let sy = 0; sy < 4; sy++) {
          for (let sx = 0; sx < 2; sx++) {
            if (insideEvenOdd(pixelPaths, cx * 2 + sx + 0.5, cy * 4 + sy + 0.5)) hits++;
          }
        }
        if (hits === 0) continue;
        const cov = (hits / 8) * opacity;
        const glyph = fillGlyph(cov, texture);
        if (!glyph) continue;
        layer.put(cx, cy, glyph, { fg: color });
        // Opaque fills hide earlier strokes completely enough to make paint order readable.
        if (cov >= 0.5) canvas.clearCell(cx, cy);
      }
    }
  };

  const paintStroke = (paths: readonly SubPath[], ctx: Ctx, color: ColorToken): void => {
    if (ctx.opacity * ctx.strokeOpacity <= 0.01) return;
    // Vector-display look: every stroke is a single Braille pixel (hairline). SVG
    // stroke-width is accepted for compatibility but never thickens the line.
    const widthPx = 1;
    let dashOn = 0;
    let dashOff = 0;
    if (ctx.dash && ctx.dash.length > 0) {
      const dashScale = scale * Math.sqrt(determinant(ctx.matrix));
      const pattern = ctx.dash.length % 2 === 1 ? [...ctx.dash, ...ctx.dash] : ctx.dash;
      dashOn = Math.max(0.8, (pattern[0] ?? 0) * dashScale);
      dashOff = Math.max(0.6, (pattern[1] ?? pattern[0] ?? 0) * dashScale);
    }
    for (const path of paths) {
      if (path.points.length < 2) continue;
      const pts = path.points.map(([x, y]) => toPixel(x, y));
      if (dashOn > 0) drawDashedPath(canvas, pts, path.closed, color, widthPx, dashOn, dashOff);
      else drawSolidPath(canvas, pts, path.closed, color, widthPx);
      const arrowSize = 3 + widthPx * 2;
      if (ctx.arrowEnd) {
        const tip = pts[pts.length - 1];
        let from = pts[pts.length - 2];
        if (Math.hypot(tip[0] - from[0], tip[1] - from[1]) < 0.01 && pts.length > 2) from = pts[pts.length - 3];
        arrowhead(canvas, tip, from, color, widthPx, arrowSize);
      }
      if (ctx.arrowStart) {
        const tip = pts[0];
        let from = pts[1];
        if (Math.hypot(tip[0] - from[0], tip[1] - from[1]) < 0.01 && pts.length > 2) from = pts[2];
        arrowhead(canvas, tip, from, color, widthPx, arrowSize);
      }
    }
  };

  const paintText = (tx: number, ty: number, raw: string, ctx: Ctx): void => {
    const [px, py] = applyMatrix(ctx.matrix, tx, ty);
    const pixel = toPixel(px, py);
    const textColor = resolvePaint(ctx.fill && ctx.fill !== "none" ? ctx.fill : "currentcolor") ?? "text";
    const bgColor = resolvePaint(ctx.background);
    const size: SizeClass = ctx.sizeClass ?? svgSizeClass(ctx.fontSize / sizeRef);
    const sized = sizedText(raw, size);
    const style: CellStyle = { fg: textColor, bg: bgColor ?? undefined };
    if (ctx.fontWeight === "bold" || sized.bold) style.bold = true;
    let content = sized.text;
    let contentW = textWidth(content);
    if (contentW > cols) {
      content = truncateText(content, cols, "…");
      contentW = textWidth(content);
    }
    if (contentW === 0) return;
    let col = Math.floor(pixel[0] / 2);
    if (ctx.anchor === "middle") col -= Math.floor(contentW / 2);
    else if (ctx.anchor === "end") col -= contentW;
    col = Math.max(0, Math.min(cols - contentW, col));
    const row = Math.max(0, Math.min(rows - 1, Math.floor(pixel[1] / 4)));
    // Text painted now covers earlier strokes and fills in these cells; later fills/text/strokes may cover it again.
    for (let cx = col; cx < col + contentW; cx++) canvas.clearCell(cx, row);
    layer.putText(col, row, content, style, contentW);
  };

  const walk = (el: SvgElement, parent: Ctx): void => {
    if (el.tag === "title" || el.tag === "desc") return;
    const ctx = childCtx(parent, el);
    if (el.tag === "g" || el.tag === "svg") {
      for (const child of el.children) walk(child, ctx);
      return;
    }
    if (el.tag === "text") {
      const raw = el.text.trim();
      if (!raw) return;
      paintText(numberAttr(el.attrs, "x", 0), numberAttr(el.attrs, "y", 0), raw, ctx);
      return;
    }
    const geometry = shapePoints(el, ctx, vbW, vbH);
    const fillToken = resolvePaint(ctx.fill);
    if (fillToken && geometry.paths.length > 0) {
      paintFill(geometry.paths, ctx, ctx.texture ?? spec.texture ?? "density", fillToken);
    }
    const strokeToken = resolvePaint(ctx.stroke);
    if (strokeToken && geometry.paths.length > 0) paintStroke(geometry.paths, ctx, strokeToken);
  };

  for (const child of doc.root.children) walk(child, rootCtx);

  // Compose in paint order: the overlay layer already holds the winning fill/text
  // per cell (later operations overwrite earlier ones). Braille strokes still live on
  // the canvas and sit above the layer unless a later fill or text cleared those cells.
  const glyphBuffer = new CellBuffer(cols, rows);
  glyphBuffer.overlay(layer, 0, 0);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      if (!canvas.has(cx, cy)) continue;
      const { ch } = canvas.charAt(cx, cy);
      const role = canvas.roleAt(cx, cy) ?? "text";
      glyphBuffer.put(cx, cy, ch, { fg: role });
    }
  }

  const drawing = glyphBuffer.trimmed();
  const padX = Math.max(0, Math.floor((width - cols) / 2));
  const outHeight = titleH + drawing.height;
  const output = new CellBuffer(width, Math.max(titleH, outHeight));
  if (spec.title) drawTitle(output, 0, spec.title, width);
  if (drawing.height > 0) output.overlay(drawing, padX, titleH);
  return output;
}

/** Helper used by tests and gallery diagnostics (not part of the DSL). */
export function svgLayoutInfo(source: string): { viewBox: [number, number, number, number]; elements: number } {
  const doc = parseSvg(source);
  let count = 0;
  const visit = (el: SvgElement): void => {
    count++;
    for (const child of el.children) visit(child);
  };
  visit(doc.root);
  return { viewBox: doc.viewBox, elements: Math.max(0, count - 1) };
}

void flushNumber;
