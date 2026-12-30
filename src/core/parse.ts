import { compileExpression } from "./expr.ts";
import { parseSvg as parseSvgMarkup } from "./svg/parse.ts";
import { textWidth } from "./width.ts";
import {
  BAR_STYLES,
  COMPONENT_TYPES,
  COMPOSITION_STYLES,
  DEFAULT_LIMITS,
  FILL_COLORS,
  FILL_TEXTURES,
  MATRIX_STYLES,
  PLOT_STYLES,
  REF_COLORS,
  SPARKLINE_STYLES,
  SVG_TEXTURES,
  TIMELINE_STYLES,
  type BarSeries,
  type BarSpec,
  type BarStyle,
  type BoxStats,
  type CompositionSegment,
  type CompositionSpec,
  type CompositionStyle,
  type Diagnostic,
  type ErrorSpec,
  type FillColor,
  type FillSpec,
  type FillTexture,
  type ColorToken,
  type MathSpec,
  type MatrixSpec,
  type MatrixStyle,
  type PlotAnnotation,
  type PlotBarColor,
  type PlotKind,
  type PlotScale,
  type PlotSeries,
  type PlotSpec,
  type PlotStyle,
  type RefColor,
  type ReferenceLine,
  type SparklineSpec,
  type SparklineStyle,
  type SvgSpec,
  type SvgTexture,
  type TimelineItem,
  type TimelineSpec,
  type TimelineStyle,
  normalizeAnsiToken,
  normalizeHex,
  type VizComponent,
  type VizDocument,
} from "./types.ts";

const MATH_COLOR_ROLES = /^(text|muted|faint|accent|success|warning|danger|info|axis|grid|border|surface|on-solid|series-[0-5]|heat-[0-7])$/;

function parseMath(raw: Rec, path: string, c: Collector): MathSpec | null {
  if (raw.style !== undefined) {
    c.add(`${path}.style`, "math has no style variants; use color instead");
    return null;
  }
  const latexRaw = c.string(raw, "latex", path, true, 4000);
  if (latexRaw === undefined) return null;
  const latex = latexRaw.replace(/\r\n?/g, "\n").trim();
  if (!latex) {
    c.add(`${path}.latex`, "latex must not be empty");
    return null;
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(latexRaw)) {
    c.add(`${path}.latex`, "latex must not contain control characters");
    return null;
  }
  const alignRaw = raw.align ?? "center";
  if (alignRaw !== "center" && alignRaw !== "left") {
    c.add(`${path}.align`, "align must be center or left");
    return null;
  }
  let color: ColorToken | undefined;
  if (raw.color !== undefined) {
    if (typeof raw.color !== "string" || !raw.color.trim()) {
      c.add(`${path}.color`, "color must be a semantic role name, an ansi:* terminal colour, or #rrggbb");
      return null;
    }
    const value = raw.color.trim().toLowerCase();
    if (value.startsWith("#")) {
      const hex = normalizeHex(value);
      if (!hex) {
        c.add(`${path}.color`, "hex colour must be #rgb or #rrggbb");
        return null;
      }
      color = hex as ColorToken;
    } else if (MATH_COLOR_ROLES.test(value)) {
      color = value as ColorToken;
    } else {
      const ansi = normalizeAnsiToken(value);
      if (ansi) color = ansi;
      else {
        c.add(`${path}.color`, "color must be a semantic role (accent, warning, series-0, ...), a terminal colour (ansi:red, ansi:bright-blue, ansi:0..15), or #rrggbb");
        return null;
      }
    }
  }
  return {
    type: "math",
    title: c.string(raw, "title", path),
    latex,
    color,
    align: alignRaw,
  };
}

export interface ParseSuccess {
  ok: true;
  doc: VizDocument;
  errors: [];
}

export interface ParseFailure {
  ok: false;
  doc: null;
  errors: Diagnostic[];
}

export type ParseResult = ParseSuccess | ParseFailure;

type Rec = Record<string, unknown>;

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

class Collector {
  readonly errors: Diagnostic[] = [];

  add(path: string, message: string): void {
    this.errors.push({ path, message });
  }

  string(
    obj: Rec,
    key: string,
    path: string,
    required = false,
    maxLength: number = DEFAULT_LIMITS.maxString,
  ): string | undefined {
    const value = obj[key];
    if (value === undefined || value === null) {
      if (required) this.add(`${path}.${key}`, "Missing required string");
      return undefined;
    }
    if (typeof value !== "string") {
      this.add(`${path}.${key}`, "Must be a string");
      return undefined;
    }
    if (value.length > maxLength) {
      this.add(`${path}.${key}`, `String too long (max ${maxLength} characters)`);
      return undefined;
    }
    return value;
  }

  boolean(obj: Rec, key: string, path: string, fallback: boolean): boolean {
    const value = obj[key];
    if (value === undefined) return fallback;
    if (typeof value !== "boolean") {
      this.add(`${path}.${key}`, "Must be a boolean");
      return fallback;
    }
    return value;
  }

  finite(obj: Rec, key: string, path: string): number | undefined {
    const value = obj[key];
    if (value === undefined || value === null) return undefined;
    if (!isFiniteNumber(value)) {
      this.add(`${path}.${key}`, "Must be a finite number");
      return undefined;
    }
    return value;
  }

  optionalPair(obj: Rec, key: string, path: string, strict: boolean): [number, number] | undefined {
    const value = obj[key];
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.length !== 2 || !isFiniteNumber(value[0]) || !isFiniteNumber(value[1])) {
      this.add(`${path}.${key}`, "Must be an array of two finite numbers [min, max]");
      return undefined;
    }
    if (strict && value[0] >= value[1]) {
      this.add(`${path}.${key}`, "Range must satisfy min < max");
      return undefined;
    }
    return [value[0], value[1]];
  }

  style<T extends string>(obj: Rec, path: string, allowed: readonly T[], fallback: T): T {
    const value = obj.style;
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
      this.add(`${path}.style`, `style must be one of ${allowed.join(" / ")}`);
      return fallback;
    }
    return value as T;
  }
}

function isFillColor(value: unknown, allowGradient: boolean): value is FillColor {
  if (typeof value !== "string") return false;
  if (value === "gradient") return allowGradient;
  return (FILL_COLORS as readonly string[]).includes(value);
}

