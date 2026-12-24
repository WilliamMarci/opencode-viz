import { compileExpression } from "../core/expr.ts";
import { clamp, formatTick, formatValue, niceStep, niceTicks } from "../core/scale.ts";
import {
  SCATTER_MARKERS,
  type ErrorSpec,
  type PlotSeries,
  type PlotSpec,
  type PlotScale,
  type ReferenceLine,
} from "../core/types.ts";
import { cleanText, seriesRole } from "./common.ts";
import type { GuiPalette } from "./host.ts";
import { resolveRefColor } from "./palette.ts";
import { escapeXml, fmt, svgDocument, svgLine, svgText } from "./svg-util.ts";

export interface PlotSvg {
  svg: string;
  aspect: number;
}

interface AxisFns {
  forward(value: number): number;
  inverse(value: number): number;
}

function makeAxis(kind: PlotScale): AxisFns {
  if (kind === "linear") return { forward: (v) => v, inverse: (v) => v };
  return { forward: (v) => Math.log10(v), inverse: (v) => 10 ** v };
}

function errLow(spec: ErrorSpec | undefined): number {
  if (spec === undefined || spec === null) return 0;
  return typeof spec === "number" ? spec : spec[0];
}

function errHigh(spec: ErrorSpec | undefined): number {
  if (spec === undefined || spec === null) return 0;
  return typeof spec === "number" ? spec : spec[1];
}

function padDomain(kind: PlotScale, lo: number, hi: number, ratio = 0.05): [number, number] {
  if (kind === "log") {
    const tlo = Math.log10(lo);
    const thi = Math.log10(hi);
    if (tlo === thi) return [10 ** (tlo - 0.1), 10 ** (thi + 0.1)];
    const pad = (thi - tlo) * ratio;
    return [10 ** (tlo - pad), 10 ** (thi + pad)];
  }
  if (lo === hi) {
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.2 : 1;
    return [lo - pad, hi + pad];
  }
  const pad = (hi - lo) * ratio;
  return [lo - pad, hi + pad];
}

interface Tick {
  value: number;
  label: string;
}

function linearTicksIn(lo: number, hi: number, target: number): { ticks: number[]; step: number } {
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
  for (let i = 0; i < maxCount; i++) out.push(items[Math.round((i * (items.length - 1)) / (maxCount - 1))]);
  return [...new Set(out)];
}

function logTicksIn(lo: number, hi: number, maxCount: number): Tick[] {
  const candidates: number[] = [];
  for (let k = Math.floor(Math.log10(lo)) - 1; k <= Math.ceil(Math.log10(hi)) + 1; k++) {
    for (const mult of [1, 2, 5]) {
      const value = Number((mult * 10 ** k).toPrecision(12));
      if (value >= lo * (1 - 1e-9) && value <= hi * (1 + 1e-9)) candidates.push(value);
    }
  }
  const unique = [...new Set(candidates)].sort((a, b) => a - b);
  if (unique.length === 0) return [lo, hi].map((value) => ({ value, label: formatValue(value) }));
  return thinTicks(unique, maxCount).map((value) => ({ value, label: formatValue(value) }));
}

function linearTicks(lo: number, hi: number, target: number): Tick[] {
  const { ticks, step } = linearTicksIn(lo, hi, target);
  return ticks.map((value) => ({ value, label: formatTick(value, step) }));
}

function buildTicks(scale: PlotScale, lo: number, hi: number, target: number): Tick[] {
  return scale === "log" ? logTicksIn(lo, hi, target) : linearTicks(lo, hi, target);
}

