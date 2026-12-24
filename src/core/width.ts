const ANSI_PATTERN =
  /[\u001B\u009B](?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001B]*(?:\u0007|\u001B\\)|[PX^_][^\u001B]*\u001B\\)/g;

/** Remove ANSI escape sequences and terminal control characters from untrusted labels. */
export function sanitizeText(input: string): string {
  return input
    .replace(ANSI_PATTERN, "")
    .replace(/\r\n?/g, " ")
    .replace(/\n/g, " ")
    .replace(/\t/g, "  ")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "");
}

function isZeroWidth(cp: number): boolean {
  return (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x0483 && cp <= 0x0489) ||
    (cp >= 0x0591 && cp <= 0x05bd) ||
    (cp >= 0x0610 && cp <= 0x061a) ||
    (cp >= 0x064b && cp <= 0x065f) ||
    (cp >= 0x0e31 && cp <= 0x0e3a) ||
    (cp >= 0x0e47 && cp <= 0x0e4e) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2064) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    cp === 0xfeff ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  );
}

function isWide(cp: number): boolean {
  return (
    cp >= 0x1100 &&
    (cp <= 0x115f ||
      cp === 0x2329 ||
      cp === 0x232a ||
      (cp >= 0x2e80 && cp <= 0x303e) ||
      (cp >= 0x3041 && cp <= 0x33ff) ||
      (cp >= 0x3400 && cp <= 0x4dbf) ||
      (cp >= 0x4e00 && cp <= 0x9fff) ||
      (cp >= 0xa000 && cp <= 0xa4cf) ||
      (cp >= 0xa960 && cp <= 0xa97f) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe19) ||
      (cp >= 0xfe30 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f300 && cp <= 0x1f64f) ||
      (cp >= 0x1f900 && cp <= 0x1f9ff) ||
      (cp >= 0x1fa70 && cp <= 0x1faff) ||
      (cp >= 0x20000 && cp <= 0x3fffd))
  );
}

export function codePointWidth(cp: number): number {
  if (cp === 0) return 0;
  if (isZeroWidth(cp)) return 0;
  if (isWide(cp)) return 2;
  return 1;
}

export function charWidth(char: string): number {
  const cp = char.codePointAt(0);
  return cp === undefined ? 0 : codePointWidth(cp);
}

export function textWidth(input: string): number {
  let width = 0;
  for (const ch of sanitizeText(input)) width += charWidth(ch);
  return width;
}

/** Truncate to a maximum cell width, appending an ellipsis when there is room. */
export function truncateText(input: string, maxWidth: number, ellipsis = "…"): string {
  const clean = sanitizeText(input);
  if (maxWidth <= 0) return "";
  if (textWidth(clean) <= maxWidth) return clean;
  const ellipsisWidth = textWidth(ellipsis);
  if (maxWidth <= ellipsisWidth) return ellipsis.slice(0, Math.max(0, maxWidth));
  const budget = maxWidth - ellipsisWidth;
  let out = "";
  let used = 0;
  for (const ch of clean) {
    const w = charWidth(ch);
    if (used + w > budget) break;
    out += ch;
    used += w;
  }
  return out + ellipsis;
}

/** Pad or truncate to exactly `width` cells (assuming printable input). */
export function fitText(input: string, width: number, align: "left" | "right" | "center" = "left"): string {
  if (width <= 0) return "";
  const clipped = truncateText(input, width, "");
  const pad = Math.max(0, width - textWidth(clipped));
  if (align === "right") return " ".repeat(pad) + clipped;
  if (align === "center") {
    const left = Math.floor(pad / 2);
    return " ".repeat(left) + clipped + " ".repeat(pad - left);
  }
  return clipped + " ".repeat(pad);
}
