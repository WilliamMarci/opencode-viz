import { type CellStyle } from "./types.ts";
import { charWidth, sanitizeText, textWidth, truncateText } from "./width.ts";

export interface Cell {
  ch: string;
  cont: boolean;
  style: CellStyle;
}

export interface Span {
  text: string;
  style: CellStyle;
}

export function styleKey(style: CellStyle): string {
  return `${style.fg ?? ""}|${style.bg ?? ""}|${style.bold ? 1 : 0}|${style.dim ? 1 : 0}`;
}

export function sameStyle(a: CellStyle, b: CellStyle): boolean {
  return (
    a.fg === b.fg && a.bg === b.bg && Boolean(a.bold) === Boolean(b.bold) && Boolean(a.dim) === Boolean(b.dim)
  );
}

function isPlain(style: CellStyle): boolean {
  return style.fg === undefined && style.bg === undefined && !style.bold && !style.dim;
}

/**
 * A rectangular grid of terminal cells.
 *
 * Wide characters occupy their leading cell plus one continuation cell. Zero-width
 * combining marks are appended to the preceding cell by putText().
 */
export class CellBuffer {
  readonly width: number;
  readonly height: number;
  private readonly rows: Cell[][];

  constructor(width: number, height: number) {
    this.width = Math.max(0, Math.floor(width));
    this.height = Math.max(0, Math.floor(height));
    this.rows = Array.from({ length: this.height }, () =>
      Array.from({ length: this.width }, (): Cell => ({ ch: " ", cont: false, style: {} })),
    );
  }

  private inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  private cellAt(x: number, y: number): Cell | undefined {
    return this.inBounds(x, y) ? this.rows[y][x] : undefined;
  }

  private clearWideAt(x: number, y: number): void {
    const row = this.rows[y];
    if (!row || x < 0 || x >= this.width) return;
    const cell = row[x];
    if (cell.cont) {
      let lead = x - 1;
      while (lead >= 0 && row[lead].cont) lead--;
      if (lead >= 0) row[lead] = { ch: " ", cont: false, style: {} };
    }
    if (x + 1 < this.width && row[x + 1].cont) {
      row[x + 1] = { ch: " ", cont: false, style: {} };
    }
  }

  /** Write a single grapheme at (x, y), replacing any wide character it overlaps. */
  put(x: number, y: number, ch: string, style: CellStyle = {}): void {
    if (!this.inBounds(x, y)) return;
    const first = Array.from(ch)[0] ?? " ";
    const width = charWidth(first);
    const row = this.rows[y];
    if (width === 0) {
      const prev = x > 0 ? row[x - 1] : undefined;
      if (prev && !prev.cont) prev.ch += first;
      return;
    }
    if (width === 2 && x + 1 >= this.width) {
      this.clearWideAt(x, y);
      row[x] = { ch: " ", cont: false, style };
      return;
    }
    this.clearWideAt(x, y);
    if (width === 2) this.clearWideAt(x + 1, y);
    row[x] = { ch: first, cont: false, style };
    if (width === 2) row[x + 1] = { ch: "", cont: true, style };
  }

  /**
   * Write text starting at (x, y). Returns the number of cells consumed.
   * Text is sanitized; control sequences can never reach the buffer.
   */
  putText(x: number, y: number, text: string, style: CellStyle = {}, maxWidth = Number.POSITIVE_INFINITY): number {
    if (y < 0 || y >= this.height) return 0;
    let cx = x;
    let used = 0;
    let prevX = -1;
    const clean = sanitizeText(text);
    for (const ch of clean) {
      const w = charWidth(ch);
      if (w === 0) {
        if (prevX >= x && this.inBounds(prevX, y)) {
          const prev = this.rows[y][prevX];
          if (prev && !prev.cont) prev.ch += ch;
        }
        continue;
      }
      if (used + w > maxWidth) break;
      if (cx + w > this.width) break;
      this.put(cx, y, ch, style);
      prevX = cx;
      cx += w;
      used += w;
    }
    return used;
  }

