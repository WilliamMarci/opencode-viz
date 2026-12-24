import { formatValue } from "../core/scale.ts";
import type { ColorRole, ColorToken, FillColor, FillSpec, SeriesIndex, SeriesRole } from "../core/types.ts";
import { sanitizeText } from "../core/width.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { nativeColor, resolveColor } from "./palette.ts";

export function seriesIndex(i: number): SeriesIndex {
  return (((i % 6) + 6) % 6) as SeriesIndex;
}

export function seriesRole(i: number): SeriesRole {
  return `series-${seriesIndex(i)}` as SeriesRole;
}

const FILL_COLOR_ROLES: Record<Exclude<FillColor, "auto" | "gradient">, SeriesRole> = {
  blue: "series-0",
  green: "series-1",
  amber: "series-2",
  red: "series-3",
  violet: "series-4",
  cyan: "series-5",
};

/** The fill colour role for series `index`, mirroring the TUI fill resolver. */
export function fillColorRole(fill: FillSpec | undefined, index: number): ColorRole {
  const choice = fill?.color;
  if (choice === undefined || choice === "auto") return seriesRole(index);
  if (Array.isArray(choice)) {
    const entry = choice[index % choice.length];
    return entry === "auto" || entry === "gradient" ? seriesRole(index) : FILL_COLOR_ROLES[entry];
  }
  return choice === "gradient" ? seriesRole(index) : FILL_COLOR_ROLES[choice];
}

export function heatRange(values: readonly (number | null)[], fixedMin?: number, fixedMax?: number): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 1;
  }
  if (fixedMin !== undefined) min = fixedMin;
  if (fixedMax !== undefined) max = fixedMax;
  if (min === max) max = min + 1;
  return [min, max];
}

export function cleanText(text: string | undefined): string {
  return sanitizeText(text ?? "");
}

/**
 * Desktop's SVG image rasterizer carries Latin/math/symbol fallback fonts but no
 * CJK or emoji faces. Such text is moved to native UI text instead of turning into
 * missing-glyph boxes or disappearing.
 */
export function hasUnsupportedSvgGlyphs(text: string): boolean {
  return /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]|[\u{1F000}-\u{1FAFF}]/u.test(text);
}

export function valueWithUnit(value: number | null, unit = ""): string {
  return value === null || !Number.isFinite(value) ? "–" : `${formatValue(value)}${unit}`;
}

export function componentTitle(kit: GuiKit, title: string | undefined, body: GuiNode, subtitle?: string): GuiNode {
  const { ui, palette } = kit;
  if (!title) return body;
  const safe = cleanText(title);
  const children: (GuiNode | false)[] = [
    ui.row({ gap: 6, align: "center", w: "full" }, [
      ui.text("▍", { color: nativeColor("accent", palette), size: 13, weight: "bold" }),
      ui.text(safe, { color: nativeColor("text", palette), size: 13, weight: "semibold", selectable: true, grow: 1 }),
    ]),
  ];
  if (subtitle) {
    children.push(ui.text(cleanText(subtitle), { color: nativeColor("muted", palette), size: 11, selectable: true }));
  }
  children.push(body);
  return ui.col({ w: "full", gap: 6 }, children);
}

export interface GuiLegendEntry {
  label: string;
  role: ColorToken;
  /** Optional marker glyph. When omitted a small colour swatch is drawn. */
  marker?: string;
}

/** A wrapping native legend row shared by the GUI components. */
export function legendNode(kit: GuiKit, entries: readonly GuiLegendEntry[]): GuiNode | null {
  if (entries.length === 0) return null;
  const { ui, palette } = kit;
  return ui.row(
    { w: "full", gap: 12, wrap: true, align: "center" },
    entries.map((entry) => {
      const swatch = entry.marker
        ? ui.text(entry.marker, { color: resolveColor(entry.role, palette), size: 11, mono: true })
        : ui.box({ w: 10, h: 10, fill: resolveColor(entry.role, palette), radius: 2 });
      return ui.row({ gap: 4, align: "center", shrink: true }, [
        swatch,
        ui.text(cleanText(entry.label), { color: nativeColor("muted", palette), size: 12, selectable: true }),
      ]);
    }),
  );
}
