import { parseSvg, type SvgElement } from "../core/svg/parse.ts";
import { svgSizeClass, type SvgSizeClass as SizeClass } from "../core/svg/size.ts";
import { normalizeAnsiToken, normalizeHex } from "../core/types.ts";
import { hasUnsupportedSvgGlyphs } from "./common.ts";
import type { GuiPalette } from "./host.ts";
import { ANSI_HEX } from "./palette.ts";
import { escapeXml, fmt } from "./svg-util.ts";

type Matrix = [number, number, number, number, number, number];


const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const TARGET_WIDTH = 560;
const SIZE_PX: Record<SizeClass, number> = { small: 13, normal: 16, large: 20, huge: 25 };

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

function parseTransform(value: string | undefined): Matrix {
  if (!value || !value.trim()) return IDENTITY;
  let out: Matrix = IDENTITY;
  let consumed = 0;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(value))) {
    const gap = value.slice(consumed, match.index);
    if (gap.trim() && !/^[\s,]+$/.test(gap)) throw new Error(`Invalid transform syntax: ${value}`);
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
      } else {
        m = rot;
      }
    } else if (name === "matrix" && args.length === 6) {
      m = [args[0], args[1], args[2], args[3], args[4], args[5]];
    } else if (name === "skewX" && args.length === 1) {
      m = [1, 0, Math.tan((args[0] * Math.PI) / 180), 1, 0, 0];
    } else if (name === "skewY" && args.length === 1) {
      m = [1, Math.tan((args[0] * Math.PI) / 180), 0, 1, 0, 0];
    } else {
      throw new Error(`Unsupported transform: ${match[0]}`);
    }
    out = multiply(out, m);
  }
  if (value.slice(consumed).trim() && !/^[\s,]+$/.test(value.slice(consumed))) {
    throw new Error(`Invalid transform syntax: ${value}`);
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

function resolveSvgPaint(value: string | undefined, palette: GuiPalette): string | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (!v || v === "none" || v === "transparent") return null;
  if (v === "currentcolor") return palette.text;
  if (v.startsWith("#")) return normalizeHex(v) ?? palette.muted;
  const ansi = normalizeAnsiToken(v);
  if (ansi) {
    const index = Number(ansi.slice(5));
    return palette[`ansi:${index}`] ?? ANSI_HEX[index] ?? palette.text;
  }
  if (NAMED_COLORS[v]) return NAMED_COLORS[v];
  const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(v);
  if (rgb) {
    const toHex = (n: string): string => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, "0");
    return `#${toHex(rgb[1])}${toHex(rgb[2])}${toHex(rgb[3])}`;
  }
  if (Object.prototype.hasOwnProperty.call(palette, v)) return palette[v];
  return palette.muted;
}

