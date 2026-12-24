import type { CellBuffer, Span } from "../core/buffer.ts";
import { styleKey } from "../core/buffer.ts";
import { normalizeHex, parseAnsiColor, type CellStyle, type ColorRole, type ColorToken } from "../core/types.ts";
import { PALETTES, type ThemeName } from "./palette.ts";

export interface AnsiOptions {
  theme?: ThemeName;
  color?: boolean;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

function resolveToken(token: ColorToken, palette: Record<ColorRole, string>): string {
  if (token.startsWith("#")) return normalizeHex(token) ?? palette.text;
  return palette[token as ColorRole] ?? palette.text;
}

function pushColor(codes: string[], token: ColorToken, background: boolean, palette: Record<ColorRole, string>): void {
  // Terminal palette colours use the native 16-colour SGR codes (30-37/90-97, 40-47/100-107)
  // so they follow the user's terminal theme instead of emitting fixed RGB.
  const ansi = parseAnsiColor(token);
  if (ansi !== undefined) {
    if (background) codes.push(String(ansi < 8 ? 40 + ansi : 100 + (ansi - 8)));
    else codes.push(String(ansi < 8 ? 30 + ansi : 90 + (ansi - 8)));
    return;
  }
  const [r, g, b] = hexToRgb(resolveToken(token, palette));
  codes.push(`${background ? 48 : 38};2;${r};${g};${b}`);
}

function sgr(style: CellStyle, palette: Record<ColorRole, string>, color: boolean): string {
  const codes: string[] = ["0"];
  if (color) {
    if (style.fg) pushColor(codes, style.fg, false, palette);
    if (style.bg) pushColor(codes, style.bg, true, palette);
  }
  if (style.bold) codes.push("1");
  if (style.dim) codes.push("2");
  return `\x1b[${codes.join(";")}m`;
}

/** Whether a span has any visible effect. Background only counts when color is enabled. */
function hasVisibleStyle(style: CellStyle, color: boolean): boolean {
  if (color && style.bg) return true;
  if (color && style.fg) return true;
  return Boolean(style.bold || style.dim);
}

/**
 * Drop trailing blank cells that do not paint anything visible. Spaces with a
 * background color are preserved when color output is enabled, because they fill
 * composition bars. Spaces styled only with a foreground color are discarded.
 */
function trimTrailing(spans: Span[], color: boolean): void {
  while (spans.length > 0) {
    const last = spans[spans.length - 1];
    // Background color makes trailing spaces visible, so keep them in color mode.
    if (color && last.style.bg) break;
    const trimmed = last.text.replace(/ +$/g, "");
    if (trimmed.length > 0) {
      last.text = trimmed;
      break;
    }
    spans.pop();
  }
}

/** Convert a CellBuffer into 24-bit ANSI. With color=false only bold/dim and glyphs remain. */
export function bufferToAnsi(buffer: CellBuffer, options: AnsiOptions = {}): string {
  const theme = options.theme ?? "midnight";
  const palette = PALETTES[theme];
  const color = options.color ?? true;
  const lines: string[] = [];
  for (let y = 0; y < buffer.height; y++) {
    const spans = buffer.spans(y).map((span) => ({ text: span.text, style: span.style }));
    trimTrailing(spans, color);
    let line = "";
    let active = "";
    for (const span of spans) {
      const visible = hasVisibleStyle(span.style, color);
      const key = styleKey(span.style) + (color ? "" : "|nocolor");
      if (visible) {
        if (key !== active) {
          line += sgr(span.style, palette, color);
          active = key;
        }
      } else if (active !== "") {
        line += "\x1b[0m";
        active = "";
      }
      line += span.text;
    }
    if (active !== "") line += "\x1b[0m";
    lines.push(line);
  }
  return lines.join("\n");
}
