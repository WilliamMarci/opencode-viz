import { bufferToAnsi, type AnsiOptions } from "../ansi/ansi.ts";
import { CellBuffer } from "./buffer.ts";
import { renderBar } from "./components/bar.ts";
import { STYLE } from "./components/common.ts";
import { renderComposition } from "./components/composition.ts";
import { renderMath } from "./components/math.ts";
import { renderMatrix } from "./components/matrix.ts";
import { renderPlot } from "./components/plot.ts";
import { renderSparkline } from "./components/sparkline.ts";
import { renderTimeline } from "./components/timeline.ts";
import { renderSvg } from "./svg/render.ts";
import { parseVizSource, parseVizValue } from "./parse.ts";
import { DEFAULT_LIMITS, type CellStyle, type Diagnostic, type VizComponent, type VizDocument } from "./types.ts";
import { sanitizeText, textWidth } from "./width.ts";

export interface VizRenderOptions {
  /** Target width in terminal cells. */
  width?: number;
  maxHeight?: number;
}

export interface VizRenderResult {
  ok: boolean;
  width: number;
  height: number;
  buffer: CellBuffer;
  errors: Diagnostic[];
  doc?: VizDocument;
}

export function renderComponent(component: VizComponent, width: number): CellBuffer {
  const w = Math.max(1, Math.min(DEFAULT_LIMITS.maxCanvasWidth, Math.floor(width)));
  switch (component.type) {
    case "composition":
      return renderComposition(component, w);
    case "bar":
      return renderBar(component, w);
    case "sparkline":
      return renderSparkline(component, w);
    case "plot":
      return renderPlot(component, w);
    case "matrix":
      return renderMatrix(component, w);
    case "timeline":
      return renderTimeline(component, w);
    case "svg":
      return renderSvg(component, w);
    case "math":
      return renderMath(component, w);
  }
}

/** Hard-wrap arbitrary text to a cell width, preserving all content. */
export function wrapText(input: string, width: number): string[] {
  if (width <= 0) return [];
  const clean = sanitizeText(input);
  if (!clean) return [];
  const lines: string[] = [];
  let current = "";
  let used = 0;
  for (const ch of clean) {
    const w = textWidth(ch);
    if (w === 0) {
      current += ch;
      continue;
    }
    if (used + w > width) {
      lines.push(current);
      current = "";
      used = 0;
      if (ch === " ") continue;
    }
    current += ch;
    used += w;
  }
  if (current.trim().length > 0) lines.push(current);
  return lines;
}

function errorBuffer(errors: readonly Diagnostic[], source: string | undefined, width: number, maxHeight: number): CellBuffer {
  const lines: { text: string; style: CellStyle }[] = [];
  lines.push({ text: "◆ viz · cannot render", style: { fg: "danger", bold: true } });
  for (const error of errors.slice(0, 6)) {
    const prefix = `• ${error.path}: `;
    const wrapped = wrapText(error.message, Math.max(4, width - textWidth(prefix)));
    if (wrapped.length === 0) lines.push({ text: prefix, style: STYLE.text });
    wrapped.forEach((text, i) => {
      lines.push({ text: i === 0 ? prefix + text : " ".repeat(Math.min(width, textWidth(prefix))) + text, style: STYLE.text });
    });
  }
  if (errors.length > 6) lines.push({ text: `… ${errors.length - 6} more errors`, style: STYLE.faint });
  if (source && source.trim()) {
    lines.push({ text: "", style: {} });
    lines.push({ text: "Raw content (fallback)", style: STYLE.faint });
    const sourceLines = source.replace(/\r\n?/g, "\n").split("\n");
    const room = Math.max(0, Math.min(20, maxHeight - lines.length - 2));
    let used = 0;
    let truncated = false;
    outer: for (const line of sourceLines) {
      const wrapped = line.length === 0 ? [""] : wrapText(line, width);
      for (const part of wrapped) {
        if (used >= room) {
          truncated = true;
          break outer;
        }
        lines.push({ text: part, style: STYLE.muted });
        used++;
      }
    }
    if (truncated) lines.push({ text: "…", style: STYLE.faint });
  }
  const height = Math.min(maxHeight, Math.max(1, lines.length));
  const buffer = new CellBuffer(width, height);
  for (let y = 0; y < height; y++) {
    buffer.putText(0, y, lines[y].text, lines[y].style, width);
  }
  return buffer;
}