function parseStyleAttr(value: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value) return out;
  for (const part of value.split(";")) {
    const idx = part.indexOf(":");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim().toLowerCase();
    if (
      ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "fill-opacity", "stroke-opacity", "font-size", "font-weight", "text-anchor", "transform", "marker-end", "marker-start"].includes(
        key,
      )
    ) {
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
  fontSize: number;
  fontWeight: "normal" | "bold";
  anchor: "start" | "middle" | "end";
  sizeClass?: SizeClass;
  arrowEnd: boolean;
  arrowStart: boolean;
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

function numberAttr(attrs: Record<string, string>, name: string, fallback = 0): number {
  const raw = attrs[name];
  if (raw === undefined) return fallback;
  const value = Number(raw.replace(/px$/, "").trim());
  return Number.isFinite(value) ? value : fallback;
}

function matrixAttr(matrix: Matrix): string {
  if (matrix.every((value, index) => value === IDENTITY[index])) return "";
  return ` transform="matrix(${matrix.map((value) => fmt(value)).join(" ")})"`;
}

const GEOMETRY_ATTRS: Record<string, readonly string[]> = {
  line: ["x1", "y1", "x2", "y2"],
  polyline: ["points"],
  polygon: ["points"],
  rect: ["x", "y", "width", "height", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  path: ["d"],
};

function attrString(pairs: readonly [string, string | undefined][]): string {
  return pairs
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => ` ${key}="${escapeXml(String(value))}"`)
    .join("");
}

/**
 * Normalize a validated SVG-subset document into concrete SVG for Desktop's
 * image rasterizer: resolve semantic colours/currentColor, normalize hairline
 * widths and font sizes, and convert arrow markers to real marker definitions.
 */
export function normalizeSvgForGui(
  svg: string,
  palette: GuiPalette,
  label?: string,
  externalText?: string[],
): string {
  const doc = parseSvg(svg);
  const [vbX, vbY, vbW, vbH] = doc.viewBox;
  const sizeRef = Math.min(vbW, vbH);
  const scale = TARGET_WIDTH / vbW;
  const targetH = vbH * scale;
  const root: Ctx = {
    matrix: IDENTITY,
    fill: "none",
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

  const markers = new Map<string, { end: string; start: string }>();
  const markerFor = (color: string, kind: "end" | "start"): string => {
    let entry = markers.get(color);
    if (!entry) {
      const index = markers.size;
      entry = { end: `viz-arrow-end-${index}`, start: `viz-arrow-start-${index}` };
      markers.set(color, entry);
    }
    return kind === "end" ? entry.end : entry.start;
  };

  const parts: string[] = [];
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
      if (hasUnsupportedSvgGlyphs(raw)) {
        // The rasterizer has no CJK/emoji font; keep the geometry and surface the label as native text.
        externalText?.push(raw);
        return;
      }
      const fill = resolveSvgPaint(ctx.fill !== "none" ? ctx.fill : "currentcolor", palette) ?? palette.text;
      const sizeClass: SizeClass = ctx.sizeClass ?? svgSizeClass(ctx.fontSize / sizeRef);
      const x = numberAttr(el.attrs, "x");
      const y = numberAttr(el.attrs, "y");
      const attrs = attrString([
        ["x", fmt(x)],
        ["y", fmt(y)],
      ]);
      const styles = attrString([
        ["fill", fill],
        ["font-size", fmt(SIZE_PX[sizeClass] / scale)],
        ["font-weight", ctx.fontWeight === "bold" ? "bold" : "normal"],
        ["text-anchor", ctx.anchor],
        ["opacity", fmt(ctx.opacity)],
        ["fill-opacity", fmt(ctx.fillOpacity)],
      ]);
      parts.push(`<text${attrs}${matrixAttr(ctx.matrix)}${styles}>${escapeXml(raw)}</text>`);
      return;
    }

    const geometryKeys = GEOMETRY_ATTRS[el.tag];
    if (!geometryKeys) return;
    const style = parseStyleAttr(el.attrs.style);
    const styleOrAttr = (key: string): string | undefined => style[key] ?? el.attrs[key];
    const geometry = geometryKeys
      .map((key): [string, string | undefined] => {
        const raw = el.attrs[key];
        if (raw !== undefined && el.tag === "rect") {
          const trimmed = raw.trim();
          if (trimmed.endsWith("%")) {
            const n = Number(trimmed.slice(0, -1));
            if (Number.isFinite(n)) {
              const reference = ["y", "height", "ry"].includes(key) ? vbH : vbW;
              return [key, fmt((n / 100) * reference)];
            }
          }
        }
        return [key, raw];
      })
      .filter(([, value]) => value !== undefined) as [string, string][];
    const fill = resolveSvgPaint(ctx.fill, palette) ?? "none";
    const stroke = resolveSvgPaint(ctx.stroke, palette);
    const strokeWidth = Math.max(0.9, Math.min(6, ctx.strokeWidth));
    const matrixScale = Math.sqrt(Math.abs(ctx.matrix[0] * ctx.matrix[3] - ctx.matrix[1] * ctx.matrix[2])) || 1;
    const dashScreenScale = scale * matrixScale;
    const dash =
      ctx.dash && ctx.dash.length > 0
        ? ctx.dash
            .map((value) => fmt(Math.max(1.5, Math.min(18, value * dashScreenScale)) / dashScreenScale))
            .join(" ")
        : "none";
    const attrs: [string, string | undefined][] = [...geometry];
    attrs.push(["fill-rule", styleOrAttr("fill-rule") ?? "nonzero"]);
    attrs.push(["fill", fill]);
    attrs.push(["fill-opacity", fmt(ctx.fillOpacity)]);
    attrs.push(["opacity", fmt(ctx.opacity)]);
    if (stroke) {
      attrs.push(["stroke", stroke]);
      attrs.push(["stroke-width", fmt(strokeWidth / scale)]);
      attrs.push(["stroke-linecap", "round"]);
      attrs.push(["stroke-linejoin", "round"]);
      // Always spell out the dash pattern: Desktop's rasterizer carries stroke
      // state across siblings, so omitting "none" turns solid lines dotted after
      // an earlier dashed element.
      attrs.push(["stroke-dasharray", dash]);
      attrs.push(["stroke-opacity", fmt(ctx.strokeOpacity)]);
      if (["line", "polyline", "path", "polygon"].includes(el.tag)) {
        attrs.push(["marker-end", ctx.arrowEnd ? `url(#${markerFor(stroke, "end")})` : "none"]);
        attrs.push(["marker-start", ctx.arrowStart ? `url(#${markerFor(stroke, "start")})` : "none"]);
      }
    } else {
      attrs.push(["stroke", "none"]);
      attrs.push(["stroke-opacity", "1"]);
      if (["line", "polyline", "path", "polygon"].includes(el.tag)) {
        attrs.push(["marker-end", "none"]);
        attrs.push(["marker-start", "none"]);
      }
    }
    parts.push(`<${el.tag}${attrString(attrs)}${matrixAttr(ctx.matrix)} />`);
  };

  for (const child of doc.root.children) walk(child, root);

  const defs: string[] = [];
  for (const [color, entry] of markers) {
    defs.push(
      `<marker id="${entry.end}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto" markerUnits="strokeWidth"><path d="M 0 0 L 10 5 L 0 10 z" fill="${escapeXml(color)}" /></marker>`,
    );
    defs.push(
      `<marker id="${entry.start}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="6" markerHeight="6" orient="auto" markerUnits="strokeWidth"><path d="M 10 0 L 0 5 L 10 10 z" fill="${escapeXml(color)}" /></marker>`,
    );
  }

  const title = label ? `<title>${escapeXml(label)}</title>` : "";
  const defsBlock = defs.length > 0 ? `<defs>${defs.join("")}</defs>` : "";
  const outer = `translate(${fmt(-vbX * scale)} ${fmt(-vbY * scale)}) scale(${fmt(scale)})`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TARGET_WIDTH}" height="${fmt(targetH)}" viewBox="0 0 ${TARGET_WIDTH} ${fmt(targetH)}" role="img"${label ? ` aria-label="${escapeXml(label)}"` : ""}>` +
    `${title}${defsBlock}<g transform="${outer}" fill="none" stroke="none" stroke-dasharray="none">${parts.join("")}</g></svg>`
  );
}
