import { clamp, formatValue } from "../core/scale.ts";
import type { BarSpec, ColorRole } from "../core/types.ts";
import { cleanText, fillColorRole, legendNode, valueWithUnit, type GuiLegendEntry } from "./common.ts";
import type { GuiKit, GuiNode, GuiUi } from "./host.ts";
import { nativeColor, resolveColor } from "./palette.ts";

const BAR_HEIGHT = 8;

function pct(value: number): `${number}%` {
  return `${Math.max(0, Math.min(100, value)).toFixed(3)}%` as `${number}%`;
}

/** One horizontal bar drawn inside a full-width native track. */
function rangeTrack(ui: GuiUi, lo: number, hi: number, start: number, end: number, fill: string): GuiNode {
  const span = hi - lo || 1;
  const left = clamp((Math.min(start, end) - lo) / span, 0, 1) * 100;
  const right = clamp((Math.max(start, end) - lo) / span, 0, 1) * 100;
  const width = right - left;
  const children: (GuiNode | false)[] = [];
  if (left > 0.001) children.push(ui.box({ w: pct(left), h: "full", shrink: false }));
  if (width > 0.001) {
    children.push(ui.box({ w: pct(Math.min(width, 100 - left)), h: "full", fill, radius: 2, minW: 2, shrink: false }));
  }
  return ui.row(
    { w: "full", h: BAR_HEIGHT, gap: 0, align: "stretch", wrap: false, fill: "surface-1", radius: 3 },
    children,
  );
}

