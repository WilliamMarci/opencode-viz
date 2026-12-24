import { CellBuffer } from "../buffer.ts";
import { niceTicks, formatTick, formatValue, clamp } from "../scale.ts";
import type { BarSpec, BarStyle, CellStyle, ColorRole, FillSpec } from "../types.ts";
import { sanitizeText, textWidth, truncateText } from "../width.ts";
import {
  STYLE,
  allocate,
  drawTitle,
  fillColorRole,
  fillTextureGlyph,
  fillThickness,
  renderLegend,
} from "./common.ts";

interface GlyphSpec {
  /** Glyph used for the bulk of a bar. */
  base: string;
  /** Optional far-end cap (shaded style with automatic texture). */
  tip?: string;
}

function glyphSpec(style: BarStyle, fill: FillSpec): GlyphSpec {
  if (style === "lollipop") return { base: "─" };
  if (style === "shaded") {
    return fill.texture === "auto" ? { base: "▓", tip: "█" } : { base: fillTextureGlyph(fill, "▓") };
  }
  if (style === "minimal") return { base: fillTextureGlyph(fill, "▬") };
  return { base: fillTextureGlyph(fill, "█") };
}

function legendMarker(style: BarStyle, fill: FillSpec): string {
  if (style === "lollipop") return "●";
  if (fill.texture !== "auto") return fillTextureGlyph(fill, "█");
  return style === "solid" ? "█" : style === "shaded" ? "▓" : "▬";
}

/** Draw one segment across `span` terminal rows, growing left for negative values. */
function drawSegment(
  bars: CellBuffer,
  x0: number,
  yTop: number,
  span: number,
  start: number,
  len: number,
  negative: boolean,
  style: BarStyle,
  role: ColorRole,
  glyphs: GlyphSpec,
): void {
  if (len <= 0) return;
  const styleObj: CellStyle = { fg: role };
  for (let i = 0; i < len; i++) {
    const farEnd = negative ? i === 0 : i === len - 1;
    let glyph: string;
    if (style === "lollipop") glyph = farEnd ? (negative ? "○" : "●") : "─";
    else glyph = glyphs.tip && farEnd ? glyphs.tip : glyphs.base;
    for (let yy = 0; yy < span; yy++) bars.put(x0 + start + i, yTop + yy, glyph, styleObj);
  }
}