function parseFill(raw: Rec, path: string, c: Collector, allowGradient = false): FillSpec {
  const fill: FillSpec = { texture: "auto", thickness: 1 };
  const value = raw.fill;
  if (value === undefined) return fill;
  const fillPath = `${path}.fill`;
  if (!isRecord(value)) {
    c.add(fillPath, "fill must be an object {color?, texture?, thickness?}");
    return fill;
  }
  if (value.color !== undefined) {
    const allowed = FILL_COLORS.filter((color) => allowGradient || color !== "gradient");
    if (typeof value.color === "string") {
      if (isFillColor(value.color, allowGradient)) fill.color = value.color;
      else c.add(`${fillPath}.color`, `color must be one of ${allowed.join(" / ")}, or an array of those values`);
    } else if (Array.isArray(value.color) && value.color.length >= 1 && value.color.length <= 6) {
      const colors: FillColor[] = [];
      value.color.forEach((entry, i) => {
        if (isFillColor(entry, allowGradient)) colors.push(entry);
        else c.add(`${fillPath}.color[${i}]`, `Color must be one of ${allowed.join(" / ")}`);
      });
      if (colors.length === value.color.length) fill.color = colors;
    } else {
      c.add(`${fillPath}.color`, "color must be a colour name or an array of 1–6 colour names");
    }
  }
  if (value.texture !== undefined) {
    if (typeof value.texture === "string" && (FILL_TEXTURES as readonly string[]).includes(value.texture)) {
      fill.texture = value.texture as FillTexture;
    } else {
      c.add(`${fillPath}.texture`, `texture must be one of ${FILL_TEXTURES.join(" / ")}`);
    }
  }
  if (value.thickness !== undefined) {
    if (Number.isInteger(value.thickness) && (value.thickness as number) >= 1 && (value.thickness as number) <= 3) {
      fill.thickness = value.thickness as number;
    } else {
      c.add(`${fillPath}.thickness`, "thickness must be an integer from 1 to 3");
    }
  }
  return fill;
}

function parseComposition(raw: Rec, path: string, c: Collector): CompositionSpec | null {
  const style = c.style<CompositionStyle>(raw, path, COMPOSITION_STYLES, "minimal");
  const fill = parseFill(raw, path, c);
  const segmentsRaw = raw.segments;
  if (!Array.isArray(segmentsRaw) || segmentsRaw.length < 1 || segmentsRaw.length > 24) {
    c.add(`${path}.segments`, "segments must be an array of 1–24 items");
    return null;
  }
  const segments: CompositionSegment[] = [];
  let total = 0;
  segmentsRaw.forEach((entry, i) => {
    const p = `${path}.segments[${i}]`;
    if (!isRecord(entry)) {
      c.add(p, "Must be a {label, value} object");
      return;
    }
    const label = c.string(entry, "label", p, true, 60);
    const value = entry.value;
    if (!isFiniteNumber(value)) {
      c.add(`${p}.value`, "Must be a finite number");
      return;
    }
    if (value < 0) {
      c.add(`${p}.value`, "composition does not accept negative values; use a bar chart for signed values");
      return;
    }
    total += value;
    if (label !== undefined) segments.push({ label, value });
  });
  if (segments.length !== segmentsRaw.length) return null;
  if (!(total > 0)) {
    c.add(`${path}.segments`, "The sum of all segments must be greater than 0");
    return null;
  }
  return {
    type: "composition",
    style,
    title: c.string(raw, "title", path),
    unit: c.string(raw, "unit", path, false, 16),
    segments,
    legend: c.boolean(raw, "legend", path, true),
    showValues: c.boolean(raw, "showValues", path, true),
    fill,
  };
}

function parseBar(raw: Rec, path: string, c: Collector): BarSpec | null {
  const style = c.style<BarStyle>(raw, path, BAR_STYLES, "minimal");
  const fill = parseFill(raw, path, c);
  const labelsRaw = raw.labels;
  if (!Array.isArray(labelsRaw) || labelsRaw.length < 1 || labelsRaw.length > 40) {
    c.add(`${path}.labels`, "labels must be an array of 1–40 strings");
    return null;
  }
  const labels: string[] = [];
  labelsRaw.forEach((label, i) => {
    if (typeof label !== "string") c.add(`${path}.labels[${i}]`, "Must be a string");
    else if (label.length > 60) c.add(`${path}.labels[${i}]`, "String too long (max 60 characters)");
    else labels.push(label);
  });
  if (labels.length !== labelsRaw.length) return null;

  const seriesRaw = raw.series;
  if (!Array.isArray(seriesRaw) || seriesRaw.length < 1 || seriesRaw.length > 6) {
    c.add(`${path}.series`, "series must be an array of 1–6 items");
    return null;
  }
  const series: BarSeries[] = [];
  let hasNull = false;
  seriesRaw.forEach((entry, si) => {
    const p = `${path}.series[${si}]`;
    if (!isRecord(entry)) {
      c.add(p, "Must be a {name?, values} object");
      return;
    }
    const name = c.string(entry, "name", p, false, 40);
    const valuesRaw = entry.values;
    if (!Array.isArray(valuesRaw) || valuesRaw.length !== labels.length) {
      c.add(`${p}.values`, `values length must equal labels length (${labels.length})`);
      return;
    }
    const values: (number | null)[] = [];
    let ok = true;
    valuesRaw.forEach((value, vi) => {
      if (value === null) {
        hasNull = true;
        values.push(null);
      } else if (isFiniteNumber(value)) {
        values.push(value);
      } else {
        c.add(`${p}.values[${vi}]`, "Must be a finite number or null");
        ok = false;
      }
    });
    if (ok) series.push({ name, values });
  });
  if (series.length !== seriesRaw.length) return null;
  if (!hasNull && series.every((s) => s.values.every((v) => v === 0))) {
    // All-zero data is valid; rendering handles a degenerate domain.
  }

  const modeRaw = raw.mode;
  let mode: BarSpec["mode"];
  if (modeRaw === undefined) {
    mode = series.length === 1 ? "single" : "grouped";
  } else if (modeRaw === "single" || modeRaw === "grouped" || modeRaw === "stacked" || modeRaw === "waterfall") {
    mode = modeRaw;
  } else {
    c.add(`${path}.mode`, "mode must be single / grouped / stacked / waterfall");
    mode = series.length === 1 ? "single" : "grouped";
  }
  if (mode === "single" && series.length !== 1) {
    c.add(`${path}.mode`, "single mode allows exactly one series; use grouped or stacked for multiple series");
    return null;
  }

  let totals: boolean[] | undefined;
  if (mode === "waterfall") {
    if (series.length !== 1) {
      c.add(`${path}.mode`, "waterfall mode allows exactly one series");
      return null;
    }
    if (raw.totals === undefined) {
      totals = labels.map((_, i) => i === 0 || i === labels.length - 1 || labels.length === 1);
    } else if (Array.isArray(raw.totals) && raw.totals.length === labels.length) {
      const parsed: boolean[] = [];
      raw.totals.forEach((entry, i) => {
        if (typeof entry === "boolean") parsed.push(entry);
        else c.add(`${path}.totals[${i}]`, "Must be a boolean");
      });
      if (parsed.length === labels.length) totals = parsed;
    } else {
      c.add(`${path}.totals`, `totals must be a boolean array with the same length as labels (${labels.length})`);
    }
    if (totals && !totals[0]) c.add(`${path}.totals[0]`, "The first waterfall item must be a total (true) to provide the starting value");
    const values = series[0].values;
    values.forEach((value, i) => {
      if (totals && !totals[i] && (value === null || !Number.isFinite(value))) {
        c.add(`${path}.series[0].values[${i}]`, "Non-total waterfall increments must be finite numbers");
      }
    });
    if (values[0] === null) c.add(`${path}.series[0].values[0]`, "The first waterfall total cannot be null");
    if (c.errors.some((e) => e.path.startsWith(`${path}.mode`) || e.path.startsWith(`${path}.totals`) || e.path.startsWith(`${path}.series[0].values`))) {
      return null;
    }
  } else if (raw.totals !== undefined) {
    c.add(`${path}.totals`, "totals is only allowed with mode:\"waterfall\"");
    return null;
  }

  return {
    type: "bar",
    style,
    title: c.string(raw, "title", path),
    unit: c.string(raw, "unit", path, false, 16),
    labels,
    series,
    mode,
    totals,
    showValues: c.boolean(raw, "showValues", path, true),
    fill,
  };
}