function normalizeWidth(options: VizRenderOptions): number {
  const raw = Number.isFinite(options.width) ? Math.floor(options.width as number) : 80;
  return Math.max(12, Math.min(DEFAULT_LIMITS.maxCanvasWidth, raw));
}

function renderParsed(doc: VizDocument, width: number, maxHeight: number): CellBuffer {
  const rows: CellBuffer[] = [];

  if (doc.title) {
    const titleRow = new CellBuffer(width, 1);
    titleRow.putText(0, 0, "◆", STYLE.accent, 1);
    titleRow.putText(2, 0, sanitizeText(doc.title), { fg: "text", bold: true }, Math.max(0, width - 2));
    rows.push(titleRow);
  }

  const itemBuffers = doc.items.map((item) => renderComponent(item, width));
  let stack = rows.length > 0 ? CellBuffer.stack(width, [rows[0], ...itemBuffers], 1) : CellBuffer.stack(width, itemBuffers, 1);

  if (doc.caption) {
    const captionLines = wrapText(doc.caption, width).map((line) => {
      const row = new CellBuffer(width, 1);
      row.putText(0, 0, line, STYLE.faint, width);
      return row;
    });
    if (captionLines.length > 0) stack = CellBuffer.stack(width, [stack, ...captionLines], 1);
  }

  if (stack.height > maxHeight) {
    const clipped = new CellBuffer(width, maxHeight);
    for (let y = 0; y < maxHeight; y++) {
      for (let x = 0; x < width; x++) {
        const cell = stack.get(x, y);
        if (cell && !cell.cont) clipped.put(x, y, cell.ch, cell.style);
      }
    }
    const note = new CellBuffer(width, 1);
    note.putText(0, 0, `… content too tall; truncated at ${maxHeight} lines`, STYLE.warning, width);
    clipped.overlay(note, 0, maxHeight - 1);
    return clipped;
  }
  return stack;
}

/** Parse and render a `viz` fenced code block body. Never throws for bad input. */
export function renderViz(source: string, options: VizRenderOptions = {}): VizRenderResult {
  const width = normalizeWidth(options);
  const maxHeight = Math.max(20, Math.floor(options.maxHeight ?? DEFAULT_LIMITS.maxCanvasHeight));
  let parsed;
  try {
    parsed = parseVizSource(source);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown parse error";
    const errors = [{ path: "$", message }];
    return { ok: false, width, height: 0, buffer: errorBuffer(errors, source, width, maxHeight), errors };
  }
  if (!parsed.ok) {
    const buffer = errorBuffer(parsed.errors, source, width, maxHeight);
    return { ok: false, width, height: buffer.height, buffer, errors: parsed.errors };
  }
  try {
    const buffer = renderParsed(parsed.doc, width, maxHeight);
    return {
      ok: true,
      width,
      height: buffer.height,
      buffer,
      errors: [],
      doc: parsed.doc,
    };
  } catch (error) {
    // A rendering bug for one block must degrade to text, never take down the transcript.
    const message = error instanceof Error ? error.message : "Unknown render error";
    const errors = [{ path: "$", message: `Render failed: ${message}` }];
    const buffer = errorBuffer(errors, source, width, maxHeight);
    return { ok: false, width, height: buffer.height, buffer, errors };
  }
}

/** Render an already-parsed value (used by the gallery and tests). */
export function renderVizValue(value: unknown, options: VizRenderOptions = {}): VizRenderResult {
  const width = normalizeWidth(options);
  const maxHeight = Math.max(20, Math.floor(options.maxHeight ?? DEFAULT_LIMITS.maxCanvasHeight));
  const parsed = parseVizValue(value);
  if (!parsed.ok) {
    const buffer = errorBuffer(parsed.errors, JSON.stringify(value, null, 2), width, maxHeight);
    return { ok: false, width, height: buffer.height, buffer, errors: parsed.errors };
  }
  try {
    const buffer = renderParsed(parsed.doc, width, maxHeight);
    return { ok: true, width, height: buffer.height, buffer, errors: [], doc: parsed.doc };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown render error";
    const errors = [{ path: "$", message: `Render failed: ${message}` }];
    const buffer = errorBuffer(errors, JSON.stringify(value, null, 2), width, maxHeight);
    return { ok: false, width, height: buffer.height, buffer, errors };
  }
}

export function renderVizAnsi(source: string, width: number, options: AnsiOptions = {}): string {
  return bufferToAnsi(renderViz(source, { width }).buffer, options);
}
