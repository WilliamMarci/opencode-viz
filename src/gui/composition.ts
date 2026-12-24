import { formatPercent, formatValue, sum } from "../core/scale.ts";
import type { CompositionSpec } from "../core/types.ts";
import { cleanText, fillColorRole, legendNode, type GuiLegendEntry } from "./common.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { resolveColor } from "./palette.ts";

export function renderComposition(spec: CompositionSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const total = sum(spec.segments.map((segment) => segment.value));
  const ratios = spec.segments.map((segment) => (total > 0 ? segment.value / total : 0));
  const colors = spec.segments.map((_, index) => fillColorRole(spec.fill, index));
  const unit = spec.unit ?? "";
  const thickness = Math.max(1, Math.min(3, Math.floor(spec.fill.thickness)));
  const barHeight = 4 + thickness * 4;
  const gap = spec.style === "solid" ? 0 : 2;

  const stacked = spec.segments.map((segment, index) => {
    if (!(segment.value > 0)) return false;
    const role = colors[index];
    return ui.box({
      grow: segment.value,
      h: "full",
      fill: resolveColor(role, palette),
      radius: spec.style === "solid" ? 0 : 2,
      label: `${cleanText(segment.label)}: ${formatPercent(ratios[index], 1)}`,
    });
  });

  const description = spec.segments
    .map((segment, index) => `${cleanText(segment.label)} ${formatPercent(ratios[index], 1)}`)
    .join(", ");

  const bar = ui.row(
    {
      w: "full",
      h: barHeight,
      gap,
      align: "stretch",
      wrap: false,
      fill: "surface-1",
      radius: 4,
      role: "img",
      label: description,
    },
    stacked,
  );

  const entries: GuiLegendEntry[] = spec.segments.map((segment, index) => {
    const label = cleanText(segment.label);
    if (!spec.showValues) return { label, role: colors[index] };
    const amount = `${formatValue(segment.value)}${unit}`;
    const percent = formatPercent(ratios[index], 1);
    return { label: `${label} · ${percent} · ${amount}`, role: colors[index] };
  });
  const legend = spec.legend ? legendNode(kit, entries) : null;

  return ui.col({ w: "full", gap: 6 }, [bar, legend]);
}