  /** Write right-aligned text ending just before xEnd. Clips on the left. */
  putRight(xEnd: number, y: number, text: string, style: CellStyle = {}, maxWidth = Number.POSITIVE_INFINITY): number {
    const width = Math.min(maxWidth, xEnd + 1);
    if (width <= 0) return 0;
    const clean = sanitizeText(text);
    const clipped = textWidth(clean) > width ? truncateText(clean, width, "…") : clean;
    return this.putText(xEnd - textWidth(clipped) + 1, y, clipped, style, width);
  }

  fill(x: number, y: number, w: number, h: number, ch = " ", style: CellStyle = {}): void {
    const x0 = Math.max(0, x);
    const y0 = Math.max(0, y);
    const x1 = Math.min(this.width, x + w);
    const y1 = Math.min(this.height, y + h);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        this.put(xx, yy, ch, style);
      }
    }
  }

  hline(x: number, y: number, length: number, ch = "─", style: CellStyle = {}): void {
    if (y < 0 || y >= this.height) return;
    const x0 = Math.max(0, x);
    const x1 = Math.min(this.width, x + length);
    for (let xx = x0; xx < x1; xx++) this.put(xx, y, ch, style);
  }

  vline(x: number, y: number, length: number, ch = "│", style: CellStyle = {}): void {
    if (x < 0 || x >= this.width) return;
    const y0 = Math.max(0, y);
    const y1 = Math.min(this.height, y + length);
    for (let yy = y0; yy < y1; yy++) this.put(x, yy, ch, style);
  }

  get(x: number, y: number): Cell | undefined {
    return this.cellAt(x, y);
  }

  /** Copy another buffer into this one at (dx, dy). */
  overlay(other: CellBuffer, dx = 0, dy = 0): void {
    for (let y = 0; y < other.height; y++) {
      for (let x = 0; x < other.width; x++) {
        const cell = other.rows[y][x];
        if (cell.cont) continue;
        if (cell.ch === " " && isPlain(cell.style)) continue;
        this.put(x + dx, y + dy, cell.ch, cell.style);
      }
    }
  }

  /** Adjacent cells with the same style merged into spans. Continuation cells are implicit. */
  spans(y: number): Span[] {
    if (y < 0 || y >= this.height) return [];
    const out: Span[] = [];
    let current: Span | undefined;
    for (const cell of this.rows[y]) {
      if (cell.cont) continue;
      if (current && sameStyle(current.style, cell.style)) {
        current.text += cell.ch;
      } else {
        current = { text: cell.ch, style: cell.style };
        out.push(current);
      }
    }
    return out;
  }

  /** Rows as plain text with trailing unstyled whitespace removed. */
  textLines(): string[] {
    const out: string[] = [];
    for (let y = 0; y < this.height; y++) {
      let line = "";
      for (const cell of this.rows[y]) {
        if (!cell.cont) line += cell.ch;
      }
      out.push(line.replace(/\s+$/u, ""));
    }
    return out;
  }

  text(): string {
    return this.textLines().join("\n");
  }

  /** Remove trailing fully-blank rows and return a resized copy. */
  trimmed(): CellBuffer {
    let last = this.height - 1;
    while (last >= 0) {
      const row = this.rows[last];
      const blank = row.every((cell) => (cell.cont || cell.ch === " ") && isPlain(cell.style));
      if (!blank) break;
      last--;
    }
    const height = last + 1;
    const out = new CellBuffer(this.width, height);
    for (let y = 0; y < height; y++) out.rows[y] = this.rows[y].map((cell) => ({ ...cell, style: { ...cell.style } }));
    return out;
  }

  /** Concatenate buffers vertically, separated by a blank row. */
  static stack(width: number, buffers: CellBuffer[], gap = 1): CellBuffer {
    const meaningful = buffers.filter((b) => b.height > 0);
    const height = meaningful.reduce((sum, b) => sum + b.height, 0) + Math.max(0, meaningful.length - 1) * gap;
    const out = new CellBuffer(width, height);
    let y = 0;
    for (let i = 0; i < meaningful.length; i++) {
      out.overlay(meaningful[i], 0, y);
      y += meaningful[i].height + gap;
    }
    return out;
  }
}
