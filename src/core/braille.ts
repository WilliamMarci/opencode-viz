import type { ColorToken } from "./types.ts";

const DOT_BITS: readonly (readonly [number, number])[] = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

function bitAt(localX: number, localY: number): number {
  return DOT_BITS[localY]?.[localX] ?? 0;
}

/**
 * A 2x4-dot-per-cell canvas that maps sub-cell geometry to Braille glyphs.
 * Each occupied cell carries the color role of the most recent series drawn there.
 */
export class BrailleCanvas {
  readonly cols: number;
  readonly rows: number;
  private readonly bits: Uint8Array;
  private readonly roles: (ColorToken | undefined)[];

  constructor(cols: number, rows: number) {
    this.cols = Math.max(0, Math.floor(cols));
    this.rows = Math.max(0, Math.floor(rows));
    this.bits = new Uint8Array(this.cols * this.rows);
    this.roles = new Array(this.cols * this.rows).fill(undefined);
  }

  get pixelWidth(): number {
    return this.cols * 2;
  }

  get pixelHeight(): number {
    return this.rows * 4;
  }

  private putDot(px: number, py: number, role: ColorToken, overwriteRole: boolean): void {
    if (px < 0 || py < 0 || px >= this.cols * 2 || py >= this.rows * 4) return;
    const cx = Math.floor(px / 2);
    const cy = Math.floor(py / 4);
    const index = cy * this.cols + cx;
    this.bits[index] |= bitAt(px % 2, py % 4);
    if (overwriteRole || this.roles[index] === undefined) this.roles[index] = role;
  }

  plot(px: number, py: number, role: ColorToken, options: { thick?: boolean; overwriteRole?: boolean; onlyEmpty?: boolean } = {}): void {
    const x = Math.round(px);
    const y = Math.round(py);
    if (options.onlyEmpty) {
      // Used to layer series without letting later series recolor earlier dots.
      const cx = Math.floor(x / 2);
      const cy = Math.floor(y / 4);
      const index = cy * this.cols + cx;
      if (index >= 0 && index < this.bits.length && this.bits[index] !== 0) return;
    }
    this.putDot(x, y, role, options.overwriteRole ?? true);
    if (options.thick) {
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        this.putDot(x + dx, y + dy, role, options.overwriteRole ?? true);
      }
    }
  }

  /** Connect two points with a Bresenham line in sub-cell pixel coordinates. */
  line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    role: ColorToken,
    options: { thick?: boolean; overwriteRole?: boolean; onlyEmpty?: boolean } = {},
  ): void {
    let x = Math.round(x0);
    let y = Math.round(y0);
    const tx = Math.round(x1);
    const ty = Math.round(y1);
    const dx = Math.abs(tx - x);
    const dy = -Math.abs(ty - y);
    const sx = x < tx ? 1 : -1;
    const sy = y < ty ? 1 : -1;
    let error = dx + dy;
    let guard = 0;
    while (guard++ < 20000) {
      this.plot(x, y, role, options);
      if (x === tx && y === ty) break;
      const e2 = 2 * error;
      if (e2 >= dy) {
        error += dy;
        x += sx;
      }
      if (e2 <= dx) {
        error += dx;
        y += sy;
      }
    }
  }

  /** Horizontal run helper, useful for zero lines and filled dots. */
  dot(px: number, py: number, role: ColorToken): void {
    this.putDot(px, py, role, true);
  }

  /** Remove every dot and color from one cell (used when a later fill occludes earlier strokes). */
  clearCell(cx: number, cy: number): void {
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return;
    const index = cy * this.cols + cx;
    this.bits[index] = 0;
    this.roles[index] = undefined;
  }

  roleAt(cx: number, cy: number): ColorToken | undefined {
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return undefined;
    return this.roles[cy * this.cols + cx];
  }

  has(cx: number, cy: number): boolean {
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return false;
    return this.bits[cy * this.cols + cx] !== 0;
  }

  charAt(cx: number, cy: number): { ch: string; role: ColorToken | undefined } {
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return { ch: "⠀", role: undefined };
    const index = cy * this.cols + cx;
    const bits = this.bits[index];
    return {
      ch: bits === 0 ? "⠀" : String.fromCodePoint(0x2800 + bits),
      role: this.roles[index],
    };
  }
}

/** Map normalized [0, 1] values to the eight classic sparkline block glyphs. */
export const BLOCK_RAMP = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;

export function blockGlyph(normalized: number): string {
  if (!Number.isFinite(normalized)) return " ";
  const idx = Math.min(7, Math.max(0, Math.floor(normalized * 8)));
  return BLOCK_RAMP[idx];
}
