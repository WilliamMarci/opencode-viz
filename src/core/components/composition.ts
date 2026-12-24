import { CellBuffer } from "../buffer.ts";
import { formatPercent, formatValue, sum } from "../scale.ts";
import type { CellStyle, ColorRole, CompositionSpec } from "../types.ts";
import { sanitizeText, textWidth, truncateText } from "../width.ts";
import {
  STYLE,
  allocate,
  drawTitle,
  fillColorRole,
  fillTextureGlyph,
  fillThickness,
  renderLegend,
  type LegendEntry,
} from "./common.ts";

const PATTERN_GLYPHS = ["█", "▓", "▒", "░"] as const;

function wrappedLine(parts: readonly { text: string; style: CellStyle }[], width: number): CellBuffer[] {
  const rows: { text: string; style: CellStyle }[][] = [];
  let current: { text: string; style: CellStyle }[] = [];
  let x = 0;
  const separate = "  ";
  const flush = () => {
    if (current.length > 0) rows.push(current);
    current = [];
    x = 0;
  };
  for (const part of parts) {
    let clean = sanitizeText(part.text);
    if (textWidth(clean) > width) clean = truncateText(clean, width, "…");
    const tw = textWidth(clean);
    if (tw === 0) continue;
    if (current.length > 0 && x + separate.length + tw > width) flush();
    if (current.length > 0) {
      current.push({ text: separate, style: {} });
      x += separate.length;
    }
    current.push({ text: clean, style: part.style });
    x += tw;
  }
  flush();
  if (rows.length === 0) rows.push([]);
  return rows.map((segments) => {
    const row = new CellBuffer(width, 1);
    let cx = 0;
    for (const seg of segments) cx += row.putText(cx, 0, seg.text, seg.style, width - cx);
    return row;
  });
}

interface SegmentBox {
  start: number;
  width: number;
}

/**
 * Percent labels centered under each segment. Returns null when any label does
 * not fit, so the caller can fall back to putting percentages in the legend.
 */
function percentRow(
  width: number,
  boxes: readonly SegmentBox[],
  ratios: readonly number[],
  colors: readonly ColorRole[],
): CellBuffer | null {
  const row = new CellBuffer(width, 1);
  for (let i = 0; i < boxes.length; i++) {
    const text = formatPercent(ratios[i], 1);
    const tw = textWidth(text);
    if (tw > boxes[i].width) return null;
    const offset = boxes[i].start + Math.floor((boxes[i].width - tw) / 2);
    row.putText(offset, 0, text, { fg: colors[i], bold: true }, tw);
  }
  return row;
}

function legendLabel(
  segment: { label: string; value: number },
  i: number,
  spec: CompositionSpec,
  ratios: readonly number[],
  unit: string,
  withPercent: boolean,
): string {
  const label = sanitizeText(segment.label);
  const amount = spec.showValues ? ` · ${formatValue(segment.value)}${unit}` : "";
  return withPercent ? `${label}  ${formatPercent(ratios[i], 1)}${amount}` : `${label}${amount}`;
}