function parseSparkline(raw: Rec, path: string, c: Collector): SparklineSpec | null {
  const style = c.style<SparklineStyle>(raw, path, SPARKLINE_STYLES, "classic");
  const fill = parseFill(raw, path, c, true);
  const valuesRaw = raw.values;
  if (!Array.isArray(valuesRaw) || valuesRaw.length < 1 || valuesRaw.length > DEFAULT_LIMITS.maxPoints) {
    c.add(`${path}.values`, `values must be an array of 1–${DEFAULT_LIMITS.maxPoints} items`);
    return null;
  }
  const values: (number | null)[] = [];
  let finiteCount = 0;
  valuesRaw.forEach((value, i) => {
    if (value === null) {
      values.push(null);
    } else if (isFiniteNumber(value)) {
      values.push(value);
      finiteCount++;
    } else {
      c.add(`${path}.values[${i}]`, "Must be a finite number or null");
    }
  });
  if (values.length !== valuesRaw.length) return null;
  if (finiteCount === 0) {
    c.add(`${path}.values`, "At least one finite number is required");
    return null;
  }
  const min = c.finite(raw, "min", path);
  const max = c.finite(raw, "max", path);
  if (min !== undefined && max !== undefined && min >= max) {
    c.add(`${path}`, "min must be less than max");
    return null;
  }
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value === null) continue;
    if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
      c.add(`${path}.values[${i}]`, "Value is outside the explicit min/max range");
      return null;
    }
  }
  return {
    type: "sparkline",
    style,
    title: c.string(raw, "title", path),
    label: c.string(raw, "label", path, false, 40),
    unit: c.string(raw, "unit", path, false, 16),
    values,
    min,
    max,
    showDelta: c.boolean(raw, "showDelta", path, true),
    fill,
  };
}

function parseErrorArray(
  entry: Rec,
  key: string,
  path: string,
  expectedLength: number,
  c: Collector,
): ErrorSpec[] | undefined {
  const raw = entry[key];
  if (raw === undefined) return undefined;
  const p = `${path}.${key}`;
  if (!Array.isArray(raw) || raw.length !== expectedLength) {
    c.add(p, `${key} length must equal ${expectedLength}`);
    return undefined;
  }
  const out: ErrorSpec[] = [];
  raw.forEach((value, i) => {
    if (value === null) out.push(null);
    else if (isFiniteNumber(value) && value >= 0) out.push(value);
    else if (
      Array.isArray(value) &&
      value.length === 2 &&
      isFiniteNumber(value[0]) &&
      isFiniteNumber(value[1]) &&
      value[0] >= 0 &&
      value[1] >= 0
    ) {
      out.push([value[0], value[1]]);
    } else {
      c.add(`${p}[${i}]`, "Error must be a number >= 0, [minus, plus], or null");
    }
  });
  return out.length === raw.length ? out : undefined;
}

function parseBoxStats(value: unknown, path: string, c: Collector): BoxStats | undefined {
  if (!isRecord(value)) {
    c.add(path, "box must be {min, q1, median, q3, max, outliers?}");
    return undefined;
  }
  const keys = ["min", "q1", "median", "q3", "max"] as const;
  const nums: Record<string, number> = {};
  let ok = true;
  for (const key of keys) {
    const v = value[key];
    if (!isFiniteNumber(v)) {
      c.add(`${path}.${key}`, "Must be a finite number");
      ok = false;
    } else nums[key] = v;
  }
  if (!ok) return undefined;
  if (!(nums.min <= nums.q1 && nums.q1 <= nums.median && nums.median <= nums.q3 && nums.q3 <= nums.max)) {
    c.add(path, "Box plot requires min ≤ q1 ≤ median ≤ q3 ≤ max");
    return undefined;
  }
  const outliers: number[] = [];
  if (value.outliers !== undefined) {
    if (!Array.isArray(value.outliers) || value.outliers.length > 20) {
      c.add(`${path}.outliers`, "outliers must be an array of at most 20 finite numbers");
      return undefined;
    }
    value.outliers.forEach((o, i) => {
      if (isFiniteNumber(o)) outliers.push(o);
      else c.add(`${path}.outliers[${i}]`, "Must be a finite number");
    });
    if (outliers.length !== value.outliers.length) return undefined;
  }
  return { ...nums, outliers } as BoxStats;
}


function parsePlotBarColorValue(raw: unknown): PlotBarColor | "auto" | undefined {
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (value === "auto") return "auto";
  const ansi = normalizeAnsiToken(value.toLowerCase());
  if (ansi) return ansi;
  const hex = normalizeHex(value);
  if (hex) return hex as PlotBarColor;
  if ((REF_COLORS as readonly string[]).includes(value)) return value as RefColor;
  return undefined;
}

function parsePlotBarColors(
  raw: unknown,
  key: string,
  count: number,
  path: string,
  c: Collector,
): (PlotBarColor | undefined)[] | undefined {
  if (raw === undefined) return undefined;
  const p = `${path}.${key}`;
  const parseOne = (value: unknown, vp: string): { ok: true; value?: PlotBarColor } | { ok: false } => {
    const parsed = parsePlotBarColorValue(value);
    if (parsed === undefined) {
      c.add(vp, `Color must be one of ${REF_COLORS.join(" / ")}, ansi:*, #rrggbb, or auto`);
      return { ok: false };
    }
    return { ok: true, value: parsed === "auto" ? undefined : parsed };
  };
  if (typeof raw === "string") {
    const one = parseOne(raw, p);
    if (!one.ok) return undefined;
    return Array.from({ length: count }, () => one.value);
  }
  if (!Array.isArray(raw)) {
    c.add(p, `${key} must be a color name or an array of ${count} colors`);
    return undefined;
  }
  if (raw.length !== count) {
    c.add(p, `${key} array length must equal labels length (${count})`);
    return undefined;
  }
  const out: (PlotBarColor | undefined)[] = [];
  let ok = true;
  raw.forEach((entry, i) => {
    const one = parseOne(entry, `${p}[${i}]`);
    if (!one.ok) ok = false;
    else out.push(one.value);
  });
  return ok && out.length === count ? out : undefined;
}

