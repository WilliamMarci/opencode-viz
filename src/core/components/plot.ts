import { BLOCK_RAMP, BrailleCanvas } from "../braille.ts";
import { CellBuffer } from "../buffer.ts";
import { compileExpression } from "../expr.ts";
import { clamp, formatTick, formatValue, niceStep, niceTicks } from "../scale.ts";
import { SCATTER_MARKERS, parseAnsiColor } from "../types.ts";
import type {
  CellStyle,
  ColorRole,
  ColorToken,
  ErrorSpec,
  FillColor,
  FillTexture,
  PlotBarColor,
  PlotSeries,
  PlotSpec,
  PlotStyle,
  RefColor,
  ReferenceLine,
} from "../types.ts";
import { sanitizeText, textWidth, truncateText } from "../width.ts";
import {
  STYLE,
  drawTitle,
  fillColorRole,
  fillTextureGlyph,
  renderLegend,
  seriesRole,
  type LegendEntry,
} from "./common.ts";

interface Tick {
  value: number;
  label: string;
}

interface AxisFns {
  forward(value: number): number;
  inverse(value: number): number;
}

const PLOT_MARKERS: Record<PlotStyle, string> = {
  classic: "●",
  frame: "■",
  minimal: "─",
  bold: "━",
};

const REF_ROLE: Record<string, ColorRole> = {
  accent: "accent",
  muted: "muted",
  warning: "warning",
  danger: "danger",
  success: "success",
  info: "info",
  blue: "series-0",
  green: "series-1",
  amber: "series-2",
  red: "series-3",
  violet: "series-4",
  cyan: "series-5",
};

/** Reference-line colour: semantic name, terminal palette colour (ansi:*) or hex. */
function refColorToken(color: RefColor): ColorToken {
  if (parseAnsiColor(color) !== undefined) return color as ColorToken;
  return REF_ROLE[color] ?? "warning";
}

function makeAxis(kind: "linear" | "log"): AxisFns {
  if (kind === "linear") return { forward: (v) => v, inverse: (v) => v };
  return { forward: (v) => Math.log10(v), inverse: (v) => 10 ** v };
}

function padDomain(kind: "linear" | "log", lo: number, hi: number): [number, number] {
  if (kind === "log") {
    const tlo = Math.log10(lo);
    const thi = Math.log10(hi);
    if (tlo === thi) return [10 ** (tlo - 0.1), 10 ** (thi + 0.1)];
    const pad = (thi - tlo) * 0.05;
    return [10 ** (tlo - pad), 10 ** (thi + pad)];
  }
  if (lo === hi) {
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.2 : 1;
    return [lo - pad, hi + pad];
  }
  const pad = (hi - lo) * 0.05;
  return [lo - pad, hi + pad];
}

function linearTicks(lo: number, hi: number, target: number): { ticks: number[]; step: number } {
  if (!(hi > lo)) return { ticks: [lo, hi], step: 1 };
  const step = niceStep(hi - lo, Math.max(1, target));
  const start = Math.ceil(lo / step - 1e-9);
  const end = Math.floor(hi / step + 1e-9);
  const ticks: number[] = [];
  for (let i = start; i <= end; i++) {
    const value = Number((i * step).toPrecision(12));
    if (value >= lo - step * 1e-9 && value <= hi + step * 1e-9) ticks.push(Math.abs(value) < step * 1e-9 ? 0 : value);
  }
  if (ticks.length === 0) return { ticks: [lo, hi], step: (hi - lo) / 2 };
  return { ticks, step };
}

function thinTicks<T>(items: readonly T[], maxCount: number): T[] {
  if (items.length <= maxCount || maxCount < 2) return items.slice(0, Math.max(1, maxCount));
  const out: T[] = [];
  for (let i = 0; i < maxCount; i++) {
    out.push(items[Math.round((i * (items.length - 1)) / (maxCount - 1))]);
  }
  return [...new Set(out)];
}

function logTicks(lo: number, hi: number, maxCount: number): Tick[] {
  const candidates: number[] = [];
  for (let k = Math.floor(Math.log10(lo)) - 1; k <= Math.ceil(Math.log10(hi)) + 1; k++) {
    for (const mult of [1, 2, 5]) {
      const value = Number((mult * 10 ** k).toPrecision(12));
      if (value >= lo * (1 - 1e-9) && value <= hi * (1 + 1e-9)) candidates.push(value);
    }
  }
  const unique = [...new Set(candidates)].sort((a, b) => a - b);
  if (unique.length === 0) return [lo, hi].map((v) => ({ value: v, label: formatValue(v) }));
  return thinTicks(unique, maxCount).map((v) => ({ value: v, label: formatValue(v) }));
}

function makeTicks(values: readonly number[], step: number): Tick[] {
  return values.map((value) => ({ value, label: formatTick(value, step) }));
}

function errLow(spec: ErrorSpec | undefined): number {
  if (spec === undefined || spec === null) return 0;
  return typeof spec === "number" ? spec : spec[0];
}

function errHigh(spec: ErrorSpec | undefined): number {
  if (spec === undefined || spec === null) return 0;
  return typeof spec === "number" ? spec : spec[1];
}

function yRangeOf(series: PlotSeries): { lo: number; hi: number } | null {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  series.points.forEach(([, y], i) => {
    const a = y - errLow(series.yerr?.[i]);
    const b = y + errHigh(series.yerr?.[i]);
    lo = Math.min(lo, a);
    hi = Math.max(hi, b);
  });
  return Number.isFinite(lo) ? { lo, hi } : null;
}

function xRangeOf(series: PlotSeries): { lo: number; hi: number } | null {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  series.points.forEach(([x], i) => {
    const a = x - errLow(series.xerr?.[i]);
    const b = x + errHigh(series.xerr?.[i]);
    lo = Math.min(lo, a);
    hi = Math.max(hi, b);
  });
  return Number.isFinite(lo) ? { lo, hi } : null;
}

function placeXTicks(
  buffer: CellBuffer,
  y: number,
  ticks: readonly Tick[],
  tx: AxisFns,
  tLo: number,
  tHi: number,
  startX: number,
  plotWidth: number,
  endpointAlign = false,
): void {
  if (plotWidth < 2) return;
  const sorted = [...ticks].sort((a, b) => a.value - b.value);
  let lastEnd = startX - 100;
  for (let i = 0; i < sorted.length; i++) {
    const tick = sorted[i];
    const label = truncateText(tick.label, Math.min(plotWidth, 9), "…");
    const lw = textWidth(label);
    if (lw === 0) continue;
    const ratio = tHi === tLo ? 0.5 : clamp((tx.forward(tick.value) - tLo) / (tHi - tLo), 0, 1);
    const pos = Math.round(ratio * (plotWidth - 1));
    let start = startX + pos - Math.floor(lw / 2);
    if (endpointAlign && i === sorted.length - 1 && ratio > 0.97) start = startX + plotWidth - lw;
    start = clamp(start, startX, Math.max(startX, startX + plotWidth - lw));
    const isLast = i === sorted.length - 1;
    if (start <= lastEnd + 1 && !isLast) continue;
    if (start <= lastEnd + 1) {
      const forced = startX + plotWidth - lw;
      if (forced <= lastEnd + 1) continue;
      buffer.putText(forced, y, label, STYLE.muted, lw);
      lastEnd = forced + lw - 1;
      continue;
    }
    buffer.putText(start, y, label, STYLE.muted, lw);
    lastEnd = start + lw - 1;
  }
}

function dashedCanvasLine(
  canvas: BrailleCanvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  role: ColorTokenLike,
  on: number,
  off: number,
): void {
  if (on <= 0) {
    canvas.line(x0, y0, x1, y1, role);
    return;
  }
  const len = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(2, Math.ceil(len * 2));
  const period = on + off;
  for (let s = 0; s <= steps; s++) {
    const frac = s / steps;
    if ((frac * len) % period <= on) canvas.plot(x0 + (x1 - x0) * frac, y0 + (y1 - y0) * frac, role);
  }
}

