import { CellBuffer, type Span } from "../buffer.ts";
import { clamp, heatBucket } from "../scale.ts";
import type { CellStyle, ColorRole, FillColor, FillSpec, FillTexture, HeatRole, SeriesIndex, SeriesRole } from "../types.ts";
import { sanitizeText, textWidth, truncateText } from "../width.ts";

export const STYLE = {
  text: { fg: "text" } satisfies CellStyle,
  muted: { fg: "muted" } satisfies CellStyle,
  faint: { fg: "faint" } satisfies CellStyle,
  accent: { fg: "accent" } satisfies CellStyle,
  axis: { fg: "axis" } satisfies CellStyle,
  grid: { fg: "grid" } satisfies CellStyle,
  border: { fg: "border" } satisfies CellStyle,
  surface: { bg: "surface", fg: "text" } satisfies CellStyle,
  title: { fg: "text", bold: true } satisfies CellStyle,
  danger: { fg: "danger" } satisfies CellStyle,
  success: { fg: "success" } satisfies CellStyle,
  warning: { fg: "warning" } satisfies CellStyle,
  info: { fg: "info" } satisfies CellStyle,
};

export function seriesIndex(i: number): SeriesIndex {
  return (((i % 6) + 6) % 6) as SeriesIndex;
}

export function seriesRole(i: number): SeriesRole {
  return `series-${seriesIndex(i)}`;
}

export function seriesStyle(i: number, extra: Partial<CellStyle> = {}): CellStyle {
  return { fg: seriesRole(i), ...extra };
}

const FILL_COLOR_ROLES: Record<Exclude<FillColor, "auto" | "gradient">, SeriesRole> = {
  blue: "series-0",
  green: "series-1",
  amber: "series-2",
  red: "series-3",
  violet: "series-4",
  cyan: "series-5",
};

const FILL_TEXTURE_GLYPHS: Record<Exclude<FillTexture, "auto">, string> = {
  solid: "█",
  shaded: "▓",
  soft: "▒",
  light: "░",
};

/**
 * Resolve the fill color for series `index`. "auto" (or undefined) keeps the
 * series palette; a single named color paints every series; an array maps
 * colors per series with "auto" keeping that series' palette color.
 */
export function fillColorRole(fill: FillSpec | undefined, index: number): ColorRole {
  const choice = fill?.color;
  if (choice === undefined || choice === "auto") return seriesRole(index);
  if (Array.isArray(choice)) {
    const entry = choice[index % choice.length];
    return entry === "auto" || entry === "gradient" ? seriesRole(index) : FILL_COLOR_ROLES[entry];
  }
  return choice === "gradient" ? seriesRole(index) : FILL_COLOR_ROLES[choice];
}

/** Explicit texture glyph, or the fallback glyph when texture is "auto". */
export function fillTextureGlyph(fill: FillSpec | undefined, fallbackGlyph: string): string {
  const texture = fill?.texture ?? "auto";
  return texture === "auto" ? fallbackGlyph : FILL_TEXTURE_GLYPHS[texture];
}

export function fillThickness(fill: FillSpec | undefined): number {
  const value = fill?.thickness ?? 1;
  return Math.max(1, Math.min(3, Math.floor(value)));
}

