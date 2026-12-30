import { compileExpression } from "../core/expr.ts";
import { clamp, formatValue } from "../core/scale.ts";
import { SCATTER_MARKERS, type PlotSpec } from "../core/types.ts";
import { cleanText, hasUnsupportedSvgGlyphs, legendNode, seriesRole, type GuiLegendEntry } from "./common.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { svgImageNode } from "./images.ts";
import { nativeColor, resolveColor, resolveRefColor } from "./palette.ts";
import { plotToSvg, type BarHoverLayout, type BarLabelLayout } from "./plot-svg.ts";

interface NativeLinePlan {
  series: { name?: string; values: number[]; color: string }[];
  labels?: string[];
  range?: [number, number];
  xCaption?: string;
}

function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Use the host's native line chart when the plot fits its simpler data model. */
function nativeLinePlan(spec: PlotSpec, kit: GuiKit): NativeLinePlan | null {
  if (spec.kind !== "line" && spec.kind !== "function") return null;
  if (spec.xScale !== "linear" || spec.yScale !== "linear") return null;
  if (spec.refs.length > 0 || spec.annotations.length > 0) return null;

  if (spec.kind === "function") {
    const xRange = spec.xRange;
    const yRange = spec.yRange;
    if (!spec.expr || !xRange || !yRange) return null;
    try {
      const compiled = compileExpression(spec.expr);
      const [x0, x1] = xRange;
      const samples = 128;
      const values: number[] = [];
      for (let i = 0; i < samples; i++) {
        const x = x0 + ((x1 - x0) * i) / (samples - 1);
        const y = compiled.evaluate(x);
        // Keep evenly spaced samples only when every point is finite and visible.
        if (!Number.isFinite(y) || y < yRange[0] || y > yRange[1]) return null;
        values.push(y);
      }
      if (values.length < 2) return null;
      return {
        series: [
          {
            name: `y = ${cleanText(spec.expr)}`,
            values,
            color: resolveColor(seriesRole(0), kit.palette),
          },
        ],
        range: yRange,
        xCaption: `x ∈ [${formatValue(x0)}, ${formatValue(x1)}]`,
      };
    } catch {
      return null;
    }
  }

  if (spec.xRange) return null;
  if (spec.series.length === 0) return null;
  if (spec.series.some((series) => series.kind !== "line" || series.xerr || series.yerr)) return null;
  if (spec.yRange && spec.series.some((series) => series.points.some(([, y]) => y < spec.yRange![0] || y > spec.yRange![1]))) {
    return null;
  }
  const first = spec.series[0].points;
  if (first.length === 0) return null;
  if (first.length > 1) {
    const dx = first[1][0] - first[0][0];
    if (!(dx > 0)) return null;
    for (let i = 2; i < first.length; i++) {
      const step = first[i][0] - first[i - 1][0];
      if (!sameNumber(step, dx)) return null;
    }
  }
  for (const series of spec.series.slice(1)) {
    if (series.points.length !== first.length) return null;
    for (let i = 0; i < first.length; i++) {
      if (!sameNumber(series.points[i][0], first[i][0])) return null;
    }
  }
  const labels =
    first.length >= 2 && first.length <= 10 ? first.map(([x]) => formatValue(x)) : undefined;
  const range = spec.yRange;
  return {
    series: spec.series.map((series, index) => ({
      name: series.name,
      values: series.points.map(([, y]) => y),
      color: resolveColor(seriesRole(index), kit.palette),
    })),
    labels,
    range,
  };
}

function plotLegendEntries(spec: PlotSpec): GuiLegendEntry[] {
  if (!spec.showLegend || spec.kind === "box") return [];
  const series = spec.kind === "function" ? [{ name: `y = ${cleanText(spec.expr ?? "")}`, kind: "function" as const, marker: undefined }] : spec.series;
  const needsLegend = series.length > 1 || series.some((entry) => Boolean(entry.name));
  if (!needsLegend) return [];
  let scatterIndex = 0;
  return series.map((entry, index) => {
    let marker = "━";
    if (entry.kind === "scatter") {
      marker = entry.marker ?? SCATTER_MARKERS[scatterIndex % SCATTER_MARKERS.length];
      scatterIndex++;
    } else if (entry.kind === "histogram" || entry.kind === "bar") marker = "■";
    else if (entry.kind === "box") marker = "◆";
    return {
      label: cleanText(entry.name ?? `Series ${index + 1}`),
      role: seriesRole(index),
      marker,
    };
  });
}