function truncateLabel(text: string, maxChars: number): string {
  const clean = cleanText(text);
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1))}…`;
}

function prepareSeries(spec: PlotSpec): PlotSeries[] {
  if (spec.kind !== "function") return spec.series;
  const compiled = compileExpression(spec.expr ?? "");
  const [x0, x1] = spec.xRange ?? [-10, 10];
  const samples = 256;
  const points: [number, number][] = [];
  for (let i = 0; i < samples; i++) {
    const x = x0 + ((x1 - x0) * i) / (samples - 1);
    const y = compiled.evaluate(x);
    if (Number.isFinite(x) && Number.isFinite(y)) points.push([x, y]);
  }
  return [{ name: `y = ${cleanText(spec.expr ?? "")}`, kind: "function", points, values: [], step: false }];
}

interface HistInfo {
  seriesIndex: number;
  edgesT: number[];
  counts: number[];
  step: boolean;
  binErrors?: ErrorSpec[];
}

function addDomainPoint(
  values: { xMin: number; xMax: number; yMin: number; yMax: number },
  x: number,
  y: number,
  xerr?: ErrorSpec,
  yerr?: ErrorSpec,
): void {
  const xl = x - errLow(xerr);
  const xh = x + errHigh(xerr);
  const yl = y - errLow(yerr);
  const yh = y + errHigh(yerr);
  if (Number.isFinite(xl)) values.xMin = Math.min(values.xMin, xl);
  if (Number.isFinite(xh)) values.xMax = Math.max(values.xMax, xh);
  if (Number.isFinite(yl)) values.yMin = Math.min(values.yMin, yl);
  if (Number.isFinite(yh)) values.yMax = Math.max(values.yMax, yh);
  values.xMin = Math.min(values.xMin, x);
  values.xMax = Math.max(values.xMax, x);
  values.yMin = Math.min(values.yMin, y);
  values.yMax = Math.max(values.yMax, y);
}

function refDash(ref: ReferenceLine): string | undefined {
  if (ref.line === "solid") return undefined;
  if (ref.line === "dotted") return "2 3";
  return "6 4";
}

function starPoints(cx: number, cy: number, outer: number, inner: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? outer : inner;
    points.push(`${fmt(cx + Math.cos(angle) * radius)},${fmt(cy + Math.sin(angle) * radius)}`);
  }
  return points.join(" ");
}

/**
 * Draw common scatter markers as vectors so they do not depend on the host's
 * SVG font glyph coverage. Unknown custom glyphs still fall back to text.
 */
function scatterMarkerSvg(marker: string, x: number, y: number, color: string): string {
  const fill = escapeXml(color);
  const outline = `fill="none" stroke="${fill}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"`;
  const p = (dx: number, dy: number): string => `${fmt(x + dx)} ${fmt(y + dy)}`;
  switch (marker) {
    case "●":
    case "•":
      return `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="4.2" fill="${fill}" />`;
    case "○":
    case "o":
      return `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="4" ${outline} />`;
    case "▲":
      return `<polygon points="${p(0, -5)} ${p(5, 4)} ${p(-5, 4)}" fill="${fill}" />`;
    case "▼":
      return `<polygon points="${p(0, 5)} ${p(-5, -4)} ${p(5, -4)}" fill="${fill}" />`;
    case "■":
      return `<rect x="${fmt(x - 4)}" y="${fmt(y - 4)}" width="8" height="8" rx="0.8" fill="${fill}" />`;
    case "□":
      return `<rect x="${fmt(x - 4)}" y="${fmt(y - 4)}" width="8" height="8" rx="0.8" ${outline} />`;
    case "◆":
      return `<polygon points="${p(0, -5.2)} ${p(5.2, 0)} ${p(0, 5.2)} ${p(-5.2, 0)}" fill="${fill}" />`;
    case "◇":
    case "♢":
      return `<polygon points="${p(0, -5.2)} ${p(5.2, 0)} ${p(0, 5.2)} ${p(-5.2, 0)}" ${outline} />`;
    case "★":
      return `<polygon points="${starPoints(x, y, 5.8, 2.5)}" fill="${fill}" />`;
    case "✚":
    case "+":
      return (
        `${svgLine(x - 4.2, y, x + 4.2, y, color, 1.8)}` + `${svgLine(x, y - 4.2, x, y + 4.2, color, 1.8)}`
      );
    case "×":
    case "x":
    case "X":
      return (
        `${svgLine(x - 4, y - 4, x + 4, y + 4, color, 1.8)}` + `${svgLine(x - 4, y + 4, x + 4, y - 4, color, 1.8)}`
      );
    case "*":
      return (
        `${svgLine(x - 4.2, y, x + 4.2, y, color, 1.6)}` +
        `${svgLine(x - 2.1, y - 3.6, x + 2.1, y + 3.6, color, 1.6)}` +
        `${svgLine(x - 2.1, y + 3.6, x + 2.1, y - 3.6, color, 1.6)}`
      );
    default:
      return svgText(x, y, marker, { fill: color, size: 11, anchor: "middle", baseline: "central" });
  }
}

interface SvgPlotLayout {
  width: number;
  height: number;
  left: number;
  top: number;
  plotW: number;
  plotH: number;
}

function cartesianSvg(spec: PlotSpec, palette: GuiPalette): PlotSvg {
  const inputSeries = prepareSeries(spec);
  const anyHistogram = inputSeries.some((series) => series.kind === "histogram");

  // ---- domains ----
  const domain = { xMin: Number.POSITIVE_INFINITY, xMax: Number.NEGATIVE_INFINITY, yMin: Number.POSITIVE_INFINITY, yMax: Number.NEGATIVE_INFINITY };
  for (const series of inputSeries) {
    if (series.kind === "histogram") {
      if (series.edges && series.edges.length >= 2) {
        domain.xMin = Math.min(domain.xMin, series.edges[0]);
        domain.xMax = Math.max(domain.xMax, series.edges[series.edges.length - 1]);
      } else {
        for (const value of series.values) {
          domain.xMin = Math.min(domain.xMin, value);
          domain.xMax = Math.max(domain.xMax, value);
        }
      }
    } else {
      series.points.forEach(([x, y], i) => addDomainPoint(domain, x, y, series.xerr?.[i], series.yerr?.[i]));
    }
  }
  const anyPoint = inputSeries.some((series) => series.kind !== "histogram");

  let [xLo, xHi] = ((): [number, number] => {
    if (spec.xRange) return spec.xRange;
    if (spec.xScale === "log" && !(domain.xMin > 0)) return [1, 10];
    if (!Number.isFinite(domain.xMin)) return [0, 1];
    if (anyHistogram && !anyPoint) {
      if (domain.xMin === domain.xMax) return padDomain(spec.xScale, domain.xMin, domain.xMax);
      return [domain.xMin, domain.xMax];
    }
    return padDomain(spec.xScale, domain.xMin, domain.xMax);
  })();
  if (!(xHi > xLo)) [xLo, xHi] = [xLo, xLo + 1];
  if (spec.xScale === "log") {
    if (!(xLo > 0)) xLo = 1;
    if (!(xHi > xLo)) xHi = xLo * 10;
  }

  const tx = makeAxis(spec.xScale);
  const ty = makeAxis(spec.yScale);
  const txLo = tx.forward(xLo);
  const txHi = tx.forward(xHi);

  const histInfos: HistInfo[] = [];
  const binsDefault = spec.bins ?? 10;
  for (let si = 0; si < inputSeries.length; si++) {
    const series = inputSeries[si];
    if (series.kind !== "histogram") continue;
    let edgesT: number[];
    let counts: number[];
    if (series.edges) {
      edgesT = series.edges.map((edge) => tx.forward(edge));
      counts = new Array<number>(series.edges.length - 1).fill(0);
      for (const value of series.values) {
        const tv = tx.forward(value);
        let idx = 0;
        while (idx < counts.length - 1 && tv >= edgesT[idx + 1]) idx++;
        if (tv >= edgesT[0] - 1e-9 && tv <= edgesT[edgesT.length - 1] + 1e-9) counts[idx]++;
      }
    } else {
      edgesT = Array.from({ length: binsDefault + 1 }, (_, i) => txLo + ((txHi - txLo) * i) / binsDefault);
      counts = new Array<number>(binsDefault).fill(0);
      for (const value of series.values) {
        const tv = tx.forward(value);
        const idx = Math.min(binsDefault - 1, Math.max(0, Math.floor(((tv - txLo) / (txHi - txLo)) * binsDefault)));
        counts[idx]++;
      }
    }
    histInfos.push({ seriesIndex: si, edgesT, counts, step: series.step, binErrors: series.binErrors });
  }
  const histMax = Math.max(0, ...histInfos.flatMap((info) => info.counts));

  let [yLo, yHi] = ((): [number, number] => {
    if (spec.yRange) return spec.yRange;
    if (anyHistogram) {
      const upper = Math.max(histMax, Number.isFinite(domain.yMax) ? domain.yMax : 0);
      if (spec.yScale === "log") {
        const positive: number[] = [1, upper > 0 ? upper : 1];
        for (const info of histInfos) for (const count of info.counts) if (count > 0) positive.push(count);
        for (const series of inputSeries) {
          if (series.kind === "histogram") continue;
          for (const [x, y] of series.points) if (x > 0 && y > 0) positive.push(y);
        }
        const lo = Math.min(...positive);
        const hi = Math.max(...positive, lo * 10);
        return padDomain("log", lo, hi);
      }
      let lo = Math.min(0, Number.isFinite(domain.yMin) ? domain.yMin : 0);
      let hi = upper;
      if (hi <= lo) hi = lo + 1;
      else hi = hi + (hi - lo) * 0.04;
      return [lo, hi];
    }
    if (spec.kind === "function") return spec.yRange ?? [0, 1];
    if (!Number.isFinite(domain.yMin)) return [0, 1];
    return padDomain(spec.yScale, domain.yMin, domain.yMax);
  })();
  if (!(yHi > yLo)) [yLo, yHi] = [yLo, yLo + 1];
  if (spec.yScale === "log") {
    if (!(yLo > 0)) yLo = 1;
    if (!(yHi > yLo)) yHi = yLo * 10;
  }
  const tyLo = ty.forward(yLo);
  const tyHi = ty.forward(yHi);

  // ---- layout ----
  const width = 720;
  const left = 62;
  const right = 26;
  const top = spec.yLabel ? 36 : 18;
  const bottom = 48;
  const plotW = width - left - right;
  const plotH = clamp(spec.height * 22, 132, 396);
  const height = top + plotH + bottom;
  const layout: SvgPlotLayout = { width, height, left, top, plotW, plotH };
  const xOf = (value: number): number => left + ((tx.forward(value) - txLo) / (txHi - txLo)) * plotW;
  const yOf = (value: number): number => top + (1 - (ty.forward(value) - tyLo) / (tyHi - tyLo)) * plotH;
  const xOfT = (t: number): number => left + ((t - txLo) / (txHi - txLo)) * plotW;
  const axisBottom = top + plotH;
  const baselineValue = spec.yScale === "log" ? yLo : 0;
  const baselineY = clamp(yOf(baselineValue), top, axisBottom);
  const xTicks = buildTicks(spec.xScale, xLo, xHi, 6);
  const yTicks = buildTicks(spec.yScale, yLo, yHi, 5);

  const body: string[] = [];
  const grid = palette.grid;
  const border = palette.border;
  const muted = palette.muted;
  const axisColor = palette.axis;

  // Grid.
  for (const tick of xTicks) {
    if (tick.value < xLo - 1e-9 || tick.value > xHi + 1e-9) continue;
    const x = xOf(tick.value);
    body.push(svgLine(x, top, x, axisBottom, grid, 1, undefined, 0.5));
  }
  for (const tick of yTicks) {
    if (tick.value < yLo - 1e-9 || tick.value > yHi + 1e-9) continue;
    const y = yOf(tick.value);
    body.push(svgLine(left, y, left + plotW, y, grid, 1, undefined, 0.5));
  }

  // Reference lines sit below data.
  for (const ref of spec.refs) {
    const color = resolveRefColor(ref.color, palette);
    const dash = refDash(ref);
    if (ref.axis === "x") {
      if (ref.value < xLo || ref.value > xHi) continue;
      const x = xOf(ref.value);
      body.push(svgLine(x, top, x, axisBottom, color, 1.5, dash, 0.9));
    } else {
      if (ref.value < yLo || ref.value > yHi) continue;
      const y = yOf(ref.value);
      body.push(svgLine(left, y, left + plotW, y, color, 1.5, dash, 0.9));
    }
  }

  const clipId = "viz-plot-clip";
  body.push(`<defs><clipPath id="${clipId}"><rect x="${fmt(left)}" y="${fmt(top)}" width="${fmt(plotW)}" height="${fmt(plotH)}" /></clipPath></defs>`);
  const data: string[] = [];

  // Histogram fills.
  const barHist = histInfos.filter((info) => !info.step);
  if (barHist.length > 0) {
    const maxBins = Math.max(...barHist.map((info) => info.counts.length));
    for (let b = 0; b < maxBins; b++) {
      const active = barHist.filter((info) => b < info.counts.length);
      if (active.length === 0) continue;
      const spans = active.map((info) => ({
        info,
        xa: xOfT(info.edgesT[b]),
        xb: xOfT(info.edgesT[b + 1]),
      }));
      const minStart = Math.min(...spans.map((span) => Math.min(span.xa, span.xb)));
      const maxEnd = Math.max(...spans.map((span) => Math.max(span.xa, span.xb)));
      const slotW = Math.max(1, maxEnd - minStart);
      const m = active.length;
      const gap = m > 1 ? 2 : slotW >= 8 ? 2 : 0;
      const colW = Math.max(1, (slotW - gap * (m - 1)) / m);
      const used = colW * m + gap * (m - 1);
      const base = m === 1 ? minStart : minStart + Math.max(0, (slotW - used) / 2);
      spans.forEach((span, hi) => {
        const count = span.info.counts[b];
        if (!(count > 0)) return;
        const topY = yOf(count);
        const bottomY = baselineY;
        const y = Math.min(topY, bottomY);
        const h = Math.max(1, Math.abs(bottomY - topY));
        const x = base + hi * (colW + gap);
        const color = palette[seriesRole(span.info.seriesIndex)] ?? palette.accent;
        data.push(`<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(Math.max(1, colW))}" height="${fmt(h)}" fill="${escapeXml(color)}" fill-opacity="0.55" />`);
      });
    }
  }

  // Step histogram outlines.
  for (const info of histInfos.filter((entry) => entry.step)) {
    const color = palette[seriesRole(info.seriesIndex)] ?? palette.accent;
    const pts: [number, number][] = [];
    const countY = (count: number): number => {
      if (count <= 0) return baselineY;
      if (spec.yScale === "log" && count <= 0) return baselineY;
      return clamp(yOf(Math.max(count, spec.yScale === "log" ? yLo : 0)), top, axisBottom);
    };
    pts.push([xOfT(info.edgesT[0]), baselineY]);
    pts.push([xOfT(info.edgesT[0]), countY(info.counts[0] ?? 0)]);
    for (let b = 0; b < info.counts.length; b++) {
      const xl = xOfT(info.edgesT[b]);
      const xr = xOfT(info.edgesT[b + 1]);
      const y = countY(info.counts[b]);
      if (b > 0) pts.push([xl, y]);
      pts.push([xr, y]);
    }
    pts.push([xOfT(info.edgesT[info.edgesT.length - 1]), baselineY]);
    const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${fmt(x)} ${fmt(y)}`).join(" ");
    data.push(`<path d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="2" stroke-linejoin="round" />`);
  }

  // Lines / functions and point error bars.
  let scatterIndex = 0;
  const scatterOps: string[] = [];
  inputSeries.forEach((series, si) => {
    if (series.kind !== "line" && series.kind !== "scatter" && series.kind !== "function") return;
    const color = palette[seriesRole(si)] ?? palette.accent;
    const validPoint = (x: number, y: number): boolean => {
      const txv = tx.forward(x);
      const tyv = ty.forward(y);
      return Number.isFinite(txv) && Number.isFinite(tyv) && txv >= txLo - 1e-9 && txv <= txHi + 1e-9 && tyv >= tyLo - 1e-9 && tyv <= tyHi + 1e-9;
    };

    if (series.kind === "line" || series.kind === "function") {
      let d = "";
      let open = false;
      for (const [x, y] of series.points) {
        if (!validPoint(x, y)) {
          open = false;
          continue;
        }
        const cmd = open ? "L" : "M";
        d += `${cmd} ${fmt(xOf(x))} ${fmt(yOf(y))} `;
        open = true;
      }
      if (d) {
        data.push(
          `<path d="${d.trim()}" fill="none" stroke="${escapeXml(color)}" stroke-width="${spec.style === "bold" ? 3 : 2}" stroke-linecap="round" stroke-linejoin="round" />`,
        );
      }
    }

    // Error bars.
    if (series.kind !== "function" && (series.xerr || series.yerr)) {
      series.points.forEach(([x, y], i) => {
        if (!validPoint(x, y)) return;
        const xe = series.xerr?.[i];
        const ye = series.yerr?.[i];
        const cx = xOf(x);
        const cy = yOf(y);
        const cap = 3;
        if (xe !== undefined && xe !== null) {
          const lowRaw = x - errLow(xe);
          const highRaw = x + errHigh(xe);
          const lowValue = spec.xScale === "log" ? Math.max(lowRaw > 0 ? lowRaw : xLo, xLo) : Math.max(lowRaw, xLo);
          const highValue = Math.min(highRaw, xHi);
          const x1 = xOf(clamp(lowValue, xLo, xHi));
          const x2 = xOf(clamp(highValue, xLo, xHi));
          if (x2 - x1 > 0.5) {
            data.push(svgLine(x1, cy, x2, cy, color, 1.25));
            data.push(svgLine(x1, cy - cap, x1, cy + cap, color, 1.25));
            data.push(svgLine(x2, cy - cap, x2, cy + cap, color, 1.25));
          }
        }
        if (ye !== undefined && ye !== null) {
          const lowRaw = y - errLow(ye);
          const highRaw = y + errHigh(ye);
          const lowValue = spec.yScale === "log" ? Math.max(lowRaw > 0 ? lowRaw : yLo, yLo) : Math.max(lowRaw, yLo);
          const highValue = Math.min(highRaw, yHi);
          const y1 = yOf(clamp(lowValue, yLo, yHi));
          const y2 = yOf(clamp(highValue, yLo, yHi));
          if (y1 - y2 > 0.5) {
            data.push(svgLine(cx, y1, cx, y2, color, 1.25));
            data.push(svgLine(cx - cap, y1, cx + cap, y1, color, 1.25));
            data.push(svgLine(cx - cap, y2, cx + cap, y2, color, 1.25));
          }
        }
      });
    }

    if (series.kind === "scatter") {
      const marker = series.marker ?? SCATTER_MARKERS[scatterIndex % SCATTER_MARKERS.length];
      scatterIndex++;
      for (const [x, y] of series.points) {
        if (!validPoint(x, y)) continue;
        scatterOps.push(scatterMarkerSvg(marker, xOf(x), yOf(y), color));
      }
    }
  });

  // Per-bin histogram error bars.
  for (const info of histInfos) {
    if (!info.binErrors) continue;
    const color = palette[seriesRole(info.seriesIndex)] ?? palette.accent;
    for (let b = 0; b < info.counts.length; b++) {
      const err = info.binErrors[b];
      if (err === undefined || err === null) continue;
      const count = info.counts[b];
      const low = Math.max(spec.yScale === "log" ? yLo : 0, count - errLow(err));
      const high = count + errHigh(err);
      const cx = xOfT((info.edgesT[b] + info.edgesT[b + 1]) / 2);
      const lowY = yOf(Math.max(low, yLo));
      const highY = yOf(Math.min(high, yHi));
      const cap = Math.min(6, Math.max(2, Math.abs(xOfT(info.edgesT[b + 1]) - xOfT(info.edgesT[b])) * 0.15));
      if (Math.abs(lowY - highY) > 0.5) {
        data.push(svgLine(cx, Math.min(lowY, highY), cx, Math.max(lowY, highY), color, 1.5));
        data.push(svgLine(cx - cap, lowY, cx + cap, lowY, color, 1.5));
        data.push(svgLine(cx - cap, highY, cx + cap, highY, color, 1.5));
      }
    }
  }

  data.push(...scatterOps);

  // Reference labels and annotations sit above the data.
  for (const ref of spec.refs) {
    if (!ref.label) continue;
    const color = resolveRefColor(ref.color, palette);
    const label = truncateLabel(ref.label, 40);
    if (!label) continue;
    if (ref.axis === "x") {
      if (ref.value < xLo || ref.value > xHi) continue;
      const x = clamp(xOf(ref.value) + 4, left + 2, left + plotW - 6);
      data.push(svgText(x, top + 12, label, { fill: color, size: 10, weight: 600 }));
    } else {
      if (ref.value < yLo || ref.value > yHi) continue;
      const y = clamp(yOf(ref.value) - 4, top + 10, axisBottom - 2);
      data.push(svgText(left + plotW - 4, y, label, { fill: color, size: 10, weight: 600, anchor: "end" }));
    }
  }
  for (const note of spec.annotations) {
    const txv = tx.forward(note.x);
    const tyv = ty.forward(note.y);
    if (!Number.isFinite(txv) || !Number.isFinite(tyv)) continue;
    if (txv < txLo || txv > txHi || tyv < tyLo || tyv > tyHi) continue;
    const x = clamp(xOf(note.x) + 4, left + 2, left + plotW - 6);
    const y = clamp(yOf(note.y) - 4, top + 10, axisBottom - 2);
    data.push(svgText(x, y, truncateLabel(note.text, 60), { fill: palette.text, size: 11, weight: 500 }));
  }

  body.push(`<g clip-path="url(#${clipId})">${data.join("")}</g>`);

  // Axes.
  body.push(svgLine(left, top, left, axisBottom, border, 1));
  body.push(svgLine(left, axisBottom, left + plotW, axisBottom, border, 1));

  // Tick marks + labels.
  for (const tick of xTicks) {
    if (tick.value < xLo - 1e-9 || tick.value > xHi + 1e-9) continue;
    const x = xOf(tick.value);
    body.push(svgLine(x, axisBottom, x, axisBottom + 4, axisColor, 1));
    body.push(
      svgText(clamp(x, left + 8, left + plotW - 8), axisBottom + 17, tick.label, {
        fill: muted,
        size: 10,
        anchor: "middle",
      }),
    );
  }
  for (const tick of yTicks) {
    if (tick.value < yLo - 1e-9 || tick.value > yHi + 1e-9) continue;
    const y = yOf(tick.value);
    body.push(svgLine(left - 4, y, left, y, axisColor, 1));
    body.push(svgText(left - 8, y, tick.label, { fill: muted, size: 10, anchor: "end", baseline: "central" }));
  }

  if (spec.yLabel) {
    body.push(svgText(left, 14, truncateLabel(spec.yLabel, 48), { fill: muted, size: 11, weight: 500 }));
  }
  if (spec.xLabel) {
    body.push(
      svgText(left + plotW / 2, height - 10, truncateLabel(spec.xLabel, 60), {
        fill: muted,
        size: 11,
        weight: 500,
        anchor: "middle",
      }),
    );
  }

  const names = inputSeries.filter((series) => series.name).map((series) => series.name as string);
  const label = spec.kind === "function" ? `Function plot y = ${cleanText(spec.expr ?? "")}` : `Plot${names.length ? `: ${names.join(", ")}` : ""}`;
  return { svg: svgDocument(width, height, body.join(""), label), aspect: width / height };
}

function boxSvg(spec: PlotSpec, palette: GuiPalette): PlotSvg {
  const series = spec.series.filter((entry) => entry.box);
  const names = spec.series.map((entry, index) => entry.name ?? `Series ${index + 1}`);
  const width = 720;
  const maxChars = Math.min(28, Math.max(...names.map((name) => cleanText(name).length)));
  const labelW = clamp(maxChars * 6.6 + 22, 100, 190);
  const left = labelW;
  const right = 28;
  const top = 22;
  const rowH = 34;
  const plotW = width - left - right;
  const axisY = top + series.length * rowH + 8;
  const height = axisY + 28 + (spec.xLabel ? 18 : 4);
  const xOfRaw = (value: number, xLo: number, xHi: number): number => left + ((value - xLo) / (xHi - xLo)) * plotW;

  const values = series.flatMap((entry) => {
    const box = entry.box!;
    return [box.min, box.max, ...box.outliers];
  });
  let xLo: number;
  let xHi: number;
  let ticks: Tick[];
  if (spec.xRange) {
    [xLo, xHi] = spec.xRange;
    ticks = buildTicks(spec.xScale, xLo, xHi, 5);
  } else if (spec.xScale === "log") {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    [xLo, xHi] = padDomain("log", lo, hi);
    ticks = logTicksIn(xLo, xHi, 5);
  } else {
    const tickSet = niceTicks(Math.min(...values), Math.max(...values), 5);
    xLo = tickSet.lo;
    xHi = tickSet.hi;
    ticks = tickSet.ticks.map((value) => ({ value, label: formatTick(value, tickSet.step) }));
  }
  if (!(xHi > xLo)) xHi = xLo + 1;
  const xOf = (value: number): number => xOfRaw(value, xLo, xHi);

  const body: string[] = [];
  // Vertical grid.
  for (const tick of ticks) {
    if (tick.value < xLo - 1e-9 || tick.value > xHi + 1e-9) continue;
    const x = xOf(tick.value);
    body.push(svgLine(x, top, x, axisY, palette.grid, 1, undefined, 0.5));
  }

  series.forEach((entry, index) => {
    const box = entry.box!;
    const color = palette[seriesRole(index)] ?? palette.accent;
    const y = top + index * rowH + rowH / 2;
    const label = truncateLabel(names[index], Math.max(4, Math.floor((left - 14) / 6.6)));
    body.push(svgText(0, y, label, { fill: palette.text, size: 12, baseline: "central" }));

    const xMin = xOf(box.min);
    const xMax = xOf(box.max);
    const xQ1 = xOf(box.q1);
    const xMed = xOf(box.median);
    const xQ3 = xOf(box.q3);
    body.push(svgLine(xMin, y, xMax, y, color, 1.5));
    body.push(svgLine(xMin, y - 6, xMin, y + 6, color, 1.5));
    body.push(svgLine(xMax, y - 6, xMax, y + 6, color, 1.5));
    const boxX = Math.min(xQ1, xQ3);
    const boxW = Math.max(1, Math.abs(xQ3 - xQ1));
    body.push(
      `<rect x="${fmt(boxX)}" y="${fmt(y - 9)}" width="${fmt(boxW)}" height="18" rx="1.5" fill="${escapeXml(color)}" fill-opacity="0.32" stroke="${escapeXml(color)}" stroke-width="1.5" />`,
    );
    body.push(svgLine(xMed, y - 9, xMed, y + 9, color, 2.5));
    for (const outlier of box.outliers) {
      body.push(
        `<circle cx="${fmt(xOf(outlier))}" cy="${fmt(y)}" r="3.5" fill="none" stroke="${escapeXml(palette.warning)}" stroke-width="1.5" />`,
      );
    }
  });

  body.push(svgLine(left, axisY, left + plotW, axisY, palette.border, 1));
  for (const tick of ticks) {
    if (tick.value < xLo - 1e-9 || tick.value > xHi + 1e-9) continue;
    const x = xOf(tick.value);
    body.push(svgLine(x, axisY, x, axisY + 4, palette.axis, 1));
    body.push(svgText(x, axisY + 17, tick.label, { fill: palette.muted, size: 10, anchor: "middle" }));
  }
  if (spec.xLabel) {
    body.push(svgText(left + plotW / 2, height - 8, truncateLabel(spec.xLabel, 60), { fill: palette.muted, size: 11, anchor: "middle" }));
  }
  const label = `Box plot: ${names.join(", ")}`;
  return { svg: svgDocument(width, height, body.join(""), label), aspect: width / height };
}

/** Render any complex plot as self-contained SVG for `Images.FromSvg`. */
export function plotToSvg(spec: PlotSpec, palette: GuiPalette): PlotSvg {
  if (spec.kind === "box") return boxSvg(spec, palette);
  return cartesianSvg(spec, palette);
}