/** Wrap text on cell boundaries without breaking wide characters. */
export function wrapCellText(input: string, width: number): string[] {
  const clean = sanitizeText(input);
  if (width <= 0) return [];
  if (!clean) return [];
  const lines: string[] = [];
  let current = "";
  let used = 0;
  for (const ch of clean) {
    const w = textWidth(ch);
    if (w === 0) {
      current += ch;
      continue;
    }
    if (used + w > width) {
      lines.push(current);
      current = "";
      used = 0;
    }
    current += ch;
    used += w;
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

export function heatStyle(value: number | null, min: number, max: number, asBackground = false): CellStyle {
  const bucket = heatBucket(value, min, max);
  if (bucket === null) return STYLE.faint;
  const role: HeatRole = `heat-${bucket}`;
  return asBackground ? { bg: role, fg: "on-solid" } : { fg: role };
}

export interface HeaderLine {
  text: string;
  style: CellStyle;
}

export function headerHeight(title: string | undefined): number {
  return title ? 1 : 0;
}

/** Draw a component title with a slim accent bar. Returns the next free row. */
export function drawTitle(buffer: CellBuffer, y: number, title: string | undefined, width: number): number {
  if (!title || width <= 0) return y;
  const clean = sanitizeText(title);
  if (width === 1) {
    buffer.put(0, y, "▍", STYLE.accent);
  } else {
    buffer.put(0, y, "▍", STYLE.accent);
    buffer.put(1, y, " ", STYLE.title);
    buffer.putText(2, y, clean, STYLE.title, Math.max(0, width - 2));
  }
  return y + 1;
}

/**
 * Allocate integer widths proportionally (largest remainder). When there is room,
 * every positive weight receives at least one cell so tiny slices remain visible.
 */
export function allocate(weights: readonly number[], total: number, minimumPositive = 0): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const safe = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const sum = safe.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return safe.map(() => 0);
  const positive = safe.filter((w) => w > 0).length;
  const min = positive <= total ? Math.min(minimumPositive, Math.floor(total / positive)) : 0;
  const widths = safe.map((w) => (w > 0 ? min : 0));
  let remaining = total - widths.reduce((a, b) => a + b, 0);
  if (remaining <= 0) return widths;
  const exact = safe.map((w) => (w / sum) * total);
  const floors = safe.map((w, i) => (w > 0 ? Math.max(0, Math.floor(exact[i]) - widths[i]) : 0));
  for (let i = 0; i < n; i++) widths[i] += floors[i];
  remaining = total - widths.reduce((a, b) => a + b, 0);
  if (remaining > 0) {
    const order = safe
      .map((w, i) => ({ i, frac: exact[i] - Math.floor(exact[i]) }))
      .filter((entry) => safe[entry.i] > 0)
      .sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (let k = 0; remaining > 0 && order.length > 0; k++, remaining--) {
      widths[order[k % order.length].i]++;
    }
  } else if (remaining < 0) {
    // Minimum widths overshot; trim from the widest slices first.
    let guard = 0;
    while (remaining < 0 && guard++ < 1000) {
      let widest = -1;
      for (let i = 0; i < n; i++) {
        if (widths[i] > min && (widest === -1 || widths[i] > widths[widest])) widest = i;
      }
      if (widest === -1) break;
      widths[widest]--;
      remaining++;
    }
  }
  return widths;
}

export interface LegendEntry {
  label: string;
  role: ColorRole;
  marker?: string;
}

/** Pack colored legend markers into rows that fit `width`. */
export function renderLegend(entries: readonly LegendEntry[], width: number): CellBuffer {
  const rows: { segments: { text: string; style: CellStyle }[] }[] = [];
  let current: { text: string; style: CellStyle }[] = [];
  let currentWidth = 0;
  const gap = "  ";
  const pushRow = () => {
    rows.push({ segments: current });
    current = [];
    currentWidth = 0;
  };
  for (const entry of entries) {
    const marker = entry.marker ?? "■";
    const label = sanitizeText(entry.label);
    const gapWidth = current.length > 0 ? gap.length : 0;
    const fullWidth = textWidth(marker) + 1 + textWidth(label) + gapWidth;
    if (current.length > 0 && currentWidth + fullWidth > width) pushRow();
    const remaining = width - currentWidth - (current.length > 0 ? gap.length : 0);
    const labelBudget = Math.max(0, remaining - textWidth(marker) - 1);
    const usedLabel = truncateText(label, labelBudget, "…");
    if (!usedLabel) continue;
    if (current.length > 0) {
      current.push({ text: gap, style: {} });
      currentWidth += gap.length;
    }
    current.push({ text: marker, style: { fg: entry.role } });
    current.push({ text: " ", style: {} });
    current.push({ text: usedLabel, style: STYLE.muted });
    currentWidth += textWidth(marker) + 1 + textWidth(usedLabel);
  }
  if (current.length > 0) pushRow();
  const height = Math.max(1, rows.length);
  const buffer = new CellBuffer(width, height);
  rows.forEach((row, y) => {
    let x = 0;
    for (const seg of row.segments) {
      x += buffer.putText(x, y, seg.text, seg.style, width - x);
    }
  });
  return buffer;
}

/** A key/value summary line such as "range 12 – 48   Δ +18.2%". */
export function summaryRow(width: number, parts: { text: string; style: CellStyle }[]): CellBuffer {
  const buffer = new CellBuffer(width, 1);
  let x = 0;
  for (const part of parts) {
    x += buffer.putText(x, 0, part.text, part.style, width - x);
    if (x >= width) break;
  }
  return buffer;
}

export function joinRows(width: number, rows: (CellBuffer | null | undefined)[], gap = 1): CellBuffer {
  const real = rows.filter((r): r is CellBuffer => Boolean(r));
  return CellBuffer.stack(width, real, gap);
}

/** Heat-map legend: a compact gradient strip followed by min and max labels. */
export function heatLegend(width: number, minLabel: string, maxLabel: string, gradient = "░▒▓█"): CellBuffer {
  const buffer = new CellBuffer(width, 1);
  let x = 0;
  const minText = truncateText(minLabel, Math.max(2, Math.floor(width * 0.25)));
  const maxText = truncateText(maxLabel, Math.max(2, Math.floor(width * 0.25)));
  // Reserve room for the trailing max label, then place the gradient in what remains.
  const symbols = Array.from(gradient);
  const budget = Math.max(0, width - textWidth(minText) - textWidth(maxText) - 4);
  const shown = symbols.slice(0, Math.min(symbols.length, budget));
  const reservedRight = shown.length > 0 ? textWidth(maxText) + 1 : textWidth(maxText);
  const leftBudget = Math.max(0, width - reservedRight - (shown.length + 2));
  const shownMin = truncateText(minText, leftBudget, "…");
  x += buffer.putText(x, 0, shownMin, STYLE.muted, width - x);
  if (shown.length > 0 && x + 1 + shown.length <= width - textWidth(maxText) - 1) {
    x += buffer.putText(x, 0, " ", {}, width - x);
    for (let i = 0; i < shown.length; i++) {
      const ratio = shown.length === 1 ? 1 : i / (shown.length - 1);
      const bucket = Math.min(7, Math.max(1, Math.round(1 + ratio * 6)));
      buffer.putText(x++, 0, shown[i], { fg: `heat-${bucket}` as HeatRole }, 1);
    }
    x += buffer.putText(x, 0, " ", {}, width - x);
  } else if (x < width - textWidth(maxText) - 1) {
    x += buffer.putText(x, 0, " ", {}, width - x);
  }
  const room = width - x;
  if (room > 0) buffer.putText(x, 0, truncateText(maxText, room, "…"), STYLE.muted, room);
  return buffer;
}

export function clampWidth(width: number, minimum = 24): number {
  return Math.max(minimum, Math.floor(width));
}

export function markerForRole(role: SeriesRole): string {
  return "■";
}

export function shortenList(labels: readonly string[], width: number): string {
  const joined = labels.join(" · ");
  return truncateText(joined, Math.max(0, width), "…");
}

export function frameBox(
  buffer: CellBuffer,
  x: number,
  y: number,
  w: number,
  h: number,
  style: CellStyle,
  corners: "round" | "square" = "round",
): void {
  if (w < 2 || h < 2) return;
  const [tl, tr, bl, br, hz, vt] =
    corners === "round" ? ["╭", "╮", "╰", "╯", "─", "│"] : ["┌", "┐", "└", "┘", "─", "│"];
  buffer.hline(x + 1, y, w - 2, hz, style);
  buffer.hline(x + 1, y + h - 1, w - 2, hz, style);
  buffer.vline(x, y + 1, h - 2, vt, style);
  buffer.vline(x + w - 1, y + 1, h - 2, vt, style);
  buffer.put(x, y, tl, style);
  buffer.put(x + w - 1, y, tr, style);
  buffer.put(x, y + h - 1, bl, style);
  buffer.put(x + w - 1, y + h - 1, br, style);
}

/** Return a styled span list as plain text (useful for tests). */
export function spansText(spans: readonly Span[]): string {
  return spans.map((s) => s.text).join("");
}

export function heatRange(values: readonly (number | null)[], fixedMin?: number, fixedMax?: number): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values) {
    if (v === null || !Number.isFinite(v)) continue;
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 1;
  }
  if (fixedMin !== undefined) min = fixedMin;
  if (fixedMax !== undefined) max = fixedMax;
  if (min === max) max = min + 1;
  return [min, max];
}

/** Clamp repeated glyph fills to valid ranges, mainly to keep component code tidy. */
export function withinWidth(value: number, width: number): number {
  return clamp(Math.floor(value), 0, Math.max(0, width));
}