function fallbackPlotSummary(spec: PlotSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const rows: GuiNode[] = [];
  if (spec.kind === "function") {
    rows.push(
      ui.text(`y = ${cleanText(spec.expr ?? "")}`, { color: nativeColor("text", palette), size: 12, mono: true, selectable: true }),
    );
    if (spec.xRange && spec.yRange) {
      rows.push(
        ui.text(
          `x ∈ [${formatValue(spec.xRange[0])}, ${formatValue(spec.xRange[1])}] · y ∈ [${formatValue(spec.yRange[0])}, ${formatValue(spec.yRange[1])}]`,
          { color: nativeColor("muted", palette), size: 11, tabular: true, selectable: true },
        ),
      );
    }
    return ui.col({ w: "full", gap: 6 }, rows);
  }
  spec.series.forEach((series, index) => {
    const name = cleanText(series.name ?? `Series ${index + 1}`);
    let detail: string;
    if (series.kind === "histogram") {
      const lo = Math.min(...series.values);
      const hi = Math.max(...series.values);
      detail = `histogram · ${series.values.length} samples · ${formatValue(lo)}–${formatValue(hi)}${series.step ? " · step" : ""}`;
    } else if (series.kind === "bar") {
      const values = (series.barValues ?? []).filter((value): value is number => value !== null);
      const lo = values.length > 0 ? Math.min(...values) : 0;
      const hi = values.length > 0 ? Math.max(...values) : 0;
      detail = `bar · ${values.length} categories · ${formatValue(lo)}–${formatValue(hi)}`;
    } else if (series.box) {
      const box = series.box;
      detail = `min ${formatValue(box.min)} · Q1 ${formatValue(box.q1)} · median ${formatValue(box.median)} · Q3 ${formatValue(box.q3)} · max ${formatValue(box.max)}`;
    } else {
      const xs = series.points.map(([x]) => x);
      const ys = series.points.map(([, y]) => y);
      detail = `${series.points.length} points · x ${formatValue(Math.min(...xs))}–${formatValue(Math.max(...xs))} · y ${formatValue(Math.min(...ys))}–${formatValue(Math.max(...ys))}`;
    }
    rows.push(
      ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
        ui.box({ w: 10, h: 10, fill: resolveColor(seriesRole(index), palette), radius: 2 }),
        ui.text(name, { color: nativeColor("text", palette), size: 12, weight: "medium", selectable: true }),
        ui.text(detail, { color: nativeColor("muted", palette), size: 11, tabular: true, selectable: true }),
      ]),
    );
  });
  return ui.col({ w: "full", gap: 6 }, rows);
}

/**
 * Reference labels and annotations whose glyphs the SVG rasterizer cannot draw
 * are listed below the chart as native text, preserving their meaning.
 */
function nativePlotNotes(spec: PlotSpec, kit: GuiKit): GuiNode[] {
  const { ui, palette } = kit;
  const rows: GuiNode[] = [];
  for (const ref of spec.refs) {
    if (!ref.label || !hasUnsupportedSvgGlyphs(ref.label)) continue;
    rows.push(
      ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
        ui.box({ w: 8, h: 8, fill: resolveRefColor(ref.color, palette), radius: 2 }),
        ui.text(`${ref.axis === "x" ? "x" : "y"} = ${formatValue(ref.value)} · ${cleanText(ref.label)}`, {
          color: nativeColor("muted", palette),
          size: 11,
          wrap: true,
          selectable: true,
        }),
      ]),
    );
  }
  for (const note of spec.annotations) {
    if (!hasUnsupportedSvgGlyphs(note.text)) continue;
    rows.push(
      ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
        ui.box({ w: 8, h: 8, fill: resolveColor("accent", palette), radius: 2 }),
        ui.text(`(${formatValue(note.x)}, ${formatValue(note.y)}) · ${cleanText(note.text)}`, {
          color: nativeColor("muted", palette),
          size: 11,
          wrap: true,
          selectable: true,
        }),
      ]),
    );
  }
  return rows.length > 0 ? [ui.col({ w: "full", gap: 4, role: "group", label: "Chart notes" }, rows)] : [];
}


const CJK_GLYPH_RE = /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/u;
const BAR_LABEL_TILT = -35;

type BarLabelMode = "horizontal" | "rotated" | "vertical-cjk" | "vertical-latin";

interface BarLabelCellPlan {
  mode: BarLabelMode;
  label: string;
  topPad: number;
  height: number;
}

