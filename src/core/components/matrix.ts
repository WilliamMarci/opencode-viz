import { CellBuffer } from "../buffer.ts";
import { clamp, formatValue, heatBucket } from "../scale.ts";
import type { CellStyle, HeatRole, MatrixSpec } from "../types.ts";
import { sanitizeText, textWidth, truncateText } from "../width.ts";
import { STYLE, drawTitle, heatLegend, heatRange, wrapCellText } from "./common.ts";

const SHADES = ["░", "▒", "▓", "█"] as const;
const SQUARE_WIDTH = 2;
const HEAT_BAR_LENGTH = 24;

function shadeIndex(value: number, min: number, max: number): number {
  if (max === min) return 2;
  return Math.min(3, Math.max(0, Math.floor(((value - min) / (max - min)) * 4)));
}

function heatRole(index: number): HeatRole {
  return `heat-${index}` as HeatRole;
}

/**
 * Numeric heatmap cells print digits directly on the terminal background, so the
 * darkest heat steps (0–3) would make small numbers unreadable. Keep the relative
 * ordering but lift every number into the readable upper half of the ramp (4–7):
 * 0–1 → heat-4, 2–3 → heat-5, 4–5 → heat-6, 6–7 → heat-7.
 */
function numericHeatRole(bucket: number): HeatRole {
  return heatRole(Math.max(4, Math.min(7, 4 + Math.floor(bucket / 2))));
}

/**
 * Two data rows share one mini-matrix row. When labels look like ranges
 * ("00–04" and "04–08"), present the combined band as "00–08"; otherwise join with "/".
 */
function bandLabel(first: string, second: string | undefined): string {
  const a = sanitizeText(first);
  const b = second === undefined ? undefined : sanitizeText(second);
  if (!b) return a;
  const aParts = a.split(/[–-]/);
  const bParts = b.split(/[–-]/);
  if (aParts.length === 2 && bParts.length === 2 && aParts[0].trim() && bParts[1].trim()) {
    return `${aParts[0].trim()}–${bParts[1].trim()}`;
  }
  return `${a}/${b}`;
}

function pairLabel(first: string, second: string | undefined): string {
  const a = sanitizeText(first);
  if (second === undefined) return a;
  return `${a}/${sanitizeText(second)}`;
}

/** Stack a column label above its 2-cell square, bottom-aligned across columns. */
function columnHeaderLines(label: string, cellW: number, maxLines = 2): string[] {
  const wrapped = wrapCellText(label, cellW);
  if (wrapped.length === 0) return [];
  if (wrapped.length <= maxLines) return wrapped;
  const kept = wrapped.slice(0, maxLines - 1);
  kept.push(truncateText(wrapped.slice(maxLines - 1).join(""), cellW, "…"));
  return kept;
}

interface MiniBlock {
  glyph: string;
  style: CellStyle;
}

/**
 * One half-block character encodes a top and a bottom value: foreground paints
 * the upper half, background paints the lower half. A 2-char square therefore
 * holds four data cells (2 columns × 2 rows) — the mini matrix.
 */
function miniColumn(top: number | null, bottom: number | null, min: number, max: number): MiniBlock {
  const topBucket = heatBucket(top, min, max);
  const bottomBucket = heatBucket(bottom, min, max);
  if (topBucket === null && bottomBucket === null) return { glyph: "·", style: STYLE.faint };
  if (topBucket !== null && bottomBucket !== null) {
    return { glyph: "▀", style: { fg: heatRole(topBucket), bg: heatRole(bottomBucket) } };
  }
  if (topBucket !== null) return { glyph: "▀", style: { fg: heatRole(topBucket) } };
  return { glyph: "▄", style: { fg: heatRole(bottomBucket as number) } };
}

function emptyMatrix(width: number, text: string): CellBuffer {
  const row = new CellBuffer(width, 1);
  row.putText(0, 0, truncateText(text, width, "…"), STYLE.muted, width);
  return row;
}

