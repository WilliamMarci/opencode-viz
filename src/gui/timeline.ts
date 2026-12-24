import { clamp, formatValue } from "../core/scale.ts";
import type { ColorRole, TimelineItem, TimelineSpec } from "../core/types.ts";
import { cleanText, seriesRole } from "./common.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { nativeColor, resolveColor } from "./palette.ts";

function itemValue(item: TimelineItem): number {
  return item.kind === "interval" ? (item.start as number) : (item.at as number);
}

function itemEnd(item: TimelineItem): number {
  return item.kind === "interval" ? (item.end as number) : (item.at as number);
}

function timeText(value: number, unit: string): string {
  return `${formatValue(value)}${unit}`;
}

function itemRole(item: TimelineItem, index: number): ColorRole {
  if (item.kind === "milestone") return "warning";
  return seriesRole(index);
}

function pct(value: number): `${number}%` {
  return `${Math.max(0, Math.min(100, value)).toFixed(2)}%` as `${number}%`;
}

function domainOf(spec: TimelineSpec): [number, number] {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (const item of spec.items) {
    lo = Math.min(lo, itemValue(item));
    hi = Math.max(hi, itemEnd(item));
  }
  if (!(hi > lo)) {
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.2 : 1;
    lo -= pad;
    hi += pad;
  }
  return [lo, hi];
}

function trackOf(item: TimelineItem, index: number, spec: TimelineSpec, kit: GuiKit, lo: number, hi: number): GuiNode {
  const { ui, palette } = kit;
  const span = hi - lo || 1;
  const fraction = (value: number): number => clamp((value - lo) / span, 0, 1);
  const role = itemRole(item, index);
  const children: (GuiNode | false)[] = [];
  if (item.kind === "interval") {
    const left = fraction(item.start as number) * 100;
    const width = Math.max(0.8, (fraction(item.end as number) - fraction(item.start as number)) * 100);
    if (left > 0.01) children.push(ui.box({ w: pct(left), h: "full", shrink: false }));
    children.push(
      ui.box({
        w: pct(Math.min(width, Math.max(0.8, 100 - left))),
        h: 8,
        fill: resolveColor(role, palette),
        radius: 4,
        shrink: false,
        label: `${cleanText(item.label)}: ${timeText(item.start as number, spec.unit ?? "")}–${timeText(item.end as number, spec.unit ?? "")}`,
      }),
    );
  } else {
    // Centre the marker around its time position as closely as flow layout allows.
    const left = Math.max(0, Math.min(96, fraction(item.at as number) * 100 - 1.5));
    if (left > 0.01) children.push(ui.box({ w: pct(left), h: "full", shrink: false }));
    const glyph = item.kind === "milestone" ? "◆" : item.hollow ? "○" : "●";
    children.push(
      ui.text(glyph, {
        color: nativeColor(role, palette),
        size: 13,
        weight: item.kind === "milestone" ? "bold" : undefined,
        mono: true,
        noWrap: true,
      }),
    );
  }
  return ui.box({ grow: 1, h: 22, justify: "start" }, [
    ui.row(
      { w: "full", h: "full", gap: 0, align: "center", wrap: false, fill: "surface-1", radius: 4 },
      children,
    ),
  ]);
}

function renderHorizontal(spec: TimelineSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const unit = spec.unit ?? "";
  const [lo, hi] = domainOf(spec);
  const labelW = 112;
  const valueW = 88;

  // Native flow layout cannot place a centred tick label at an arbitrary
  // percentage without fixed pixel widths; the scale endpoints align exactly
  // with the track and avoid misleading tick positions.
  const axis = ui.row({ w: "full", gap: 8, align: "center", wrap: false }, [
    ui.box({ w: labelW, shrink: false }),
    ui.box({ grow: 1 }, [
      ui.row({ w: "full", gap: 4, align: "center", justify: "between", wrap: false }, [
        ui.text(`${formatValue(lo)}`, {
          color: nativeColor("muted", palette),
          size: 10,
          tabular: true,
          noWrap: true,
          selectable: true,
        }),
        ui.text(`${formatValue(hi)}${unit}`, {
          color: nativeColor("muted", palette),
          size: 10,
          tabular: true,
          noWrap: true,
          selectable: true,
        }),
      ]),
    ]),
    ui.box({ w: valueW, shrink: false }),
  ]);

  const rows = spec.items.map((item, index) => {
    const role = itemRole(item, index);
    const valueText =
      item.kind === "interval"
        ? `${timeText(item.start as number, unit)}–${timeText(item.end as number, unit)}`
        : timeText(item.at as number, unit);
    return ui.row({ w: "full", gap: 8, align: "center", wrap: false }, [
      ui.box({ w: labelW, shrink: false }, [
        ui.text(cleanText(item.label), {
          color: nativeColor("text", palette),
          size: 12,
          wrap: true,
          selectable: true,
        }),
      ]),
      trackOf(item, index, spec, kit, lo, hi),
      ui.box({ w: valueW, shrink: false, align: "end" }, [
        ui.text(valueText, {
          color: nativeColor("muted", palette),
          size: 11,
          tabular: true,
          noWrap: true,
          selectable: true,
        }),
      ]),
    ]);
  });

  return ui.col({ w: "full", gap: 8, role: "list", label: "Timeline" }, [axis, ...rows]);
}

function renderVerticalList(spec: TimelineSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const unit = spec.unit ?? "";
  const sorted = [...spec.items].sort((a, b) => itemValue(a) - itemValue(b));
  const rows = sorted.map((item, index) => {
    const role = itemRole(item, index);
    const marker = item.kind === "milestone" ? "◆" : item.kind === "interval" ? "━" : item.hollow ? "○" : "●";
    const value = itemValue(item);
    const contentChildren: (GuiNode | false)[] = [
      ui.text(cleanText(item.label), {
        color: nativeColor("text", palette),
        size: 12,
        weight: item.kind === "interval" ? "medium" : "regular",
        wrap: true,
        selectable: true,
      }),
    ];
    if (item.kind === "interval") {
      contentChildren.push(
        ui.text(`${timeText(item.start as number, unit)}–${timeText(item.end as number, unit)}`, {
          color: nativeColor("muted", palette),
          size: 11,
          tabular: true,
          selectable: true,
        }),
      );
    }
    return ui.row({ w: "full", gap: 10, align: "start", wrap: false }, [
      ui.box({ w: 96, shrink: false, pt: 1 }, [
        ui.text(timeText(value, unit), {
          color: nativeColor("muted", palette),
          size: 12,
          tabular: true,
          noWrap: true,
          selectable: true,
        }),
      ]),
      ui.box({ w: 18, shrink: false, pt: 1, align: "center" }, [
        ui.text(marker, {
          color: nativeColor(role, palette),
          size: 13,
          weight: item.kind === "milestone" ? "bold" : undefined,
          mono: true,
          noWrap: true,
        }),
      ]),
      ui.col({ grow: 1, gap: 2 }, contentChildren),
    ]);
  });
  return ui.col({ w: "full", gap: 10, role: "list", label: "Timeline" }, rows);
}

export function renderTimeline(spec: TimelineSpec, kit: GuiKit): GuiNode {
  if (spec.style === "horizontal") return renderHorizontal(spec, kit);
  return renderVerticalList(spec, kit);
}
