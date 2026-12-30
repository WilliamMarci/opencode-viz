export type SvgSizeClass = "small" | "normal" | "large" | "huge";

// Favor normal-size text: small is reserved for truly tiny annotations, while
// the normal band covers most explicit font-size choices around the 0.09 default.
export const SVG_SIZE_SMALL_MAX = 0.05;
export const SVG_SIZE_NORMAL_MAX = 0.18;
export const SVG_SIZE_LARGE_MAX = 0.28;

export function svgSizeClass(ratio: number): SvgSizeClass {
  if (ratio <= SVG_SIZE_SMALL_MAX) return "small";
  if (ratio <= SVG_SIZE_NORMAL_MAX) return "normal";
  if (ratio <= SVG_SIZE_LARGE_MAX) return "large";
  return "huge";
}
