import { renderLatex } from "../../latex/utftex.ts";
import { CellBuffer } from "../buffer.ts";
import type { MathSpec } from "../types.ts";
import { textWidth, truncateText } from "../width.ts";
import { STYLE, drawTitle, wrapCellText } from "./common.ts";

/**
 * Display math rendered by the local utftex binary into Unicode 2D text.
 * The whole formula uses one independently chosen colour (default: accent).
 * If utftex is unavailable or fails, the raw LaTeX is shown instead of crashing.
 */
export function renderMath(spec: MathSpec, requestedWidth: number): CellBuffer {
  const width = Math.max(1, Math.floor(requestedWidth));
  const rows: CellBuffer[] = [];
  if (spec.title) {
    const titleRow = new CellBuffer(width, 1);
    drawTitle(titleRow, 0, spec.title, width);
    rows.push(titleRow);
  }
  const color = spec.color ?? "accent";
  const align = spec.align ?? "center";
  const result = renderLatex(spec.latex, { lineWidth: width });
  if (result.ok) {
    // utftex positions multi-line constructs (fractions, limits, superscripts) with
    // relative leading spaces. Center/align the whole block by ONE common offset and
    // keep each line's internal indentation intact — centering lines independently
    // would slide numerators/limits out of alignment.
    const widths = result.lines.map((line) => textWidth(line));
    const blockWidth = Math.max(...widths);
    const offset = align === "center" ? Math.max(0, Math.floor((width - blockWidth) / 2)) : 0;
    result.lines.forEach((sourceLine, index) => {
      const room = Math.max(0, width - offset);
      const line = widths[index] > room ? truncateText(sourceLine, room, "…") : sourceLine;
      const row = new CellBuffer(width, 1);
      row.putText(offset, 0, line, { fg: color }, Math.max(0, width - offset));
      rows.push(row);
    });
    return CellBuffer.stack(width, rows, 0);
  }

  // Fallback: readable raw LaTeX in the chosen colour, wrapped to the card width.
  const note = new CellBuffer(width, 1);
  note.putText(0, 0, "LaTeX formula (utftex unavailable; showing source)", STYLE.muted, width);
  rows.push(note);
  for (const line of wrapCellText(spec.latex, width)) {
    const row = new CellBuffer(width, 1);
    row.putText(0, 0, line, { fg: color }, width);
    rows.push(row);
  }
  return CellBuffer.stack(width, rows, 0);
}