function parsePlotBarTextures(
  raw: unknown,
  key: string,
  count: number,
  path: string,
  c: Collector,
): (FillTexture | undefined)[] | undefined {
  if (raw === undefined) return undefined;
  const p = `${path}.${key}`;
  const parseOne = (value: unknown, vp: string): FillTexture | undefined => {
    if (typeof value === "string" && (FILL_TEXTURES as readonly string[]).includes(value)) return value as FillTexture;
    c.add(vp, `texture must be one of ${FILL_TEXTURES.join(" / ")}`);
    return undefined;
  };
  if (typeof raw === "string") {
    const one = parseOne(raw, p);
    if (one === undefined) return undefined;
    return Array.from({ length: count }, () => one);
  }
  if (!Array.isArray(raw)) {
    c.add(p, `${key} must be a texture name or an array of ${count} textures`);
    return undefined;
  }
  if (raw.length !== count) {
    c.add(p, `${key} array length must equal labels length (${count})`);
    return undefined;
  }
  const out: (FillTexture | undefined)[] = [];
  let ok = true;
  raw.forEach((entry, i) => {
    const one = parseOne(entry, `${p}[${i}]`);
    if (one === undefined) ok = false;
    else out.push(one);
  });
  return ok && out.length === count ? out : undefined;
}

