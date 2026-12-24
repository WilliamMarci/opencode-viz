import { compileExpression } from "../core/expr.ts";
import { clamp, formatValue } from "../core/scale.ts";
import { SCATTER_MARKERS, type PlotSpec } from "../core/types.ts";
import { cleanText, hasUnsupportedSvgGlyphs, legendNode, seriesRole, type GuiLegendEntry } from "./common.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { svgImageNode } from "./images.ts";
import { nativeColor, resolveColor, resolveRefColor } from "./palette.ts";
import { plotToSvg } from "./plot-svg.ts";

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
    } else if (entry.kind === "histogram") marker = "■";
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

  const { svg, aspect } = plotToSvg(spec, palette);
  const label =
    spec.kind === "function"
      ? `Function plot y = ${cleanText(spec.expr ?? "")}`
      : `Plot: ${spec.series.map((series, index) => cleanText(series.name ?? `Series ${index + 1}`)).join(", ")}`;
  const image = svgImageNode(kit, svg, { aspect, label });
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
  children.push(image, ...nativePlotNotes(spec, kit));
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