export function renderMatrix(spec: MatrixSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  const [min, max] = heatRange(spec.values.flat(), spec.min, spec.max);
  const unit = spec.unit ?? "";
  const rowCount = spec.rows.length;
  const colCount = spec.cols.length;
  const allFinite = spec.values.flat().filter((v): v is number => v !== null && Number.isFinite(v));
  const isMini = !spec.showValues && spec.style === "mini";

  if (width < 16) {
    const lines: string[] = [];
    if (spec.title) lines.push(sanitizeText(spec.title));
    for (let r = 0; r < rowCount; r++) {
      const parts = spec.values[r].map((v) => (v === null ? "–" : formatValue(v)));
      lines.push(truncateText(`${sanitizeText(spec.rows[r])}: ${parts.join(" ")}`, width, "…"));
    }
    const buffer = new CellBuffer(width, lines.length);
    lines.forEach((line, y) => buffer.putText(0, y, line, STYLE.muted, width));
    return buffer;
  }

  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }

  const cellValue = (r: number, c: number): number | null => {
    const value = spec.values[r]?.[c];
    return value === undefined || value === null || !Number.isFinite(value) ? null : value;
  };

  const maxRowLabelW = Math.min(14, Math.max(0, ...spec.rows.map((label) => textWidth(sanitizeText(label)))));
  const maxColLabelW = Math.min(8, Math.max(1, ...spec.cols.map((label) => textWidth(sanitizeText(label)))));
  let labelW = Math.min(maxRowLabelW, Math.max(3, Math.floor(width * 0.22)));
  if (labelW < 1) labelW = 0;

  const ruleRow = (startX: number, span: number): CellBuffer => {
    const row = new CellBuffer(width, 1);
    row.hline(startX, 0, Math.min(span, width - startX), "─", STYLE.border);
    return row;
  };

  if (spec.showValues) {
    // Numeric table mode: heat-coloured numbers; columns pack tightly, a single
    // top rule separates the header from the body (no separator columns).
    const cellW = clamp(Math.max(5, maxColLabelW), 5, 8);
    const fit = (lw: number, cw: number): number => Math.max(1, Math.floor((width - (lw > 0 ? lw + 1 : 0)) / cw));
    if (fit(labelW, cellW) < colCount) labelW = Math.min(labelW, 2);
    const x0 = labelW > 0 ? labelW + 1 : 0;
    const visibleCols = Math.min(colCount, fit(labelW, cellW));
    const step = cellW;

    const header = new CellBuffer(width, 1);
    for (let c = 0; c < visibleCols; c++) {
      header.putText(x0 + c * step, 0, truncateText(sanitizeText(spec.cols[c]), cellW, "…"), STYLE.muted, cellW);
    }
    rows.push(header, ruleRow(x0, visibleCols * cellW));

    for (let r = 0; r < rowCount; r++) {
      const row = new CellBuffer(width, 1);
      if (labelW > 0) row.putText(0, 0, truncateText(sanitizeText(spec.rows[r]), labelW, "…"), STYLE.text, labelW);
      for (let c = 0; c < visibleCols; c++) {
        const value = cellValue(r, c);
        const text = value === null ? "–" : `${formatValue(value)}${unit}`;
        const bucket = heatBucket(value, min, max);
        // Digits must stay readable even for the lowest values: use the upper, higher-contrast half of the heat ramp.
        const style: CellStyle = bucket === null ? STYLE.faint : { fg: numericHeatRole(bucket) };
        row.putRight(x0 + c * step + cellW - 1, 0, truncateText(text, cellW, "…"), style, cellW);
      }
      rows.push(row);
    }
    const clipped = colCount - visibleCols;
    if (clipped > 0) rows.push(emptyMatrix(width, `… ${clipped} columns hidden (narrow)`));
  } else if (isMini) {
    // ---- mini matrix: one 2-char square = 2 columns × 2 rows (4 half-block cells) ----
    // Squares touch each other (no gap, no separator columns); the only rule is the
    // top divider between the header labels and the data rows.
    const groupCount = Math.ceil(colCount / 2);
    const fitSquares = (lw: number): number => Math.max(1, Math.floor((width - (lw > 0 ? lw + 1 : 0)) / SQUARE_WIDTH));
    if (fitSquares(labelW) < groupCount) labelW = Math.min(labelW, 2);
    const x0 = labelW > 0 ? labelW + 1 : 0;
    const visibleGroups = Math.min(groupCount, fitSquares(labelW));
    const visibleCols = Math.min(colCount, visibleGroups * 2);
    const clipped = colCount - visibleCols;

    // Column-pair labels are listed above the squares (each square holds two columns).
    const groupLabels: string[] = [];
    for (let g = 0; g < visibleGroups; g++) {
      const c = g * 2;
      groupLabels.push(pairLabel(spec.cols[c], c + 1 < visibleCols ? spec.cols[c + 1] : undefined));
    }
    const headerText = groupLabels.join(" · ");
    for (const line of wrapCellText(headerText, width)) {
      const row = new CellBuffer(width, 1);
      row.putText(0, 0, line, STYLE.muted, width);
      rows.push(row);
    }
    rows.push(ruleRow(x0, visibleGroups * SQUARE_WIDTH));

    for (let r = 0; r < rowCount; r += 2) {
      const row = new CellBuffer(width, 1);
      if (labelW > 0) {
        row.putText(0, 0, truncateText(bandLabel(spec.rows[r], r + 1 < rowCount ? spec.rows[r + 1] : undefined), labelW, "…"), STYLE.text, labelW);
      }
      for (let g = 0; g < visibleGroups; g++) {
        const c = g * 2;
        const topLeft = cellValue(r, c);
        const bottomLeft = r + 1 < rowCount ? cellValue(r + 1, c) : null;
        const topRight = c + 1 < visibleCols ? cellValue(r, c + 1) : null;
        const bottomRight = r + 1 < rowCount && c + 1 < visibleCols ? cellValue(r + 1, c + 1) : null;
        const left = miniColumn(topLeft, bottomLeft, min, max);
        const right = miniColumn(topRight, bottomRight, min, max);
        const x = x0 + g * SQUARE_WIDTH;
        if (left.glyph === "·" && right.glyph === "·") row.putText(x, 0, "·", STYLE.faint, 1);
        else {
          row.put(x, 0, left.glyph, left.style);
          row.put(x + 1, 0, right.glyph, right.style);
        }
      }
      rows.push(row);
    }
    if (clipped > 0) rows.push(emptyMatrix(width, `… ${clipped} columns hidden (narrow)`));
  } else {
    // ---- square cells (2 chars wide × 1 row) for solid and shades ----
    // Cells are packed side by side with no gap; column labels stack vertically in
    // the same 2-cell columns and a horizontal rule at the top separates header/body.
    const cellW = SQUARE_WIDTH;
    const fitCols = (lw: number): number => Math.max(1, Math.floor((width - (lw > 0 ? lw + 1 : 0)) / cellW));
    if (fitCols(labelW) < colCount) labelW = Math.min(labelW, 2);
    const x0 = labelW > 0 ? labelW + 1 : 0;
    const visibleCols = Math.min(colCount, fitCols(labelW));
    const clipped = colCount - visibleCols;

    // Column labels wrap within their 2-cell column and are bottom-aligned above
    // the squares, so CJK labels stack vertically over two rows instead of truncating.
    const headerCells = Array.from({ length: visibleCols }, (_, c) => columnHeaderLines(sanitizeText(spec.cols[c]), cellW));
    const headerHeight = Math.max(0, ...headerCells.map((lines) => lines.length));
    for (let h = 0; h < headerHeight; h++) {
      const row = new CellBuffer(width, 1);
      for (let c = 0; c < visibleCols; c++) {
        const lines = headerCells[c];
        const lineIndex = h - (headerHeight - lines.length);
        if (lineIndex >= 0) row.putText(x0 + c * cellW, 0, lines[lineIndex], STYLE.muted, cellW);
      }
      rows.push(row);
    }
    rows.push(ruleRow(x0, visibleCols * cellW));

    for (let r = 0; r < rowCount; r++) {
      const row = new CellBuffer(width, 1);
      if (labelW > 0) row.putText(0, 0, truncateText(sanitizeText(spec.rows[r]), labelW, "…"), STYLE.text, labelW);
      for (let c = 0; c < visibleCols; c++) {
        const value = cellValue(r, c);
        const x = x0 + c * cellW;
        if (value === null) {
          row.putText(x, 0, "·", STYLE.faint, 1);
        } else if (spec.style === "shades") {
          const index = shadeIndex(value, min, max);
          const glyph = SHADES[index];
          const style: CellStyle = { fg: heatRole(4 + index) };
          row.put(x, 0, glyph, style);
          row.put(x + 1, 0, glyph, style);
        } else {
          const bucket = heatBucket(value, min, max) ?? 0;
          const style: CellStyle = { fg: heatRole(bucket) };
          row.put(x, 0, "█", style);
          row.put(x + 1, 0, "█", style);
        }
      }
      rows.push(row);
    }
    if (clipped > 0) rows.push(emptyMatrix(width, `… ${clipped} columns hidden (narrow)`));
  }

  if (allFinite.length > 0) {
    // A longer color bar: 24 cells (or fewer on narrow cards). Solid/mini use a
    // solid glyph colored across the eight heat steps; shades ramps the density.
    const gradient = spec.style === "shades" && !spec.showValues ? "░▒▓█".repeat(6) : "█".repeat(HEAT_BAR_LENGTH);
    rows.push(heatLegend(width, `${formatValue(min)}${unit}`, `${formatValue(max)}${unit}`, gradient));
  } else {
    rows.push(emptyMatrix(width, "No numeric values in the matrix"));
  }

  return CellBuffer.stack(width, rows, 0);
}
