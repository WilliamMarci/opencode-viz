import { afterEach, describe, expect, it } from "vitest";
import { bufferToAnsi } from "../src/ansi/ansi.ts";
import { parseVizValue } from "../src/core/parse.ts";
import { renderVizValue } from "../src/core/render.ts";
import { textWidth } from "../src/core/width.ts";
import { hasUtftex, renderLatex } from "../src/latex/utftex.ts";

const HAS_UTFTEX = hasUtftex();

function render(doc: unknown, width = 40) {
  const result = renderVizValue(doc, { width });
  expect(result.ok, JSON.stringify(result.errors)).toBe(true);
  return result;
}

describe("utftex integration (internal renderer used by the automatic math code block)", () => {
  it("validates the internal math spec", () => {
    const ok = parseVizValue({ type: "math", latex: "E = mc^2" });
    expect(ok.ok).toBe(true);
    if (ok.ok && ok.doc.items[0].type === "math") expect(ok.doc.items[0].align).toBe("center");
    expect(parseVizValue({ type: "math", latex: "E = mc^2", color: "#ff8800", align: "left" }).ok).toBe(true);
    expect(parseVizValue({ type: "math", latex: "E = mc^2", color: "warning", align: "center" }).ok).toBe(true);
    const ansiParsed = parseVizValue({ type: "math", latex: "E = mc^2", color: "ansi:bright-blue" });
    expect(ansiParsed.ok).toBe(true);
    if (ansiParsed.ok && ansiParsed.doc.items[0].type === "math") expect(ansiParsed.doc.items[0].color).toBe("ansi:12");
    expect(parseVizValue({ type: "math", latex: "x", color: "ansi:16" }).ok).toBe(false);
    expect(parseVizValue({ type: "math", latex: "x", color: "ansi:neon" }).ok).toBe(false);
    for (const bad of [
      { type: "math", latex: "" },
      { type: "math", latex: "x", align: "right" },
      { type: "math", latex: "x", color: "not-a-colour" },
      { type: "math", latex: "x", color: "#12" },
      { type: "math", latex: "x", style: "solid" },
      { type: "math", latex: "x\u0007y" },
    ]) {
      expect(parseVizValue(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("renders through the bundled WASM build without any system utftex on PATH", () => {
    const previous = {
      PATH: process.env.PATH,
      OPENCODE_UTFTEX_BIN: process.env.OPENCODE_UTFTEX_BIN,
      UTFtex_BIN: process.env.UTFtex_BIN,
    };
    delete process.env.OPENCODE_UTFTEX_BIN;
    delete process.env.UTFtex_BIN;
    process.env.PATH = "";
    try {
      const bundled = renderLatex("\\frac{7}{9}");
      expect(bundled.ok, bundled.error).toBe(true);
      expect(bundled.lines.join("\n")).toContain("─");
      expect(bundled.lines.join("\n")).toContain("7");
      expect(bundled.lines.join("\n")).toContain("9");
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it.skipIf(!HAS_UTFTEX)("renders LaTeX into Unicode 2D text with an independent colour", () => {
    const result = render({ type: "math", title: "Einstein", latex: "E = mc^2" }, 40);
    const lines = result.buffer.textLines();
    expect(lines[0]).toContain("Einstein");
    const formulaLine = lines.find((line) => line.includes("E = mc²"))!;
    expect(formulaLine).toBeDefined();
    // Centered by default.
    const leading = formulaLine.length - formulaLine.trimStart().length;
    expect(leading).toBeGreaterThan(4);
    const spans = result.buffer.spans(lines.indexOf(formulaLine));
    expect(spans.some((s) => s.style.fg === "accent" && s.text.includes("E = mc²"))).toBe(true);

    // Independent colour: role or direct hex; never inherits text style.
    const hex = render({ type: "math", latex: "E = mc^2", color: "#ff8800" }, 40);
    const hexSpans = hex.buffer.spans(0).filter((s) => s.text.trim().length > 0);
    expect(hexSpans.every((s) => s.style.fg === "#ff8800"), JSON.stringify(hexSpans)).toBe(true);
    const ansi = bufferToAnsi(hex.buffer, { theme: "midnight" });
    expect(ansi).toContain("38;2;255;136;0");
    const warning = render({ type: "math", latex: "E = mc^2", color: "warning" }, 40);
    expect(warning.buffer.spans(0).some((s) => s.style.fg === "warning" && s.text.includes("E = mc²"))).toBe(true);

    // A multi-line fraction keeps its 2D Unicode bar.
    const frac = render({ type: "math", latex: "\\frac{a+b}{c}" }, 40);
    const fracLines = frac.buffer.textLines();
    expect(fracLines.join("\n")).toContain("─");
    expect(fracLines.join("\n")).toContain("a+b");
    expect(fracLines.join("\n")).toContain("c");
    // All lines share one block offset: the numerator and fraction bar start at the same column.
    const lead = (line: string): number => line.length - line.trimStart().length;
    const numerator = fracLines.find((line) => line.includes("a+b"))!;
    const bar = fracLines.find((line) => line.includes("─"))!;
    expect(lead(numerator)).toBe(lead(bar));

    // Euler: the exponent line (" iπ") keeps its one-space relative indent above the base line ("e   + 1 = 0").
    const eulerLines = render({ type: "math", latex: "e^{i\\pi} + 1 = 0" }, 40).buffer.textLines();
    const exponent = eulerLines.find((line) => line.includes("iπ"))!;
    const base = eulerLines.find((line) => line.includes("e") && line.includes("+ 1 = 0"))!;
    expect(lead(exponent) - lead(base)).toBe(1);

    // Sum with limits: upper limit sits above the sigma, not centered independently.
    const sumLines = render({ type: "math", latex: "\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}" }, 48).buffer.textLines();
    const sigmaIndex = sumLines.findIndex((line) => line.includes("⎲"));
    expect(sigmaIndex).toBeGreaterThan(0);
    const upper = sumLines[sigmaIndex - 1];
    const sigma = sumLines[sigmaIndex];
    // Limits sit above the sigma: same leading column (relative indentation preserved).
    expect(lead(upper)).toBe(lead(sigma));
  });

  it.skipIf(!HAS_UTFTEX)("accepts terminal palette colours (ansi:*) independently from semantic roles and hex", () => {
    const red = render({ type: "math", latex: "E = mc^2", color: "ansi:red" }, 40);
    expect(red.buffer.spans(0).some((s) => s.style.fg === "ansi:1" && s.text.includes("E = mc²"))).toBe(true);
    const redAnsi = bufferToAnsi(red.buffer, { theme: "midnight" });
    // Native 16-colour SGR (31) rather than a fixed 24-bit RGB value.
    expect(redAnsi).toContain("\u001b[0;31m");
    expect(redAnsi).not.toContain("38;2;");
    const bright = render({ type: "math", latex: "E = mc^2", color: "ansi:bright-blue" }, 40);
    expect(bright.buffer.spans(0).some((s) => s.style.fg === "ansi:12")).toBe(true);
    expect(bufferToAnsi(bright.buffer, { theme: "midnight" })).toContain("\u001b[0;94m");
  });

  it.skipIf(!HAS_UTFTEX)("supports left alignment and never overflows narrow cards", () => {
    const left = render({ type: "math", latex: "E = mc^2", align: "left" }, 40);
    expect(left.buffer.textLines()[0].startsWith("E = mc²")).toBe(true);
    const wide = { type: "math", latex: "\\int_{-\\infty}^{\\infty} \\frac{e^{-x^2}}{\\sqrt{2\\pi}} dx = \\frac{1}{\\sqrt{2}}" };
    for (const width of [20, 28, 40, 64]) {
      const result = render(wide, width);
      for (const line of result.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(width);
    }
  });

  it("falls back to raw LaTeX when utftex is unavailable (colour still applies)", () => {
    const previous = process.env.OPENCODE_UTFTEX_BIN;
    process.env.OPENCODE_UTFTEX_BIN = "/nonexistent/utftex-for-test";
    try {
      const result = renderVizValue({ type: "math", latex: "\\frac{1}{2}", color: "warning" }, { width: 40 });
      expect(result.ok).toBe(true);
      const text = result.buffer.text();
      expect(text).toContain("utftex unavailable");
      expect(text).toContain("\\frac{1}{2}");
      const spans = Array.from({ length: result.buffer.height }, (_, y) => result.buffer.spans(y)).flat();
      expect(spans.some((s) => s.style.fg === "warning" && s.text.includes("\\frac"))).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.OPENCODE_UTFTEX_BIN;
      else process.env.OPENCODE_UTFTEX_BIN = previous;
    }
    // Also exercise the direct helper's failure shape.
    if (!HAS_UTFTEX) expect(renderLatex("x").ok).toBe(false);
  });
});
