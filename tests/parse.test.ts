import { describe, expect, it } from "vitest";
import { parseVizSource, parseVizValue } from "../src/core/parse.ts";
import { VISUALIZE_INSTRUCTIONS } from "../src/agent-prompt.ts";
import { CHAT_BASE_INSTRUCTIONS, CHAT_SYSTEM_PROMPT } from "../src/chat-prompt.ts";

const minimalBar = {
  type: "bar",
  labels: ["A", "B"],
  series: [{ values: [1, 2] }],
};

describe("parseVizValue", () => {
  it("accepts a wrapped document and a single-component shorthand", () => {
    const wrapped = parseVizValue({ v: 1, title: "T", items: [minimalBar] });
    expect(wrapped.ok).toBe(true);
    if (wrapped.ok) {
      expect(wrapped.doc.title).toBe("T");
      expect(wrapped.doc.items[0]).toMatchObject({
        type: "bar",
        style: "minimal",
        mode: "single",
        fill: { texture: "auto", thickness: 1 },
      });
    }
    const shorthand = parseVizValue(minimalBar);
    expect(shorthand.ok).toBe(true);
    if (shorthand.ok) expect(shorthand.doc.items).toHaveLength(1);
  });

  it("reports a field path for schema errors", () => {
    const result = parseVizValue({ v: 1, items: [{ ...minimalBar, style: "neon" }] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0].path).toBe("$.items[0].style");
      expect(result.errors[0].message).toContain("minimal");
    }
  });

  it("uses the confirmed defaults: composition/bar minimal, plot frame, sparkline classic, matrix solid", () => {
    const doc = parseVizValue({
      v: 1,
      items: [
        { type: "composition", segments: [{ label: "A", value: 1 }] },
        { type: "bar", labels: ["A"], series: [{ values: [1] }] },
        { type: "sparkline", values: [1, 2] },
        { type: "plot", series: [{ points: [[0, 0], [1, 1]] }] },
        { type: "matrix", rows: ["r"], cols: ["c"], values: [[1]] },
      ],
    });
    expect(doc.ok).toBe(true);
    if (doc.ok) {
      expect(doc.doc.items.map((item) => `${item.type}:${(item as { style?: string }).style}`)).toEqual([
        "composition:minimal",
        "bar:minimal",
        "sparkline:classic",
        "plot:frame",
        "matrix:solid",
      ]);
    }
  });

  it("validates fill controls and only allows gradient coloring on sparklines", () => {
    const composed = parseVizValue({
      type: "composition",
      segments: [{ label: "A", value: 1 }],
      fill: { color: "amber", texture: "soft", thickness: 3 },
    });
    expect(composed.ok).toBe(true);
    if (composed.ok && composed.doc.items[0].type === "composition") {
      expect(composed.doc.items[0].fill).toEqual({ color: "amber", texture: "soft", thickness: 3 });
    }
    const bar = parseVizValue({
      type: "bar",
      labels: ["A", "B"],
      series: [{ values: [1, 2] }, { values: [3, 4] }],
      fill: { color: ["blue", "red"], texture: "shaded", thickness: 2 },
    });
    expect(bar.ok).toBe(true);
    if (bar.ok && bar.doc.items[0].type === "bar") {
      expect(bar.doc.items[0].fill.color).toEqual(["blue", "red"]);
    }
    const gradientSpark = parseVizValue({ type: "sparkline", values: [1, 2], fill: { color: "gradient" } });
    expect(gradientSpark.ok).toBe(true);

    expect(parseVizValue({ type: "bar", labels: ["A"], series: [{ values: [1] }], fill: { thickness: 4 } }).ok).toBe(false);
    expect(parseVizValue({ type: "bar", labels: ["A"], series: [{ values: [1] }], fill: { thickness: 0 } }).ok).toBe(false);
    expect(parseVizValue({ type: "bar", labels: ["A"], series: [{ values: [1] }], fill: { texture: "glitter" } }).ok).toBe(false);
    expect(parseVizValue({ type: "bar", labels: ["A"], series: [{ values: [1] }], fill: { color: "magenta" } }).ok).toBe(false);
    // gradient is a sparkline-only color; bar/composition must reject it.
    expect(parseVizValue({ type: "bar", labels: ["A"], series: [{ values: [1] }], fill: { color: "gradient" } }).ok).toBe(false);
    expect(
      parseVizValue({ type: "composition", segments: [{ label: "A", value: 1 }], fill: { color: "gradient" } }).ok,
    ).toBe(false);
    expect(parseVizValue({ type: "sparkline", values: [1, 2], fill: "gradient" }).ok).toBe(false);
  });

  it("rejects unsupported versions, empty documents and non-JSON input", () => {
    expect(parseVizValue({ v: 2, items: [minimalBar] }).ok).toBe(false);
    expect(parseVizValue({ items: [] }).ok).toBe(false);
    const broken = parseVizSource("{not json}");
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.errors[0].message).toContain("JSON parse failed");
    expect(parseVizSource("   ").ok).toBe(false);
  });

  it("validates composition values", () => {
    const negative = parseVizValue({
      type: "composition",
      segments: [{ label: "A", value: -1 }],
    });
    expect(negative.ok).toBe(false);
    const zero = parseVizValue({
      type: "composition",
      segments: [
        { label: "A", value: 0 },
        { label: "B", value: 0 },
      ],
    });
    expect(zero.ok).toBe(false);
  });

  it("enforces bar mode and array-length rules", () => {
    const groupedSingle = parseVizValue({ ...minimalBar, mode: "single", series: [{ values: [1, 2] }, { values: [3, 4] }] });
    expect(groupedSingle.ok).toBe(false);
    const mismatch = parseVizValue({ ...minimalBar, series: [{ values: [1] }] });
    expect(mismatch.ok).toBe(false);
    const nulls = parseVizValue({ ...minimalBar, series: [{ values: [null, 2] }] });
    expect(nulls.ok).toBe(true);
  });

  it("validates sparkline bounds and missing values", () => {
    expect(parseVizValue({ type: "sparkline", values: [null, null] }).ok).toBe(false);
    expect(parseVizValue({ type: "sparkline", values: [1, 2], min: 0, max: 1 }).ok).toBe(false);
    expect(parseVizValue({ type: "sparkline", values: [1, null, 2], min: 0, max: 3 }).ok).toBe(true);
  });

  it("validates each plot kind separately", () => {
    const scatter = parseVizValue({ type: "plot", kind: "scatter", series: [{ points: [[1, 2]] }] });
    expect(scatter.ok).toBe(true);
    expect(parseVizValue({ type: "plot", kind: "line", series: [{ points: [[1, "x"]] }] }).ok).toBe(false);

    const fn = parseVizValue({
      type: "plot",
      kind: "function",
      expr: "sin(x) * exp(-x/6)",
      xRange: [0, 10],
      yRange: [-1, 1],
    });
    expect(fn.ok).toBe(true);
    expect(parseVizValue({ type: "plot", kind: "function", expr: "sin(x)", xRange: [0, 10] }).ok).toBe(false);
    expect(
      parseVizValue({ type: "plot", kind: "function", expr: "x", xRange: [0, 1], yRange: [0, 1], series: [{ points: [[0, 0]] }] }).ok,
    ).toBe(false);
    expect(
      parseVizValue({ type: "plot", kind: "function", expr: "process.exit(1)", xRange: [0, 1], yRange: [0, 1] }).ok,
    ).toBe(false);

    const hist = parseVizValue({ type: "plot", kind: "histogram", series: [{ values: [1, 2, 2] }], bins: 4 });
    expect(hist.ok).toBe(true);
    expect(parseVizValue({ type: "plot", kind: "histogram", series: [{ values: [1] }], bins: 1 }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "histogram", series: [{ points: [[1, 1]] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "histogram", series: [{ values: [1] }], xRange: [0, 1] }).ok).toBe(false);
  });

  it("validates matrix dimensions and cell budgets", () => {
    const matrix = parseVizValue({
      type: "matrix",
      rows: ["a", "b"],
      cols: ["x", "y"],
      values: [
        [1, null],
        [3, 4],
      ],
    });
    expect(matrix.ok).toBe(true);
    if (matrix.ok && matrix.doc.items[0].type === "matrix") {
      expect(matrix.doc.items[0].style).toBe("solid");
    }
    expect(parseVizValue({ type: "matrix", rows: ["a"], cols: ["x", "y"], values: [[1]] }).ok).toBe(false);
    // The matrix style set is now solid / shades / mini only.
    for (const retired of ["half", "braille"]) {
      const result = parseVizValue({ type: "matrix", style: retired, rows: ["r"], cols: ["c"], values: [[1]] });
      expect(result.ok, retired).toBe(false);
    }
    const mini = parseVizValue({ type: "matrix", style: "mini", rows: ["r"], cols: ["c"], values: [[1]] });
    expect(mini.ok).toBe(true);
    const hugeRows = Array.from({ length: 40 }, (_, i) => `r${i}`);
    const hugeCols = Array.from({ length: 40 }, (_, i) => `c${i}`);
    const hugeValues = hugeRows.map(() => hugeCols.map(() => 1));
    // 1600 cells is still within the 2000-cell budget; 50x50 would exceed string count limits.
    expect(parseVizValue({ type: "matrix", rows: hugeRows, cols: hugeCols, values: hugeValues }).ok).toBe(true);
  });

  it("rejects non-finite numbers at the JSON layer", () => {
    expect(parseVizValue({ type: "sparkline", values: [Number.NaN] }).ok).toBe(false);
    expect(parseVizValue({ type: "sparkline", values: [Number.POSITIVE_INFINITY] }).ok).toBe(false);
  });
});