function parsePlot(raw: Rec, path: string, c: Collector): PlotSpec | null {
  const style = c.style<PlotStyle>(raw, path, PLOT_STYLES, "frame");
  const kindRaw = raw.kind ?? "line";
  if (
    kindRaw !== "line" &&
    kindRaw !== "scatter" &&
    kindRaw !== "function" &&
    kindRaw !== "histogram" &&
    kindRaw !== "box" &&
    kindRaw !== "bar"
  ) {
    c.add(`${path}.kind`, "kind must be line / scatter / function / histogram / box / bar");
    return null;
  }
  const kind = kindRaw as PlotKind;
  const heightRaw = raw.height ?? 10;
  if (!Number.isInteger(heightRaw) || (heightRaw as number) < 6 || (heightRaw as number) > 18) {
    c.add(`${path}.height`, "height must be an integer from 6 to 18");
    return null;
  }
  const scaleOf = (key: "xScale" | "yScale"): PlotScale => {
    const value = raw[key];
    if (value === undefined) return "linear";
    if (value === "linear" || value === "log") return value;
    c.add(`${path}.${key}`, `${key} must be linear or log`);
    return "linear";
  };
  const xScale = scaleOf("xScale");
  const yScale = scaleOf("yScale");
  const xRange = c.optionalPair(raw, "xRange", path, true);
  const yRange = c.optionalPair(raw, "yRange", path, true);
  if (xScale === "log" && xRange && !(xRange[0] > 0)) c.add(`${path}.xRange`, "Log x axis requires xRange values greater than 0");
  if (yScale === "log" && yRange && !(yRange[0] > 0)) c.add(`${path}.yRange`, "Log y axis requires yRange values greater than 0");

  const series: PlotSeries[] = [];
  let expr: string | undefined;
  let anyHistogram = false;
  let anyPoint = false;
  let labels: string[] | undefined;
  let barColors: (PlotBarColor | undefined)[] | undefined;
  let barTextures: (FillTexture | undefined)[] | undefined;
  if (kind !== "bar") {
    if (raw.labels !== undefined) c.add(`${path}.labels`, "Only bar plots accept labels");
    if (raw.colors !== undefined) c.add(`${path}.colors`, "Only bar plots accept colors");
    if (raw.textures !== undefined) c.add(`${path}.textures`, "Only bar plots accept textures");
    if (raw.showValues !== undefined) c.add(`${path}.showValues`, "Only bar plots accept showValues");
  }

  if (kind === "bar") {
    if (raw.expr !== undefined) {
      c.add(`${path}.expr`, "Bar plots use labels and series values instead of expr");
      return null;
    }
    if (raw.bins !== undefined) {
      c.add(`${path}.bins`, "Bar plots do not accept bins");
      return null;
    }
    if (xRange !== undefined) {
      c.add(`${path}.xRange`, "Bar plots use category labels and do not accept xRange");
      return null;
    }
    if (xScale !== "linear") {
      c.add(`${path}.xScale`, "Bar plots use a linear category axis; xScale must be linear");
      return null;
    }
    if (yScale !== "linear") {
      c.add(`${path}.yScale`, "Bar plots require yScale to be linear");
      return null;
    }
    const labelsRaw = raw.labels;
    if (!Array.isArray(labelsRaw) || labelsRaw.length < 1 || labelsRaw.length > 40) {
      c.add(`${path}.labels`, "Bar plots require labels: an array of 1–40 strings");
      return null;
    }
    const parsedLabels: string[] = [];
    labelsRaw.forEach((label, i) => {
      if (typeof label !== "string") c.add(`${path}.labels[${i}]`, "Must be a string");
      else if (label.length > 60) c.add(`${path}.labels[${i}]`, "String too long (max 60 characters)");
      else parsedLabels.push(label);
    });
    if (parsedLabels.length !== labelsRaw.length) return null;
    labels = parsedLabels;
    barColors = parsePlotBarColors(raw.colors, "colors", parsedLabels.length, path, c);
    if (raw.colors !== undefined && !barColors) return null;
    barTextures = parsePlotBarTextures(raw.textures, "textures", parsedLabels.length, path, c);
    if (raw.textures !== undefined && !barTextures) return null;

    const seriesRaw = raw.series;
    if (!Array.isArray(seriesRaw) || seriesRaw.length < 1 || seriesRaw.length > 6) {
      c.add(`${path}.series`, "Bar plots require series: an array of 1–6 items");
      return null;
    }
    let ok = true;
    seriesRaw.forEach((entry, si) => {
      const p = `${path}.series[${si}]`;
      if (!isRecord(entry)) {
        c.add(p, "Must be a {name?, values, colors?, textures?} object");
        ok = false;
        return;
      }
      if (entry.kind !== undefined && entry.kind !== "bar") {
        c.add(`${p}.kind`, "Bar plots do not support per-series kind overrides");
        ok = false;
        return;
      }
      if (entry.points !== undefined || entry.xerr !== undefined || entry.yerr !== undefined) {
        c.add(p, "Bar series use values, not points / xerr / yerr");
        ok = false;
        return;
      }
      if (entry.edges !== undefined || entry.binErrors !== undefined || entry.step !== undefined || entry.marker !== undefined) {
        c.add(p, "Bar series use values / colors / textures only");
        ok = false;
        return;
      }
      const name = c.string(entry, "name", p, false, 40);
      const valuesRaw = entry.values;
      if (!Array.isArray(valuesRaw) || valuesRaw.length !== parsedLabels.length) {
        c.add(`${p}.values`, `values length must equal labels length (${parsedLabels.length})`);
        ok = false;
        return;
      }
      const values: (number | null)[] = [];
      valuesRaw.forEach((value, vi) => {
        if (value === null || isFiniteNumber(value)) values.push(value);
        else c.add(`${p}.values[${vi}]`, "Must be a finite number or null");
      });
      if (values.length !== valuesRaw.length) {
        ok = false;
        return;
      }
      const seriesColors = parsePlotBarColors(entry.colors, "colors", parsedLabels.length, p, c);
      if (entry.colors !== undefined && !seriesColors) {
        ok = false;
        return;
      }
      const seriesTextures = parsePlotBarTextures(entry.textures, "textures", parsedLabels.length, p, c);
      if (entry.textures !== undefined && !seriesTextures) {
        ok = false;
        return;
      }
      series.push({
        name,
        kind: "bar",
        points: [],
        values: [],
        step: false,
        barValues: values,
        barColors: seriesColors,
        barTextures: seriesTextures,
      });
    });
    if (!ok || series.length !== seriesRaw.length) return null;
  } else if (kind === "function") {
    expr = c.string(raw, "expr", path, true, 200);
    if (expr === undefined) return null;
    if (raw.series !== undefined) {
      c.add(`${path}.series`, "Function plots use expr instead of series");
      return null;
    }
    if (!xRange) c.add(`${path}.xRange`, "Function plots require xRange");
    if (!yRange) c.add(`${path}.yRange`, "Function plots require yRange");
    if (!xRange || !yRange) return null;
    if (xScale === "log" && !(xRange[0] > 0)) return null;
    if (yScale === "log" && !(yRange[0] > 0)) return null;
    try {
      compileExpression(expr);
    } catch (error) {
      c.add(`${path}.expr`, error instanceof Error ? error.message : "Invalid expression");
      return null;
    }
    series.push({ name: `y = ${expr}`, kind: "function", points: [], values: [], step: false });
    if (raw.bins !== undefined) {
      c.add(`${path}.bins`, "Only histogram accepts bins");
      return null;
    }
  } else if (kind === "box") {
    if (raw.yRange !== undefined) {
      c.add(`${path}.yRange`, "Box plots do not accept yRange");
      return null;
    }
    if (raw.bins !== undefined) {
      c.add(`${path}.bins`, "Box plots do not accept bins");
      return null;
    }
    const seriesRaw = raw.series;
    if (!Array.isArray(seriesRaw) || seriesRaw.length < 1 || seriesRaw.length > 8) {
      c.add(`${path}.series`, "box requires 1–8 series");
      return null;
    }
    let ok = true;
    seriesRaw.forEach((entry, si) => {
      const p = `${path}.series[${si}]`;
      if (!isRecord(entry)) {
        c.add(p, "Must be a {name?, box} object");
        ok = false;
        return;
      }
      if (entry.kind !== undefined) {
        c.add(`${p}.kind`, "Box plots do not support per-series kind overrides");
        ok = false;
      }
      const name = c.string(entry, "name", p, false, 40);
      const box = parseBoxStats(entry.box, `${p}.box`, c);
      if (!box) {
        ok = false;
        return;
      }
      if (xScale === "log") {
        const all = [box.min, box.q1, box.median, box.q3, box.max, ...box.outliers];
        if (all.some((v) => !(v > 0))) {
          c.add(`${p}.box`, "Log x axis requires all box plot values to be greater than 0");
          ok = false;
          return;
        }
      }
      series.push({ name, kind: "box", points: [], values: [], step: false, box });
    });
    if (!ok) return null;
  } else {
    const seriesRaw = raw.series;
    if (!Array.isArray(seriesRaw) || seriesRaw.length < 1 || seriesRaw.length > 6) {
      c.add(`${path}.series`, "series must be an array of 1–6 items");
      return null;
    }
    const parsedSeries: PlotSeries[] = [];
    let pointCount = 0;
    let ok = true;
    seriesRaw.forEach((entry, si) => {
      const p = `${path}.series[${si}]`;
      if (!isRecord(entry)) {
        c.add(p, "Must be a series object");
        ok = false;
        return;
      }
      const name = c.string(entry, "name", p, false, 40);
      const kindEntry = entry.kind ?? kind;
      if (kindEntry !== "line" && kindEntry !== "scatter" && kindEntry !== "histogram") {
        c.add(`${p}.kind`, "Series kind must be line / scatter / histogram");
        ok = false;
        return;
      }
      if (kindEntry === "histogram") {
        anyHistogram = true;
        if (entry.points !== undefined || entry.xerr !== undefined || entry.yerr !== undefined) {
          c.add(p, "Histogram series use values / edges / binErrors, not points / xerr / yerr");
          ok = false;
          return;
        }
        const valuesRaw = entry.values;
        if (!Array.isArray(valuesRaw) || valuesRaw.length < 1) {
          c.add(`${p}.values`, "Histogram requires a non-empty values array");
          ok = false;
          return;
        }
        const values: number[] = [];
        valuesRaw.forEach((value, vi) => {
          if (isFiniteNumber(value)) {
            if (xScale === "log" && !(value > 0)) c.add(`${p}.values[${vi}]`, "Log x axis requires histogram samples greater than 0");
            else values.push(value);
          } else c.add(`${p}.values[${vi}]`, "Must be a finite number");
        });
        if (values.length !== valuesRaw.length) {
          ok = false;
          return;
        }
        let edges: number[] | undefined;
        if (entry.edges !== undefined) {
          if (!Array.isArray(entry.edges) || entry.edges.length < 2 || entry.edges.length > DEFAULT_LIMITS.maxBins + 1) {
            c.add(`${p}.edges`, `edges must be an array of 2–${DEFAULT_LIMITS.maxBins + 1} numbers`);
            ok = false;
            return;
          }
          const parsedEdges: number[] = [];
          let edgeOk = true;
          entry.edges.forEach((value, ei) => {
            if (!isFiniteNumber(value)) {
              c.add(`${p}.edges[${ei}]`, "Must be a finite number");
              edgeOk = false;
            } else if (xScale === "log" && !(value > 0)) {
              c.add(`${p}.edges[${ei}]`, "Log x axis requires bin edges greater than 0");
              edgeOk = false;
            } else {
              if (ei > 0 && parsedEdges.length === ei && !(value > parsedEdges[ei - 1])) {
                c.add(`${p}.edges[${ei}]`, "edges must be strictly increasing");
                edgeOk = false;
              }
              parsedEdges.push(value);
            }
          });
          if (!edgeOk) {
            ok = false;
            return;
          }
          edges = parsedEdges;
        }
        const step = c.boolean(entry, "step", p, false);
        const binCount = edges ? edges.length - 1 : ((raw.bins as number | undefined) ?? 10);
        const binErrors = parseErrorArray(entry, "binErrors", p, binCount, c);
        if (entry.binErrors !== undefined && !binErrors) {
          ok = false;
          return;
        }
        if (entry.xerr !== undefined || entry.yerr !== undefined) {
          c.add(p, "Use binErrors for histogram error bars");
          ok = false;
          return;
        }
        pointCount += values.length;
        parsedSeries.push({ name, kind: "histogram", points: [], values, edges, binErrors, step });
      } else {
        anyPoint = true;
        if (entry.values !== undefined || entry.edges !== undefined || entry.binErrors !== undefined || entry.step !== undefined) {
          c.add(p, `${kindEntry} series use points / xerr / yerr, not values / edges / binErrors / step`);
          ok = false;
          return;
        }
        const pointsRaw = entry.points;
        if (!Array.isArray(pointsRaw) || pointsRaw.length < 1) {
          c.add(`${p}.points`, "Requires a non-empty points array of [x, y] pairs");
          ok = false;
          return;
        }
        const points: [number, number][] = [];
        pointsRaw.forEach((point, pi) => {
          if (!Array.isArray(point) || point.length !== 2 || !isFiniteNumber(point[0]) || !isFiniteNumber(point[1])) {
            c.add(`${p}.points[${pi}]`, "Must be an array of two finite numbers [x, y]");
            ok = false;
            return;
          }
          if (xScale === "log" && !(point[0] > 0)) {
            c.add(`${p}.points[${pi}]`, "Log x axis requires x greater than 0");
            ok = false;
            return;
          }
          if (yScale === "log" && !(point[1] > 0)) {
            c.add(`${p}.points[${pi}]`, "Log y axis requires y greater than 0");
            ok = false;
            return;
          }
          points.push([point[0], point[1]]);
        });
        if (points.length !== pointsRaw.length) {
          ok = false;
          return;
        }
        const xerr = parseErrorArray(entry, "xerr", p, points.length, c);
        const yerr = parseErrorArray(entry, "yerr", p, points.length, c);
        if ((entry.xerr !== undefined && !xerr) || (entry.yerr !== undefined && !yerr)) {
          ok = false;
          return;
        }
        let marker: string | undefined;
        if (entry.marker !== undefined) {
          if (kindEntry !== "scatter") {
            c.add(`${p}.marker`, "marker is only allowed on scatter series");
            ok = false;
            return;
          }
          if (typeof entry.marker !== "string" || !entry.marker.trim()) {
            c.add(`${p}.marker`, "marker must be one single-width Unicode character, e.g. ● ▲ ■ + × o *");
            ok = false;
            return;
          }
          const glyph = entry.marker.trim();
          const glyphs = Array.from(glyph);
          if (glyphs.length !== 1 || textWidth(glyph) !== 1) {
            c.add(`${p}.marker`, "marker must be one single-width Unicode character (e.g. ● ▲ ■ + × o * # @); wide or multi-character strings are not allowed");
            ok = false;
            return;
          }
          marker = glyph;
        }
        pointCount += points.length;
        parsedSeries.push({ name, kind: kindEntry, points, values: [], xerr, yerr, step: false, marker });
      }
    });
    if (!ok || parsedSeries.length !== seriesRaw.length) return null;
    if (pointCount > DEFAULT_LIMITS.maxPoints) {
      c.add(`${path}.series`, `Total data points cannot exceed ${DEFAULT_LIMITS.maxPoints}`);
      return null;
    }
    series.push(...parsedSeries);
    if (raw.bins !== undefined) {
      if (!Number.isInteger(raw.bins) || (raw.bins as number) < 2 || (raw.bins as number) > DEFAULT_LIMITS.maxBins) {
        c.add(`${path}.bins`, `bins must be an integer from 2 to ${DEFAULT_LIMITS.maxBins}`);
        return null;
      }
      if (!anyHistogram) {
        c.add(`${path}.bins`, "Only histogram accepts bins");
        return null;
      }
    }
    if (kind === "histogram" && !anyPoint && xRange !== undefined) {
      c.add(`${path}.xRange`, "Pure histograms compute their bin range from data and do not accept xRange");
      return null;
    }
  }

  // Reference lines.
  const refs: ReferenceLine[] = [];
  if (raw.refs !== undefined) {
    if (!Array.isArray(raw.refs) || raw.refs.length > 12) {
      c.add(`${path}.refs`, "refs must be an array of at most 12 items");
      return null;
    }
    let ok = true;
    raw.refs.forEach((entry, i) => {
      const p = `${path}.refs[${i}]`;
      if (!isRecord(entry)) {
        c.add(p, "Must be a {axis, value, label?, line?, color?} object");
        ok = false;
        return;
      }
      if (entry.axis !== "x" && entry.axis !== "y") {
        c.add(`${p}.axis`, "axis must be x or y");
        ok = false;
        return;
      }
      if (!isFiniteNumber(entry.value)) {
        c.add(`${p}.value`, "Must be a finite number");
        ok = false;
        return;
      }
      if (entry.axis === "x" && xScale === "log" && !(entry.value > 0)) {
        c.add(`${p}.value`, "Reference lines on a log x axis must be greater than 0");
        ok = false;
        return;
      }
      if (entry.axis === "y" && yScale === "log" && !(entry.value > 0)) {
        c.add(`${p}.value`, "Reference lines on a log y axis must be greater than 0");
        ok = false;
        return;
      }
      const lineRaw = entry.line ?? "dashed";
      if (lineRaw !== "solid" && lineRaw !== "dashed" && lineRaw !== "dotted") {
        c.add(`${p}.line`, "line must be solid / dashed / dotted");
        ok = false;
        return;
      }
      const colorRaw = entry.color ?? "warning";
      const ansiColor = typeof colorRaw === "string" ? normalizeAnsiToken(colorRaw.trim().toLowerCase()) : undefined;
      if (typeof colorRaw !== "string" || (!(REF_COLORS as readonly string[]).includes(colorRaw) && !ansiColor)) {
        c.add(`${p}.color`, `color must be one of ${REF_COLORS.join(" / ")}, or a terminal colour ansi:red / ansi:bright-blue / ansi:0..15`);
        ok = false;
        return;
      }
      const label = c.string(entry, "label", p, false, 40);
      refs.push({ axis: entry.axis, value: entry.value, label, line: lineRaw, color: (ansiColor ?? colorRaw) as RefColor });
    });
    if (!ok) return null;
  }

  // Free-standing text annotations at data coordinates.
  const annotations: PlotAnnotation[] = [];
  if (raw.annotations !== undefined) {
    if (!Array.isArray(raw.annotations) || raw.annotations.length > 20) {
      c.add(`${path}.annotations`, "annotations must be an array of at most 20 items");
      return null;
    }
    let ok = true;
    raw.annotations.forEach((entry, i) => {
      const p = `${path}.annotations[${i}]`;
      if (!isRecord(entry)) {
        c.add(p, "Must be a {x, y, text} object");
        ok = false;
        return;
      }
      if (!isFiniteNumber(entry.x) || !isFiniteNumber(entry.y)) {
        c.add(p, "x and y must be finite numbers");
        ok = false;
        return;
      }
      if ((xScale === "log" && !(entry.x > 0)) || (yScale === "log" && !(entry.y > 0))) {
        c.add(p, "Annotation coordinates on log axes must be greater than 0");
        ok = false;
        return;
      }
      const text = c.string(entry, "text", p, true, 80);
      if (text === undefined) {
        ok = false;
        return;
      }
      annotations.push({ x: entry.x, y: entry.y, text });
    });
    if (!ok) return null;
  }

  if (c.errors.length > 0) return null;
  const bins = raw.bins !== undefined ? (raw.bins as number) : anyHistogram ? 10 : undefined;
  return {
    type: "plot",
    style,
    title: c.string(raw, "title", path),
    kind,
    series,
    expr,
    xRange,
    yRange,
    bins,
    xLabel: c.string(raw, "xLabel", path, false, 32),
    yLabel: c.string(raw, "yLabel", path, false, 32),
    xScale,
    yScale,
    refs,
    annotations,
    height: heightRaw as number,
    showLegend: c.boolean(raw, "showLegend", path, true),
    showValues: c.boolean(raw, "showValues", path, true),
    labels,
    barColors,
    barTextures,
  };
}