type ColorTokenLike = Parameters<BrailleCanvas["plot"]>[2];

function drawErrorBar(
  canvas: BrailleCanvas,
  cx: number,
  cy: number,
  xLo: number,
  xHi: number,
  yLo: number,
  yHi: number,
  role: ColorRole,
  plotW: number,
  plotH: number,
  cap: number,
): void {
  const maxX = plotW * 2 - 1;
  const maxY = plotH * 4 - 1;
  const cxp = Math.round(clamp(cx, 0, maxX));
  const cyp = Math.round(clamp(cy, 0, maxY));
  if (xHi > xLo) {
    const lo = Math.round(clamp(xLo, 0, maxX));
    const hi = Math.round(clamp(xHi, 0, maxX));
    canvas.line(lo, cyp, hi, cyp, role);
    for (const ex of [lo, hi]) {
      canvas.line(ex, cyp - cap, ex, cyp + cap, role);
    }
  }
  if (yHi > yLo) {
    const lo = Math.round(clamp(yLo, 0, maxY));
    const hi = Math.round(clamp(yHi, 0, maxY));
    canvas.line(cxp, hi, cxp, lo, role);
    for (const ey of [lo, hi]) {
      canvas.line(cxp - cap, ey, cxp + cap, ey, role);
    }
  }
}

