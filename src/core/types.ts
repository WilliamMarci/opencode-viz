export type SeriesIndex = 0 | 1 | 2 | 3 | 4 | 5;
export type SeriesRole = `series-${SeriesIndex}`;
export type HeatIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type HeatRole = `heat-${HeatIndex}`;

export type ColorRole =
  | "text"
  | "muted"
  | "faint"
  | "accent"
  | "axis"
  | "grid"
  | "border"
  | "surface"
  | "on-solid"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | SeriesRole
  | HeatRole;

/** Direct RGB color (from SVG paint attributes), e.g. "#7aa2f7" or "#fff". */
export type HexColor = `#${string}`;
/** Terminal palette colour, normalized to 0–15 (ANSI 16 colours), e.g. "ansi:1". */
export type AnsiColorToken = `ansi:${number}`;
export type ColorToken = ColorRole | HexColor | AnsiColorToken;

const ANSI_COLOR_NAMES: Record<string, number> = {
  black: 0,
  red: 1,
  green: 2,
  yellow: 3,
  blue: 4,
  magenta: 5,
  cyan: 6,
  white: 7,
  "bright-black": 8,
  gray: 8,
  grey: 8,
  "bright-red": 9,
  "bright-green": 10,
  "bright-yellow": 11,
  "bright-blue": 12,
  "bright-magenta": 13,
  "bright-cyan": 14,
  "bright-white": 15,
};

/**
 * Accepts "ansi:red", "ansi:bright-blue", "ansi:9" or "ansi:0"…"ansi:15" and returns
 * the normalized token "ansi:<0-15>". Returns undefined for other strings.
 */
export function normalizeAnsiToken(value: string): AnsiColorToken | undefined {
  if (!value.startsWith("ansi:")) return undefined;
  const body = value.slice(5).trim().toLowerCase();
  if (/^(?:[0-9]|1[0-5])$/.test(body)) return `ansi:${Number(body)}` as AnsiColorToken;
  const index = ANSI_COLOR_NAMES[body];
  return index === undefined ? undefined : (`ansi:${index}` as AnsiColorToken);
}

/** Parse a normalized "ansi:N" token (0–15); undefined for non-terminal tokens. */
export function parseAnsiColor(token: string | undefined): number | undefined {
  if (!token || !token.startsWith("ansi:")) return undefined;
  const index = Number(token.slice(5));
  return Number.isInteger(index) && index >= 0 && index <= 15 ? index : undefined;
}

export interface CellStyle {
  fg?: ColorToken;
  bg?: ColorToken;
  bold?: boolean;
  dim?: boolean;
}

export function isHexColor(token: ColorToken | undefined): token is HexColor {
  return typeof token === "string" && token.startsWith("#");
}