function parseMatrix(raw: Rec, path: string, c: Collector): MatrixSpec | null {
  const style = c.style<MatrixStyle>(raw, path, MATRIX_STYLES, "solid");
  const colsRaw = raw.cols;
  const rowsRaw = raw.rows;
  if (!Array.isArray(colsRaw) || colsRaw.length < 1 || colsRaw.length > 40) {
    c.add(`${path}.cols`, "cols must be an array of 1–40 strings");
    return null;
  }
  if (!Array.isArray(rowsRaw) || rowsRaw.length < 1 || rowsRaw.length > 40) {
    c.add(`${path}.rows`, "rows must be an array of 1–40 strings");
    return null;
  }
  if (colsRaw.length * rowsRaw.length > DEFAULT_LIMITS.maxMatrixCells) {
    c.add(`${path}`, `Matrix cell count cannot exceed ${DEFAULT_LIMITS.maxMatrixCells}`);
    return null;
  }
  const cols: string[] = [];
  const rows: string[] = [];
  colsRaw.forEach((col, i) => {
    if (typeof col !== "string") c.add(`${path}.cols[${i}]`, "Must be a string");
    else if (col.length > 40) c.add(`${path}.cols[${i}]`, "String too long (max 40 characters)");
    else cols.push(col);
  });
  rowsRaw.forEach((row, i) => {
    if (typeof row !== "string") c.add(`${path}.rows[${i}]`, "Must be a string");
    else if (row.length > 40) c.add(`${path}.rows[${i}]`, "String too long (max 40 characters)");
    else rows.push(row);
  });
  if (cols.length !== colsRaw.length || rows.length !== rowsRaw.length) return null;

  const valuesRaw = raw.values;
  if (!Array.isArray(valuesRaw) || valuesRaw.length !== rows.length) {
    c.add(`${path}.values`, `values must have ${rows.length} rows`);
    return null;
  }
  const values: (number | null)[][] = [];
  let ok = true;
  valuesRaw.forEach((rowRaw, ri) => {
    if (!Array.isArray(rowRaw) || rowRaw.length !== cols.length) {
      c.add(`${path}.values[${ri}]`, `Each row must have ${cols.length} values`);
      ok = false;
      return;
    }
    const row: (number | null)[] = [];
    rowRaw.forEach((value, ci) => {
      if (value === null) row.push(null);
      else if (isFiniteNumber(value)) row.push(value);
      else {
        c.add(`${path}.values[${ri}][${ci}]`, "Must be a finite number or null");
        ok = false;
      }
    });
    values.push(row);
  });
  if (!ok) return null;
  const min = c.finite(raw, "min", path);
  const max = c.finite(raw, "max", path);
  if (min !== undefined && max !== undefined && min >= max) {
    c.add(`${path}`, "min must be less than max");
    return null;
  }
  return {
    type: "matrix",
    style,
    title: c.string(raw, "title", path),
    rows,
    cols,
    values,
    showValues: c.boolean(raw, "showValues", path, true),
    min,
    max,
    unit: c.string(raw, "unit", path, false, 16),
  };
}