function renderCartesian(spec: PlotSpec, width: number): CellBuffer {
  const style = spec.style;
  const isFrame = style === "frame";
  const isMinimal = style === "minimal";
  const axisHeavy = style === "bold";
  const showGrid = style === "classic" || style === "frame";
  let ph = spec.height;
  const tx = makeAxis(spec.xScale);
  const ty = makeAxis(spec.yScale);
  const thick = style === "bold";

  // ---- sample functions up front (pixel density can be refined by rough width) ----
  const inputSeries: PlotSeries[] =
    spec.kind === "function"
      ? [
          (() => {
            const compiled = compileExpression(spec.expr ?? "");
            const [x0, x1] = spec.xRange ?? [-10, 10];
            const samples = Math.max(256, Math.max(20, width - 8) * 8);
            const points: [number, number][] = [];
            for (let i = 0; i < samples; i++) {
              const x = x0 + ((x1 - x0) * i) / (samples - 1);
              const y = compiled.evaluate(x);
              if (Number.isFinite(y)) points.push([x, y]);
            }
            return { name: `y = ${sanitizeText(spec.expr ?? "")}`, kind: "function" as const, points, values: [], step: false };
          })(),
        ]
      : spec.series;

  const anyHistogram = inputSeries.some((s) => s.kind === "histogram");
  const anyPoint = inputSeries.some((s) => s.kind === "function" || s.kind === "line" || s.kind === "scatter");
  const validX = (v: number): boolean => (spec.xScale === "log" ? v > 0 : Number.isFinite(v));
  const validY = (v: number): boolean => (spec.yScale === "log" ? v > 0 : Number.isFinite(v));

  // ---- x domain ----
  let xMin = Number.POSITIVE_INFINITY;
  let xMax = Number.NEGATIVE_INFINITY;
  let yMin = Number.POSITIVE_INFINITY;
  let yMax = Number.NEGATIVE_INFINITY;
  for (const s of inputSeries) {
    if (s.kind === "histogram") {
      if (s.edges) {
        xMin = Math.min(xMin, s.edges[0]);
        xMax = Math.max(xMax, s.edges[s.edges.length - 1]);
      } else {
        for (const v of s.values) {
          xMin = Math.min(xMin, v);
          xMax = Math.max(xMax, v);
        }
      }
    } else if (s.kind === "line" || s.kind === "scatter") {
      for (const [x, y] of s.points) {
        xMin = Math.min(xMin, x);
        xMax = Math.max(xMax, x);
        yMin = Math.min(yMin, y);
        yMax = Math.max(yMax, y);
      }
      const xr = xRangeOf(s);
      const yr = yRangeOf(s);
      if (xr) {
        if (validX(xr.lo)) xMin = Math.min(xMin, xr.lo);
        if (validX(xr.hi)) xMax = Math.max(xMax, xr.hi);
      }
      if (yr) {
        if (validY(yr.lo)) yMin = Math.min(yMin, yr.lo);
        if (validY(yr.hi)) yMax = Math.max(yMax, yr.hi);
      }
    }
  }

  let xLo: number;
  let xHi: number;
  if (spec.xRange) {
    [xLo, xHi] = spec.xRange;
  } else if (spec.xScale === "log" && !(xMin > 0)) {
    [xLo, xHi] = [1, 10];
  } else if (!Number.isFinite(xMin)) {
    [xLo, xHi] = [0, 1];
  } else if (anyHistogram && !anyPoint) {
    if (xMin === xMax) [xLo, xHi] = padDomain(spec.xScale, xMin, xMax);
    else [xLo, xHi] = [xMin, xMax];
  } else {
    [xLo, xHi] = xMin === xMax ? padDomain(spec.xScale, xMin, xMax) : padDomain(spec.xScale, xMin, xMax);
  }
  const txLo = tx.forward(xLo);
  const txHi = tx.forward(xHi);

  // ---- histogram bin counts (uniform bins span the x domain; explicit edges keep their widths) ----
  interface HistInfo {
    seriesIndex: number;
    edgesT: number[]; // transformed edge positions in data-transform space
    counts: number[];
    step: boolean;
  }
  const histInfos: HistInfo[] = [];
  const binsDefault = spec.bins ?? 10;
  inputSeries.forEach((s, si) => {
    if (s.kind !== "histogram") return;
    let edgesT: number[];
    let counts: number[];
    if (s.edges) {
      edgesT = s.edges.map((e) => tx.forward(e));
      counts = new Array<number>(s.edges.length - 1).fill(0);
      for (const v of s.values) {
        const tv = tx.forward(v);
        let idx = 0;
        while (idx < counts.length - 1 && tv >= edgesT[idx + 1]) idx++;
        if (tv >= edgesT[0] - 1e-9 && tv <= edgesT[edgesT.length - 1] + 1e-9) counts[idx]++;
      }
    } else {
      edgesT = Array.from({ length: binsDefault + 1 }, (_, i) => txLo + ((txHi - txLo) * i) / binsDefault);
      counts = new Array<number>(binsDefault).fill(0);
      for (const v of s.values) {
        const tv = tx.forward(v);
        const idx = Math.min(binsDefault - 1, Math.max(0, Math.floor(((tv - txLo) / (txHi - txLo)) * binsDefault)));
        counts[idx]++;
      }
    }
    let maxCount = 0;
    for (const c of counts) maxCount = Math.max(maxCount, c);
    void maxCount;
    histInfos.push({ seriesIndex: si, edgesT, counts, step: s.step });
  });
  const histMax = Math.max(0, ...histInfos.flatMap((h) => h.counts));

  // ---- y domain ----
  let yLo: number;
  let yHi: number;
  if (spec.yRange) {
    [yLo, yHi] = spec.yRange;
  } else if (anyHistogram) {
    const upper = Math.max(histMax, Number.isFinite(yMax) ? yMax : 0);
    if (spec.yScale === "log") {
      const positive: number[] = [1, upper > 0 ? upper : 1];
      inputSeries.forEach((s) => {
        if (s.kind === "histogram") {
          for (const c of histInfos.find((h) => h.seriesIndex === inputSeries.indexOf(s))?.counts ?? []) if (c > 0) positive.push(c);
        } else if (s.kind !== "function") {
          const yr = yRangeOf(s);
          if (yr?.lo && yr.lo > 0) positive.push(yr.lo);
          if (s.kind === "scatter" || s.kind === "line") for (const [, y] of s.points) if (y > 0) positive.push(y);
        }
      });
      const pLo = Math.min(...positive);
      const pHi = Math.max(...positive, pLo * 10);
      [yLo, yHi] = padDomain("log", pLo, pHi);
    } else {
      yLo = Math.min(0, Number.isFinite(yMin) ? yMin : 0);
      yHi = upper;
      if (yHi <= yLo) yHi = yLo + 1;
      else yHi = yHi + Math.max(0, yHi - yLo) * 0.04;
    }
  } else if (spec.kind === "function") {
    [yLo, yHi] = spec.yRange ?? [0, 1];
  } else if (!Number.isFinite(yMin)) {
    [yLo, yHi] = [0, 1];
  } else {
    [yLo, yHi] = padDomain(spec.yScale, yMin, yMax);
  }
  const tyLo = ty.forward(yLo);
  const tyHi = ty.forward(yHi);

  // ---- ticks ----
  const xTarget = clamp(Math.floor(Math.max(10, width - 9) / 8), 2, 6);
  const xTicksLinear = linearTicks(xLo, xHi, xTarget);
  let xTicks: Tick[];
  if (spec.xScale === "log") xTicks = logTicks(xLo, xHi, xTarget + 2);
  else xTicks = makeTicks(xTicksLinear.ticks, xTicksLinear.step);
  const yTarget = clamp(Math.floor(ph / 2), 2, 5);
  let yTicks: Tick[];
  if (spec.yScale === "log") yTicks = logTicks(yLo, yHi, yTarget + 2);
  else {
    const yt = linearTicks(yLo, yHi, yTarget);
    yTicks = makeTicks(yt.ticks, yt.step);
  }

  // ---- margins ----
  let yLabels = yTicks.map((t) => truncateText(t.label, 8, "…"));
  let maxYLabelW = isMinimal ? 0 : Math.max(1, ...yLabels.map((l) => textWidth(l)));
  let plotStartX = 0;
  let frameX = 0;
  let plotW = 0;
  const computeMargins = (): void => {
    if (isMinimal) {
      plotStartX = 0;
      plotW = width;
    } else if (isFrame) {
      frameX = maxYLabelW + 1;
      plotStartX = frameX + 1;
      plotW = width - plotStartX - 1;
    } else {
      plotStartX = maxYLabelW + 2;
      plotW = width - plotStartX;
    }
  };
  computeMargins();
  if (!isMinimal && plotW < 12) {
    const first = yTicks[0];
    const last = yTicks[yTicks.length - 1];
    yTicks = first && last && first !== last ? [first, last] : yTicks.slice(0, 1);
    yLabels = yTicks.map((t) => truncateText(t.label, 6, "…"));
    maxYLabelW = Math.max(1, ...yLabels.map((l) => textWidth(l)));
    computeMargins();
  }
  if (plotW < 10) return compactPlot(spec, width);

  const sx = (x: number): number => ((tx.forward(x) - txLo) / (txHi - txLo)) * (plotW * 2 - 1);
  const sy = (y: number): number => (1 - (ty.forward(y) - tyLo) / (tyHi - tyLo)) * (ph * 4 - 1);
  const xCol = (value: number): number => Math.round(((tx.forward(value) - txLo) / (txHi - txLo)) * (plotW - 1));
  const yRow = (value: number): number => Math.round((1 - (ty.forward(value) - tyLo) / (tyHi - tyLo)) * (ph - 1));
  const baseline = spec.yScale === "log" ? yLo : 0;

  // ---- assemble ----
  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  if (spec.yLabel) {
    const yLabelRow = new CellBuffer(width, 1);
    yLabelRow.putText(0, 0, sanitizeText(spec.yLabel), STYLE.muted, width);
    rows.push(yLabelRow);
  }

  const chart = new CellBuffer(plotW, ph);

  // Grid.
  if (showGrid) {
    const seenX = new Set<number>();
    for (const tick of xTicks) {
      const col = xCol(tick.value);
      if (seenX.has(col) || col < 0 || col >= plotW) continue;
      seenX.add(col);
      for (let r = 0; r < ph; r++) {
        const existing = chart.get(col, r);
        if (!existing || existing.ch === " " || existing.ch === "·") chart.put(col, r, "┊", STYLE.grid);
      }
    }
    const seenY = new Set<number>();
    for (const tick of yTicks) {
      const row = yRow(tick.value);
      if (seenY.has(row) || row < 0 || row >= ph) continue;
      seenY.add(row);
      for (let c = 0; c < plotW; c++) {
        const existing = chart.get(c, row);
        if (!existing || existing.ch === " ") chart.put(c, row, "·", STYLE.grid);
      }
    }
  }

  // Histogram fills (normal mode).
  const barHist = histInfos.filter((h) => !h.step);
  const stepHist = histInfos.filter((h) => h.step);
  const binColumns = (h: HistInfo, b: number): { start: number; end: number } => {
    const total = txHi - txLo;
    const left = Math.round(((h.edgesT[b] - txLo) / total) * plotW);
    const right = Math.round(((h.edgesT[b + 1] - txLo) / total) * plotW);
    return { start: clamp(left, 0, plotW), end: clamp(right, 0, plotW) };
  };
  if (barHist.length > 0) {
    const binCount = Math.max(...barHist.map((h) => h.counts.length));
    for (let b = 0; b < binCount; b++) {
      const active = barHist.filter((h) => b < h.counts.length);
      const spans = active.map((h) => binColumns(h, b));
      if (active.length === 0 || spans.some((s) => s.end - s.start <= 0)) continue;
      const minStart = Math.min(...spans.map((s) => s.start));
      const maxEnd = Math.max(...spans.map((s) => s.end));
      const slotW = maxEnd - minStart;
      const m = active.length;
      let colW = 1;
      let gap = 0;
      let used = 1;
      if (m === 1) {
        const own = spans[0].end - spans[0].start;
        colW = Math.max(1, own - (own >= 2 ? 1 : 0));
        used = colW;
      } else if (slotW >= 2 * m) {
        gap = 1;
        colW = Math.floor((slotW - (m - 1)) / m);
        used = colW * m + (m - 1);
      } else {
        colW = 1;
        gap = 0;
        used = m;
      }
      active.forEach((h, hi) => {
        const count = h.counts[b];
        if (count <= 0) return;
        const ownStart = spans[hi].start;
        const offset = m === 1 ? ownStart : minStart + Math.floor((slotW - used) / 2) + hi * (colW + gap);
        const exact = ((ty.forward(count) - tyLo) / (tyHi - tyLo)) * ph;
        const full = Math.min(ph, Math.floor(exact + 1e-9));
        const frac = exact - full;
        const x = clamp(offset, 0, plotW - 1);
        const role = seriesRole(h.seriesIndex);
        const fillGlyphChar = isMinimal ? "▓" : "█";
        for (let k = 0; k < full; k++) {
          for (let w = 0; w < colW && x + w < plotW; w++) chart.put(x + w, ph - 1 - k, fillGlyphChar, { fg: role });
        }
        if (frac > 0.04 && full < ph) {
          const glyph = BLOCK_RAMP[clamp(Math.ceil(frac * 8) - 1, 0, 7)];
          for (let w = 0; w < colW && x + w < plotW; w++) chart.put(x + w, ph - 1 - full, glyph, { fg: role });
        }
      });
    }
  }

  // Vector layer: reference lines, step histograms, point series, error bars.
  const canvas = new BrailleCanvas(plotW, ph);
  const pxTop = ph * 4 - 1;

  const refRoleAndDash = (ref: ReferenceLine): { role: ColorToken; on: number; off: number } => {
    const role = refColorToken(ref.color);
    if (ref.line === "solid") return { role, on: 0, off: 0 };
    if (ref.line === "dotted") return { role, on: 1, off: 3 };
    return { role, on: 5, off: 4 };
  };

  for (const ref of spec.refs) {
    const { role, on, off } = refRoleAndDash(ref);
    if (ref.axis === "x") {
      const x = Math.round(clamp(sx(ref.value), 0, plotW * 2 - 1));
      dashedCanvasLine(canvas, x, 0, x, pxTop, role, on, off);
    } else {
      const y = Math.round(clamp(sy(ref.value), 0, pxTop));
      dashedCanvasLine(canvas, 0, y, plotW * 2 - 1, y, role, on, off);
    }
  }

  // Step histograms: ROOT-style outline, baseline → count → next bin → … → baseline.
  for (const h of stepHist) {
    const role = seriesRole(h.seriesIndex);
    const baseY = Math.round(clamp(sy(baseline), 0, pxTop));
    const firstX = Math.round(clamp(sxFromT(h.edgesT[0]), 0, plotW * 2 - 1));
    const firstY = Math.round(clamp(syFromCount(h.counts[0] ?? 0), 0, pxTop));
    canvas.line(firstX, baseY, firstX, firstY, role);
    for (let b = 0; b < h.counts.length; b++) {
      const xL = Math.round(clamp(sxFromT(h.edgesT[b]), 0, plotW * 2 - 1));
      const xR = Math.round(clamp(sxFromT(h.edgesT[b + 1]), 0, plotW * 2 - 1));
      const y = Math.round(clamp(syFromCount(h.counts[b]), 0, pxTop));
      canvas.line(xL, y, xR, y, role);
      const nextY = b + 1 < h.counts.length ? Math.round(clamp(syFromCount(h.counts[b + 1]), 0, pxTop)) : baseY;
      canvas.line(xR, y, xR, nextY, role);
    }
  }

  function sxFromT(edge: number): number {
    return ((edge - txLo) / (txHi - txLo)) * (plotW * 2 - 1);
  }
  function syFromCount(count: number): number {
    const value = count <= 0 ? baseline : count;
    return (1 - (ty.forward(value) - tyLo) / (tyHi - tyLo)) * (ph * 4 - 1);
  }

  // Scatter points become native Unicode point glyphs (one marker per cell) drawn
  // above the Braille layer; lines, functions and error bars stay pixel-exact Braille.
  const scatterOps: { col: number; row: number; marker: string; role: ColorRole }[] = [];
  let scatterIndex = 0;

  // Point / line / scatter / function series.
  inputSeries.forEach((s, si) => {
    if (s.kind !== "line" && s.kind !== "scatter" && s.kind !== "function") return;
    const role = seriesRole(si);
    if (s.kind === "scatter") {
      const marker = s.marker ?? SCATTER_MARKERS[scatterIndex % SCATTER_MARKERS.length];
      scatterIndex++;
      for (const [x, y] of s.points) {
        if (tx.forward(x) < txLo || tx.forward(x) > txHi || ty.forward(y) < tyLo || ty.forward(y) > tyHi) continue;
        const col = clamp(Math.floor(sx(x) / 2), 0, plotW - 1);
        const row = clamp(Math.floor(sy(y) / 4), 0, ph - 1);
        scatterOps.push({ col, row, marker, role });
      }
    } else {
      let prev: { px: number; py: number } | null = null;
      for (const [x, y] of s.points) {
        const inX = tx.forward(x) >= txLo && tx.forward(x) <= txHi;
        const inY = ty.forward(y) >= tyLo && ty.forward(y) <= tyHi;
        if (!inX || !inY) {
          prev = null;
          continue;
        }
        const cur = { px: sx(x), py: sy(y) };
        if (prev) canvas.line(prev.px, prev.py, cur.px, cur.py, role, { thick });
        else canvas.plot(cur.px, cur.py, role, { thick });
        prev = cur;
      }
    }
    // Per-point error bars (symmetric or asymmetric; horizontal and vertical).
    if (s.kind !== "function" && (s.xerr || s.yerr)) {
      s.points.forEach(([x, y], i) => {
        const xe = s.xerr?.[i];
        const ye = s.yerr?.[i];
        const centerIn = tx.forward(x) >= txLo && tx.forward(x) <= txHi && ty.forward(y) >= tyLo && ty.forward(y) <= tyHi;
        if (!centerIn) return;
        const xLowV = x - errLow(xe);
        const xHighV = x + errHigh(xe);
        const yLowV = y - errLow(ye);
        const yHighV = y + errHigh(ye);
        const xLoPx = spec.xScale === "log" ? (xLowV > 0 ? sx(xLowV) : 0) : sx(xLowV);
        const xHiPx = spec.xScale === "log" ? sx(xHighV) : sx(xHighV);
        const yLoPx = spec.yScale === "log" ? (yLowV > 0 ? sy(yLowV) : pxTop) : sy(yLowV);
        const yHiPx = spec.yScale === "log" ? sy(yHighV) : sy(yHighV);
        drawErrorBar(canvas, sx(x), sy(y), xLoPx, xHiPx, yLoPx, yHiPx, role, plotW, ph, 2);
      });
    }
  });

  // Per-bin histogram error bars.
  for (const h of histInfos) {
    const s = inputSeries[h.seriesIndex];
    if (!s.binErrors) continue;
    const role = seriesRole(h.seriesIndex);
    for (let b = 0; b < h.counts.length; b++) {
      const err = s.binErrors[b];
      if (err === undefined || err === null) continue;
      const count = h.counts[b];
      const low = Math.max(spec.yScale === "log" ? yLo : 0, count - errLow(err));
      const high = count + errHigh(err);
      const xData = spec.xScale === "log" ? 10 ** ((h.edgesT[b] + h.edgesT[b + 1]) / 2) : (h.edgesT[b] + h.edgesT[b + 1]) / 2;
      const px = sx(xData);
      const cy = syFromCount(count);
      const loPx = spec.yScale === "log" ? sy(Math.max(low, yLo)) : sy(low);
      const hiPx = spec.yScale === "log" ? sy(Math.max(high, yLo)) : sy(high);
      drawErrorBar(canvas, px, cy, 0, 0, loPx, hiPx, role, plotW, ph, 2);
    }
  }

  // Overlay Braille strokes on top of fills/grid.
  for (let cy = 0; cy < ph; cy++) {
    for (let cx = 0; cx < plotW; cx++) {
      if (!canvas.has(cx, cy)) continue;
      const { ch } = canvas.charAt(cx, cy);
      const role = canvas.roleAt(cx, cy) ?? seriesRole(0);
      chart.put(cx, cy, ch, { fg: role as ColorRole });
    }
  }

  // Scatter markers sit on top of lines, fills and error bars (but below labels).
  for (const op of scatterOps) chart.put(op.col, op.row, op.marker, { fg: op.role });

  // Reference labels & annotations are painted over the chart with a surface background.
  const labelStyle = (role: ColorToken): CellStyle => ({ fg: role, bg: "surface", bold: true });
  for (const ref of spec.refs) {
    if (!ref.label) continue;
    const role = refColorToken(ref.color);
    const text = sanitizeText(ref.label);
    if (!text) continue;
    const lw = textWidth(text);
    if (lw > plotW) continue;
    let col: number;
    let row: number;
    if (ref.axis === "x") {
      col = clamp(xCol(ref.value) + 1, 0, plotW - lw);
      row = 0;
    } else {
      col = clamp(plotW - lw - 1, 0, plotW - lw);
      row = clamp(yRow(ref.value) - 1, 0, ph - 1);
    }
    chart.putText(col, row, text, labelStyle(role), lw);
  }
  for (const note of spec.annotations) {
    const text = sanitizeText(note.text);
    if (!text) continue;
    const lw = Math.min(textWidth(text), plotW);
    const label = truncateText(text, lw, "…");
    if (tx.forward(note.x) < txLo || tx.forward(note.x) > txHi || ty.forward(note.y) < tyLo || ty.forward(note.y) > tyHi) continue;
    const col = clamp(Math.floor(sx(note.x) / 2) + 1, 0, plotW - lw);
    const row = clamp(Math.floor(sy(note.y) / 4) - 1, 0, ph - 1);
    chart.putText(col, row, label, { fg: "text", bg: "surface", bold: true }, lw);
  }

  // Frame / axes.
  if (isFrame) {
    const top = new CellBuffer(width, 1);
    top.put(frameX, 0, "┌", STYLE.border);
    top.hline(frameX + 1, 0, width - frameX - 2, "─", STYLE.border);
    top.put(width - 1, 0, "┐", STYLE.border);
    rows.push(top);
  }
  const body = new CellBuffer(width, ph);
  body.overlay(chart, plotStartX, 0);
  const yLabelByRow = new Map<number, string>();
  yTicks.forEach((tick, i) => {
    const row = yRow(tick.value);
    if (row < 0 || row >= ph || yLabelByRow.has(row)) return;
    yLabelByRow.set(row, yLabels[i] ?? tick.label);
  });
  if (isFrame) {
    for (let r = 0; r < ph; r++) {
      body.put(frameX, r, "│", STYLE.border);
      body.put(width - 1, r, "│", STYLE.border);
    }
    for (const [row, label] of yLabelByRow) {
      body.putRight(maxYLabelW - 1, row, label, STYLE.muted, maxYLabelW);
      body.put(frameX, row, "┤", STYLE.border);
    }
  } else if (!isMinimal) {
    const axisX = plotStartX - 1;
    const axisStyle: CellStyle = axisHeavy ? { fg: "accent" } : STYLE.axis;
    for (let r = 0; r < ph; r++) body.put(axisX, r, axisHeavy ? "┃" : "│", axisStyle);
    for (const [row, label] of yLabelByRow) {
      body.putRight(maxYLabelW - 1, row, label, STYLE.muted, maxYLabelW);
      body.put(axisX, row, axisHeavy ? "┫" : "┤", axisStyle);
    }
  }
  rows.push(body);

  // x axis + tick labels.
  const axisRow = new CellBuffer(width, 1);
  const seenTickCols = new Set<number>();
  const tickCols = xTicks
    .map((t) => ({ tick: t, col: xCol(t.value) }))
    .filter(({ col }) => {
      if (col < 0 || col >= plotW || seenTickCols.has(col)) return false;
      seenTickCols.add(col);
      return true;
    });
  if (isFrame) {
    axisRow.put(frameX, 0, "└", STYLE.border);
    axisRow.put(width - 1, 0, "┘", STYLE.border);
    axisRow.hline(frameX + 1, 0, width - frameX - 2, "─", STYLE.border);
    for (const { col } of tickCols) axisRow.put(plotStartX + col, 0, "┬", STYLE.border);
  } else if (!isMinimal) {
    const axisX = plotStartX - 1;
    const axisStyle: CellStyle = axisHeavy ? { fg: "accent" } : STYLE.axis;
    axisRow.put(axisX, 0, axisHeavy ? "┗" : "└", axisStyle);
    axisRow.hline(axisX + 1, 0, width - axisX - 1, axisHeavy ? "━" : "─", axisStyle);
    for (const { col } of tickCols) axisRow.put(plotStartX + col, 0, axisHeavy ? "┿" : "┬", axisStyle);
  } else {
    axisRow.hline(plotStartX, 0, plotW, "─", STYLE.grid);
  }
  rows.push(axisRow);

  const labelRow = new CellBuffer(width, 1);
  placeXTicks(labelRow, 0, xTicks, tx, txLo, txHi, plotStartX, plotW, true);
  rows.push(labelRow);

  if (spec.xLabel) {
    const xLabelRow = new CellBuffer(width, 1);
    const label = truncateText(sanitizeText(spec.xLabel), plotW, "…");
    const lw = textWidth(label);
    const start = plotStartX + Math.max(0, Math.floor((plotW - lw) / 2));
    xLabelRow.putText(start, 0, label, STYLE.muted, lw);
    rows.push(xLabelRow);
  }

  // Legend.
  const wantsLegend = spec.showLegend && (inputSeries.length > 1 || inputSeries.some((s) => Boolean(s.name)));
  if (wantsLegend) {
    let legendScatter = 0;
    const entries: LegendEntry[] = inputSeries.map((s, si) => ({
      label: s.name ?? `Series ${si + 1}`,
      role: seriesRole(si),
      marker:
        s.kind === "scatter"
          ? (s.marker ?? SCATTER_MARKERS[legendScatter++ % SCATTER_MARKERS.length])
          : PLOT_MARKERS[style],
    }));
    rows.push(renderLegend(entries, width));
  }
  return CellBuffer.stack(width, rows, 0);
}