function compactFallback(spec: BarSpec, width: number): CellBuffer {
  const rows: CellBuffer[] = [];
  const titleRow = new CellBuffer(width, 1);
  if (spec.title) {
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  const labels =
    spec.mode === "grouped"
      ? spec.labels.flatMap((label) => spec.series.map((series) => `${label}${series.name ? `/${series.name}` : ""}`))
      : spec.labels;
  let index = 0;
  for (let li = 0; li < spec.labels.length; li++) {
    const values =
      spec.mode === "grouped"
        ? spec.series.map((s) => s.values[li])
        : [
            spec.mode === "stacked"
              ? spec.series.reduce((a, s) => a + (s.values[li] ?? 0), 0)
              : spec.series[0].values[li],
          ];
    for (const value of values) {
      const row = new CellBuffer(width, 1);
      const valueText = value === null ? "–" : `${formatValue(value)}${spec.unit ?? ""}`;
      const label = sanitizeText(labels[index++] ?? "");
      const valueW = Math.min(textWidth(valueText), Math.max(1, Math.floor(width * 0.4)));
      const shown = truncateText(valueText, valueW, "…");
      const labelW = Math.max(0, width - textWidth(shown) - 1);
      row.putText(0, 0, truncateText(label, labelW, "…"), STYLE.muted, labelW);
      row.putRight(width - 1, 0, shown, STYLE.text);
      rows.push(row);
    }
  }
  return CellBuffer.stack(width, rows, 0);
}

interface WaterfallStep {
  kind: "total" | "up" | "down";
  base: number;
  end: number;
  display: number;
  role: ColorRole;
}

function waterfallSteps(spec: BarSpec): WaterfallStep[] {
  const values = spec.series[0].values;
  const totals = spec.totals ?? spec.labels.map((_, i) => i === 0 || i === spec.labels.length - 1);
  const steps: WaterfallStep[] = [];
  let running = 0;
  values.forEach((value, i) => {
    if (totals[i]) {
      const total = value === null ? running : value;
      steps.push({ kind: "total", base: 0, end: total, display: total, role: "series-0" });
      running = total;
    } else {
      const delta = value ?? 0;
      const next = running + delta;
      steps.push({
        kind: delta >= 0 ? "up" : "down",
        base: running,
        end: next,
        display: delta,
        role: delta > 0 ? "success" : delta < 0 ? "danger" : "muted",
      });
      running = next;
    }
  });
  return steps;
}

function waterfallValueText(step: WaterfallStep, unit: string): string {
  if (step.kind === "total") return `${formatValue(step.display)}${unit}`;
  return `${step.display > 0 ? "+" : ""}${formatValue(step.display)}${unit}`;
}

function renderWaterfallCompact(spec: BarSpec, steps: readonly WaterfallStep[], width: number): CellBuffer {
  const unit = spec.unit ?? "";
  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  steps.forEach((step, i) => {
    const row = new CellBuffer(width, 1);
    const text = waterfallValueText(step, unit);
    const shown = truncateText(text, Math.max(2, Math.floor(width * 0.45)), "…");
    const labelW = Math.max(0, width - textWidth(shown) - 1);
    row.putText(0, 0, truncateText(sanitizeText(spec.labels[i]), labelW, "…"), STYLE.muted, labelW);
    row.putRight(width - 1, 0, shown, { fg: step.role });
    rows.push(row);
  });
  return CellBuffer.stack(width, rows, 0);
}

function renderWaterfall(spec: BarSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  const steps = waterfallSteps(spec);
  if (width < 20) return renderWaterfallCompact(spec, steps, width);
  const unit = spec.unit ?? "";
  const style = spec.style;
  const thickness = fillThickness(spec.fill);
  const rowSpan = style === "lollipop" ? 1 : thickness;
  const glyphs = glyphSpec(style, spec.fill);

  let dataMin = 0;
  let dataMax = 0;
  for (const step of steps) {
    dataMin = Math.min(dataMin, step.base, step.end);
    dataMax = Math.max(dataMax, step.base, step.end);
  }
  if (dataMin === dataMax) {
    dataMin = Math.min(-1, dataMin);
    dataMax = Math.max(1, dataMax);
  }

  const valueTexts = steps.map((step) => waterfallValueText(step, unit));
  let showValues = spec.showValues;
  const maxLabelW = Math.min(24, Math.max(1, ...spec.labels.map((l) => textWidth(sanitizeText(l)))));
  let labelW = Math.min(maxLabelW, Math.max(4, Math.floor(width * 0.28)));
  let valueW = showValues ? Math.min(12, Math.max(2, ...valueTexts.map((t) => textWidth(t)))) : 0;
  const plotWidthFor = (lw: number, vw: number): number => width - lw - 1 - (vw > 0 ? vw + 1 : 0);
  let plotW = plotWidthFor(labelW, valueW);
  if (plotW < 10 && showValues) {
    showValues = false;
    valueW = 0;
    plotW = plotWidthFor(labelW, valueW);
  }
  if (plotW < 8) {
    labelW = Math.max(2, Math.min(labelW, Math.floor(width * 0.25)));
    plotW = plotWidthFor(labelW, valueW);
  }
  if (plotW < 6) return renderWaterfallCompact(spec, steps, width);
  const x0 = labelW + 1;

  const tickTarget = clamp(Math.floor(plotW / 8), 2, 6);
  const scale = niceTicks(dataMin, dataMax, tickTarget, { includeZero: true });
  const span = scale.hi - scale.lo;
  const colOf = (value: number): number => Math.round(((value - scale.lo) / span) * (plotW - 1));

  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }

  const bars = new CellBuffer(width, steps.length * rowSpan);
  const labelOffset = Math.floor((rowSpan - 1) / 2);
  steps.forEach((step, i) => {
    const yTop = i * rowSpan;
    const centerY = yTop + labelOffset;
    bars.putText(0, centerY, truncateText(sanitizeText(spec.labels[i]), labelW, "…"), STYLE.text, labelW);
    if (showValues) bars.putRight(width - 1, centerY, valueTexts[i], { fg: step.role }, valueW);
    let c1 = clamp(colOf(step.base), 0, plotW - 1);
    let c2 = clamp(colOf(step.end), 0, plotW - 1);
    let start = Math.min(c1, c2);
    let finish = Math.max(c1, c2);
    if (finish === start && step.end !== step.base) {
      // Sub-cell deltas still get a visible stub growing in the right direction.
      if (step.end > step.base) finish = Math.min(plotW - 1, start + 1);
      else start = Math.max(0, finish - 1);
      if (finish === start) {
        if (step.end > step.base) start = Math.max(0, start - 1);
        else finish = Math.min(plotW - 1, finish + 1);
      }
    }
    drawSegment(bars, x0, yTop, rowSpan, start, finish - start + 1, false, style, step.role, glyphs);
  });
  rows.push(bars);

  if (style !== "minimal") {
    const axisLine = new CellBuffer(width, 1);
    axisLine.hline(x0, 0, plotW, "─", STYLE.axis);
    const ticks = scale.ticks;
    const tickXs: { tickX: number; label: string }[] = [];
    const maxTicks = tickTarget + 1;
    const picked = ticks.length > maxTicks ? ticks.filter((_, i) => i % Math.ceil(ticks.length / maxTicks) === 0 || i === ticks.length - 1) : ticks;
    for (const tick of picked) {
      if (tick < scale.lo - 1e-9 || tick > scale.hi + 1e-9) continue;
      const tickX = colOf(tick);
      tickXs.push({ tickX, label: formatTick(tick, scale.step) });
      axisLine.put(x0 + tickX, 0, "┬", STYLE.axis);
    }
    const tickRow = new CellBuffer(width, 1);
    let lastEnd = -10;
    tickXs.forEach(({ tickX, label }, index) => {
      const lw = textWidth(label);
      let start = tickX - Math.floor(lw / 2);
      start = clamp(start, 0, Math.max(0, plotW - lw));
      if (index === tickXs.length - 1) start = Math.max(0, plotW - lw);
      if (start <= lastEnd + 1) return;
      tickRow.putText(x0 + start, 0, label, STYLE.muted, lw);
      lastEnd = start + lw - 1;
    });
    rows.push(axisLine, tickRow);
  }
  return CellBuffer.stack(width, rows, 0);
}

