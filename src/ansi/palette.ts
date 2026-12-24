import type { ColorRole } from "../core/types.ts";

export type ThemeName = "midnight" | "paper" | "mono";
export const THEME_NAMES: readonly ThemeName[] = ["midnight", "paper", "mono"];

interface ThemeSeed {
  text: string;
  muted: string;
  faint: string;
  accent: string;
  onSolid: string;
  series: readonly [string, string, string, string, string, string];
  heat: readonly [string, string, string, string, string, string, string, string];
  success: string;
  warning: string;
  danger: string;
  info: string;
  axis: string;
  grid: string;
  border: string;
  surface: string;
}

const MIDNIGHT: ThemeSeed = {
  text: "#d9e0ee",
  muted: "#8d99b3",
  faint: "#5c6982",
  accent: "#7aa2f7",
  onSolid: "#0b1020",
  series: ["#7aa2f7", "#9ece6a", "#e0af68", "#f7768e", "#bb9af7", "#7dcfff"],
  heat: ["#263356", "#2f4a7a", "#3b639e", "#4c81c4", "#63a0e6", "#8bbcf4", "#c0d8ff", "#f3e6b3"],
  success: "#9ece6a",
  warning: "#e0af68",
  danger: "#f7768e",
  info: "#7dcfff",
  axis: "#6f7d99",
  grid: "#33405c",
  border: "#4a5878",
  surface: "#1c2438",
};

const PAPER: ThemeSeed = {
  text: "#263043",
  muted: "#5f6b80",
  faint: "#8a94a6",
  accent: "#2563eb",
  onSolid: "#ffffff",
  series: ["#2563eb", "#15803d", "#c2660c", "#dc2626", "#7c3aed", "#0e7490"],
  heat: ["#e8f0ff", "#c9dcff", "#a5c4fb", "#7ba6f3", "#4f86e4", "#2f67cd", "#1f4da7", "#14337a"],
  success: "#15803d",
  warning: "#c2660c",
  danger: "#dc2626",
  info: "#0e7490",
  axis: "#6b7689",
  grid: "#d5dce8",
  border: "#b8c2d3",
  surface: "#eef2f8",
};

const MONO: ThemeSeed = {
  text: "#d4d4d4",
  muted: "#a3a3a3",
  faint: "#707070",
  accent: "#f0f0f0",
  onSolid: "#101010",
  series: ["#f0f0f0", "#c4c4c4", "#9a9a9a", "#e0e0e0", "#b0b0b0", "#858585"],
  heat: ["#3a3a3a", "#4d4d4d", "#616161", "#7a7a7a", "#969696", "#b3b3b3", "#d0d0d0", "#f2f2f2"],
  success: "#e6e6e6",
  warning: "#c8c8c8",
  danger: "#ffffff",
  info: "#b8b8b8",
  axis: "#8f8f8f",
  grid: "#4a4a4a",
  border: "#777777",
  surface: "#262626",
};

function build(seed: ThemeSeed): Record<ColorRole, string> {
  const palette: Record<string, string> = {
    text: seed.text,
    muted: seed.muted,
    faint: seed.faint,
    accent: seed.accent,
    "on-solid": seed.onSolid,
    axis: seed.axis,
    grid: seed.grid,
    border: seed.border,
    surface: seed.surface,
    success: seed.success,
    warning: seed.warning,
    danger: seed.danger,
    info: seed.info,
  };
  seed.series.forEach((color, i) => (palette[`series-${i}`] = color));
  seed.heat.forEach((color, i) => (palette[`heat-${i}`] = color));
  return palette as Record<ColorRole, string>;
}

export const PALETTES: Record<ThemeName, Record<ColorRole, string>> = {
  midnight: build(MIDNIGHT),
  paper: build(PAPER),
  mono: build(MONO),
};

export function isThemeName(value: string): value is ThemeName {
  return (THEME_NAMES as readonly string[]).includes(value);
}
