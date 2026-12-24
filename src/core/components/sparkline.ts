import { BrailleCanvas, blockGlyph } from "../braille.ts";
import { CellBuffer } from "../buffer.ts";
import { clamp, formatValue } from "../scale.ts";
import type { CellStyle, ColorRole, ColorToken, SparklineSpec } from "../types.ts";
import { sanitizeText, textWidth, truncateText } from "../width.ts";
import { STYLE, drawTitle, fillColorRole, summaryRow } from "./common.ts";

type ColorPlan =
  | { kind: "trend"; role: ColorRole }
  | { kind: "gradient" }
  | { kind: "fixed"; role: ColorRole };

function trendRole(first: number, last: number): ColorRole {
  return last > first ? "success" : last < first ? "danger" : "accent";
}

function domain(values: readonly (number | null)[], fixedMin?: number, fixedMax?: number): [number, number] {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) continue;
    lo = Math.min(lo, value);
    hi = Math.max(hi, value);
  }
  if (!Number.isFinite(lo)) {
    lo = 0;
    hi = 1;
  }
  if (fixedMin !== undefined) lo = fixedMin;
  if (fixedMax !== undefined) hi = fixedMax;
  return [lo, hi];
}

function summarize(first: number, last: number): { deltaText: string; deltaStyle: CellStyle } {
  const flat = last === first;
  const up = last > first;
  const deltaStyle: CellStyle = flat ? STYLE.accent : up ? STYLE.success : STYLE.danger;
  let deltaText = "Δ 0%";
  if (!flat) {
    if (first === 0) deltaText = "Δ n/a";
    else {
      const ratio = ((last - first) / Math.abs(first)) * 100;
      const digits = Math.abs(ratio) >= 100 ? 0 : 1;
      deltaText = `Δ ${ratio > 0 ? "+" : ""}${ratio.toFixed(digits)}%`;
    }
  }
  return { deltaText, deltaStyle };
}

function resolvePlan(spec: SparklineSpec, first: number, last: number): ColorPlan {
  const choice = spec.fill.color;
  const auto = choice === undefined || choice === "auto";
  if (choice === "gradient" || (auto && spec.style === "gradient")) return { kind: "gradient" };
  if (auto) return { kind: "trend", role: trendRole(first, last) };
  if (Array.isArray(choice)) {
    const head = choice[0];
    if (head === "gradient") return { kind: "gradient" };
    if (head === "auto") return { kind: "trend", role: trendRole(first, last) };
    return { kind: "fixed", role: fillColorRole(spec.fill, 0) };
  }
  return { kind: "fixed", role: fillColorRole(spec.fill, 0) };
}

/**
 * Symmetric (diverging) gradient: the center of the domain is neutral, both
 * extremes are equally saturated in contrasting hues. When the series crosses
 * zero the center is zero; otherwise it is the middle of the data range.
 */
function gradientCenter(lo: number, hi: number): number {
  return lo < 0 && hi > 0 ? 0 : (lo + hi) / 2;
}

function divergingRole(value: number, lo: number, hi: number): ColorRole {
  if (!(hi > lo)) return "muted";
  const center = gradientCenter(lo, hi);
  const half = Math.max(center - lo, hi - center) || 1;
  const t = clamp((value - center) / half, -1, 1);
  if (t <= -0.6) return "series-5"; // cyan — low extreme
  if (t <= -0.15) return "series-0"; // blue — lower half
  if (t < 0.15) return "muted"; // neutral center
  if (t < 0.6) return "series-2"; // amber — upper half
  return "series-3"; // red — high extreme
}

function pointRole(plan: ColorPlan, value: number, lo: number, hi: number): ColorRole {
  if (plan.kind === "fixed" || plan.kind === "trend") return plan.role;
  return divergingRole(value, lo, hi);
}

function brailleString(
  values: readonly (number | null)[],
  lo: number,
  hi: number,
  cols: number,
  roleFor: (index: number) => ColorRole,
): { text: string; roles: (ColorToken | undefined)[] } {
  const canvas = new BrailleCanvas(cols, 1);
  const pixels = cols * 2;
  const n = values.length;
  let prevY: number | null = null;
  const norm = (v: number): number => (hi === lo ? 0.5 : clamp((v - lo) / (hi - lo), 0, 1));
  for (let px = 0; px < pixels; px++) {
    const t = (px + 0.5) / pixels;
    const idx = Math.min(n - 1, Math.max(0, Math.floor(t * n)));
    const value = values[idx];
    if (value === null || !Number.isFinite(value)) {
      prevY = null;
      continue;
    }
    const role = roleFor(idx);
    const y = Math.round((1 - norm(value)) * 3);
    if (prevY === null) canvas.plot(px, y, role);
    else canvas.line(px - 1, prevY, px, y, role);
    prevY = y;
  }
  let text = "";
  const roles: (ColorToken | undefined)[] = [];
  for (let c = 0; c < cols; c++) {
    const cell = canvas.charAt(c, 0);
    text += canvas.has(c, 0) ? cell.ch : " ";
    roles.push(cell.role);
  }
  return { text, roles };
}

