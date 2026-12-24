import { describe, expect, it } from "vitest";
import { bufferToAnsi } from "../src/ansi/ansi.ts";
import { isThemeName, PALETTES, THEME_NAMES } from "../src/ansi/palette.ts";
import { CellBuffer } from "../src/core/buffer.ts";
import { renderVizValue } from "../src/core/render.ts";
import { GALLERY, specFor } from "../src/preview/fixtures.ts";
import { renderBoard, renderCustom } from "../src/preview/worker.ts";

// Strip ANSI SGR/CSI sequences to compare visible text.
function stripAnsi(value: string): string {
  return value.replace(/\u001b\[[0-9;]*m/g, "");
}

/** Strip SGR and right-trim each line, matching CellBuffer.text()'s plain output. */
function visibleText(ansi: string): string {
  return stripAnsi(ansi)
    .split("\n")
    .map((line) => line.replace(/ +$/g, ""))
    .join("\n")
    .trimEnd();
}

describe("ANSI adapter", () => {
  it("emits 24-bit foreground/background colors and resets each styled line", () => {
    const buffer = new CellBuffer(6, 1);
    buffer.putText(0, 0, "ab", { fg: "accent", bg: "surface", bold: true });
    buffer.putText(2, 0, "cd", { fg: "success" });
    const ansi = bufferToAnsi(buffer, { theme: "midnight" });
    expect(ansi).toContain("\u001b[0;38;2;");
    expect(ansi).toContain(";1m");
    expect(stripAnsi(ansi).trimEnd()).toBe("abcd");
  });

  it("drops colors but keeps glyphs and attributes when color=false", () => {
    const buffer = new CellBuffer(12, 1);
    buffer.putText(0, 0, "hello", { fg: "danger", bold: true });
    buffer.fill(6, 0, 3, 1, " ", { bg: "series-0" });
    const ansi = bufferToAnsi(buffer, { theme: "midnight", color: false });
    expect(ansi).not.toContain("38;2;");
    expect(ansi).not.toContain("48;2;");
    expect(ansi).toContain("\u001b[0;1m");
    expect(stripAnsi(ansi)).toBe("hello");
  });

  it("trims trailing unstyled spaces but preserves background-filled cells", () => {
    const buffer = new CellBuffer(8, 1);
    buffer.putText(0, 0, "x", {});
    const plainAnsi = bufferToAnsi(buffer, { theme: "paper" });
    expect(plainAnsi).toBe("x");
    const filled = new CellBuffer(8, 1);
    filled.putText(0, 0, "x", {});
    filled.fill(1, 0, 3, 1, " ", { bg: "series-0" });
    const ansi = bufferToAnsi(filled, { theme: "midnight" });
    expect(stripAnsi(ansi)).toBe("x   ");
  });

  it("passes terminal palette tokens through as native ANSI 16-colour SGR codes", () => {
    const buffer = new CellBuffer(3, 1);
    buffer.putText(0, 0, "a", { fg: "ansi:1" });
    buffer.putText(1, 0, "b", { fg: "ansi:12", bg: "ansi:4" });
    buffer.putText(2, 0, "c", { fg: "ansi:8" });
    const ansi = bufferToAnsi(buffer, { theme: "midnight" });
    expect(ansi).toContain("\u001b[0;31m");
    expect(ansi).toContain("\u001b[0;94;44m");
    expect(ansi).toContain("\u001b[0;90m");
    expect(ansi).not.toContain("38;2;");
    expect(ansi).not.toContain("48;2;");
    expect(stripAnsi(ansi)).toBe("abc");
    // Without colour, terminal colours are dropped as well.
    const noColor = bufferToAnsi(buffer, { theme: "midnight", color: false });
    expect(noColor).toBe("abc");
  });

  it("provides three complete palettes", () => {
    expect(THEME_NAMES).toEqual(["midnight", "paper", "mono"]);
    for (const theme of THEME_NAMES) {
      expect(isThemeName(theme)).toBe(true);
      const palette = PALETTES[theme];
      expect(Object.keys(palette).length).toBeGreaterThanOrEqual(24);
      for (const [role, color] of Object.entries(palette)) {
        expect(color, `${theme}.${role}`).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
    expect(isThemeName("solarized")).toBe(false);
  });

  it("renders every gallery style to color ANSI regardless of theme", () => {
    for (const chart of GALLERY) {
      for (const variant of chart.variants) {
        const result = renderVizValue({ v: 1, items: [specFor(chart, variant)] }, { width: 44 });
        const ansi = bufferToAnsi(result.buffer, { theme: "midnight" });
        expect(visibleText(ansi), `${chart.type}/${variant.style}`).toBe(result.buffer.text().trimEnd());
        expect(ansi).toContain("\u001b[");
      }
    }
  });
});

describe("preview worker protocol helpers", () => {
  it("returns every style card with both ANSI and plain output", () => {
    const board = renderBoard({ type: "bar", width: 48, theme: "paper", color: true });
    expect(board.cards).toHaveLength(4);
    expect(renderBoard({ type: "matrix", width: 48, theme: "paper" }).cards).toHaveLength(3);
    expect(board.width).toBe(48);
    expect(board.theme).toBe("paper");
    for (const card of board.cards) {
      expect(card.ok).toBe(true);
      expect(card.height).toBeGreaterThan(0);
      expect(card.ansi).toContain("\u001b[");
      expect(visibleText(card.ansi)).toBe(card.plain.trimEnd());
    }
  });

  it("normalizes unknown themes, widths and color flags", () => {
    const board = renderBoard({ type: "bar", width: 1000, theme: "does-not-exist", color: false });
    expect(board.theme).toBe("midnight");
    expect(board.width).toBe(100);
    expect(board.color).toBe(false);
    expect(board.cards[0].ansi).not.toContain("38;2;");
  });

  it("renders custom sources and surfaces diagnostics", () => {
    const ok = renderCustom({ source: JSON.stringify({ type: "sparkline", values: [1, 2, 3] }), width: 40 });
    expect(ok.ok).toBe(true);
    expect(ok.plain).toContain("1 → 3");
    const bad = renderCustom({ source: "{ nope", width: 40 });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
    expect(bad.plain).toContain("cannot render");
  });
});