describe("agent prompt examples", () => {
  it("contains only valid, strict JSON examples", () => {
    const blocks = [...VISUALIZE_INSTRUCTIONS.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
    // The prompt is intentionally compact: two full examples (mixed plot + SVG), everything else inline.
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    for (const block of blocks) {
      let value: unknown;
      expect(() => {
        value = JSON.parse(block);
      }, `invalid JSON in prompt example:\n${block}`).not.toThrow();
      const result = parseVizValue(value);
      expect(result.ok, `schema errors: ${JSON.stringify(result.errors)}\n${block}`).toBe(true);
    }
  });

  it("stays compact while documenting all component types, styles, fill, Mermaid and SVG", () => {
    for (const type of ["composition", "bar", "sparkline", "plot", "matrix", "timeline", "svg"]) {
      expect(VISUALIZE_INSTRUCTIONS).toContain(type);
    }
    for (const style of [
      "solid",
      "pattern",
      "line",
      "minimal",
      "shaded",
      "lollipop",
      "classic",
      "gradient",
      "braille",
      "shades",
      "frame",
      "bold",
      "mini",
      "horizontal",
      "vertical",
    ]) {
      expect(VISUALIZE_INSTRUCTIONS).toContain(style);
    }
    for (const feature of [
      "fill",
      "symmetric",
      "mermaid",
      "waterfall",
      "box",
      "log",
      "edges",
      "step",
      "xerr",
      "yerr",
      "binErrors",
      "refs",
      "annotations",
      "Braille",
      "font-size",
      "data-size",
      "marker-end",
      "viewBox",
      "utftex",
      "LaTeX",
      "$$...$$",
      "ansi:bright-blue",
      "ansi:0",
    ]) {
      expect(VISUALIZE_INSTRUCTIONS, feature).toContain(feature);
    }
    for (const phrase of ["line art", "wireframe", "fill=\"none\"", "no highlight faces", "coloured strokes and native text labels", "Painter order", "stroke", "CJK"]) {
      expect(VISUALIZE_INSTRUCTIONS, phrase).toContain(phrase);
    }
    // The prompt must not encourage filled/highlight faces.
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("highlight paint");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("foreground/highlight");
    // The prompt must not prescribe which subject belongs to which SVG/diagram type.
    for (const subject of ["Feynman", "feynman", "optics", "mechanics", "circuit", "3D"]) {
      expect(VISUALIZE_INSTRUCTIONS, subject).not.toContain(subject);
    }
    // Complex/hard drawings are delegated to generated .svg files imported via src.
    expect(VISUALIZE_INSTRUCTIONS).toContain("overthink inline geometry");
    expect(VISUALIZE_INSTRUCTIONS).toContain('"src":"path/to/drawing.svg"');
    // The prompt should stay concise (it is injected into every Chat request).
    expect(VISUALIZE_INSTRUCTIONS.length).toBeLessThan(13000);
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("half`");
  });

  it("builds the Chat agent prompt as generic chat base + visual instructions, with no provider/model names", () => {
    expect(CHAT_SYSTEM_PROMPT.startsWith(CHAT_BASE_INSTRUCTIONS)).toBe(true);
    expect(CHAT_SYSTEM_PROMPT).toContain(VISUALIZE_INSTRUCTIONS);
    // Mermaid remains available in the visual prompt.
    expect(CHAT_BASE_INSTRUCTIONS).not.toContain("mermaid");
    expect(CHAT_SYSTEM_PROMPT).toContain("mermaid");
    // Provider/model-specific content must be stripped from both parts.
    for (const pattern of [/deepseek/i, /kimi/i, /claude/i, /openai/i, /chatgpt/i, /\bgpt\b/i, /qwen/i, /gemini/i, /llama/i, /深度求索/]) {
      expect(CHAT_SYSTEM_PROMPT, String(pattern)).not.toMatch(pattern);
    }
    expect(CHAT_BASE_INSTRUCTIONS).not.toMatch(/\b(AI model|language model|provider|OpenAI|Anthropic)\b/i);
    // The base is a general conversation prompt, not OpenCode's coding-agent prompt.
    expect(CHAT_BASE_INSTRUCTIONS).toContain("general-purpose assistant");
    expect(CHAT_SYSTEM_PROMPT.length).toBeLessThan(14000);
    // Chat prompt (base + visual skill) is written entirely in English.
    for (const text of [CHAT_BASE_INSTRUCTIONS, VISUALIZE_INSTRUCTIONS, CHAT_SYSTEM_PROMPT]) {
      expect(text, "CJK characters in Chat prompt").not.toMatch(/[\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]/);
    }
    // Display math stays outside viz blocks.
    expect(VISUALIZE_INSTRUCTIONS).toContain("No viz block or extra component is needed");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain('"type":"math"');
  });
});