function barLabelUnits(text: string): number {
  let units = 0;
  for (const ch of Array.from(text)) {
    if (/\s/.test(ch)) units += 3;
    else if (CJK_GLYPH_RE.test(ch)) units += 11;
    else units += 6;
  }
  return units;
}

function barLabelNativeWidth(text: string): number {
  let width = 0;
  for (const ch of Array.from(text)) {
    if (/\s/.test(ch)) width += 4;
    else if (CJK_GLYPH_RE.test(ch)) width += 15;
    else width += 8;
  }
  return width;
}

function planBarLabel(label: string, slotUnits: number): BarLabelCellPlan {
  const units = barLabelUnits(label);
  const lineH = 16;
  const fits = units <= Math.max(8, slotUnits - 4);
  if (fits) return { mode: "horizontal", label, topPad: 4, height: 28 };
  const veryLong = units > Math.max(32, slotUnits * 1.9 - 4);
  const nativeW = barLabelNativeWidth(label);
  if (veryLong && CJK_GLYPH_RE.test(label)) {
    const chars = Array.from(label);
    const topPad = 4;
    return { mode: "vertical-cjk", label, topPad, height: topPad + chars.length * 13 + 8 };
  }
  const half = veryLong
    ? nativeW / 2 + 2
    : (nativeW * Math.sin((Math.abs(BAR_LABEL_TILT) * Math.PI) / 180)) / 2 + 2;
  const topPad = Math.max(4, half - lineH / 2 + 2);
  return {
    mode: veryLong ? "vertical-latin" : "rotated",
    label,
    topPad,
    height: topPad + lineH / 2 + half + 4,
  };
}

function barLabelNode(plan: BarLabelCellPlan, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const color = nativeColor("text", palette);
  const size = 11;
  if (plan.mode === "vertical-cjk") {
    const chars = Array.from(plan.label);
    return ui.col({ gap: 0, align: "center" }, chars.map((ch) =>
      ui.text(ch, { color, size, lineHeight: 13, textAlign: "center", noWrap: true, selectable: true }),
    ));
  }
  const text = ui.text(plan.label, {
    color,
    size,
    weight: "medium",
    textAlign: "center",
    noWrap: true,
    selectable: true,
  });
  if (plan.mode === "horizontal") return text;
  return ui.box(
    { rotate: plan.mode === "vertical-latin" ? -90 : BAR_LABEL_TILT, origin: { x: 0.5, y: 0.5 }, align: "center", justify: "center" },
    [text],
  );
}

/**
 * Native category labels aligned under each bar slot when the SVG rasterizer
 * lacks the glyphs (CJK/emoji). Percentage spacers mirror the SVG plot area so
 * each label stays centred beneath its own bar; long labels tilt, and very long
 * labels go vertical (CJK stacked upright, Latin rotated 90°).
 */
function nativeBarLabels(spec: PlotSpec, kit: GuiKit, layout: BarLabelLayout | undefined): GuiNode | null {
  if (spec.kind !== "bar" || !layout || layout.labels.length === 0) return null;
  const { ui } = kit;
  const n = layout.labels.length;
  const plotPct = Math.max(1, 100 - layout.leftPct - layout.rightPct);
  const plotUnits = 720 * (plotPct / 100);
  const slotUnits = plotUnits / n;
  const plans = layout.labels.map((label) => planBarLabel(cleanText(label), slotUnits));
  const rowH = Math.max(28, ...plans.map((plan) => Math.ceil(plan.height)));
  const cells = plans.map((plan) =>
    ui.box(
      {
        w: `${100 / n}%`,
        h: rowH,
        shrink: false,
        align: "start",
        justify: "center",
        pt: plan.topPad,
      },
      [barLabelNode(plan, kit)],
    ),
  );
  return ui.box({ w: "full", px: 4, role: "group", label: "Bar labels" }, [
    ui.row({ w: "full", gap: 0, align: "start" }, [
      ui.box({ w: `${layout.leftPct}%`, shrink: false }),
      ui.row({ w: `${plotPct}%`, gap: 0, align: "start" }, cells),
      ui.box({ w: `${layout.rightPct}%`, shrink: false }),
    ]),
  ]);
}

/**
 * Transparent native hitboxes over the bar chart body. Each column carries a
 * host tooltip (`help`) with the category label and values, so hover works
 * without JS state and without changing the SVG image.
 */