interface HistInfo {
  seriesIndex: number;
  edgesT: number[];
  counts: number[];
  step: boolean;
}

// ---------------------------------------------------------------------------
// Box plot (single-row compact layout)
// ---------------------------------------------------------------------------

function renderBoxPlot(spec: PlotSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  const boxes = spec.series.filter((s) => s.box).map((s) => s.box!);
  const names = spec.series.map((s, i) => s.name ?? `Series ${i + 1}`);
  const tx = makeAxis(spec.xScale);
  if (width < 26) {
    const rows: CellBuffer[] = [];
    if (spec.title) {
      const row = new CellBuffer(width, 1);
      drawTitle(row, 0, spec.title, width);
      rows.push(row);
    }
    spec.series.forEach((s, i) => {
      const b = s.box!;
      const row = new CellBuffer(width, 1);
      row.putText(0, 0, `${sanitizeText(names[i])}: ${formatValue(b.min)} / ${formatValue(b.q1)} / ${formatValue(b.median)} / ${formatValue(b.q3)} / ${formatValue(b.max)}`, STYLE.muted, width);
      rows.push(row);
    });
    return CellBuffer.stack(width, rows, 0);
  }

  // Domain and ticks.
  let values = boxes.flatMap((b) => [b.min, b.max, ...b.outliers]);
  if (spec.xRange) {
    values = [...values, ...spec.xRange];
  }
  let dLo = Math.min(...values);
  let dHi = Math.max(...values);
  let scaleLo: number;
  let scaleHi: number;
  let ticks: Tick[];
  let xLo: number;
  let xHi: number;
  if (spec.xScale === "log") {
    [xLo, xHi] = padDomain("log", dLo, dHi);
    ticks = logTicks(xLo, xHi, 5);
    scaleLo = xLo;
    scaleHi = xHi;
  } else {
    xLo = dLo;
    xHi = dHi;
    const s = niceTicks(xLo, xHi, clamp(Math.floor((width - 9) / 8), 2, 5));
    scaleLo = s.lo;
    scaleHi = s.hi;
    xLo = s.lo;
    xHi = s.hi;
    ticks = makeTicks(s.ticks, s.step);
  }
  const tLo = tx.forward(scaleLo);
  const tHi = tx.forward(scaleHi);

  const maxNameW = Math.min(24, Math.max(1, ...names.map((n) => textWidth(sanitizeText(n)))));
  const labelW = Math.min(maxNameW, Math.max(4, Math.floor(width * 0.28)));
  const plotStartX = labelW + 1;
  const plotW = width - plotStartX;
  const colOf = (value: number, plotCols: number): number =>
    Math.round(((tx.forward(value) - tLo) / (tHi - tLo)) * Math.max(0, plotCols - 1));

  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  spec.series.forEach((s, i) => {
    const b = s.box!;
    const row = new CellBuffer(width, 1);
    row.putText(0, 0, truncateText(sanitizeText(names[i]), labelW, "…"), STYLE.text, labelW);
    const role = seriesRole(i);
    const sCol = clamp(colOf(b.min, plotW), 0, plotW - 1);
    const eCol = clamp(colOf(b.max, plotW), 0, plotW - 1);
    const lo = Math.min(sCol, eCol);
    const hi = Math.max(sCol, eCol);
    const lineStyle: CellStyle = { fg: role };
    // Whisker line under everything.
    for (let c = lo; c <= hi; c++) row.put(plotStartX + c, 0, "─", lineStyle);
    // Whisker endpoints.
    row.put(plotStartX + clamp(colOf(b.min, plotW), 0, plotW - 1), 0, "├", { fg: role, bold: true });
    row.put(plotStartX + clamp(colOf(b.max, plotW), 0, plotW - 1), 0, "┤", { fg: role, bold: true });
    // Box: ▓ from Q1 to median, ░ from median to Q3.
    let q1 = clamp(colOf(b.q1, plotW), 0, plotW - 1);
    let med = clamp(colOf(b.median, plotW), 0, plotW - 1);
    let q3 = clamp(colOf(b.q3, plotW), 0, plotW - 1);
    // Keep drawing inside the whisker span so the box never paints outside [min, max].
    q1 = clamp(q1, lo, hi);
    med = clamp(med, q1, hi);
    q3 = clamp(q3, med, hi);
    if (q1 === q3) {
      row.put(plotStartX + q1, 0, "▓", { fg: role });
    } else {
      for (let c = q1; c <= med; c++) row.put(plotStartX + c, 0, "▓", { fg: role });
      if (q3 > med) for (let c = med + 1; c <= q3; c++) row.put(plotStartX + c, 0, "░", { fg: role });
    }
    // Outliers as hollow circles.
    for (const o of b.outliers) {
      const c = clamp(colOf(o, plotW), 0, plotW - 1);
      if (plotStartX + c >= width) continue;
      row.put(plotStartX + c, 0, "○", { fg: "warning", bold: true });
    }
    rows.push(row);
  });

  // Axis line and ticks below the boxes.
  const axisRow = new CellBuffer(width, 1);
  axisRow.hline(plotStartX, 0, plotW, "─", STYLE.axis);
  const tickCols = [...new Set(ticks.map((t) => clamp(colOf(t.value, plotW), 0, plotW - 1)))];
  for (const c of tickCols) axisRow.put(plotStartX + c, 0, "┬", STYLE.axis);
  const labelRow = new CellBuffer(width, 1);
  placeXTicks(labelRow, 0, ticks, tx, tLo, tHi, plotStartX, plotW, true);
  rows.push(axisRow, labelRow);
  return CellBuffer.stack(width, rows, 0);
}

