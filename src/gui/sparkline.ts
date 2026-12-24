import { formatValue } from "../core/scale.ts";
import type { ColorRole, SparklineSpec } from "../core/types.ts";
import { cleanText, fillColorRole } from "./common.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { nativeColor, resolveColor } from "./palette.ts";

function trendRole(first: number, last: number): ColorRole {
  return last > first ? "success" : last < first ? "danger" : "accent";
}

function sparkRole(spec: SparklineSpec, first: number, last: number): ColorRole {
  const choice = spec.fill.color;
  const auto = choice === undefined || choice === "auto";
  if (choice === "gradient" || (auto && spec.style === "gradient")) return "accent";
  if (auto) return trendRole(first, last);
  if (Array.isArray(choice)) {
    const head = choice[0];
    if (head === "gradient") return "accent";
    if (head === "auto") return trendRole(first, last);
    return fillColorRole(spec.fill, 0);
  }
  return fillColorRole(spec.fill, 0);
}

export function renderSparkline(spec: SparklineSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const finite = spec.values.filter((value): value is number => value !== null && Number.isFinite(value));
  const first = finite[0];
  const last = finite[finite.length - 1];
  const minValue = Math.min(...finite);
  const maxValue = Math.max(...finite);
  const unit = spec.unit ?? "";
  const role = sparkRole(spec, first, last);
  const trend = trendRole(first, last);
  const color = resolveColor(role, palette);
  const arrow = last > first ? "▲" : last < first ? "▼" : "▬";

  const chartValues = spec.values.filter((value): value is number => value !== null && Number.isFinite(value));
  let range: [number, number] | undefined;
  if (spec.min !== undefined || spec.max !== undefined) {
    const lo = spec.min ?? minValue;
    const hi = spec.max ?? maxValue;
    range = hi > lo ? [lo, hi] : [lo, lo + 1];
  }

  const header = ui.row({ w: "full", gap: 8, align: "center", justify: "between", wrap: false }, [
    spec.label
      ? ui.text(cleanText(spec.label), {
          color: nativeColor("muted", palette),
          size: 12,
          grow: 1,
          truncate: true,
          selectable: true,
        })
      : ui.box({ grow: 1 }),
    ui.text(`${formatValue(last)}${unit} ${arrow}`, {
      color: nativeColor(trend, palette),
      size: 12,
      weight: "semibold",
      tabular: true,
      noWrap: true,
      selectable: true,
    }),
  ]);

  const chart = ui.chart({
    kind: "sparkline",
    w: "full",
    height: 36,
    series: [{ name: spec.label ? cleanText(spec.label) : undefined, values: chartValues, color }],
    ...(range ? { range } : {}),
    role: "img",
    label: `Sparkline: ${formatValue(first)} to ${formatValue(last)}${unit}, minimum ${formatValue(minValue)}, maximum ${formatValue(maxValue)}`,
  });

  const children: (GuiNode | null | false)[] = [header, chart];

  if (spec.showDelta) {
    const flat = last === first;
    let deltaText = "Δ 0%";
    if (!flat) {
      if (first === 0) deltaText = "Δ n/a";
      else {
        const ratio = ((last - first) / Math.abs(first)) * 100;
        const digits = Math.abs(ratio) >= 100 ? 0 : 1;
        deltaText = `Δ ${ratio > 0 ? "+" : ""}${ratio.toFixed(digits)}%`;
      }
    }
    const deltaColor = flat ? nativeColor("accent", palette) : nativeColor(trend, palette);
    children.push(
      ui.row({ w: "full", gap: 10, wrap: true, align: "center" }, [
        ui.text(`${formatValue(first)} → ${formatValue(last)}`, {
          color: nativeColor("muted", palette),
          size: 11,
          tabular: true,
          selectable: true,
        }),
        ui.text(deltaText, { color: deltaColor, size: 11, weight: "medium", tabular: true, selectable: true }),
        ui.text(`min ${formatValue(minValue)} · max ${formatValue(maxValue)}`, {
          color: nativeColor("faint", palette),
          size: 11,
          tabular: true,
          selectable: true,
        }),
      ]),
    );
  }

  return ui.col({ w: "full", gap: 4 }, children);
}
