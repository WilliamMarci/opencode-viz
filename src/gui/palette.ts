import { PALETTES } from "../ansi/palette.ts";
import { normalizeAnsiToken, parseAnsiColor, type ColorRole, type ColorToken, type PlotBarColor, type RefColor } from "../core/types.ts";
import type { GuiPalette } from "./host.ts";

export type GuiColorMode = "dark" | "light";

/** Semantic tokens the GUI host resolves against the active app theme. */
export const GUI_THEME_TOKENS: Partial<Record<ColorRole, string>> = {
  text: "text-base",
  muted: "text-weak",
  faint: "text-weaker",
  accent: "accent",
  success: "status-success",
  warning: "status-warning",
  danger: "status-danger",
  info: "status-info",
  axis: "text-weaker",
  grid: "border-weak",
  border: "border-base",
  surface: "surface-1",
  "on-solid": "text-on-accent",
};

/** Vivid 16-colour terminal palettes for explicit `ansi:*` tokens in a GUI. */
export const ANSI_PALETTES: Record<GuiColorMode, readonly string[]> = {
  dark: [
    "#15161e",
    "#f7768e",
    "#9ece6a",
    "#e0af68",
    "#7aa2f7",
    "#bb9af7",
    "#7dcfff",
    "#c0caf5",
    "#565f89",
    "#ff7a93",
    "#b9f27c",
    "#ffd479",
    "#8ab4ff",
    "#d7a6ff",
    "#9fe8ff",
    "#ffffff",
  ],
  light: [
    "#1f2430",
    "#dc2626",
    "#16a34a",
    "#d97706",
    "#2563eb",
    "#9333ea",
    "#0891b2",
    "#4b5563",
    "#9ca3af",
    "#ef4444",
    "#22c55e",
    "#eab308",
    "#3b82f6",
    "#a855f7",
    "#06b6d4",
    "#111827",
  ],
};

/** Dark-scheme default kept as a named export for tests and fallbacks. */
export const ANSI_HEX = ANSI_PALETTES.dark;

function ansiColor(token: string | undefined, palette: GuiPalette): string | undefined {
  const index = ansiIndex(token ?? "");
  if (index === undefined) return undefined;
  return palette[`ansi:${index}`] ?? ANSI_HEX[index];
}

const REF_ROLE: Record<string, ColorRole> = {
  accent: "accent",
  muted: "muted",
  warning: "warning",
  danger: "danger",
  success: "success",
  info: "info",
  blue: "series-0",
  green: "series-1",
  amber: "series-2",
  red: "series-3",
  violet: "series-4",
  cyan: "series-5",
};

/** Base GUI palette for a scheme. Series and heat ramps follow the shared palette seeds. */
export function createGuiPalette(mode: GuiColorMode, resolveTheme?: (token: string) => string | undefined): GuiPalette {
  const seed = PALETTES[mode === "light" ? "paper" : "midnight"];
  const palette: GuiPalette = { ...seed };
  ANSI_PALETTES[mode].forEach((color, index) => {
    palette[`ansi:${index}`] = color;
  });
  if (resolveTheme) {
    for (const [role, token] of Object.entries(GUI_THEME_TOKENS)) {
      if (!token) continue;
      try {
        const value = resolveTheme(token);
        if (typeof value === "string" && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value)) {
          palette[role] = value;
        }
      } catch {
        // Keep the fallback palette when a host token cannot be resolved.
      }
    }
  }
  return palette;
}

function normalizeHexString(value: string): string | undefined {
  if (!value.startsWith("#")) return undefined;
  const body = value.slice(1);
  if (/^[0-9a-fA-F]{3}$/.test(body)) {
    return `#${body
      .split("")
      .map((ch) => ch + ch)
      .join("")
      .toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(body)) return value.toLowerCase();
  if (/^[0-9a-fA-F]{8}$/.test(body)) return value.toLowerCase();
  return undefined;
}

function ansiIndex(token: string): number | undefined {
  const normalized = normalizeAnsiToken(token);
  return parseAnsiColor(normalized);
}

/** Resolve any DSL colour token to a concrete #rrggbb / #rrggbbaa colour. */
export function resolveColor(token: ColorToken | undefined, palette: GuiPalette): string {
  if (!token) return palette.text;
  if (token.startsWith("#")) return normalizeHexString(token) ?? palette.text;
  const ansi = ansiColor(token, palette);
  if (ansi !== undefined) return ansi;
  return palette[token] ?? palette.text;
}

/**
 * Resolve a colour for native UI nodes: semantic roles use host semantic tokens
 * so controls follow the app theme; data roles, ANSI and hex use concrete values.
 */
export function nativeColor(token: ColorToken | undefined, palette: GuiPalette): string {
  if (!token) return "text-base";
  if (token.startsWith("#")) return normalizeHexString(token) ?? palette.text;
  const ansi = ansiColor(token, palette);
  if (ansi !== undefined) return ansi;
  const semantic = GUI_THEME_TOKENS[token as ColorRole];
  if (semantic) return semantic;
  return palette[token] ?? palette.text;
}

/** Reference-line colours accept semantic names, ANSI tokens, or the plot palette aliases. */
export function resolveRefColor(color: RefColor | string, palette: GuiPalette): string {
  const ansi = ansiColor(color, palette);
  if (ansi !== undefined) return ansi;
  const role = REF_ROLE[color];
  if (role) return palette[role] ?? palette.warning;
  return palette.warning;
}

/** Resolve a per-bar plot colour (palette alias, semantic role, ansi:* or #hex). */
export function resolvePlotBarColor(color: PlotBarColor | undefined, fallback: ColorToken, palette: GuiPalette): string {
  if (!color) return resolveColor(fallback, palette);
  if (color.startsWith("#")) return resolveColor(color as ColorToken, palette);
  return resolveRefColor(color as RefColor, palette);
}

export function hexToRgb(color: string): [number, number, number] | undefined {
  const hex = normalizeHexString(color);
  if (!hex) return undefined;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return [r, g, b];
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(color: string): number {
  const rgb = hexToRgb(color);
  if (!rgb) return 0;
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Ink colour for text on a filled swatch (heatmap cells). */
export function readableInk(background: string): "#0b1020" | "#ffffff" {
  return luminance(background) > 0.38 ? "#0b1020" : "#ffffff";
}