export function renderBar(spec: BarSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  if (spec.mode === "waterfall") return renderWaterfall(spec, width);
  if (width < 20) return compactFallback(spec, width);

  const n = spec.labels.length;
  const m = spec.series.length;
  const style = spec.style;
  const isGrouped = spec.mode === "grouped";
  const isStacked = spec.mode === "stacked";
  const unit = spec.unit ?? "";
  const thickness = fillThickness(spec.fill);
  const rowSpan = style === "lollipop" ? 1 : thickness;
  const glyphs = glyphSpec(style, spec.fill);
  const roles = spec.series.map((_, si) => fillColorRole(spec.fill, si));

  // ---- data domain (always includes zero) ----
  let dataMin = 0;
  let dataMax = 0;
  let hasAny = false;
  for (const series of spec.series) {
    for (const value of series.values) {
      if (value === null || !Number.isFinite(value)) continue;
      hasAny = true;
    }
  }
  if (isStacked) {
    for (let li = 0; li < n; li++) {
      let pos = 0;
      let neg = 0;
      for (const series of spec.series) {
        const value = series.values[li];
        if (value === null || !Number.isFinite(value)) continue;
        if (value >= 0) pos += value;
        else neg += value;
      }
      dataMax = Math.max(dataMax, pos);
      dataMin = Math.min(dataMin, neg);
    }
  } else {
    for (const series of spec.series) {
      for (const value of series.values) {
        if (value === null || !Number.isFinite(value)) continue;
        dataMax = Math.max(dataMax, value);
        dataMin = Math.min(dataMin, value);
      }
    }
  }
  if (!hasAny) {
    dataMin = -1;
    dataMax = 1;
  }
  if (dataMax === dataMin) {
    if (dataMax > 0) dataMin = 0;
    else if (dataMax < 0) dataMax = 0;
    else {
      dataMin = -1;
      dataMax = 1;
    }
  }

  // ---- values shown at the right edge ----
  const valueText = (value: number | null): string => (value === null ? "–" : `${formatValue(value)}${unit}`);
  const rawValues: (number | null)[] = [];
  if (isGrouped) {
    for (let li = 0; li < n; li++) for (const series of spec.series) rawValues.push(series.values[li]);
  } else if (isStacked) {
    for (let li = 0; li < n; li++) {
      let total = 0;
      let seen = false;
      for (const series of spec.series) {
        const v = series.values[li];
        if (v !== null && Number.isFinite(v)) {
          total += v;
          seen = true;
        }
      }
      rawValues.push(seen ? total : null);
    }
  } else {
    for (let li = 0; li < n; li++) rawValues.push(spec.series[0].values[li]);
  }

  const labelSource: string[] = [];
  if (isGrouped) {
    for (let li = 0; li < n; li++) {
      labelSource.push(spec.labels[li]);
      for (let si = 1; si < m; si++) labelSource.push(spec.series[si].name ?? `S${si + 1}`);
    }
  } else {
    labelSource.push(...spec.labels);
  }

  const maxLabelW = Math.min(24, Math.max(1, ...labelSource.map((s) => textWidth(sanitizeText(s)))));
  let showValues = spec.showValues;
  let labelW = Math.min(maxLabelW, Math.max(4, Math.floor(width * 0.28)));
  let valueW = showValues ? Math.min(12, Math.max(2, ...rawValues.map((v) => textWidth(valueText(v))))) : 0;
  const plotWidthFor = (lw: number, vw: number): number => width - lw - 1 - (vw > 0 ? vw + 1 : 0);
  let plotW = plotWidthFor(labelW, valueW);
  if (plotW < 10 && showValues) {
    showValues = false;
    valueW = 0;
    plotW = plotWidthFor(labelW, valueW);
  }
  if (plotW < 8) {
    labelW = Math.max(2, Math.min(labelW, Math.floor(width * 0.25)));
    plotW = plotWidthFor(labelW, valueW);
  }
  if (plotW < 6) return compactFallback(spec, width);
  const x0 = labelW + 1;

  const tickTarget = clamp(Math.floor(plotW / 8), 2, 6);
  const scale = niceTicks(dataMin, dataMax, tickTarget, { includeZero: true });
  const zeroF = (0 - scale.lo) / (scale.hi - scale.lo);
  const zeroX = Math.round(zeroF * (plotW - 1));
  const negativeDomain = scale.lo < -1e-12;
  const drawZeroLine = negativeDomain && zeroX > 0 && zeroX < plotW - 1;
  const positiveStart = drawZeroLine ? zeroX + 1 : Math.min(zeroX, plotW - 1);
  const positiveEnd = plotW - 1;
  const negativeEnd = Math.max(0, zeroX - 1);

  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }

  const showSeriesLegend = m > 1;
  if (showSeriesLegend) {
    rows.push(
      renderLegend(
        spec.series.map((series, si) => ({
          label: series.name ?? `Series ${si + 1}`,
          role: roles[si],
          marker: legendMarker(style, spec.fill),
        })),
        width,
      ),
    );
  }

  const logicalRows = isGrouped ? n * m : n;
  const barRowCount = logicalRows * rowSpan;
  const bars = new CellBuffer(width, barRowCount);
  if (drawZeroLine) {
    bars.vline(x0 + zeroX, 0, barRowCount, "│", style === "minimal" ? STYLE.faint : STYLE.axis);
  }

  const lenFor = (value: number): number => {
    const raw = Math.round((Math.abs(value) / (scale.hi - scale.lo)) * (plotW - 1));
    if (Math.abs(value) > 0 && raw === 0) return 1;
    return Math.min(plotW - 1, raw);
  };
  const labelOffset = Math.floor((rowSpan - 1) / 2);

  let physicalRow = 0;
  let valueCursor = 0;
  for (let li = 0; li < n; li++) {
    if (isGrouped) {
      for (let si = 0; si < m; si++) {
        const centerY = physicalRow + labelOffset;
        const label = si === 0 ? sanitizeText(spec.labels[li]) : sanitizeText(spec.series[si].name ?? `S${si + 1}`);
        bars.putText(0, centerY, truncateText(label, labelW, "…"), si === 0 ? STYLE.text : STYLE.muted, labelW);
        const value = spec.series[si].values[li];
        if (showValues) bars.putRight(width - 1, centerY, valueText(value), STYLE.text, valueW);
        if (value !== null && Number.isFinite(value)) {
          const len = lenFor(value);
          if (len > 0) {
            const negative = value < 0;
            const start = negative ? Math.max(0, negativeEnd - len + 1) : positiveStart;
            const cap = negative ? Math.max(0, zeroX) : positiveEnd + 1 - positiveStart;
            drawSegment(bars, x0, physicalRow, rowSpan, start, Math.min(len, cap), negative, style, roles[si], glyphs);
          }
        }
        valueCursor++;
        physicalRow += rowSpan;
      }
    } else if (isStacked) {
      const centerY = physicalRow + labelOffset;
      bars.putText(0, centerY, truncateText(sanitizeText(spec.labels[li]), labelW, "…"), STYLE.text, labelW);
      const net = rawValues[valueCursor++];
      if (showValues) bars.putRight(width - 1, centerY, valueText(net), STYLE.text, valueW);

      const valuesAt = spec.series.map((s) => s.values[li] ?? 0);
      let posSum = 0;
      let negSum = 0;
      for (const v of valuesAt) {
        if (v > 0) posSum += v;
        else if (v < 0) negSum += v;
      }
      if (posSum > 0) {
        const totalLen = Math.max(1, Math.min(positiveEnd - positiveStart + 1, lenFor(posSum)));
        const widths = allocate(
          valuesAt.map((v) => Math.max(0, v)),
          totalLen,
          1,
        );
        let x = positiveStart;
        for (let si = 0; si < m; si++) {
          const w = widths[si];
          if (w > 0) drawSegment(bars, x0, physicalRow, rowSpan, x, w, false, style, roles[si], glyphs);
          x += w;
        }
      }
      if (negSum < 0) {
        const totalLen = Math.max(1, Math.min(negativeEnd + 1, lenFor(negSum)));
        const widths = allocate(
          valuesAt.map((v) => Math.max(0, -v)),
          totalLen,
          1,
        );
        // Negative stacks grow leftward from the zero line; the first series sits nearest zero.
        let x = zeroX;
        for (let si = 0; si < m; si++) {
          const w = widths[si];
          if (w > 0) {
            x -= w;
            drawSegment(bars, x0, physicalRow, rowSpan, x, w, true, style, roles[si], glyphs);
          }
        }
      }
      physicalRow += rowSpan;
    } else {
      const centerY = physicalRow + labelOffset;
      const value = spec.series[0].values[li];
      bars.putText(0, centerY, truncateText(sanitizeText(spec.labels[li]), labelW, "…"), STYLE.text, labelW);
      if (showValues) bars.putRight(width - 1, centerY, valueText(value), STYLE.text, valueW);
      if (value !== null && Number.isFinite(value)) {
        const len = lenFor(value);
        if (len > 0) {
          const negative = value < 0;
          const start = negative ? Math.max(0, negativeEnd - len + 1) : positiveStart;
          const cap = negative ? Math.max(0, zeroX) : positiveEnd + 1 - positiveStart;
          drawSegment(bars, x0, physicalRow, rowSpan, start, Math.min(len, cap), negative, style, roles[0], glyphs);
        }
      }
      valueCursor++;
      physicalRow += rowSpan;
    }
  }
  rows.push(bars);

  // Axis + ticks (minimal style intentionally omits them).
  if (style !== "minimal") {
    const axisLine = new CellBuffer(width, 1);
    axisLine.hline(x0, 0, plotW, "─", STYLE.axis);
    const tickXs: { tickX: number; label: string }[] = [];
    const maxTicks = tickTarget + 1;
    let ticks = scale.ticks;
    if (ticks.length > maxTicks) {
      ticks = ticks.filter((_, i) => i % Math.ceil(ticks.length / maxTicks) === 0 || i === ticks.length - 1);
    }
    for (const tick of ticks) {
      if (tick < scale.lo - 1e-9 || tick > scale.hi + 1e-9) continue;
      const tickX = Math.round(((tick - scale.lo) / (scale.hi - scale.lo)) * (plotW - 1));
      tickXs.push({ tickX, label: formatTick(tick, scale.step) });
      axisLine.put(x0 + tickX, 0, "┬", STYLE.axis);
    }
    const tickRow = new CellBuffer(width, 1);
    let lastEnd = -10;
    tickXs.forEach(({ tickX, label }, index) => {
      const lw = textWidth(label);
      let start = tickX - Math.floor(lw / 2);
      start = clamp(start, 0, Math.max(0, plotW - lw));
      if (index === tickXs.length - 1) start = Math.max(0, plotW - lw);
      if (start <= lastEnd + 1) return;
      tickRow.putText(x0 + start, 0, label, STYLE.muted, lw);
      lastEnd = start + lw - 1;
    });
    rows.push(axisLine, tickRow);
  }

  return CellBuffer.stack(width, rows, 0);
}