/** Normalize #rgb / #rrggbb to lowercase #rrggbb; undefined when invalid. */
export function normalizeHex(token: string): string | undefined {
  if (!token.startsWith("#")) return undefined;
  const body = token.slice(1);
  if (/^[0-9a-fA-F]{3}$/.test(body)) {
    return `#${body
      .split("")
      .map((ch) => ch + ch)
      .join("")
      .toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(body)) return `#${body.toLowerCase()}`;
  return undefined;
}

export interface Diagnostic {
  path: string;
  message: string;
}

// The first entry of each list is the default style.
export const COMPOSITION_STYLES = ["minimal", "line", "pattern", "solid"] as const;
export const BAR_STYLES = ["minimal", "solid", "shaded", "lollipop"] as const;
export const SPARKLINE_STYLES = ["classic", "gradient", "braille", "shades"] as const;
export const PLOT_STYLES = ["frame", "classic", "minimal", "bold"] as const;
export const MATRIX_STYLES = ["solid", "shades", "mini"] as const;
export const TIMELINE_STYLES = ["horizontal", "vertical"] as const;
export const SVG_TEXTURES = ["density", "dots", "solid"] as const;

export type CompositionStyle = (typeof COMPOSITION_STYLES)[number];
export type BarStyle = (typeof BAR_STYLES)[number];
export type SparklineStyle = (typeof SPARKLINE_STYLES)[number];
export type PlotStyle = (typeof PLOT_STYLES)[number];
export type MatrixStyle = (typeof MATRIX_STYLES)[number];
export type TimelineStyle = (typeof TIMELINE_STYLES)[number];
export type SvgTexture = (typeof SVG_TEXTURES)[number];

// "gradient" is only valid for sparklines (symmetric diverging coloring).
export const FILL_COLORS = ["auto", "gradient", "blue", "green", "amber", "red", "violet", "cyan"] as const;
export type FillColor = (typeof FILL_COLORS)[number];

export const FILL_TEXTURES = ["auto", "solid", "shaded", "soft", "light"] as const;
export type FillTexture = (typeof FILL_TEXTURES)[number];

/** Optional fill controls for composition, bar and sparkline. */
export interface FillSpec {
  /** undefined / "auto" = series or trend coloring; array picks one color per series. */
  color?: FillColor | FillColor[];
  texture: FillTexture;
  /** Bar height in terminal rows, 1–3. */
  thickness: number;
}

export interface CompositionSegment {
  label: string;
  value: number;
}

export interface CompositionSpec {
  type: "composition";
  style: CompositionStyle;
  title?: string;
  segments: CompositionSegment[];
  legend: boolean;
  showValues: boolean;
  unit?: string;
  fill: FillSpec;
}

export interface BarSeries {
  name?: string;
  values: (number | null)[];
}

export interface BarSpec {
  type: "bar";
  style: BarStyle;
  title?: string;
  labels: string[];
  series: BarSeries[];
  mode: "single" | "grouped" | "stacked" | "waterfall";
  /** Waterfall only: marks absolute-total bars; defaults to first and last. */
  totals?: boolean[];
  showValues: boolean;
  unit?: string;
  fill: FillSpec;
}

export interface SparklineSpec {
  type: "sparkline";
  style: SparklineStyle;
  title?: string;
  label?: string;
  values: (number | null)[];
  unit?: string;
  showDelta: boolean;
  min?: number;
  max?: number;
  fill: FillSpec;
}

export type PlotKind = "line" | "scatter" | "function" | "histogram" | "box" | "bar";
export type PlotSeriesKind = "line" | "scatter" | "histogram" | "box" | "function" | "bar";
export type PlotScale = "linear" | "log";

/** Error bar: a symmetric ± magnitude, asymmetric [minus, plus] offsets, or null. */
export type ErrorSpec = number | [number, number] | null;

export const REF_COLORS = [
  "accent",
  "muted",
  "warning",
  "danger",
  "success",
  "info",
  "blue",
  "green",
  "amber",
  "red",
  "violet",
  "cyan",
] as const;
export type RefColor = (typeof REF_COLORS)[number] | AnsiColorToken;
/** Per-bar colour: named palette/semantic colour, terminal `ansi:*` or `#rrggbb`. */
export type PlotBarColor = RefColor | HexColor;

export interface BoxStats {
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  outliers: number[];
}

export interface PlotSeries {
  name?: string;
  kind: PlotSeriesKind;
  points: [number, number][];
  values: number[];
  xerr?: ErrorSpec[];
  yerr?: ErrorSpec[];
  /** Histogram with explicit, possibly non-uniform bin edges. */
  edges?: number[];
  /** Histogram per-bin error bars (aligned with edges-1 or bins). */
  binErrors?: ErrorSpec[];
  /** ROOT-style step histogram outline instead of filled bars. */
  step: boolean;
  box?: BoxStats;
  /** Scatter marker glyph (single-width Unicode character); defaults to a per-series cycle. */
  marker?: string;
  /** Categorical vertical-bar values, aligned with PlotSpec.labels (null = missing). */
  barValues?: (number | null)[];
  /** Per-label bar colours (aligned with labels); undefined entries keep the series colour. */
  barColors?: (PlotBarColor | undefined)[];
  /** Per-label bar fill textures (aligned with labels); undefined entries use "auto". */
  barTextures?: (FillTexture | undefined)[];
}

/** Recommended default scatter markers, cycled per scatter series. */
export const SCATTER_MARKERS = ["●", "▲", "■", "◆", "✚", "×", "○", "□", "★", "♢", "#", "@"] as const;

export interface ReferenceLine {
  axis: "x" | "y";
  value: number;
  label?: string;
  line: "solid" | "dashed" | "dotted";
  color: RefColor;
}

export interface PlotAnnotation {
  x: number;
  y: number;
  text: string;
}

export interface PlotSpec {
  type: "plot";
  style: PlotStyle;
  title?: string;
  kind: PlotKind;
  series: PlotSeries[];
  expr?: string;
  xRange?: [number, number];
  yRange?: [number, number];
  bins?: number;
  xLabel?: string;
  yLabel?: string;
  xScale: PlotScale;
  yScale: PlotScale;
  refs: ReferenceLine[];
  annotations: PlotAnnotation[];
  height: number;
  showLegend: boolean;
  /** Show numeric values on bar plots (default true; TUI below labels, Desktop above bars). */
  showValues: boolean;
  /** Category labels for kind:"bar". */
  labels?: string[];
  /** Default per-label colours shared by bar series (series-level overrides win). */
  barColors?: (PlotBarColor | undefined)[];
  /** Default per-label fill textures shared by bar series (series-level overrides win). */
  barTextures?: (FillTexture | undefined)[];
}

export type TimelineKind = "interval" | "milestone" | "event";

export interface TimelineItem {
  kind: TimelineKind;
  label: string;
  start?: number;
  end?: number;
  at?: number;
  hollow: boolean;
}

export interface TimelineSpec {
  type: "timeline";
  style: TimelineStyle;
  title?: string;
  items: TimelineItem[];
  unit?: string;
}

export interface MathSpec {
  type: "math";
  title?: string;
  /** LaTeX display formula; rendered to Unicode 2D text via the local utftex binary. */
  latex: string;
  /** Independent formula colour (role name or #rrggbb); defaults to accent. */
  color?: ColorToken;
  /** Default "center". */
  align?: "center" | "left";
}

export interface SvgSpec {
  type: "svg";
  title?: string;
  /** Inline SVG markup; resolved from `src` by TUI/preview adapters before rendering. */
  svg?: string;
  /** Import an SVG file: absolute path or project-relative path ending in .svg. */
  src?: string;
  /** Original src path preserved after adapters resolve it to inline svg (for copy-path UI). */
  sourcePath?: string;
  /** Target terminal columns; defaults to all available width. */
  cols?: number;
  /** Maximum rows for the drawing; defaults to 40. */
  height?: number;
  /** Fill texture; defaults to "density" (░▒▓█). */
  texture?: SvgTexture;
}

export interface MatrixSpec {
  type: "matrix";
  style: MatrixStyle;
  title?: string;
  rows: string[];
  cols: string[];
  values: (number | null)[][];
  showValues: boolean;
  min?: number;
  max?: number;
  unit?: string;
}

export type VizComponent = CompositionSpec | BarSpec | SparklineSpec | PlotSpec | MatrixSpec | TimelineSpec | SvgSpec | MathSpec;

export interface VizDocument {
  v: 1;
  title?: string;
  caption?: string;
  items: VizComponent[];
}

export const COMPONENT_TYPES = ["composition", "bar", "sparkline", "plot", "matrix", "timeline", "svg", "math"] as const;
export type ComponentType = (typeof COMPONENT_TYPES)[number];

export const STYLE_PRESETS: Record<ComponentType, readonly string[]> = {
  composition: COMPOSITION_STYLES,
  bar: BAR_STYLES,
  sparkline: SPARKLINE_STYLES,
  plot: PLOT_STYLES,
  matrix: MATRIX_STYLES,
  timeline: TIMELINE_STYLES,
  svg: ["default"],
  math: ["default"],
};

export const DEFAULT_LIMITS = {
  maxItems: 8,
  maxPoints: 4000,
  maxString: 160,
  maxMatrixCells: 2000,
  maxBins: 64,
  maxTimelineItems: 40,
  maxSvgChars: 60000,
  maxCanvasWidth: 240,
  maxCanvasHeight: 320,
} as const;