export function renderSparkline(spec: SparklineSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  const unit = spec.unit ?? "";
  const [lo, hi] = domain(spec.values, spec.min, spec.max);
  const finite = spec.values.filter((v): v is number => v !== null && Number.isFinite(v));
  const first = finite[0];
  const last = finite[finite.length - 1];
  const minValue = Math.min(...finite);
  const maxValue = Math.max(...finite);
  const { deltaText, deltaStyle } = summarize(first, last);
  const plan = resolvePlan(spec, first, last);
  const trend = trendRole(first, last);

  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }

  // The arrow follows the trend direction automatically: ▲ growth, ▼ decline, ▬ flat.
  const arrow = last > first ? "▲" : last < first ? "▼" : "▬";
  const lastText = `${formatValue(last)}${unit} ${arrow}`;
  const lastW = textWidth(lastText);
  const labelText = spec.label ? sanitizeText(spec.label) : "";
  const labelW = labelText ? textWidth(labelText) : 0;

  let prefixW = labelW > 0 && labelW + 1 + 8 + 1 + lastW <= width ? labelW + 1 : 0;
  let suffixVisible = true;
  let sparkW = width - prefixW - (lastW > 0 ? lastW + 1 : 0);
  if (sparkW < 8) {
    prefixW = 0;
    sparkW = width - lastW - 1;
  }
  if (sparkW < 4) {
    suffixVisible = false;
    sparkW = width;
  }
  sparkW = Math.max(1, sparkW);

  const main = new CellBuffer(width, 1);
  if (prefixW > 0) main.putText(0, 0, labelText, STYLE.muted, labelW);
  const norm = (v: number): number => (hi === lo ? 0.5 : clamp((v - lo) / (hi - lo), 0, 1));
  const n = spec.values.length;
  const roleAt = (idx: number): ColorRole => {
    const value = spec.values[idx];
    return value === null || !Number.isFinite(value) ? "muted" : pointRole(plan, value, lo, hi);
  };

  if (spec.style === "braille") {
    const { text, roles } = brailleString(spec.values, lo, hi, sparkW, roleAt);
    for (let c = 0; c < sparkW; c++) {
      const ch = text[c] ?? " ";
      if (ch === " ") continue;
      main.put(prefixW + c, 0, ch, { fg: roles[c] ?? (plan.kind === "gradient" ? divergingRole(last, lo, hi) : trend) });
    }
  } else {
    for (let c = 0; c < sparkW; c++) {
      const idx = Math.min(n - 1, Math.floor(((c + 0.5) * n) / sparkW));
      const value = spec.values[idx];
      if (value === null || !Number.isFinite(value)) continue;
      const t = norm(value);
      const role = roleAt(idx);
      if (spec.style === "classic" || spec.style === "gradient") {
        main.putText(prefixW + c, 0, blockGlyph(t), { fg: role }, 1);
      } else {
        const ramp = ["░", "▒", "▓", "█"];
        main.putText(prefixW + c, 0, ramp[Math.min(3, Math.floor(t * 4))], { fg: role }, 1);
      }
    }
  }

  let suffixStyle: CellStyle;
  if (plan.kind === "fixed") suffixStyle = { fg: plan.role };
  else if (plan.kind === "gradient") suffixStyle = { fg: divergingRole(last, lo, hi) };
  else suffixStyle = { fg: trend };
  if (suffixVisible) {
    main.putText(width - lastW, 0, truncateText(lastText, lastW, "…"), suffixStyle, lastW);
  }
  rows.push(main);

  if (spec.showDelta) {
    const parts: { text: string; style: CellStyle }[] = [
      { text: `${formatValue(first)} → ${formatValue(last)}`, style: STYLE.muted },
      { text: "  ", style: {} },
      { text: deltaText, style: deltaStyle },
    ];
    const used = 4 + textWidth(formatValue(first)) + textWidth(formatValue(last)) + 2 + textWidth(deltaText);
    const rangeText = `  min ${formatValue(minValue)} · max ${formatValue(maxValue)}`;
    if (used + textWidth(rangeText) <= width) parts.push({ text: rangeText, style: STYLE.faint });
    rows.push(summaryRow(width, parts));
  }

  return CellBuffer.stack(width, rows, 0);
}