// ---------------------------------------------------------------------------
// Compact fallback for very narrow widths
// ---------------------------------------------------------------------------

function compactPlot(spec: PlotSpec, width: number): CellBuffer {
  const rows: CellBuffer[] = [];
  if (spec.title) {
    const row = new CellBuffer(width, 1);
    drawTitle(row, 0, spec.title, width);
    rows.push(row);
  }
  const line = (text: string, style: CellStyle = STYLE.muted): CellBuffer => {
    const row = new CellBuffer(width, 1);
    row.putText(0, 0, sanitizeText(text), style, width);
    return row;
  };
  if (spec.kind === "function") {
    rows.push(line(`Function y = ${spec.expr ?? "?"}`));
    rows.push(line(`x ∈ [${formatValue(spec.xRange?.[0] ?? 0)}, ${formatValue(spec.xRange?.[1] ?? 0)}] · y ∈ [${formatValue(spec.yRange?.[0] ?? 0)}, ${formatValue(spec.yRange?.[1] ?? 0)}]`));
    return CellBuffer.stack(width, rows, 0);
  }
  spec.series.forEach((s, i) => {
    const name = s.name ?? `Series ${i + 1}`;
    if (s.kind === "histogram") {
      const values = s.values;
      const lo = Math.min(...values);
      const hi = Math.max(...values);
      rows.push(line(`${name}: n=${values.length}, ${formatValue(lo)}–${formatValue(hi)}${s.step ? " step" : ""}`));
    } else if (s.box) {
      const b = s.box;
      rows.push(line(`${name}: ${formatValue(b.min)} … ${formatValue(b.median)} … ${formatValue(b.max)}`));
    } else {
      rows.push(line(`${name}: ${s.points.length} points`));
    }
  });
  return CellBuffer.stack(width, rows, 0);
}