function parseTimeline(raw: Rec, path: string, c: Collector): TimelineSpec | null {
  const style = c.style<TimelineStyle>(raw, path, TIMELINE_STYLES, "horizontal");
  const itemsRaw = raw.items;
  if (!Array.isArray(itemsRaw) || itemsRaw.length < 1 || itemsRaw.length > DEFAULT_LIMITS.maxTimelineItems) {
    c.add(`${path}.items`, `items must be an array of 1–${DEFAULT_LIMITS.maxTimelineItems} items`);
    return null;
  }
  const items: TimelineItem[] = [];
  let ok = true;
  itemsRaw.forEach((entry, i) => {
    const p = `${path}.items[${i}]`;
    if (!isRecord(entry)) {
      c.add(p, "Must be a timeline item object");
      ok = false;
      return;
    }
    const kindRaw = entry.kind ?? "event";
    if (kindRaw !== "interval" && kindRaw !== "milestone" && kindRaw !== "event") {
      c.add(`${p}.kind`, "kind must be interval / milestone / event");
      ok = false;
      return;
    }
    const label = c.string(entry, "label", p, true, 60);
    if (label === undefined) {
      ok = false;
      return;
    }
    const hollow = c.boolean(entry, "hollow", p, false);
    if (kindRaw === "interval") {
      const start = entry.start;
      const end = entry.end;
      if (!isFiniteNumber(start) || !isFiniteNumber(end)) {
        c.add(p, "interval requires finite start and end numbers");
        ok = false;
        return;
      }
      if (!(end > start)) {
        c.add(`${p}.end`, "interval requires end > start");
        ok = false;
        return;
      }
      items.push({ kind: "interval", label, start, end, hollow });
    } else {
      const at = entry.at;
      if (!isFiniteNumber(at)) {
        c.add(`${p}.at`, `${kindRaw} requires a finite at number`);
        ok = false;
        return;
      }
      items.push({ kind: kindRaw, label, at, hollow });
    }
  });
  if (!ok || items.length !== itemsRaw.length || c.errors.length > 0) return null;
  return {
    type: "timeline",
    style,
    title: c.string(raw, "title", path),
    items,
    unit: c.string(raw, "unit", path, false, 16),
  };
}