function barHoverOverlay(layout: BarHoverLayout, kit: GuiKit): GuiNode {
  const { ui } = kit;
  const n = layout.tooltips.length;
  const plotPct = Math.max(1, 100 - layout.leftPct - layout.rightPct);
  const cells = layout.tooltips.map((tooltip) =>
    ui.box(
      {
        w: `${100 / n}%`,
        h: "full",
        shrink: false,
        fill: "#00000000",
        help: tooltip,
        helpSide: "top",
      },
      [],
    ),
  );
  return ui.col(
    {
      w: "full",
      h: "full",
      gap: 0,
      pin: { top: 0, left: 0, right: 0, bottom: 0 },
    },
    [
      ui.box({ w: "full", h: `${layout.topPct}%`, shrink: false }),
      ui.row({ w: "full", h: `${layout.heightPct}%`, gap: 0, align: "stretch", shrink: false }, [
        ui.box({ w: `${layout.leftPct}%`, shrink: false }),
        ui.row({ w: `${plotPct}%`, h: "full", gap: 0, align: "stretch" }, cells),
        ui.box({ w: `${layout.rightPct}%`, shrink: false }),
      ]),
    ],
  );
}

export function renderPlot(spec: PlotSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const legend = legendNode(kit, plotLegendEntries(spec));

  if (spec.kind === "line" || spec.kind === "function") {
    const plan = nativeLinePlan(spec, kit);
    if (plan) {
      const height = clamp(120 + (spec.height - 6) * 18, 120, 360);
      const children: (GuiNode | null | false)[] = [];
      if (spec.yLabel) {
        children.push(
          ui.text(cleanText(spec.yLabel), {
            color: nativeColor("muted", palette),
            size: 11,
            weight: "medium",
            selectable: true,
          }),
        );
      }
      children.push(
        ui.chart({
          kind: "line",
          w: "full",
          height,
          series: plan.series.map((series) => ({ name: series.name ? cleanText(series.name) : undefined, values: series.values, color: series.color })),
          ...(plan.labels ? { labels: plan.labels } : {}),
          ...(plan.range ? { range: plan.range } : {}),
          role: "img",
          label: `${spec.kind === "function" ? "Function plot" : "Line chart"}${plan.series.length === 1 && plan.series[0].name ? `: ${plan.series[0].name}` : ""}`,
        }),
      );
      if (legend) children.push(legend);
      const footer: string[] = [];
      if (plan.xCaption) footer.push(plan.xCaption);
      if (spec.xLabel) footer.push(cleanText(spec.xLabel));
      if (footer.length > 0) {
        children.push(
          ui.text(footer.join(" · "), {
            color: nativeColor("muted", palette),
            size: 11,
            textAlign: "center",
            selectable: true,
          }),
        );
      }
      return ui.col({ w: "full", gap: 6 }, children);
    }
  }

  const { svg, aspect, barLabelLayout, barHoverLayout } = plotToSvg(spec, palette);
  const label =
    spec.kind === "function"
      ? `Function plot y = ${cleanText(spec.expr ?? "")}`
      : spec.kind === "bar"
        ? `Bar chart: ${spec.series.map((series, index) => cleanText(series.name ?? `Series ${index + 1}`)).join(", ")}`
        : `Plot: ${spec.series.map((series, index) => cleanText(series.name ?? `Series ${index + 1}`)).join(", ")}`;
  const image = svgImageNode(kit, svg, {
    aspect,
    label,
    ...(barHoverLayout ? { overlay: barHoverOverlay(barHoverLayout, kit) } : {}),
  });
  if (!image) {
    const fallback = fallbackPlotSummary(spec, kit);
    return legend ? ui.col({ w: "full", gap: 8 }, [fallback, legend]) : fallback;
  }
  const children: (GuiNode | null | false)[] = [];
  if (spec.yLabel) {
    children.push(
      ui.text(cleanText(spec.yLabel), {
        color: nativeColor("muted", palette),
        size: 11,
        weight: "medium",
        selectable: true,
      }),
    );
  }
  const barLabels = nativeBarLabels(spec, kit, barLabelLayout);
  children.push(image);
  if (barLabels) children.push(barLabels);
  children.push(...nativePlotNotes(spec, kit));
  if (spec.xLabel) {
    children.push(
      ui.text(cleanText(spec.xLabel), {
        color: nativeColor("muted", palette),
        size: 11,
        w: "full",
        textAlign: "center",
        selectable: true,
      }),
    );
  }
  if (legend) children.push(legend);
  return ui.col({ w: "full", gap: 8 }, children);
}