export function renderComposition(spec: CompositionSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  const total = sum(spec.segments.map((s) => s.value));
  const ratios = spec.segments.map((s) => s.value / total);
  const unit = spec.unit ?? "";
  const colors = spec.segments.map((_, i) => fillColorRole(spec.fill, i));
  const thickness = fillThickness(spec.fill);
  const rows: CellBuffer[] = [];

  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }

  if (width < 16) {
    const parts = spec.segments.map((segment, i) => ({
      text: `${sanitizeText(segment.label)} ${formatPercent(ratios[i], 1)}`,
      style: { fg: colors[i] },
    }));
    rows.push(...wrappedLine(parts, width));
    return CellBuffer.stack(width, rows, 0);
  }

  const n = spec.segments.length;
  const values = spec.segments.map((s) => s.value);
  const gapCount = width - (n - 1) >= n ? n - 1 : 0;

  const legendEntries = (withPercent: boolean, markers?: readonly string[]): LegendEntry[] =>
    spec.segments.map((segment, i) => ({
      label: legendLabel(segment, i, spec, ratios, unit, withPercent),
      role: colors[i],
      marker: markers?.[i],
    }));

  const pushPercentAndLegend = (
    boxes: readonly SegmentBox[],
    pct: CellBuffer | null,
    percentFits: boolean,
    markers?: readonly string[],
  ): void => {
    if (spec.showValues && pct) rows.push(pct);
    if (!spec.legend) return;
    rows.push(renderLegend(legendEntries(!(spec.showValues && percentFits), markers), width));
  };

  if (spec.style === "solid") {
    const widths = allocate(values, width, 1);
    const bar = new CellBuffer(width, thickness);
    let x = 0;
    for (let i = 0; i < n; i++) {
      if (spec.fill.texture === "auto") {
        bar.fill(x, 0, widths[i], thickness, " ", { bg: colors[i], fg: "on-solid" });
      } else {
        const glyph = fillTextureGlyph(spec.fill, "█");
        for (let yy = 0; yy < thickness; yy++) {
          for (let k = 0; k < widths[i]; k++) bar.put(x + k, yy, glyph, { fg: colors[i] });
        }
      }
      x += widths[i];
    }
    rows.push(bar);
    if (spec.legend) rows.push(renderLegend(legendEntries(true), width));
  } else if (spec.style === "pattern") {
    const widths = allocate(values, width - gapCount, 1);
    const bar = new CellBuffer(width, thickness);
    const glyphs = spec.segments.map((_, i) =>
      spec.fill.texture === "auto" ? PATTERN_GLYPHS[i % PATTERN_GLYPHS.length] : fillTextureGlyph(spec.fill, "█"),
    );
    let x = 0;
    for (let i = 0; i < n; i++) {
      for (let yy = 0; yy < thickness; yy++) {
        for (let k = 0; k < widths[i]; k++) bar.put(x + k, yy, glyphs[i], { fg: colors[i] });
      }
      x += widths[i];
      if (gapCount > 0 && i < n - 1) x++;
    }
    rows.push(bar);
    if (spec.legend) rows.push(renderLegend(legendEntries(true, glyphs), width));
  } else if (spec.style === "line") {
    const budget = width - (n + 1);
    const canUseBoundaries = budget >= n;
    const widths = allocate(values, canUseBoundaries ? budget : width, 1);
    const glyph = spec.fill.texture === "auto" ? "━" : fillTextureGlyph(spec.fill, "━");
    const bar = new CellBuffer(width, 1);
    let x = 0;
    const boxes: SegmentBox[] = [];
    if (canUseBoundaries) bar.put(x++, 0, "┃", STYLE.border);
    for (let i = 0; i < n; i++) {
      boxes.push({ start: x, width: widths[i] });
      for (let k = 0; k < widths[i]; k++) bar.put(x++, 0, glyph, { fg: colors[i] });
      if (canUseBoundaries && i < n - 1) bar.put(x++, 0, "┃", STYLE.border);
    }
    if (canUseBoundaries && x < width) bar.put(x, 0, "┃", STYLE.border);
    rows.push(bar);
    const pct = spec.showValues ? percentRow(width, boxes, ratios, colors) : null;
    pushPercentAndLegend(boxes, pct, Boolean(pct));
  } else {
    // minimal (default): flat glyph bar, percentages under the segments, and a
    // separate legend row — line's information structure without the ruler ticks.
    const widths = allocate(values, width - gapCount, 1);
    const glyph = fillTextureGlyph(spec.fill, "▬");
    const bar = new CellBuffer(width, thickness);
    const boxes: SegmentBox[] = [];
    let x = 0;
    for (let i = 0; i < n; i++) {
      boxes.push({ start: x, width: widths[i] });
      for (let yy = 0; yy < thickness; yy++) {
        for (let k = 0; k < widths[i]; k++) bar.put(x + k, yy, glyph, { fg: colors[i] });
      }
      x += widths[i];
      if (gapCount > 0 && i < n - 1) x++;
    }
    rows.push(bar);
    const pct = spec.showValues ? percentRow(width, boxes, ratios, colors) : null;
    pushPercentAndLegend(boxes, pct, Boolean(pct));
  }

  return CellBuffer.stack(width, rows, 0);
}