function parseSvgComponent(raw: Rec, path: string, c: Collector): SvgSpec | null {
  if (raw.style !== undefined) {
    c.add(`${path}.style`, "svg has no style variants; adjust the SVG itself");
    return null;
  }
  if (raw.svg !== undefined && raw.src !== undefined) {
    c.add(`${path}.svg`, "Provide either svg or src, not both: inline SVG or an imported .svg file");
    return null;
  }
  let svg: string | undefined;
  let src: string | undefined;
  if (raw.src !== undefined) {
    if (typeof raw.src !== "string" || !raw.src.trim()) {
      c.add(`${path}.src`, "src must be a file path ending in .svg");
      return null;
    }
    const clean = raw.src.trim();
    if (clean.length > 300 || /[\u0000-\u001F\u007F]/.test(clean)) {
      c.add(`${path}.src`, "src path is too long or contains control characters");
      return null;
    }
    if (!/\.svg$/i.test(clean)) {
      c.add(`${path}.src`, "src must point to an .svg file");
      return null;
    }
    if (!clean.startsWith("/") && clean.split(/[\\/]/).includes("..")) {
      c.add(`${path}.src`, "Relative paths cannot contain .. (keep SVG files inside the project directory, or use an absolute path)");
      return null;
    }
    src = clean;
  } else {
    svg = c.string(raw, "svg", path, true, DEFAULT_LIMITS.maxSvgChars);
    if (svg === undefined) return null;
    try {
      parseSvgMarkup(svg);
    } catch (error) {
      c.add(`${path}.svg`, error instanceof Error ? error.message : "SVG parsing failed");
      return null;
    }
  }
  let cols: number | undefined;
  if (raw.cols !== undefined) {
    if (!Number.isInteger(raw.cols) || (raw.cols as number) < 8 || (raw.cols as number) > 120) {
      c.add(`${path}.cols`, "cols must be an integer from 8 to 120");
      return null;
    }
    cols = raw.cols as number;
  }
  let height: number | undefined;
  if (raw.height !== undefined) {
    if (!Number.isInteger(raw.height) || (raw.height as number) < 4 || (raw.height as number) > 80) {
      c.add(`${path}.height`, "height must be an integer from 4 to 80");
      return null;
    }
    height = raw.height as number;
  }
  const textureRaw = raw.texture ?? "density";
  if (typeof textureRaw !== "string" || !(SVG_TEXTURES as readonly string[]).includes(textureRaw)) {
    c.add(`${path}.texture`, `texture must be one of ${SVG_TEXTURES.join(" / ")}`);
    return null;
  }
  return {
    type: "svg",
    title: c.string(raw, "title", path),
    svg,
    src,
    cols,
    height,
    texture: textureRaw as SvgTexture,
  };
}

export function parseComponent(value: unknown, path: string, c: Collector): VizComponent | null {
  if (!isRecord(value)) {
    c.add(path, "Component must be an object");
    return null;
  }
  const type = value.type;
  if (typeof type !== "string" || !(COMPONENT_TYPES as readonly string[]).includes(type)) {
    c.add(`${path}.type`, `type must be one of ${COMPONENT_TYPES.join(" / ")}`);
    return null;
  }
  switch (type) {
    case "composition":
      return parseComposition(value, path, c);
    case "bar":
      return parseBar(value, path, c);
    case "sparkline":
      return parseSparkline(value, path, c);
    case "plot":
      return parsePlot(value, path, c);
    case "matrix":
      return parseMatrix(value, path, c);
    case "timeline":
      return parseTimeline(value, path, c);
    case "svg":
      return parseSvgComponent(value, path, c);
    case "math":
      return parseMath(value, path, c);
    default:
      c.add(`${path}.type`, "Unknown component type");
      return null;
  }
}

/** Validate and normalize a parsed JSON value. */
export function parseVizValue(value: unknown): ParseResult {
  const c = new Collector();
  if (!isRecord(value)) {
    c.add("$", "A visualization document must be a JSON object");
    return { ok: false, doc: null, errors: c.errors };
  }

  let root: Rec;
  let rawItems: unknown[];
  let shorthand = false;
  if (typeof value.type === "string") {
    // Shorthand: a single component object is a one-item document. This is checked
    // before `items` so timeline components (which own an `items` array) also work.
    root = {};
    rawItems = [value];
    shorthand = true;
  } else if (Array.isArray(value.items)) {
    root = value;
    const version = value.v ?? 1;
    if (version !== 1) {
      c.add("$.v", `Unsupported DSL version ${String(version)}; only v: 1 is supported`);
      return { ok: false, doc: null, errors: c.errors };
    }
    rawItems = value.items;
  } else {
    c.add("$", "Expected a {v: 1, items: [...]} document or a single component with type");
    return { ok: false, doc: null, errors: c.errors };
  }

  if (rawItems.length < 1 || rawItems.length > DEFAULT_LIMITS.maxItems) {
    c.add("$.items", `items must contain 1–${DEFAULT_LIMITS.maxItems} components`);
    return { ok: false, doc: null, errors: c.errors };
  }

  const items: VizComponent[] = [];
  rawItems.forEach((item, i) => {
    const parsed = parseComponent(item, shorthand ? "$" : `$.items[${i}]`, c);
    if (parsed) items.push(parsed);
  });
  const title = c.string(root, "title", "$");
  const caption = c.string(root, "caption", "$");
  if (c.errors.length > 0 || items.length !== rawItems.length) {
    return { ok: false, doc: null, errors: c.errors };
  }
  return {
    ok: true,
    doc: { v: 1, title, caption, items },
    errors: [],
  };
}

/** Parse a fenced-code-block body: strict JSON with no comments or trailing commas. */
export function parseVizSource(source: string): ParseResult {
  const text = source.trim();
  if (!text) {
    return { ok: false, doc: null, errors: [{ path: "$", message: "viz block is empty" }] };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "JSON syntax error";
    return { ok: false, doc: null, errors: [{ path: "$", message: `JSON parse failed: ${detail}` }] };
  }
  return parseVizValue(value);
}
