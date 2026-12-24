import { RGBA, StyledText, TextAttributes, type TextChunk } from "@opentui/core";
import type { CellBuffer } from "../core/buffer.ts";
import { normalizeHex, parseAnsiColor, type CellStyle, type ColorRole, type ColorToken } from "../core/types.ts";

function isPlain(style: CellStyle): boolean {
  return style.fg === undefined && style.bg === undefined && !style.bold && !style.dim;
}

function resolveRgba(token: ColorToken, colors: Record<ColorRole, RGBA>): RGBA {
  if (token.startsWith("#")) return RGBA.fromHex(normalizeHex(token) ?? "#d9e0ee");
  const ansi = parseAnsiColor(token);
  // Indexed 0–15 colours stay in the terminal's own palette (OpenTUI emits indexed colour).
  if (ansi !== undefined) return RGBA.fromIndex(ansi);
  return colors[token as ColorRole] ?? colors.text;
}

/**
 * Convert a CellBuffer into an OpenTUI StyledText. One chunk per run of cells with
 * identical style; newlines are plain chunks. Trailing unstyled blanks are dropped
 * so the renderable does not reserve invisible width.
 */
export function bufferToStyledText(buffer: CellBuffer, colors: Record<ColorRole, RGBA>): StyledText {
  const chunks: TextChunk[] = [];
  for (let y = 0; y < buffer.height; y++) {
    if (y > 0) chunks.push({ __isChunk: true, text: "\n" });
    const spans = buffer.spans(y);
    while (spans.length > 0) {
      const last = spans[spans.length - 1];
      if (last.text.trim().length === 0 && isPlain(last.style) && !last.style.bg) spans.pop();
      else break;
    }
    for (const span of spans) {
      if (span.text.length === 0) continue;
      let attributes = 0;
      if (span.style.bold) attributes |= TextAttributes.BOLD;
      if (span.style.dim) attributes |= TextAttributes.DIM;
      const chunk: TextChunk = { __isChunk: true, text: span.text };
      if (span.style.fg) chunk.fg = resolveRgba(span.style.fg, colors);
      if (span.style.bg) chunk.bg = resolveRgba(span.style.bg, colors);
      if (attributes !== 0) chunk.attributes = attributes;
      chunks.push(chunk);
    }
  }
  if (chunks.length === 0) chunks.push({ __isChunk: true, text: " " });
  return new StyledText(chunks);
}