function headerRow(
  kit: GuiKit,
  label: string,
  valueText: string | false,
  valueColor: string,
  opts: { swatch?: string; labelColor?: string; growLabel?: boolean } = {},
): GuiNode {
  const { ui, palette } = kit;
  const parts: (GuiNode | false)[] = [];
  if (opts.swatch) parts.push(ui.box({ w: 8, h: 8, fill: opts.swatch, radius: 2 }));
  parts.push(
    ui.text(cleanText(label), {
      color: nativeColor("text", palette),
      size: 12,
      grow: opts.growLabel === false ? undefined : 1,
      truncate: true,
      selectable: true,
    }),
  );
  if (valueText) {
    parts.push(ui.text(valueText, { color: valueColor, size: 12, tabular: true, noWrap: true, selectable: true }));
  }
  return ui.row({ w: "full", gap: 6, align: "center", justify: "between", wrap: false }, parts);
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

function waterfallText(step: WaterfallStep, unit: string): string {
  if (step.kind === "total") return valueWithUnit(step.display, unit);
  return `${step.display > 0 ? "+" : ""}${formatValue(step.display)}${unit}`;
}

function valueDomain(values: readonly (number | null)[]): [number, number] {
  const finite = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (finite.length === 0) return [0, 1];
  let lo = Math.min(0, ...finite);
  let hi = Math.max(0, ...finite);
  if (lo === hi) {
    if (hi > 0) lo = 0;
    else hi = 1;
  }
  return [lo, hi];
}

function seriesLegend(spec: BarSpec): GuiLegendEntry[] {
  if (spec.mode === "waterfall") {
    return [
      { label: "Total", role: "series-0" },
      { label: "Increase", role: "success" },
      { label: "Decrease", role: "danger" },
    ];
  }
  const named = spec.series.some((series) => Boolean(series.name));
  if (spec.series.length < 2 && !named) return [];
  return spec.series.map((series, index) => ({
    label: cleanText(series.name ?? `Series ${index + 1}`),
    role: fillColorRole(spec.fill, index),
  }));
}

export function renderBar(spec: BarSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const unit = spec.unit ?? "";
  const height = spec.style === "lollipop" ? 6 : BAR_HEIGHT;

  if (spec.mode === "waterfall") {
    const steps = waterfallSteps(spec);
    const values: number[] = [0];
    for (const step of steps) values.push(step.base, step.end);
    const lo = Math.min(...values);
    const hi = Math.max(...values) || 1;
    const rows = steps.map((step, index) => {
      const color = resolveColor(step.role, palette);
      const valueText = spec.showValues ? waterfallText(step, unit) : false;
      return ui.col({ w: "full", gap: 2 }, [
        headerRow(kit, spec.labels[index] ?? "", valueText, nativeColor(step.role, palette)),
        rangeTrack(ui, lo, hi, step.base, step.end, color),
      ]);
    });
    const legend = legendNode(kit, seriesLegend(spec));
    return ui.col({ w: "full", gap: 12, role: "group", label: "Waterfall chart" }, [
      ui.col({ w: "full", gap: 10 }, rows),
      legend,
    ]);
  }

  if (spec.mode === "grouped") {
    const allValues = spec.series.flatMap((series) => series.values);
    const [lo, hi] = valueDomain(allValues);
    const rows = spec.labels.map((label, li) => {
      const seriesRows = spec.series.map((series, si) => {
        const value = series.values[li] ?? null;
        const role = fillColorRole(spec.fill, si);
        const color = resolveColor(role, palette);
        return ui.col({ w: "full", gap: 2 }, [
          headerRow(kit, series.name ?? `Series ${si + 1}`, spec.showValues ? valueWithUnit(value, unit) : false, nativeColor("text", palette), {
            swatch: color,
          }),
          rangeTrack(ui, lo, hi, 0, value ?? 0, color),
        ]);
      });
      return ui.col({ w: "full", gap: 4 }, [
        ui.text(cleanText(label), {
          color: nativeColor("text", palette),
          size: 12,
          weight: "semibold",
          selectable: true,
        }),
        ui.col({ w: "full", gap: 4, pl: 4 }, seriesRows),
      ]);
    });
    const legend = legendNode(kit, seriesLegend(spec));
    return ui.col({ w: "full", gap: 12, role: "group", label: "Grouped bar chart" }, [
      ui.col({ w: "full", gap: 12 }, rows),
      legend,
    ]);
  }

  if (spec.mode === "stacked") {
    const hasNegative = spec.series.some((series) => series.values.some((value) => value !== null && value < 0));
    if (hasNegative) {
      // Stacking signed values is ambiguous; show the series side by side instead.
      return renderBar({ ...spec, mode: "grouped" }, kit);
    }
    const totals = spec.labels.map((_, li) => spec.series.reduce((acc, series) => acc + (series.values[li] ?? 0), 0));
    const rows = spec.labels.map((label, li) => {
      const segments = spec.series
        .map((series, si) => ({ value: series.values[li] ?? 0, si, role: fillColorRole(spec.fill, si) }))
        .filter((segment) => segment.value > 0);
      const bar =
        segments.length > 0
          ? ui.row(
              { w: "full", h: height, gap: 1, align: "stretch", wrap: false, fill: "surface-1", radius: 3 },
              segments.map((segment) =>
                ui.box({
                  grow: segment.value,
                  h: "full",
                  fill: resolveColor(segment.role, palette),
                  radius: 2,
                  minW: 2,
                  label: `${cleanText(spec.series[segment.si].name ?? `Series ${segment.si + 1}`)}: ${valueWithUnit(segment.value, unit)}`,
                }),
              ),
            )
          : ui.row({ w: "full", h: height, fill: "surface-1", radius: 3 }, []);
      const details =
        spec.showValues && spec.series.length > 1
          ? ui.row(
              { w: "full", gap: 8, wrap: true },
              spec.series.map((series, si) => {
                const value = series.values[li] ?? 0;
                if (!(value > 0)) return false;
                const color = resolveColor(fillColorRole(spec.fill, si), palette);
                return ui.row({ gap: 4, align: "center" }, [
                  ui.box({ w: 6, h: 6, fill: color, radius: 1 }),
                  ui.text(`${cleanText(series.name ?? `Series ${si + 1}`)} ${valueWithUnit(value, unit)}`, {
                    color: nativeColor("muted", palette),
                    size: 11,
                    tabular: true,
                    selectable: true,
                  }),
                ]);
              }),
            )
          : null;
      return ui.col({ w: "full", gap: 3 }, [
        headerRow(
          kit,
          label,
          spec.showValues ? valueWithUnit(totals[li], unit) : false,
          nativeColor("text", palette),
        ),
        bar,
        details,
      ]);
    });
    const legend = legendNode(kit, seriesLegend(spec));
    return ui.col({ w: "full", gap: 12, role: "group", label: "Stacked bar chart" }, [
      ui.col({ w: "full", gap: 10 }, rows),
      legend,
    ]);
  }

  // single series
  const series = spec.series[0];
  const [lo, hi] = valueDomain(series.values);
  const role = fillColorRole(spec.fill, 0);
  const color = resolveColor(role, palette);
  const rows = spec.labels.map((label, li) => {
    const value = series.values[li] ?? null;
    return ui.col({ w: "full", gap: 3 }, [
      headerRow(kit, label, spec.showValues ? valueWithUnit(value, unit) : false, nativeColor("text", palette)),
      rangeTrack(ui, lo, hi, 0, value ?? 0, color),
    ]);
  });
  const legend = legendNode(kit, seriesLegend(spec));
  const label = `Bar chart${series.name ? `: ${series.name}` : ""}`;
  return ui.col({ w: "full", gap: 12, role: "group", label }, [
    ui.col({ w: "full", gap: 10 }, rows),
    legend,
  ]);
}
