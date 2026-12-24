import { createInterface } from "node:readline";
import { bufferToAnsi } from "../ansi/ansi.ts";
import { isThemeName, THEME_NAMES, type ThemeName } from "../ansi/palette.ts";
import { renderViz, renderVizValue } from "../core/render.ts";
import { prepareVizSource, resolveSvgValue } from "../svg-import.ts";
import { GALLERY, galleryFor, specFor } from "./fixtures.ts";

export interface BoardCard {
  style: string;
  name: string;
  tagline: string;
  ok: boolean;
  ansi: string;
  plain: string;
  width: number;
  height: number;
  errors: { path: string; message: string }[];
}

export interface BoardResult {
  type: string;
  chart: string;
  blurb: string;
  theme: ThemeName;
  width: number;
  color: boolean;
  cards: BoardCard[];
}

function normalizeTheme(value: unknown): ThemeName {
  return typeof value === "string" && isThemeName(value) ? value : "midnight";
}

function normalizeWidth(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : 40;
  return Math.max(24, Math.min(100, n));
}

export function renderBoard(input: Record<string, unknown>): BoardResult {
  const type = typeof input.type === "string" ? input.type : "bar";
  const chart = galleryFor(type);
  if (!chart) throw new Error(`Unknown chart type: ${type}`);
  const theme = normalizeTheme(input.theme);
  const width = normalizeWidth(input.width);
  const color = input.color !== false;
  const cards: BoardCard[] = chart.variants.map((variant) => {
    const spec = specFor(chart, variant);
    const result = renderVizValue({ v: 1, items: [spec] }, { width });
    return {
      style: variant.style,
      name: variant.name,
      tagline: variant.tagline,
      ok: result.ok,
      ansi: bufferToAnsi(result.buffer, { theme, color }),
      plain: result.buffer.text(),
      width: result.width,
      height: result.height,
      errors: result.errors,
    };
  });
  return { type: chart.type, chart: chart.name, blurb: chart.blurb, theme, width, color, cards };
}

export function renderCustom(input: Record<string, unknown>): {
  ok: boolean;
  ansi: string;
  plain: string;
  width: number;
  height: number;
  errors: { path: string; message: string }[];
} {
  const width = normalizeWidth(input.width);
  const theme = normalizeTheme(input.theme);
  const color = input.color !== false;
  const baseDir = typeof input.baseDir === "string" ? input.baseDir : process.cwd();
  let result;
  try {
    result =
      typeof input.source === "string"
        ? renderViz(prepareVizSource(input.source, baseDir), { width })
        : renderVizValue(resolveSvgValue(input.doc ?? input.source, baseDir), { width });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const plain = `◆ viz · cannot render\n• $: ${message}`;
    return {
      ok: false,
      ansi: plain,
      plain,
      width,
      height: plain.split("\n").length,
      errors: [{ path: "$", message }],
    };
  }
  return {
    ok: result.ok,
    ansi: bufferToAnsi(result.buffer, { theme, color }),
    plain: result.buffer.text(),
    width: result.width,
    height: result.height,
    errors: result.errors,
  };
}

interface WorkerRequest {
  id?: string | number;
  op?: string;
  [key: string]: unknown;
}

function handle(request: WorkerRequest): unknown {
  switch (request.op) {
    case "ping":
      return { ok: true, pong: true };
    case "list":
      return {
        ok: true,
        themes: THEME_NAMES,
        charts: GALLERY.map(({ type, short, name, en, blurb, variants }) => ({
          type,
          short,
          name,
          en,
          blurb,
          variants: variants.map(({ style, name: variantName, tagline, isDefault }) => ({
            style,
            name: variantName,
            tagline,
            isDefault: Boolean(isDefault),
          })),
        })),
      };
    case "board":
      return { ok: true, ...renderBoard(request) };
    case "render":
      return renderCustom(request);
    default:
      return { ok: false, error: `Unknown operation: ${String(request.op)}` };
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"))) {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let request: WorkerRequest = {};
    try {
      request = JSON.parse(line) as WorkerRequest;
      const response = { id: request.id, ...(handle(request) as object) };
      process.stdout.write(JSON.stringify(response) + "\n");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      process.stdout.write(JSON.stringify({ id: request.id, ok: false, error: message }) + "\n");
    }
  });
}