// ---------------------------------------------------------------------------
// Categorical vertical bars (kind: "bar")
// ---------------------------------------------------------------------------

function tuiBarColor(color: PlotBarColor | undefined, fallback: ColorToken): ColorToken {
  if (!color) return fallback;
  if (
    color === "blue" ||
    color === "green" ||
    color === "amber" ||
    color === "red" ||
    color === "violet" ||
    color === "cyan"
  ) {
    return fillColorRole({ color: color as FillColor, texture: "auto", thickness: 1 }, 0);
  }
  return color as ColorToken;
}

function categoryBarSeries(spec: PlotSpec): PlotSeries[] {
  const labels = spec.labels ?? [];
  return spec.series.filter(
    (entry) => entry.kind === "bar" && Array.isArray(entry.barValues) && entry.barValues.length === labels.length,
  );
}

function compactCategoryBars(spec: PlotSpec, width: number): CellBuffer {
  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  const labels = spec.labels ?? [];
  const series = categoryBarSeries(spec);
  labels.forEach((label, i) => {
    const row = new CellBuffer(width, 1);
    const values = series
      .map((entry) => {
        const value = entry.barValues?.[i];
        return value === null || value === undefined ? "–" : formatValue(value);
      })
      .join(" / ");
    const shown = truncateText(spec.showValues ? `${sanitizeText(label)}: ${values}` : sanitizeText(label), width, "…");
    row.putText(0, 0, shown, STYLE.muted, width);
    rows.push(row);
  });
  return CellBuffer.stack(width, rows, 0);
}

