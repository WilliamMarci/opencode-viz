import { CellBuffer } from "../buffer.ts";
import { clamp, formatTick, formatValue, niceStep } from "../scale.ts";
import type { CellStyle, ColorRole, TimelineItem, TimelineSpec } from "../types.ts";
import { sanitizeText, textWidth, truncateText } from "../width.ts";
import { STYLE, drawTitle, seriesRole } from "./common.ts";

function itemValue(item: TimelineItem): number {
  return item.kind === "interval" ? (item.start as number) : (item.at as number);
}

function itemEnd(item: TimelineItem): number {
  return item.kind === "interval" ? (item.end as number) : (item.at as number);
}

function timeText(value: number, unit: string): string {
  return `${formatValue(value)}${unit}`;
}

function itemStyle(item: TimelineItem, index: number): ColorRole {
  if (item.kind === "milestone") return "warning";
  return seriesRole(index);
}

function ticksWithin(lo: number, hi: number, target: number): { values: number[]; step: number } {
  if (!(hi > lo)) return { values: [lo], step: 1 };
  const step = niceStep(hi - lo, Math.max(1, target));
  const values: number[] = [];
  const start = Math.ceil(lo / step - 1e-9);
  const end = Math.floor(hi / step + 1e-9);
  for (let i = start; i <= end; i++) {
    const v = Number((i * step).toPrecision(12));
    if (v >= lo - step * 1e-9 && v <= hi + step * 1e-9) values.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  }
  if (values.length === 0) return { values: [lo, hi], step: (hi - lo) / 2 };
  if (values.length === 1 && !(values[0] === lo && values[0] === hi)) {
    // A single inner tick is less useful than showing both ends.
    return { values: [lo, ...values, hi], step: (hi - lo) / 2 };
  }
  return { values, step };
}

function renderHorizontal(spec: TimelineSpec, width: number): CellBuffer {
  const unit = spec.unit ?? "";
  const items = spec.items;
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    lo = Math.min(lo, itemValue(item));
    hi = Math.max(hi, itemEnd(item));
  }
  if (!(hi > lo)) {
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.2 : 1;
    lo -= pad;
    hi += pad;
  }
  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  const maxLabelW = Math.min(24, Math.max(1, ...items.map((item) => textWidth(sanitizeText(item.label)))));
  const labelW = Math.min(maxLabelW, Math.max(4, Math.floor(width * 0.28)));
  const x0 = labelW + 1;
  const plotW = Math.max(6, width - x0);
  const xOf = (value: number): number => Math.round(clamp((value - lo) / (hi - lo), 0, 1) * (plotW - 1));
  const target = clamp(Math.floor(plotW / 9), 2, 5);
  const { values: tickValues, step } = ticksWithin(lo, hi, target);

  // Axis tick labels row (top).
  const tickRow = new CellBuffer(width, 1);
  const placed = tickValues.map((value) => ({ value, col: xOf(value), label: formatTick(value, step) }));
  let lastEnd = -10;
  placed.forEach((tick, i) => {
    const lw = textWidth(tick.label);
    let start = tick.col - Math.floor(lw / 2);
    start = clamp(start, 0, Math.max(0, plotW - lw));
    if (i === placed.length - 1 && tick.col >= plotW - 2) start = Math.max(0, plotW - lw);
    if (start <= lastEnd + 1 && i !== placed.length - 1) return;
    if (start <= lastEnd + 1) return;
    tickRow.putText(x0 + start, 0, tick.label, STYLE.muted, lw);
    lastEnd = start + lw - 1;
  });
  rows.push(tickRow);

  items.forEach((item, index) => {
    const row = new CellBuffer(width, 1);
    row.putText(0, 0, truncateText(sanitizeText(item.label), labelW, "…"), STYLE.text, labelW);
    const role = itemStyle(item, index);
    if (item.kind === "interval") {
      let start = xOf(item.start as number);
      let end = xOf(item.end as number);
      if (end <= start) end = Math.min(plotW - 1, start + 1);
      if (end <= start) start = end - 1;
      for (let c = start; c <= end; c++) row.putText(x0 + c, 0, "━", { fg: role }, 1);
      const range = `${timeText(item.start as number, unit)}–${timeText(item.end as number, unit)}`;
      const rangeW = textWidth(range);
      const textCol = end + 2;
      if (textCol + rangeW <= plotW) row.putText(x0 + textCol, 0, range, STYLE.muted, rangeW);
    } else {
      const col = xOf(item.at as number);
      const glyph = item.kind === "milestone" ? "◆" : item.hollow ? "○" : "●";
      const style: CellStyle = { fg: role, ...(item.kind === "milestone" ? { bold: true } : {}) };
      row.put(x0 + col, 0, glyph, style);
      const at = timeText(item.at as number, unit);
      const atW = textWidth(at);
      if (col + 2 + atW <= plotW) row.putText(x0 + col + 2, 0, at, STYLE.muted, atW);
    }
    rows.push(row);
  });
  return CellBuffer.stack(width, rows, 0);
}

function renderVertical(spec: TimelineSpec, width: number): CellBuffer {
  const unit = spec.unit ?? "";
  const sorted = [...spec.items].sort((a, b) => itemValue(a) - itemValue(b));
  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  const timeLabels = sorted.map((item) => timeText(itemValue(item), unit));
  const timeW = Math.min(Math.max(3, ...timeLabels.map((t) => textWidth(t))), Math.max(4, Math.floor(width * 0.24)));
  const axisX = timeW + 1;
  const textX = axisX + 2;
  sorted.forEach((item, index) => {
    const row = new CellBuffer(width, 1);
    row.putText(0, 0, truncateText(timeLabels[index], timeW, "…"), STYLE.muted, timeW);
    row.putText(axisX, 0, "│", STYLE.border, 1);
    const role = itemStyle(item, index);
    const glyph = item.kind === "milestone" ? "◆" : item.hollow ? "○" : "●";
    row.put(axisX, 0, glyph, { fg: role, ...(item.kind === "milestone" ? { bold: true } : {}) });
    let text: string;
    if (item.kind === "interval") {
      // Intervals keep the ━ glyph even in the vertical layout, followed by the range.
      text = `━━ ${sanitizeText(item.label)}  (${timeText(item.start as number, unit)}–${timeText(item.end as number, unit)})`;
    } else {
      text = sanitizeText(item.label);
    }
    const room = width - textX;
    if (room > 0) row.putText(textX, 0, text, STYLE.text, room);
    rows.push(row);
  });
  return CellBuffer.stack(width, rows, 0);
}

export function renderTimeline(spec: TimelineSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  return spec.style === "vertical" ? renderVertical(spec, width) : renderHorizontal(spec, width);
}
