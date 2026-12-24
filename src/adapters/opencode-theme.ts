import type { ResolvedTheme } from "@opencode/theme/tui";
import { RGBA } from "@opentui/core";
import { PALETTES } from "../ansi/palette.ts";
import type { ColorRole } from "../core/types.ts";

type AnyRecord = Record<string, any>;

/** Accept any OpenTUI-compatible RGBA value, even if two module instances coexist. */
function isRgbaLike(value: unknown): value is RGBA {
  return Boolean(value) && typeof value === "object" && "r" in (value as object) && "g" in (value as object);
}

function luminance(value: RGBA): number {
  const channel = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(value.r) + 0.7152 * channel(value.g) + 0.0722 * channel(value.b);
}

function contrastRatio(a: RGBA, b: RGBA): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function color(value: unknown, fallbackHex: string): RGBA {
  if (isRgbaLike(value)) return value;
  if (typeof value === "string" && value.startsWith("#")) {
    try {
      return RGBA.fromHex(value);
    } catch {
      // fall through to the plugin's palette
    }
  }
  return RGBA.fromHex(fallbackHex);
}

/**
 * Map the renderer's semantic roles onto OpenCode's resolved theme tokens.
 * The fallback palette keeps a chart readable if a future theme lacks a token.
 */
export function mapOpenCodeTheme(theme: ResolvedTheme, mode: "dark" | "light"): Record<ColorRole, RGBA> {
  const t = theme as unknown as AnyRecord;
  const fallback = PALETTES[mode === "light" ? "paper" : "midnight"] as Record<string, string>;
  const accent = t?.hue?.accent ?? {};
  const neutral = t?.hue?.neutral ?? {};
  const out: Record<string, RGBA> = {};

  out.text = color(t?.text?.base, fallback.text);
  out.muted = color(t?.text?.muted, fallback.muted);
  out.faint = color(t?.text?.faint, fallback.faint);
  out.accent = color(t?.text?.action?.primary?.base ?? accent[500], fallback.accent);
  out.success = color(t?.text?.feedback?.success?.base, fallback.success);
  out.warning = color(t?.text?.feedback?.warning?.base, fallback.warning);
  out.danger = color(t?.text?.feedback?.error?.base, fallback.danger);
  out.info = color(t?.text?.feedback?.info?.base, fallback.info);
  out.axis = color(neutral[600] ?? neutral[500] ?? t?.text?.muted, fallback.axis);
  out.grid = color(t?.border?.base, fallback.grid);
  out.border = color(t?.border?.base, fallback.border);
  out.surface = color(t?.background?.raised?.base, fallback.surface);
  out["on-solid"] = color(t?.background?.base, fallback["on-solid"]);

  const categorical: AnyRecord[] = Array.isArray(t?.categorical) ? t.categorical : [];
  for (let i = 0; i < 6; i++) {
    const scale = categorical.length > 0 ? categorical[i % categorical.length] : undefined;
    const token = scale?.[500] ?? scale?.[400] ?? (i === 0 ? (accent[500] ?? accent[400]) : undefined);
    out[`series-${i}`] = color(token, fallback[`series-${i}`]);
  }

  // Heat ramp: always ordered by contrast against the theme background, so the
  // brightest / most salient step is ALWAYS the maximum value (heat-7).
  // This does not rely on hue-step numbering: whichever accent steps contrast most
  // with the background become the high end, in dark and light themes alike.
  const background = color(t?.background?.base, mode === "light" ? "#ffffff" : "#000000");
  const accentCandidates: RGBA[] = [];
  const seen = new Set<string>();
  for (const step of [100, 200, 300, 400, 500, 600, 700, 800, 900]) {
    const token = accent[step];
    if (!isRgbaLike(token)) continue;
    const key = `${token.r},${token.g},${token.b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    accentCandidates.push(token);
  }
  if (accentCandidates.length >= 2) {
    accentCandidates.sort((a, b) => contrastRatio(a, background) - contrastRatio(b, background));
    for (let i = 0; i < 8; i++) {
      const picked = accentCandidates[Math.round((i * (accentCandidates.length - 1)) / 7)];
      out[`heat-${i}`] = picked;
    }
    // Guarantee strict endpoint semantics even if rounding skipped the extremes.
    out["heat-0"] = accentCandidates[0];
    out["heat-7"] = accentCandidates[accentCandidates.length - 1];
  } else {
    for (let i = 0; i < 8; i++) out[`heat-${i}`] = RGBA.fromHex(fallback[`heat-${i}`]);
  }

  return out as Record<ColorRole, RGBA>;
}