function renderCategoryBars(spec: PlotSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  const labels = spec.labels ?? [];
  const series = categoryBarSeries(spec);
  if (labels.length === 0 || series.length === 0) return compactPlot(spec, width);
  if (width < 24) return compactCategoryBars(spec, width);

  const style = spec.style;
  const isFrame = style === "frame";
  const isMinimal = style === "minimal";
  const axisHeavy = style === "bold";
  const showGrid = style === "classic" || style === "frame";
  let ph = spec.height;

  // ---- y domain (always includes zero unless yRange overrides it) ----
  let dataMin = 0;
  let dataMax = 0;
  let hasAny = false;
  for (const entry of series) {
    for (const value of entry.barValues ?? []) {
      if (value === null || !Number.isFinite(value)) continue;
      hasAny = true;
      dataMin = Math.min(dataMin, value);
      dataMax = Math.max(dataMax, value);
    }
  }
  if (!hasAny) dataMax = 1;
  const yTarget = clamp(Math.floor(ph / 2), 2, 5);
  let yLo: number;
  let yHi: number;
  let yTicks: Tick[];
  if (spec.yRange) {
    [yLo, yHi] = spec.yRange;
    const yt = linearTicks(yLo, yHi, yTarget);
    yTicks = makeTicks(yt.ticks, yt.step);
  } else {
    const scale = niceTicks(dataMin, dataMax, yTarget, { includeZero: true });
    yLo = scale.lo;
    yHi = scale.hi;
    yTicks = makeTicks(scale.ticks, scale.step);
  }
  if (!(yHi > yLo)) yHi = yLo + 1;

  // Snap the chart row count so every grid tick lands on an equally spaced row.
  if (yTicks.length >= 2) {
    const tickStep = Math.abs(yTicks[1].value - yTicks[0].value);
    const span = yHi - yLo;
    if (tickStep > 0 && span > 0) {
      const unitsPerTick = span / tickStep;
      const targetRows = ph - 1;
      let bestRows = targetRows;
      let bestError = Number.POSITIVE_INFINITY;
      for (let rowsPerTick = 1; rowsPerTick <= 12; rowsPerTick++) {
        const exact = unitsPerTick * rowsPerTick;
        const rowsTotal = Math.round(exact);
        if (Math.abs(exact - rowsTotal) > 1e-6 || rowsTotal < 1) continue;
        const error = Math.abs(rowsTotal - targetRows);
        if (error < bestError) {
          bestError = error;
          bestRows = rowsTotal;
        }
      }
      ph = bestRows + 1;
    }
  }

  // ---- margins ----
  let yLabels = yTicks.map((t) => truncateText(t.label, 8, "…"));
  let maxYLabelW = isMinimal ? 0 : Math.max(1, ...yLabels.map((l) => textWidth(l)));
  let plotStartX = 0;
  let frameX = 0;
  let plotW = 0;
  const computeMargins = (): void => {
    if (isMinimal) {
      plotStartX = 0;
      plotW = width;
    } else if (isFrame) {
      frameX = maxYLabelW + 1;
      plotStartX = frameX + 1;
      plotW = width - plotStartX - 1;
    } else {
      plotStartX = maxYLabelW + 2;
      plotW = width - plotStartX;
    }
  };
  computeMargins();
  if (!isMinimal && plotW < 12) {
    const first = yTicks[0];
    const last = yTicks[yTicks.length - 1];
    yTicks = first && last && first !== last ? [first, last] : yTicks.slice(0, 1);
    yLabels = yTicks.map((t) => truncateText(t.label, 6, "…"));
    maxYLabelW = Math.max(1, ...yLabels.map((l) => textWidth(l)));
    computeMargins();
  }
  if (plotW < 10) return compactCategoryBars(spec, width);

  const yRowAt = (value: number): number => Math.round((1 - (value - yLo) / (yHi - yLo)) * (ph - 1));
  const yLabelRowAt = (value: number): number => clamp(yRowAt(clamp(value, yLo, yHi)), 0, ph - 1);
  const n = labels.length;
  const m = series.length;
  // Use an equal integer slot width for every category so bars, gaps and labels
  // stay evenly spaced even when plotW is not divisible by n. Any leftover
  // columns are split as equal padding on both sides.
  const slotW = Math.floor(plotW / n);
  if (slotW < 1) return compactCategoryBars(spec, width);
  const usableW = slotW * n;
  const chartX = Math.floor((plotW - usableW) / 2);
  const categoryCol = (value: number): number =>
    clamp(
      chartX + clamp(Math.round(((clamp(value, -0.5, n - 0.5) + 0.5) / n) * usableW), 0, usableW - 1),
      0,
      plotW - 1,
    );
  const outerGap = slotW >= 10 ? 2 : slotW >= 4 ? 1 : 0;
  const maxGroup = Math.min(16, Math.max(1, slotW - outerGap));
  let groupW = Math.max(1, Math.min(maxGroup, Math.round(slotW * 0.62)));
  if (groupW < m * 2) groupW = Math.min(slotW, Math.max(1, m * 2));
  const innerGap = m > 1 && groupW >= m * 2 + (m - 1) ? 1 : 0;
  const barW = Math.max(1, Math.floor((groupW - innerGap * (m - 1)) / m));
  const usedW = Math.min(slotW, barW * m + innerGap * (m - 1));

  // ---- assemble ----
  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  if (spec.yLabel) {
    const yLabelRow = new CellBuffer(width, 1);
    yLabelRow.putText(0, 0, sanitizeText(spec.yLabel), STYLE.muted, width);
    rows.push(yLabelRow);
  }

  const chart = new CellBuffer(plotW, ph);
  if (showGrid) {
    const seenRows = new Set<number>();
    for (const tick of yTicks) {
      const row = yRowAt(tick.value);
      if (row < 0 || row >= ph || seenRows.has(row)) continue;
      seenRows.add(row);
      for (let c = 0; c < plotW; c++) {
        const existing = chart.get(c, row);
        if (!existing || existing.ch === " ") chart.put(c, row, "·", STYLE.grid);
      }
    }
  }

  const baseline = clamp(0, yLo, yHi);
  const baselineRow = clamp(Math.round((1 - (baseline - yLo) / (yHi - yLo)) * (ph - 1)), 0, ph - 1);
  if (baselineRow > 0 && baselineRow < ph - 1) chart.hline(0, baselineRow, plotW, "─", STYLE.axis);

  // Reference lines sit below the bars.
  for (const ref of spec.refs) {
    const role = refColorToken(ref.color);
    if (ref.axis === "x") {
      if (ref.value < -0.5 || ref.value > n - 0.5) continue;
      const col = categoryCol(ref.value);
      const glyph = ref.line === "solid" ? "│" : ref.line === "dotted" ? "┊" : "┆";
      chart.vline(col, 0, ph, glyph, { fg: role });
    } else {
      if (ref.value < yLo || ref.value > yHi) continue;
      const row = yRowAt(ref.value);
      if (row < 0 || row >= ph) continue;
      const glyph = ref.line === "solid" ? "─" : ref.line === "dotted" ? "┈" : "┄";
      chart.hline(0, row, plotW, glyph, { fg: role });
    }
  }

  // Bars: uniform global group/bar width keeps every category visually even.
  // Vertical coordinates use the same scale as tick rows (centres at row + 0.5)
  // so bar tops/bottoms line up with horizontal gridlines and the zero line.
  const span = yHi - yLo;
  const rowCoord = (value: number): number =>
    (1 - (clamp(value, yLo, yHi) - yLo) / span) * (ph - 1) + 0.5;
  const baselineCoord = rowCoord(baseline);
  for (let i = 0; i < n; i++) {
    const slotStart = chartX + i * slotW;
    const groupStart = slotStart + Math.max(0, Math.floor((slotW - usedW) / 2));
    for (let si = 0; si < m; si++) {
      const rawValue = series[si].barValues?.[i];
      if (rawValue === null || rawValue === undefined || !Number.isFinite(rawValue)) continue;
      const value = clamp(rawValue, yLo, yHi);
      const valueCoord = rowCoord(value);
      if (!(Math.abs(valueCoord - baselineCoord) > 1e-6)) continue;
      const texture: FillTexture =
        series[si].barTextures?.[i] ?? spec.barTextures?.[i] ?? "auto";
      const glyph = fillTextureGlyph({ texture, thickness: 1 }, "█");
      const colorToken = tuiBarColor(
        series[si].barColors?.[i] ?? spec.barColors?.[i],
        seriesRole(si),
      );
      const barStyle: CellStyle = { fg: colorToken };
      const xStart = groupStart + si * (barW + innerGap);
      const topCoord = Math.min(valueCoord, baselineCoord);
      const bottomCoord = Math.max(valueCoord, baselineCoord);
      const firstRow = Math.max(0, Math.floor(topCoord));
      const lastRow = Math.min(ph - 1, Math.ceil(bottomCoord) - 1);
      for (let row = firstRow; row <= lastRow; row++) {
        const segTop = Math.max(topCoord, row);
        const segBottom = Math.min(bottomCoord, row + 1);
        const frac = segBottom - segTop;
        if (frac <= 1e-4) continue;
        let cellGlyph: string;
        if (frac >= 0.995) {
          cellGlyph = glyph;
        } else if (segBottom >= row + 1 - 1e-6) {
          // Filled portion reaches the bottom of the cell (top edge of a bar).
          cellGlyph = BLOCK_RAMP[clamp(Math.ceil(frac * 8) - 1, 0, 7)];
        } else if (segTop <= row + 1e-6) {
          // Filled portion starts at the top of the cell (bottom edge of a bar).
          cellGlyph = frac >= 0.45 ? "▀" : "▔";
        } else {
          cellGlyph = frac >= 0.5 ? "▀" : "▔";
        }
        for (let w = 0; w < barW; w++) chart.put(xStart + w, row, cellGlyph, barStyle);
      }
    }
  }

  // Reference labels & annotations on top of the chart.
  const labelStyle = (role: ColorToken): CellStyle => ({ fg: role, bg: "surface", bold: true });
  for (const ref of spec.refs) {
    if (!ref.label) continue;
    const role = refColorToken(ref.color);
    const text = sanitizeText(ref.label);
    if (!text) continue;
    const lw = textWidth(text);
    if (lw > plotW) continue;
    let col: number;
    let row: number;
    if (ref.axis === "x") {
      col = clamp(categoryCol(ref.value) + 1, 0, plotW - lw);
      row = 0;
    } else {
      col = clamp(plotW - lw - 1, 0, plotW - lw);
      row = clamp(yRowAt(ref.value) - 1, 0, ph - 1);
    }
    chart.putText(col, row, text, labelStyle(role), lw);
  }
  for (const note of spec.annotations) {
    const text = sanitizeText(note.text);
    if (!text) continue;
    const lw = Math.min(textWidth(text), plotW);
    const label = truncateText(text, lw, "…");
    if (note.x < -0.5 || note.x > n - 0.5 || note.y < yLo || note.y > yHi) continue;
    const col = clamp(categoryCol(note.x) + 1, 0, plotW - lw);
    const row = clamp(yRowAt(note.y) - 1, 0, ph - 1);
    chart.putText(col, row, label, { fg: "text", bg: "surface", bold: true }, lw);
  }

  // Frame / axes.
  if (isFrame) {
    const top = new CellBuffer(width, 1);
    top.put(frameX, 0, "┌", STYLE.border);
    top.hline(frameX + 1, 0, width - frameX - 2, "─", STYLE.border);
    top.put(width - 1, 0, "┐", STYLE.border);
    rows.push(top);
  }
  const body = new CellBuffer(width, ph);
  body.overlay(chart, plotStartX, 0);
  const yLabelByRow = new Map<number, string>();
  yTicks.forEach((tick, i) => {
    const row = yLabelRowAt(tick.value);
    if (yLabelByRow.has(row)) return;
    yLabelByRow.set(row, yLabels[i] ?? tick.label);
  });
  if (isFrame) {
    for (let r = 0; r < ph; r++) {
      body.put(frameX, r, "│", STYLE.border);
      body.put(width - 1, r, "│", STYLE.border);
    }
    for (const [row, label] of yLabelByRow) {
      body.putRight(maxYLabelW - 1, row, label, STYLE.muted, maxYLabelW);
      body.put(frameX, row, "┤", STYLE.border);
    }
  } else if (!isMinimal) {
    const axisX = plotStartX - 1;
    const axisStyle: CellStyle = axisHeavy ? { fg: "accent" } : STYLE.axis;
    for (let r = 0; r < ph; r++) body.put(axisX, r, axisHeavy ? "┃" : "│", axisStyle);
    for (const [row, label] of yLabelByRow) {
      body.putRight(maxYLabelW - 1, row, label, STYLE.muted, maxYLabelW);
      body.put(axisX, row, axisHeavy ? "┫" : "┤", axisStyle);
    }
  }
  rows.push(body);

  // Category axis and labels.
  const axisRow = new CellBuffer(width, 1);
  if (isFrame) {
    axisRow.put(frameX, 0, "└", STYLE.border);
    axisRow.put(width - 1, 0, "┘", STYLE.border);
    axisRow.hline(frameX + 1, 0, width - frameX - 2, "─", STYLE.border);
  } else if (!isMinimal) {
    const axisX = plotStartX - 1;
    const axisStyle: CellStyle = axisHeavy ? { fg: "accent" } : STYLE.axis;
    axisRow.put(axisX, 0, axisHeavy ? "┗" : "└", axisStyle);
    axisRow.hline(axisX + 1, 0, width - axisX - 1, axisHeavy ? "━" : "─", axisStyle);
  } else {
    axisRow.hline(plotStartX, 0, plotW, "─", STYLE.grid);
  }
  rows.push(axisRow);

  const labelRow = new CellBuffer(width, 1);
  for (let i = 0; i < n; i++) {
    const slotStart = chartX + i * slotW;
    const maxW = Math.max(1, slotW - (slotW >= 3 ? 1 : 0));
    const label = truncateText(sanitizeText(labels[i]), maxW, "…");
    const lw = textWidth(label);
    if (lw === 0) continue;
    const start = clamp(
      plotStartX + slotStart + Math.max(0, Math.floor((slotW - lw) / 2)),
      0,
      Math.max(0, width - lw),
    );
    labelRow.putText(start, 0, label, STYLE.muted, lw);
  }
  rows.push(labelRow);

  // Values below each category label, coloured like the corresponding bar.
  if (spec.showValues) {
    const valueRow = new CellBuffer(width, 1);

    for (let i = 0; i < n; i++) {
      const slotStart = chartX + i * slotW;
      const maxW = Math.max(1, slotW - (slotW >= 3 ? 1 : 0));
      type ValuePart = { text: string; token: ColorToken };
      const parts: ValuePart[] = [];
      series.forEach((entry, si) => {
        if (si > 0) parts.push({ text: "/", token: "muted" });
        const rawValue = entry.barValues?.[i];
        if (rawValue === null || rawValue === undefined || !Number.isFinite(rawValue)) {
          parts.push({ text: "–", token: "muted" });
          return;
        }
        const token = tuiBarColor(entry.barColors?.[i] ?? spec.barColors?.[i], seriesRole(si));
        parts.push({ text: formatValue(rawValue), token });
      });
      if (parts.length === 0) continue;
      const full = parts.map((part) => part.text).join("");
      const fullW = textWidth(full);
      if (fullW === 0) continue;
      const start = clamp(
        plotStartX + slotStart + Math.max(0, Math.floor((slotW - Math.min(fullW, maxW)) / 2)),
        0,
        Math.max(0, width - Math.min(fullW, maxW)),
      );
      if (fullW <= maxW) {
        let col = start;
        for (const part of parts) {
          const partW = textWidth(part.text);
          if (partW === 0) continue;
          valueRow.putText(col, 0, part.text, { fg: part.token }, partW);
          col += partW;
        }
      } else {
        const shown = truncateText(full, maxW, "…");
        const token = parts.find((part) => part.token !== "muted")?.token ?? "muted";
        valueRow.putText(start, 0, shown, { fg: token }, textWidth(shown));
      }
    }
    rows.push(valueRow);
  }

  if (spec.xLabel) {
    const xLabelRow = new CellBuffer(width, 1);
    const label = truncateText(sanitizeText(spec.xLabel), plotW, "…");
    const lw = textWidth(label);
    const start = plotStartX + Math.max(0, Math.floor((plotW - lw) / 2));
    xLabelRow.putText(start, 0, label, STYLE.muted, lw);
    rows.push(xLabelRow);
  }

  const wantsLegend = spec.showLegend && (series.length > 1 || series.some((entry) => Boolean(entry.name)));
  if (wantsLegend) {
    const entries: LegendEntry[] = series.map((entry, si) => ({
      label: entry.name ?? `Series ${si + 1}`,
      role: seriesRole(si),
      marker: "■",
    }));
    rows.push(renderLegend(entries, width));
  }
  return CellBuffer.stack(width, rows, 0);
}

export function renderPlot(spec: PlotSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  if (spec.kind === "box") return renderBoxPlot(spec, width);
  if (spec.kind === "bar") return renderCategoryBars(spec, width);
  if (width < 24) return compactPlot(spec, width);
  return renderCartesian(spec, width);
}
