import { clamp, formatTick, formatValue, niceStep } from "../core/scale.ts";
import type { ColorRole, TimelineItem, TimelineSpec } from "../core/types.ts";
import { cleanText, seriesRole } from "./common.ts";
import type { GuiKit, GuiNode, GuiPalette } from "./host.ts";
import { svgImageNode } from "./images.ts";
import { nativeColor, resolveColor } from "./palette.ts";
import { escapeXml, fmt, svgDocument, svgLine, svgText } from "./svg-util.ts";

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

function ticksWithin(lo: number, hi: number, target: number): { values: number[]; step: number } {
  if (!(hi > lo)) return { values: [lo], step: 1 };
  const step = niceStep(hi - lo, Math.max(1, target));
  const values: number[] = [];
  const start = Math.ceil(lo / step - 1e-9);
  const end = Math.floor(hi / step + 1e-9);
  for (let i = start; i <= end; i++) {
    const value = Number((i * step).toPrecision(12));
    if (value >= lo - step * 1e-9 && value <= hi + step * 1e-9) values.push(Math.abs(value) < step * 1e-9 ? 0 : value);
  }
  if (values.length === 0) return { values: [lo, hi], step: (hi - lo) / 2 };
  if (values.length === 1 && !(values[0] === lo && values[0] === hi)) {
    return { values: [lo, ...values, hi], step: (hi - lo) / 2 };
  }
  return { values, step };
}

/** Generated SVG for the horizontal timeline style. */
export function timelineToSvg(spec: TimelineSpec, palette: GuiPalette): { svg: string; aspect: number } {
  const unit = spec.unit ?? "";
  const width = 720;
  const height = 36 + spec.items.length * 28 + 16;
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
  const maxChars = Math.min(26, Math.max(...spec.items.map((item) => cleanText(item.label).length)));
  const labelW = clamp(maxChars * 6.6 + 16, 96, 200);
  const plotX = labelW;
  const plotW = width - plotX - 28;
  const top = 34;
  const xOf = (value: number): number => plotX + ((value - lo) / (hi - lo)) * plotW;
  const { values: tickValues, step } = ticksWithin(lo, hi, 5);
  const body: string[] = [];

  // Tick labels and vertical grid.
  const seenTicks: number[] = [];
  for (const value of tickValues) {
    const x = xOf(value);
    const label = formatTick(value, step);
    const approx = label.length * 5.5;
    const anchor = x - plotX < approx / 2 ? "start" : x > plotX + plotW - approx / 2 ? "end" : "middle";
    if (seenTicks.some((seen) => Math.abs(seen - x) < 8)) continue;
    seenTicks.push(x);
    body.push(svgText(x, 16, label, { fill: palette.muted, size: 10, anchor }));
    body.push(svgLine(x, top - 8, x, height - 12, palette.grid, 1, undefined, 0.55));
  }

  spec.items.forEach((item, index) => {
    const y = top + 14 + index * 28;
    const role = itemRole(item, index);
    const color = resolveColor(role, palette);
    const label = cleanText(item.label);
    const truncated = label.length > 30 ? `${label.slice(0, 29)}…` : label;
    body.push(svgText(0, y, truncated, { fill: palette.text, size: 12, baseline: "central" }));

    if (item.kind === "interval") {
      const x1 = xOf(item.start as number);
      const x2 = Math.max(x1 + 4, xOf(item.end as number));
      body.push(
        `<line x1="${fmt(x1)}" y1="${fmt(y)}" x2="${fmt(x2)}" y2="${fmt(y)}" stroke="${escapeXml(color)}" stroke-width="6" stroke-linecap="round" />`,
      );
      const range = `${timeText(item.start as number, unit)}–${timeText(item.end as number, unit)}`;
      if (x2 + 8 + range.length * 5.5 <= width - 8) {
        body.push(svgText(x2 + 8, y, range, { fill: palette.muted, size: 10, baseline: "central" }));
      }
    } else {
      const x = xOf(item.at as number);
      if (item.kind === "milestone") {
        body.push(
          `<path d="M ${fmt(x)} ${fmt(y - 6)} L ${fmt(x + 6)} ${fmt(y)} L ${fmt(x)} ${fmt(y + 6)} L ${fmt(x - 6)} ${fmt(y)} Z" fill="${escapeXml(color)}" />`,
        );
      } else {
        body.push(
          `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="5" fill="${item.hollow ? "none" : escapeXml(color)}" stroke="${escapeXml(color)}" stroke-width="1.5" />`,
        );
      }
      const at = timeText(item.at as number, unit);
      const atWidth = at.length * 5.5;
      if (x + 10 + atWidth <= width - 8) {
        body.push(svgText(x + 10, y, at, { fill: palette.muted, size: 10, baseline: "central" }));
      } else if (x - 10 - atWidth >= 0) {
        body.push(svgText(x - 10, y, at, { fill: palette.muted, size: 10, anchor: "end", baseline: "central" }));
      }
    }
  });

  return { svg: svgDocument(width, height, body.join(""), "Timeline"), aspect: width / height };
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
  if (spec.style === "horizontal") {
    const { svg, aspect } = timelineToSvg(spec, kit.palette);
    const image = svgImageNode(kit, svg, { aspect, label: "Timeline" });
    if (image) return image;
    // Without an SVG image service the native list still communicates every event.
    return renderVerticalList(spec, kit);
  }
  return renderVerticalList(spec, kit);
}
