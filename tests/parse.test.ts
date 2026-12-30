import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseVizSource, parseVizValue } from "../src/core/parse.ts";
import { VISUALIZE_INSTRUCTIONS } from "../src/agent-prompt.ts";
import { CHAT_BASE_INSTRUCTIONS, CHAT_SYSTEM_PROMPT } from "../src/chat-prompt.ts";

const VIZ_SKILL_CONTENT = readFileSync(new URL("../src/skills/viz/SKILL.md", import.meta.url), "utf8");
const PLOT_SKILL_CONTENT = readFileSync(new URL("../src/skills/plot/SKILL.md", import.meta.url), "utf8");
const MINISVG_SKILL_CONTENT = readFileSync(new URL("../src/skills/minisvg/SKILL.md", import.meta.url), "utf8");
const ALL_SKILL_CONTENT = [VIZ_SKILL_CONTENT, PLOT_SKILL_CONTENT, MINISVG_SKILL_CONTENT];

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

    const bar = parseVizValue({
      type: "plot",
      kind: "bar",
      labels: ["A", "B", "C"],
      colors: ["blue", "green", "#ff0000"],
      textures: ["solid", "shaded", "soft"],
      series: [
        { name: "one", values: [1, null, 3] },
        { name: "two", values: [2, 3, 4], colors: "amber", textures: "light" },
      ],
    });
    expect(bar.ok).toBe(true);
    if (bar.ok && bar.doc.items[0].type === "plot") {
      expect(bar.doc.items[0].labels).toEqual(["A", "B", "C"]);
      expect(bar.doc.items[0].barColors).toEqual(["blue", "green", "#ff0000"]);
      expect(bar.doc.items[0].barTextures).toEqual(["solid", "shaded", "soft"]);
      expect(bar.doc.items[0].series[1].barValues).toEqual([2, 3, 4]);
    }
    expect(parseVizValue({ type: "plot", kind: "bar", series: [{ values: [1] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "bar", labels: ["A"], series: [{ values: [1, 2] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "bar", labels: ["A"], colors: ["nope"], series: [{ values: [1] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "bar", labels: ["A"], textures: ["solid", "shaded"], series: [{ values: [1] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "bar", labels: ["A"], textures: ["nope"], series: [{ values: [1] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "bar", labels: ["A"], series: [{ values: [1], points: [[0, 1]] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "bar", labels: ["A"], xRange: [0, 1], series: [{ values: [1] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "bar", labels: ["A"], yScale: "log", series: [{ values: [1] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "bar", labels: ["A"], bins: 4, series: [{ values: [1] }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "line", labels: ["A"], series: [{ points: [[0, 1]] }] }).ok).toBe(false);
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
  it("contains only valid, strict JSON examples in the resident prompt and skills", () => {
    for (const [name, text, minBlocks] of [
      ["VISUALIZE_INSTRUCTIONS", VISUALIZE_INSTRUCTIONS, 2],
      ["VIZ_SKILL_CONTENT", VIZ_SKILL_CONTENT, 2],
      ["PLOT_SKILL_CONTENT", PLOT_SKILL_CONTENT, 2],
      ["MINISVG_SKILL_CONTENT", MINISVG_SKILL_CONTENT, 1],
    ] as const) {
      const blocks = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
      expect(blocks.length, name).toBeGreaterThanOrEqual(minBlocks);
      for (const block of blocks) {
        let value: unknown;
        expect(() => {
          value = JSON.parse(block);
        }, `invalid JSON in ${name} example:\n${block}`).not.toThrow();
        const result = parseVizValue(value);
        expect(result.ok, `schema errors: ${JSON.stringify(result.errors)}\n${block}`).toBe(true);
      }
    }
  });

  it("keeps the resident visual prompt compact while skills split core, plot and minisvg references", () => {
    for (const type of ["composition", "bar", "sparkline", "plot", "matrix", "timeline", "svg"]) {
      expect(VISUALIZE_INSTRUCTIONS).toContain(type);
    }
    for (const style of [
      "solid", "pattern", "line", "minimal", "shaded", "lollipop", "classic", "gradient",
      "braille", "shades", "frame", "bold", "mini", "horizontal", "vertical",
    ]) {
      expect(VIZ_SKILL_CONTENT + PLOT_SKILL_CONTENT, style).toContain(style);
    }
    for (const feature of ["fill", "symmetric", "Mermaid", "waterfall"]) {
      expect(VIZ_SKILL_CONTENT, feature).toContain(feature);
    }
    for (const feature of ["box", "log", "edges", "step", "xerr", "yerr", "binErrors", "refs", "annotations", "Braille", "frame", "bold"]) {
      expect(PLOT_SKILL_CONTENT, feature).toContain(feature);
    }
    for (const feature of ["font-size", "data-size", "marker-end", "viewBox", "ansi:bright-blue", "ansi:0"]) {
      expect(MINISVG_SKILL_CONTENT, feature).toContain(feature);
    }
    for (const phrase of ["line art", "wireframe", "fill=\"none\"", "no highlight faces", "coloured strokes and native text labels", "Painter order", "stroke", "CJK"]) {
      expect(MINISVG_SKILL_CONTENT, phrase).toContain(phrase);
    }
    // The split keeps plot and SVG details out of the core skill.
    expect(VIZ_SKILL_CONTENT).not.toContain("Minimal wireframe / line art style");
    expect(VIZ_SKILL_CONTENT).not.toContain("binErrors");
    expect(VIZ_SKILL_CONTENT).not.toContain("xerr");
    expect(PLOT_SKILL_CONTENT).not.toContain("Minimal wireframe / line art style");
    expect(MINISVG_SKILL_CONTENT).not.toContain("binErrors");
    // Neither the resident prompt nor any skill may encourage filled/highlight faces.
    for (const text of [VISUALIZE_INSTRUCTIONS, ...ALL_SKILL_CONTENT]) {
      expect(text).not.toContain("highlight paint");
      expect(text).not.toContain("foreground/highlight");
    }
    // Geometry, physics and 3D/spatial subjects are explicitly suggested for SVG.
    for (const text of [VISUALIZE_INSTRUCTIONS, MINISVG_SKILL_CONTENT]) {
      expect(text).toContain("geometry");
      expect(text).toContain("physics");
      expect(text).toContain("3D/spatial");
      expect(text).toContain("optics");
      expect(text).toContain("mechanics");
      expect(text).toContain("physics diagrams (e.g. optics, mechanics)");
      expect(text).not.toContain("optics, mechanics, circuits");
    }
    // SVG stays encouraged, with style details delegated to minisvg.
    expect(VISUALIZE_INSTRUCTIONS).toContain("SVG when a real drawing helps");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("instead of SVG");
    expect(VISUALIZE_INSTRUCTIONS).toContain("load the `minisvg` skill for its style, palette, label, sizing and file-workflow guidance");
    expect(MINISVG_SKILL_CONTENT).toContain("You can also use a plain Unicode/ASCII text block for simple circuit-like schematics when that reads more cleanly");
    expect(MINISVG_SKILL_CONTENT).not.toContain("instead of SVG");
    // Complex/hard drawings are delegated to generated .svg files imported via src.
    expect(VISUALIZE_INSTRUCTIONS).toContain("for complex drawings write `.opencode/viz/<name>.svg`");
    expect(VISUALIZE_INSTRUCTIONS).toContain('"src":".opencode/viz/<name>.svg"');
    expect(MINISVG_SKILL_CONTENT).toContain("overthink inline geometry");
    expect(MINISVG_SKILL_CONTENT).toContain('"src":".opencode/viz/<name>.svg"');
    // The resident prompt is injected into every Chat request and must stay small;
    // each skill is loaded independently on demand.
    expect(VISUALIZE_INSTRUCTIONS.length).toBeLessThan(7000);
    for (const text of ALL_SKILL_CONTENT) {
      expect(text.length).toBeLessThan(8000);
      expect(text).not.toContain("half`");
    }
  });

  it("recommends visuals to emphasise key points without forcing them or capping their count", () => {
    expect(VISUALIZE_INSTRUCTIONS).toContain("Visuals are optional aids, not a requirement");
    expect(VISUALIZE_INSTRUCTIONS).toContain("some content strongly benefits from them: structure/process, time series, ranked or numeric comparisons, and geometry/physics/3D sketches");
    expect(VISUALIZE_INSTRUCTIONS).toContain("include a visual when it genuinely helps emphasize the key point");
    expect(VISUALIZE_INSTRUCTIONS).toContain("never force a visual into every reply or unrelated content");
    expect(VISUALIZE_INSTRUCTIONS).toContain("include a chart (e.g. bar) even if you also give a table");
    expect(VISUALIZE_INSTRUCTIONS).toContain("do not answer with a table alone");
    expect(VISUALIZE_INSTRUCTIONS).toContain("For geometry/3D questions such as cubes, hypercubes or polyhedra");
    expect(VISUALIZE_INSTRUCTIONS).toContain("cube-within-cube projection");
    expect(VISUALIZE_INSTRUCTIONS).toContain("Time series over a period");
    expect(VISUALIZE_INSTRUCTIONS).toContain("even when most values are flat");
    expect(VISUALIZE_INSTRUCTIONS).toContain("There is no fixed maximum: use as many visuals as the answer genuinely benefits from");
    expect(VISUALIZE_INSTRUCTIONS).toContain("Emphasize, do not decorate");
    expect(VISUALIZE_INSTRUCTIONS).toContain("use visuals to highlight the key takeaway, comparison or number");
    expect(VISUALIZE_INSTRUCTIONS).toContain("keep surrounding text brief and avoid repeating in prose what the visual already shows");
    expect(VISUALIZE_INSTRUCTIONS).toContain("no visual is needed unless it emphasizes an important point");
    expect(VISUALIZE_INSTRUCTIONS).toContain("Mermaid is usually the clearest choice");
    expect(VISUALIZE_INSTRUCTIONS).toContain("works well to highlight key values and patterns");
    expect(VISUALIZE_INSTRUCTIONS).toContain("prefer a wireframe `svg` sketch for geometry, physics diagrams");
    // SVG style, palette, labels and sizing live in the skill, not the resident prompt.
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("Minimal wireframe");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("font-size");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("data-size=\"small\"");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("stroke-dasharray");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("set `cols`");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("TUI computes");
    expect(MINISVG_SKILL_CONTENT).toContain("Minimal wireframe / line art style:");
    expect(MINISVG_SKILL_CONTENT).toContain("outlines only (`fill=\"none\"`), no background or filled panels");
    expect(MINISVG_SKILL_CONTENT).toContain("no highlight faces");
    expect(MINISVG_SKILL_CONTENT).toContain("Use coloured strokes and native text labels freely to distinguish parts, not for decoration");
    expect(MINISVG_SKILL_CONTENT).toContain("prefer theme semantic roles");
    expect(MINISVG_SKILL_CONTENT).toContain("Terminal palette colours (`ansi:red`, `ansi:cyan`, `ansi:bright-blue`, `ansi:0`…`ansi:15`, etc.) and raw `#rrggbb` / `rgb()` are also available");
    expect(MINISVG_SKILL_CONTENT).not.toContain("avoid grayscale/white/black terminal colours");
    expect(MINISVG_SKILL_CONTENT).toContain("keep necessary axes, dimension and extension lines, ticks/arrows, centerlines, guide lines and short labels");
    expect(MINISVG_SKILL_CONTENT).toContain("do not omit them just to look minimal");
    expect(MINISVG_SKILL_CONTENT).toContain("no decorative title/subtitle text (use the `viz` title/caption)");
    expect(MINISVG_SKILL_CONTENT).toContain("no thick/glowing/rounded strokes, opacity or `font-family` styling");
    expect(MINISVG_SKILL_CONTENT).toContain("Let S = min(viewBox width, viewBox height); set ordinary label `font-size` to about 6–10% of S");
    expect(MINISVG_SKILL_CONTENT).toContain("default 9% of min(width, height)");
    expect(MINISVG_SKILL_CONTENT).toContain("never below ~5% of S just because the viewBox is large");
    expect(MINISVG_SKILL_CONTENT).toContain("do not set `data-size=\"small\"` on ordinary labels");
    expect(MINISVG_SKILL_CONTENT).not.toContain("TUI computes the SVG width");
    expect(MINISVG_SKILL_CONTENT).not.toContain("TUI sizes the SVG");
    // Examples must demonstrate normal labels, not normalize data-size="small".
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("data-size='small'");
    expect(MINISVG_SKILL_CONTENT).not.toContain("data-size='small'");
    expect(VISUALIZE_INSTRUCTIONS).toContain("data-size='normal'");
    expect(MINISVG_SKILL_CONTENT).toContain("data-size='normal'");
    expect(VISUALIZE_INSTRUCTIONS).toContain("3D/spatial structures");
    expect(VISUALIZE_INSTRUCTIONS).toContain("write `.opencode/viz/<name>.svg` in the session workspace with Shell");
    expect(VISUALIZE_INSTRUCTIONS).toContain('"src":".opencode/viz/<name>.svg"');
    expect(MINISVG_SKILL_CONTENT).toContain("write a full `.svg` file with Shell in the session workspace at `.opencode/viz/<name>.svg`");
    expect(MINISVG_SKILL_CONTENT).toContain('"src":".opencode/viz/foo.svg"');
    expect(MINISVG_SKILL_CONTENT).toContain("`src` must be a workspace-relative `.svg` path");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("Small generated `.svg` files for visuals are an allowed exception");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("save them in the session workspace under `.opencode/viz/<name>.svg`");
    // The session-workspace location makes relative paths unambiguous: absolute-path guidance must not linger.
    for (const text of [CHAT_BASE_INSTRUCTIONS, VISUALIZE_INSTRUCTIONS, ...ALL_SKILL_CONTENT]) {
      expect(text).not.toMatch(/absolute paths?/i);
      expect(text).not.toContain("TUI-only");
    }
    expect(VISUALIZE_INSTRUCTIONS).toContain("Quantitative data, comparisons, rankings/top-N lists, trends, distributions, proportions and dense matrices");
    expect(VISUALIZE_INSTRUCTIONS).toMatch(/concise Markdown or a table is usually clearer/);
    expect(VISUALIZE_INSTRUCTIONS).toContain("never draw those with `viz`");
    expect(VISUALIZE_INSTRUCTIONS).toContain("Never invent data");
    expect(VISUALIZE_INSTRUCTIONS.indexOf("**Diagrams")).toBeLessThan(VISUALIZE_INSTRUCTIONS.indexOf("**Quantitative"));
    expect(VISUALIZE_INSTRUCTIONS.indexOf("**Quantitative")).toBeLessThan(VISUALIZE_INSTRUCTIONS.indexOf("**Simple facts"));
    expect(VISUALIZE_INSTRUCTIONS.indexOf("**Simple facts")).toBeLessThan(VISUALIZE_INSTRUCTIONS.indexOf("**Geometry, physics"));
    expect(VISUALIZE_INSTRUCTIONS).toContain("load the `viz` skill for core component fields and styles, the `plot` skill for coordinate-plot options, or the `minisvg` skill before writing an SVG");
    expect(VISUALIZE_INSTRUCTIONS).toContain("Do not fall back to plain text just to avoid loading them");
    expect(VISUALIZE_INSTRUCTIONS).toContain("If the relevant skill content is already in this conversation, do not load it again");
    expect(VISUALIZE_INSTRUCTIONS).toContain("For a simple visual covered by the resident fields/examples, you may emit it directly");
    // No forced-drawing or visual-cap language may remain.
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("Think visually by default");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("1–2 visuals by default");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("Prefer a visual over a long text answer");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("3+ bullets, rows or steps");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("Do not substitute a text-only tree");
    // Detailed routing stays resident; each skill focuses on its own field reference and examples.
    expect(VIZ_SKILL_CONTENT).toContain("Detailed field reference");
    expect(PLOT_SKILL_CONTENT).toContain("Plot reference");
    expect(MINISVG_SKILL_CONTENT).toContain("MiniSVG reference");
  });

  it("uses captions for meaning and caveats rather than repeating chart content", () => {
    expect(VISUALIZE_INSTRUCTIONS).toContain("Use `caption` for the takeaway, meaning or needed caveat");
    expect(VISUALIZE_INSTRUCTIONS).toContain("not to repeat values, labels or percentages already visible in the chart");
    for (const text of ALL_SKILL_CONTENT) {
      expect(text).toContain("use `caption` for the takeaway, meaning or needed caveat, not to repeat values, labels or percentages already shown in the chart");
    }
  });

  it("documents display math and safe file handling without renderer internals", () => {
    expect(VISUALIZE_INSTRUCTIONS).toContain("Display math");
    expect(VISUALIZE_INSTRUCTIONS).toContain("$$...$$");
    expect(VISUALIZE_INSTRUCTIONS).toContain("\\[...\\]");
    expect(VISUALIZE_INSTRUCTIONS).toContain("never in a `viz` block");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("utftex");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("TUI clients render display formulas");
    expect(VISUALIZE_INSTRUCTIONS).not.toContain('"type":"math"');
    expect(VISUALIZE_INSTRUCTIONS).not.toContain("Do not overwrite existing files without permission");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("do not overwrite existing files");
    expect(MINISVG_SKILL_CONTENT).toContain("Do not overwrite existing workspace files without permission");
  });

  it("builds the Chat agent prompt as generic chat base + compact visual instructions, with no provider/model names", () => {
    expect(CHAT_SYSTEM_PROMPT.startsWith(CHAT_BASE_INSTRUCTIONS)).toBe(true);
    expect(CHAT_SYSTEM_PROMPT).toContain(VISUALIZE_INSTRUCTIONS);
    // Mermaid remains available in the visual prompt.
    expect(CHAT_BASE_INSTRUCTIONS).not.toContain("mermaid");
    expect(CHAT_SYSTEM_PROMPT).toContain("mermaid");
    // Prompt format follows OpenCode's built-in prompt style: identity line, flat bullets, top-level headings.
    expect(CHAT_BASE_INSTRUCTIONS.startsWith("You are Chat,")).toBe(true);
    expect(CHAT_BASE_INSTRUCTIONS).toContain("\n# Working in OpenCode\n");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("\n# Boundaries and safety\n");
    expect(VISUALIZE_INSTRUCTIONS.startsWith("# Terminal visuals\n")).toBe(true);
    // Practical OpenCode working rules and safety boundaries are present.
    expect(CHAT_BASE_INSTRUCTIONS).toContain("Working in OpenCode");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("Boundaries and safety");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("AGENTS.md");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("question tool");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("Never bypass");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("do not modify workspace files");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("temporary directory");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("report what actually happened, including failures");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("The plugin provides a copy-path control in the UI, so do not repeat the saved SVG path in the reply unless the user asks");
    expect(CHAT_BASE_INSTRUCTIONS).not.toContain("tell the user where they were written");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("do not routinely append a one-sentence summary or closing recap");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("A short takeaway is welcome only when it genuinely helps after a long or complex answer");
    expect(CHAT_BASE_INSTRUCTIONS).toContain("add clarity rather than repeat what was already said");
    // Provider/model-specific content must be stripped from both parts.
    for (const pattern of [/deepseek/i, /kimi/i, /claude/i, /openai/i, /chatgpt/i, /\bgpt\b/i, /qwen/i, /gemini/i, /llama/i, /深度求索/]) {
      expect(CHAT_SYSTEM_PROMPT, String(pattern)).not.toMatch(pattern);
      for (const text of ALL_SKILL_CONTENT) expect(text, String(pattern)).not.toMatch(pattern);
    }
    expect(CHAT_BASE_INSTRUCTIONS).not.toMatch(/\b(AI model|language model|provider|OpenAI|Anthropic)\b/i);
    // The base is a general conversation prompt, not OpenCode's coding-agent prompt.
    expect(CHAT_BASE_INSTRUCTIONS).toContain("general-purpose assistant");
    expect(CHAT_SYSTEM_PROMPT.length).toBeLessThan(10000);
    // Chat prompt (base + compact visual skill), detailed reference and skill metadata are entirely English.
    for (const text of [CHAT_BASE_INSTRUCTIONS, VISUALIZE_INSTRUCTIONS, CHAT_SYSTEM_PROMPT, ...ALL_SKILL_CONTENT]) {
      expect(text, "CJK characters in Chat prompt").not.toMatch(/[\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]/);
    }
  });
});
