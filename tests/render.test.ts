import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { styleKey } from "../src/core/buffer.ts";
import { renderViz, renderVizValue, wrapText } from "../src/core/render.ts";
import { textWidth } from "../src/core/width.ts";
import { GALLERY, SHOWCASE_DOC, specFor } from "../src/preview/fixtures.ts";
import { VISUALIZE_INSTRUCTIONS } from "../src/agent-prompt.ts";

const VIZ_SKILL_CONTENT = readFileSync(new URL("../src/skills/viz/SKILL.md", import.meta.url), "utf8");

function plain(doc: unknown, width: number): string {
  const result = renderVizValue(doc, { width });
  expect(result.ok, JSON.stringify(result.errors)).toBe(true);
  return result.buffer.text();
}

function renderGallery(type: string, style: string, width = 44) {
  const chart = GALLERY.find((c) => c.type === type)!;
  const variant = chart.variants.find((v) => v.style === style);
  expect(variant, `${type}/${style}`).toBeDefined();
  const result = renderVizValue({ v: 1, items: [specFor(chart, variant!)] }, { width });
  expect(result.ok, JSON.stringify(result.errors)).toBe(true);
  return result;
}

const GALLERY_COUNTS: Record<string, number> = {
  composition: 4,
  bar: 4,
  sparkline: 4,
  plot: 4,
  matrix: 3,
  timeline: 2,
  waterfall: 2,
  "svg-3d": 3,
  "svg-tech": 3,
};

describe("gallery contract", () => {
  it("publishes every board with its expected style or example count", () => {
    expect(GALLERY.map((c) => c.type)).toEqual(Object.keys(GALLERY_COUNTS));
    for (const chart of GALLERY) {
      const expected = GALLERY_COUNTS[chart.type];
      expect(chart.variants, chart.type).toHaveLength(expected);
      expect(new Set(chart.variants.map((v) => v.style)).size, chart.type).toBe(expected);
      expect(chart.variants[0].isDefault, `${chart.type} default`).toBe(true);
    }
    expect(GALLERY.find((c) => c.type === "matrix")!.variants.map((v) => v.style)).toEqual(["solid", "shades", "mini"]);
    expect(GALLERY.find((c) => c.type === "timeline")!.variants.map((v) => v.style)).toEqual(["horizontal", "vertical"]);
  });

  it("renders every style at every width without overflow or control characters", () => {
    const widths = [24, 28, 32, 36, 40, 44, 52, 60, 80, 120];
    for (const chart of GALLERY) {
      for (const variant of chart.variants) {
        for (const width of widths) {
          const result = renderGallery(chart.type, variant.style, width);
          for (const line of result.buffer.textLines()) {
            expect(textWidth(line), `${chart.type}/${variant.style}@${width}: ${line}`).toBeLessThanOrEqual(width);
            expect(line).not.toMatch(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/);
          }
          expect(result.buffer.height, `${chart.type}/${variant.style}@${width}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("produces visibly distinct outputs for every style of each type", () => {
    for (const chart of GALLERY) {
      const signatures = chart.variants.map((variant) => {
        const result = renderGallery(chart.type, variant.style, 44);
        const styleSignature = Array.from({ length: result.buffer.height }, (_, y) =>
          result.buffer.spans(y).map((span) => `${span.text}:${styleKey(span.style)}`).join("|"),
        ).join("\n");
        return result.buffer.text() + "\n" + styleSignature;
      });
      expect(new Set(signatures).size, chart.type).toBe(chart.variants.length);
    }
  });

  it("keeps rendered content inside a narrow card at 24 columns", () => {
    for (const chart of GALLERY) {
      for (const variant of chart.variants) {
        const result = renderGallery(chart.type, variant.style, 24);
        for (const line of result.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(24);
      }
    }
  });
});

describe("composition", () => {
  it("renders percentages, raw values and all four visual treatments", () => {
    const solid = renderGallery("composition", "solid");
    expect(solid.buffer.text()).toContain("45%");
    expect(solid.buffer.text()).toContain("45 GB");
    expect(solid.buffer.text()).toContain("静态资源");
    // Solid style paints segment backgrounds with series roles.
    const bgRoles = Array.from({ length: solid.buffer.height }, (_, y) => solid.buffer.spans(y))
      .flat()
      .flatMap((s) => (s.style.bg ? [s.style.bg] : []));
    expect(bgRoles).toContain("series-0");
    expect(bgRoles).toContain("series-3");

    const pattern = renderGallery("composition", "pattern").buffer.text();
    for (const glyph of ["█", "▓", "▒", "░"]) expect(pattern).toContain(glyph);

    const line = renderGallery("composition", "line").buffer.text();
    expect(line).toContain("┃");
    expect(line).toContain("━");
    expect(line).toContain("45%");
    expect(line).not.toContain("█ 静态资源");

    // Default minimal: flat segments, percentages underneath, legend with markers separately.
    const minimal = renderGallery("composition", "minimal");
    expect(minimal.buffer.text()).toContain("▬");
    expect(minimal.buffer.text()).toContain("45%");
    expect(minimal.buffer.text()).toContain("■");
    expect(minimal.buffer.text()).not.toContain("┃");
    const minLines = minimal.buffer.textLines();
    expect(minLines[1]).toMatch(/^[▬ ]+$/);
    expect(minLines[2]).toContain("45%");
    expect(minLines.slice(3).join("\n")).toContain("■");
    // Omitting style yields exactly the minimal layout.
    const implicit = renderVizValue(
      { type: "composition", ...(GALLERY.find((c) => c.type === "composition")!.base as object) },
      { width: 44 },
    );
    expect(implicit.buffer.text()).toBe(minimal.buffer.text());
  });

  it("supports fill color, texture and thickness on composition", () => {
    const doc = {
      type: "composition",
      title: "Filled",
      segments: [
        { label: "A", value: 60 },
        { label: "B", value: 40 },
      ],
      fill: { color: "amber", texture: "soft", thickness: 2 },
    };
    const filled = renderVizValue(doc, { width: 44 });
    expect(filled.ok).toBe(true);
    const lines = filled.buffer.textLines();
    // Title, two bar rows (thickness 2), percentages, legend(s).
    expect(lines[1]).toMatch(/^[▒ ]+$/);
    expect(lines[2]).toMatch(/^[▒ ]+$/);
    expect(lines[3]).toContain("60%");
    expect(lines[3]).toContain("40%");
    for (const y of [1, 2]) {
      const barSpans = filled.buffer.spans(y).filter((s) => s.text.trim().length > 0);
      expect(barSpans.every((s) => s.style.fg === "series-2"), JSON.stringify(barSpans)).toBe(true);
    }

    const thin = renderVizValue({ ...doc, fill: { color: "amber", texture: "soft", thickness: 1 } }, { width: 44 });
    expect(thin.buffer.height).toBe(filled.buffer.height - 1);
  });

  it("degrades to a wrapped text legend below 16 columns", () => {
    const doc = { type: "composition", segments: [{ label: "A", value: 1 }, { label: "B", value: 3 }] };
    const result = renderVizValue(doc, { width: 12 });
    expect(result.ok).toBe(true);
    for (const line of result.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(12);
    expect(result.buffer.text()).toContain("25%");
  });
});

describe("bar", () => {
  const negativeBar = {
    type: "bar",
    style: "lollipop",
    title: "净现金流",
    labels: ["1月", "2月", "3月", "4月", "5月", "6月"],
    series: [{ name: "净额", values: [32, 18, -12, -26, 9, 41] }],
    mode: "single",
  };

  it("renders the four visual treatments with minimal as the default", () => {
    const implicit = renderVizValue(
      { type: "bar", ...(GALLERY.find((c) => c.type === "bar")!.base as object) },
      { width: 44 },
    );
    expect(implicit.buffer.text()).toBe(renderGallery("bar", "minimal").buffer.text());

    const solid = renderGallery("bar", "solid").buffer.text();
    expect(solid).toContain("产品 A");
    expect(solid).toContain("产品 B");
    expect(solid).toContain("█");
    expect(solid).toContain("┬");

    const shaded = renderGallery("bar", "shaded").buffer.text();
    expect(shaded).toContain("▓");
    expect(shaded).toContain("█");

    const lollipop = renderGallery("bar", "lollipop").buffer.text();
    expect(lollipop).toContain("●");
    expect(lollipop).toContain("─");

    const minimal = renderGallery("bar", "minimal").buffer.text();
    expect(minimal).toContain("▬");
    expect(minimal).not.toContain("└");
    expect(minimal).not.toContain("┬");
  });

  it("places negative values on the other side of the zero line", () => {
    const output = plain({ v: 1, items: [negativeBar] }, 60);
    expect(output).toContain("-12");
    expect(output).toContain("-26");
    expect(output).toContain("│");
    const rows = output.split("\n");
    // March (-12) has lollipop cells to the left of the zero line, January (32) to the right.
    const march = rows.find((line) => line.startsWith("3月"))!;
    const january = rows.find((line) => line.startsWith("1月"))!;
    expect(march.indexOf("│")).toBeGreaterThan(0);
    expect(january.indexOf("│")).toBeGreaterThan(0);
    expect(march.indexOf("○")).toBeGreaterThanOrEqual(0);
    expect(march.indexOf("○")).toBeLessThan(march.indexOf("│"));
    expect(january.indexOf("●")).toBeGreaterThan(january.indexOf("│"));
  });

  it("stacks positive and negative series around zero", () => {
    const doc = {
      type: "bar",
      style: "solid",
      labels: ["1月", "2月"],
      series: [
        { name: "收入", values: [30, 42] },
        { name: "成本", values: [-22, -35] },
      ],
      mode: "stacked",
    };
    const output = plain({ v: 1, items: [doc] }, 60);
    expect(output).toContain("收入");
    expect(output).toContain("成本");
    expect(output).toContain("│");
    expect(output).toContain(" 8");
    expect(output).toContain(" 7");
  });

  it("handles all-zero data and missing values", () => {
    const zero = plain({ type: "bar", style: "solid", labels: ["A", "B"], series: [{ values: [0, 0] }] }, 44);
    expect(zero).toContain("0");
    expect(zero).toContain("─");
    const zeroMinimal = plain({ type: "bar", labels: ["A", "B"], series: [{ values: [0, 0] }] }, 44);
    expect(zeroMinimal).toContain("0");
    expect(zeroMinimal).not.toContain("┬");
    const missing = plain({ type: "bar", labels: ["A", "B"], series: [{ values: [null, 5] }] }, 44);
    expect(missing).toContain("–");
  });

  it("supports fill color, texture and thickness (1–3 rows) on minimal bars", () => {
    const base = {
      type: "bar",
      title: "Filled bars",
      labels: ["A", "B"],
      series: [{ values: [2, 4] }],
      showValues: true,
    };
    const thin = renderVizValue(base, { width: 40 });
    const thick = renderVizValue({ ...base, fill: { color: "amber", texture: "soft", thickness: 3 } }, { width: 40 });
    expect(thick.ok).toBe(true);
    expect(thin.ok).toBe(true);
    // Two single-row bars grow to six bar rows (3 rows each), labels included.
    expect(thick.buffer.height).toBe(thin.buffer.height + 4);
    const lines = thick.buffer.textLines();
    const labelRows = lines.map((line, i) => (line.includes("A") || line.includes("B") ? i : -1)).filter((i) => i >= 0);
    expect(labelRows).toHaveLength(2);
    // Each logical bar has 3 rows with the soft-texture glyph; labels and values sit on the middle row.
    for (const labelRow of labelRows) {
      for (const y of [labelRow - 1, labelRow, labelRow + 1]) {
        const barSpans = thick.buffer.spans(y).filter((s) => s.text.includes("▒"));
        expect(barSpans.length, `row ${y}`).toBeGreaterThan(0);
        expect(barSpans.every((s) => s.style.fg === "series-2")).toBe(true);
      }
    }
    expect(lines[labelRows[0]]).toContain("2");
    expect(lines[labelRows[1]]).toContain("4");

    // Texture override applies to the shaded style too, while the default keeps its end cap.
    const autoShaded = plain({ type: "bar", style: "shaded", labels: ["A"], series: [{ values: [5] }] }, 36);
    expect(autoShaded).toContain("▓");
    expect(autoShaded).toContain("█");
    const lightShaded = plain(
      { type: "bar", style: "shaded", labels: ["A"], series: [{ values: [5] }], fill: { texture: "light" } },
      36,
    );
    expect(lightShaded).toContain("░");
    expect(lightShaded).not.toContain("█");
  });
});

describe("sparkline", () => {
  const DECLINING = [34.2, 33.8, 33.1, 32.2, 31.1, 30.2, 29.4, 28.4, 27.7, 27.0, 26.6, 27.1];

  it("defaults to classic and paints negative growth red with start, end and change rate", () => {
    const result = renderGallery("sparkline", "classic");
    const text = result.buffer.text();
    expect(text).toContain("34.2 → 27.1");
    expect(text).toContain("Δ -20.8%");
    expect(text).toContain("27.1%");
    expect(text).toMatch(/[▁▂▃▄▅▆▇█]/);
    const mainRoles = new Set(result.buffer.spans(1).flatMap((s) => (s.style.fg ? [s.style.fg] : [])));
    expect(mainRoles.has("danger")).toBe(true);
    expect(mainRoles.has("success")).toBe(false);
    // The trailing value and the delta label are red as well.
    const suffix = result.buffer.spans(1).find((s) => s.text.includes("27.1%"));
    expect(suffix?.style.fg).toBe("danger");
    const delta = result.buffer.spans(2).find((s) => s.text.includes("Δ -20.8%"));
    expect(delta?.style.fg).toBe("danger");

    const implicit = renderVizValue(
      { type: "sparkline", ...(GALLERY.find((c) => c.type === "sparkline")!.base as object) },
      { width: 44 },
    );
    expect(implicit.buffer.text()).toBe(text);
  });

  it("paints growth green and flat series accent-colored", () => {
    const up = renderVizValue({ type: "sparkline", values: [1, 2, 3, 4, 5] }, { width: 40 });
    const upRoles = new Set(up.buffer.spans(1).flatMap((s) => (s.style.fg ? [s.style.fg] : [])));
    expect(upRoles.has("success")).toBe(true);
    expect(upRoles.has("danger")).toBe(false);
    expect(up.buffer.text()).toContain("Δ +400%");

    const flat = renderVizValue({ type: "sparkline", values: [5, 5, 5, 5] }, { width: 40 });
    const flatRoles = new Set(flat.buffer.spans(1).flatMap((s) => (s.style.fg ? [s.style.fg] : [])));
    expect(flatRoles.has("accent")).toBe(true);
    expect(flat.buffer.text()).toContain("Δ 0%");
  });

  it("supports symmetric gradient coloring via fill.color on classic", () => {
    const gradient = renderVizValue(
      { type: "sparkline", title: "Retention", unit: "%", values: DECLINING, fill: { color: "gradient" } },
      { width: 46 },
    );
    expect(gradient.ok).toBe(true);
    const roles = gradient.buffer.spans(1).flatMap((s) => (s.style.fg ? [s.style.fg] : []));
    // High values are red/amber, the center is neutral, low values are blue/cyan.
    for (const role of ["series-3", "series-2", "muted", "series-0", "series-5"]) {
      expect(roles, role).toContain(role);
    }
    // Delta semantics are independent of the fill gradient (still red for negative growth).
    const delta = gradient.buffer.spans(2).find((s) => s.text.includes("Δ -20.8%"));
    expect(delta?.style.fg).toBe("danger");
    const suffix = gradient.buffer.spans(1).find((s) => s.text.includes("27.1%"));
    expect(suffix?.style.fg).toBe("series-5");

    // The `gradient` style is classic glyphs + gradient coloring.
    const styleGradient = renderVizValue(
      { type: "sparkline", style: "gradient", title: "Retention", unit: "%", values: DECLINING },
      { width: 46 },
    );
    const styleRoles = styleGradient.buffer.spans(1).flatMap((s) => (s.style.fg ? [s.style.fg] : []));
    const fillRoles = gradient.buffer.spans(1).flatMap((s) => (s.style.fg ? [s.style.fg] : []));
    expect(styleRoles).toEqual(fillRoles);
    expect(styleGradient.buffer.text()).toBe(gradient.buffer.text());

    // Symmetric around zero when the data crosses zero.
    const crossing = renderVizValue(
      { type: "sparkline", title: "Crossing", values: [-10, -5, 0, 5, 10], fill: { color: "gradient" } },
      { width: 40 },
    );
    const crossRoles = crossing.buffer.spans(1).flatMap((s) => (s.style.fg ? [s.style.fg] : []));
    expect(crossRoles).toContain("series-5"); // -10 extreme low
    expect(crossRoles).toContain("series-3"); // +10 extreme high
    expect(crossRoles).toContain("muted"); // zero is neutral
  });

  it("accepts fixed fill colors while keeping delta semantics", () => {
    const fixed = renderVizValue(
      { type: "sparkline", title: "Fixed", values: [4, 3, 2, 1], fill: { color: "violet" } },
      { width: 40 },
    );
    const glyphRoles = fixed.buffer.spans(1).filter((s) => /[▁▂▃▄▅▆▇█]/.test(s.text)).flatMap((s) => (s.style.fg ? [s.style.fg] : []));
    expect(new Set(glyphRoles)).toEqual(new Set(["series-4"]));
    const suffix = fixed.buffer.spans(1).find((s) => s.text.includes("1"));
    expect(suffix?.style.fg).toBe("series-4");
    const delta = fixed.buffer.spans(2).find((s) => s.text.includes("Δ"));
    expect(delta?.style.fg).toBe("danger");
  });

  it("uses distinct glyph systems for braille and shades", () => {
    const braille = renderGallery("sparkline", "braille").buffer.text();
    expect(braille).toMatch(/[\u2800-\u28FF]/);
    expect(braille).toContain("Δ -20.8%");

    const shades = renderGallery("sparkline", "shades").buffer.text();
    expect(shades).toMatch(/[░▒▓█]/);
    expect(shades).not.toMatch(/[▁▂▃▄▅▆▇]/);
  });

  it("handles flat data, gaps and single points without NaN output", () => {
    const flat = plain({ type: "sparkline", values: [5, 5, null, 5, 5, 5] }, 44);
    expect(flat).toContain("5 → 5");
    expect(flat).toContain("Δ 0%");
    expect(flat).not.toContain("NaN");
    const single = plain({ type: "sparkline", style: "braille", values: [7] }, 44);
    expect(single).toContain("7 → 7");
    expect(single).not.toContain("NaN");
    const zeroStart = plain({ type: "sparkline", values: [0, 1, 2, 3] }, 44);
    expect(zeroStart).toContain("Δ n/a");
  });
});

describe("plot", () => {
  const cartesian = GALLERY.find((c) => c.type === "plot")!;
  const base = { ...cartesian.base };

  it("defaults to a right-angle frame with repo-positioned labels and dense vertical rules", () => {
    const implicit = renderVizValue({ type: "plot", ...base }, { width: 44 });
    const frame = renderGallery("plot", "frame", 44);
    expect(implicit.buffer.text()).toBe(frame.buffer.text());

    const lines = frame.buffer.textLines();
    const text = lines.join("\n");
    // Right-angle corners only; no rounded box drawing characters remain.
    for (const glyph of ["┌", "┐", "└", "┘", "─", "│"]) expect(text, glyph).toContain(glyph);
    for (const glyph of ["╭", "╮", "╰", "╯"]) expect(text, glyph).not.toContain(glyph);
    // Dense vertical dashed rules use ┊; horizontal guides remain light dots.
    expect(text).toContain("┊");
    expect(text).toContain("·");
    // y label sits left-aligned in its own row above the frame; x label is centred below the ticks.
    const yIndex = lines.findIndex((line) => line === "延迟 ms");
    const topIndex = lines.findIndex((line) => line.includes("┌"));
    expect(yIndex).toBeGreaterThanOrEqual(0);
    expect(yIndex).toBeLessThan(topIndex);
    const xIndex = lines.findIndex((line) => line.trim() === "并发请求");
    const bottomTickIndex = lines.findIndex((line) => /^\s+\d/.test(line) && line.includes("0"));
    expect(xIndex).toBeGreaterThan(topIndex);
    expect(xIndex).toBeGreaterThan(bottomTickIndex - 1);
    // Leading AND trailing space show the label is centred under the plot, not left-aligned.
    const xLine = lines[xIndex];
    const leading = xLine.length - xLine.trimStart().length;
    expect(leading).toBeGreaterThan(5);
    expect(xLine.trimEnd().length - xLine.trimStart().length).toBeGreaterThan(5);
    // Legend comes after the x label.
    const legendIndex = lines.findIndex((line) => line.includes("p50") && line.includes("p95") && !line.includes("⣀"));
    expect(legendIndex).toBeGreaterThan(xIndex);
  });

  it("renders four distinct coordinate styles with braille marks and a legend", () => {
    const classic = renderGallery("plot", "classic").buffer.text();
    expect(classic).toMatch(/[\u2800-\u28FF]/);
    expect(classic).toContain("└");
    expect(classic).toContain("│");
    expect(classic).toContain("┊");
    expect(classic).toContain("p50");
    expect(classic).toContain("p95");
    expect(classic).toContain("延迟 ms");
    expect(classic).toContain("并发请求");
    expect(classic).not.toContain("╭");

    const minimal = renderGallery("plot", "minimal").buffer.text();
    expect(minimal).not.toContain("┌");
    expect(minimal).not.toContain("└");
    expect(minimal).toContain("─");
    expect(minimal).toContain("p50");
    // Labels move with the axes in every style: y label first, x label last before the legend.
    const minLines = minimal.split("\n");
    expect(minLines.findIndex((line) => line === "延迟 ms")).toBeLessThan(minLines.findIndex((line) => line.includes("─")));
    expect(minLines.findIndex((line) => line.trim() === "并发请求")).toBeGreaterThan(minLines.findIndex((line) => line.includes("─")));

    const bold = renderGallery("plot", "bold").buffer.text();
    expect(bold).toContain("┗");
    expect(bold).toContain("┿");
    expect(bold).toContain("┃");
  });

  it("plots line, scatter and function curves without crashing", () => {
    const scatter = plain(
      { type: "plot", kind: "scatter", style: "bold", title: "Scatter", series: [{ name: "s", points: [[0, 0], [1, 1], [2, 4], [3, 9]] }] },
      48,
    );
    // Scatter points use native Unicode markers instead of Braille dots.
    expect(scatter).toContain("●");
    expect(scatter).toContain("Scatter");
    expect(scatter).not.toMatch(/[\u2800-\u28FF]/);

    const fn = plain(
      {
        type: "plot",
        kind: "function",
        style: "frame",
        title: "Damped",
        expr: "sin(x) * exp(-x/6)",
        xRange: [0, 18],
        yRange: [-0.4, 1.05],
      },
      52,
    );
    expect(fn).toMatch(/[\u2800-\u28FF]/);
    expect(fn).toContain("y = sin(x) * exp(-x/6)");
    expect(fn).toContain("┌");
    expect(fn).toContain("┊");
    expect(fn).not.toContain("╭");
  });

  it("draws histograms with integer count axes", () => {
    const output = plain(
      {
        type: "plot",
        kind: "histogram",
        style: "classic",
        title: "Latency distribution",
        bins: 8,
        xLabel: "latency ms",
        series: [
          { name: "hit", values: [12, 14, 13, 15, 18, 16, 22, 19, 25, 21, 17, 14, 16, 15, 13] },
          { name: "miss", values: [24, 28, 35, 31, 42, 38, 51, 46, 33, 29, 44, 57, 36, 39] },
        ],
      },
      64,
    );
    expect(output).toContain("Latency distribution");
    expect(output).toContain("hit");
    expect(output).toContain("miss");
    expect(output).toMatch(/█|▁|▂|▃|▄|▅|▆|▇/);
    // Y labels must be whole numbers: look for the "0 ┤" and check no decimal tick near the axis.
    expect(output).toMatch(/\b[0-9]+ ┤/);
  });

  it("draws vertical categorical bars with per-label colours/textures and width that adapts", () => {
    const doc = {
      type: "plot",
      kind: "bar",
      title: "Scores",
      labels: ["A", "B", "C"],
      colors: ["blue", "green", "amber"],
      textures: ["solid", "shaded", "soft"],
      series: [{ name: "score", values: [10, 20, 30] }],
    };
    const result = renderVizValue(doc, { width: 60 });
    expect(result.ok).toBe(true);
    const text = result.buffer.text();
    expect(text).toContain("Scores");
    expect(text).toContain("A");
    expect(text).toContain("B");
    expect(text).toContain("C");
    expect(text).toContain("█");
    expect(text).toContain("▓");
    expect(text).toContain("▒");
    // The shaded bar uses the green series role; the soft bar uses amber.
    const styled = new Map<string, string | undefined>();
    for (let y = 0; y < result.buffer.height; y++) {
      for (let x = 0; x < result.buffer.width; x++) {
        const cell = result.buffer.get(x, y);
        if (cell && (cell.ch === "▓" || cell.ch === "▒")) styled.set(cell.ch, cell.style.fg);
      }
    }
    expect(styled.get("▓")).toBe("series-1");
    expect(styled.get("▒")).toBe("series-2");

    // Values sit on the row immediately below category labels, coloured like their bars.
    const plainLines = result.buffer.text().split("\n");
    const labelLine = plainLines.findIndex((line) => /\bA\b/.test(line) && /\bB\b/.test(line) && /\bC\b/.test(line));
    expect(labelLine).toBeGreaterThanOrEqual(0);
    expect(plainLines[labelLine + 1]).toMatch(/10\s+20\s+30/);
    const valueTokens = new Map<string, string | undefined>();
    for (let y = 0; y < result.buffer.height; y++) {
      for (const span of result.buffer.spans(y)) {
        if (span.style.fg && span.style.fg.startsWith("series-")) {
          for (const value of ["10", "20", "30"]) {
            if (span.text.includes(value)) valueTokens.set(value, span.style.fg);
          }
        }
      }
    }
    expect(valueTokens.get("10")).toBe("series-0");
    expect(valueTokens.get("20")).toBe("series-1");
    expect(valueTokens.get("30")).toBe("series-2");

    // showValues: false omits the value row.
    const hidden = renderVizValue({ ...doc, showValues: false }, { width: 60 });
    expect(hidden.ok).toBe(true);
    if (hidden.ok) {
      const hiddenLines = hidden.buffer.text().split("\n");
      const hiddenLabelLine = hiddenLines.findIndex((line) => /\bA\b/.test(line) && /\bB\b/.test(line) && /\bC\b/.test(line));
      expect(hiddenLines[hiddenLabelLine + 1] ?? "").not.toMatch(/10\s+20\s+30/);
    }

    const widestRun = (width: number): number => {
      const lines = plain(doc, width).split("\n");
      let best = 0;
      for (const line of lines) {
        const matches = line.match(/█+/g) ?? [];
        for (const run of matches) best = Math.max(best, [...run].length);
      }
      return best;
    };
    expect(widestRun(64)).toBeGreaterThan(widestRun(34));
  });

  it("keeps TUI plot-bar groups equally spaced when cells do not divide evenly", () => {
    const doc = {
      type: "plot",
      kind: "bar",
      labels: Array.from({ length: 10 }, (_, i) => `L${i + 1}`),
      height: 10,
      series: [
        { name: "M", values: Array.from({ length: 10 }, () => 5) },
        { name: "F", values: Array.from({ length: 10 }, () => 4) },
      ],
    };
    const result = renderVizValue(doc, { width: 128 });
    expect(result.ok).toBe(true);
    let runs: Array<{ start: number; width: number; fg: string }> = [];
    for (let y = 0; y < result.buffer.height && runs.length < 20; y++) {
      const cells: Array<{ x: number; fg: string }> = [];
      for (let x = 0; x < result.buffer.width; x++) {
        const cell = result.buffer.get(x, y);
        if (cell && cell.style.fg && cell.style.fg.startsWith("series-") && cell.ch !== " ") {
          cells.push({ x, fg: cell.style.fg });
        }
      }
      const rowRuns: typeof runs = [];
      for (let i = 0; i < cells.length; i++) {
        if (i > 0 && cells[i].x === cells[i - 1].x + 1) {
          rowRuns[rowRuns.length - 1].width += 1;
        } else {
          rowRuns.push({ start: cells[i].x, width: 1, fg: cells[i].fg });
        }
      }
      if (rowRuns.length === 20) runs = rowRuns;
    }
    expect(runs).toHaveLength(20);
    expect(new Set(runs.map((run) => run.width)).size).toBe(1);
    const starts = runs.filter((run, i) => i % 2 === 0).map((run) => run.start);
    const gaps = starts.slice(1).map((start, i) => start - starts[i]);
    expect(new Set(gaps).size).toBe(1);
  });

  it("keeps TUI plot-bar horizontal grid rows equally spaced", () => {
    const result = renderVizValue(
      {
        type: "plot",
        kind: "bar",
        labels: ["A", "B"],
        height: 12,
        series: [{ values: [7.48, 7.03] }],
      },
      { width: 50 },
    );
    expect(result.ok).toBe(true);
    const gridRows: number[] = [];
    for (let y = 0; y < result.buffer.height; y++) {
      let dots = 0;
      for (let x = 0; x < result.buffer.width; x++) {
        const cell = result.buffer.get(x, y);
        if (cell?.ch === "·") dots++;
      }
      if (dots >= 8) gridRows.push(y);
    }
    expect(gridRows.length).toBeGreaterThanOrEqual(3);
    const gaps = gridRows.slice(1).map((row, index) => row - gridRows[index]);
    expect(new Set(gaps).size).toBe(1);
  });

  it("requires explicit ranges for function plots and falls back cleanly when they are absent", () => {
    const result = renderVizValue({ type: "plot", kind: "function", expr: "sin(x)" }, { width: 44 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const paths = result.errors.map((e) => e.path);
      expect(paths).toContain("$.xRange");
      expect(paths).toContain("$.yRange");
      expect(result.buffer.text()).toContain("cannot render");
    }
  });

  it("falls back to a compact summary at very narrow widths", () => {
    const result = renderVizValue({ v: 1, items: [base] }, { width: 24 });
    expect(result.ok).toBe(true);
    for (const line of result.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(24);
  });
});

describe("matrix", () => {
  it("offers solid, shades and mini; solid and shades use 2-cell square data cells", () => {
    const base = GALLERY.find((c) => c.type === "matrix")!.base;
    const implicit = renderVizValue({ type: "matrix", ...base }, { width: 44 });
    const solid = renderGallery("matrix", "solid", 44);
    expect(implicit.buffer.text()).toBe(solid.buffer.text());

    for (const style of ["solid", "shades"]) {
      const result = renderGallery("matrix", style, 48);
      const lines = result.buffer.textLines();
      const text = lines.join("\n");
      // Cells are packed together with no gap and no separator column. The column
      // labels are stacked vertically above them, separated from the body by a top rule.
      expect(text).not.toContain("│");
      expect(text).toContain("周周周周周周周");
      expect(text).toContain("一二三四五六日");
      expect(lines).toContain("      " + "─".repeat(14));
      const dataRows = lines.filter((line) => /^(00|04|08|12|16|20)–/.test(line));
      expect(dataRows, style).toHaveLength(6);
      for (const row of dataRows) {
        // label + one space + seven adjacent 2-cell squares.
        const label = row.slice(0, 5);
        expect(label, row).toMatch(/^(00|04|08|12|16|20)–(04|08|12|16|20|24)$/);
        expect(row[5], row).toBe(" ");
        const cells = row.slice(6);
        expect(textWidth(cells), `${style} body ${row}`).toBe(14);
        for (let c = 0; c < 7; c++) {
          expect(textWidth(cells.slice(c * 2, c * 2 + 2)), `${style} cell ${c}`).toBe(2);
        }
      }
      if (style === "solid") {
        expect(dataRows[0]).toBe("00–04 ██████████████");
        expect(lines.some((line) => line.includes("░░"))).toBe(false);
      } else {
        expect(text).toMatch(/[░▒▓█]{2}/);
        expect(text).toContain("██");
      }
    }
  });

  it("extends the heat legend into a longer color bar", () => {
    const solidLines = renderGallery("matrix", "solid", 48).buffer.textLines();
    const solidLegend = solidLines[solidLines.length - 1];
    const solidBar = /█+/.exec(solidLegend.split(" ")[1] ?? "")?.[0] ?? "";
    expect(solidLegend.startsWith("5 ")).toBe(true);
    expect(solidBar.length).toBeGreaterThanOrEqual(16);
    expect(solidLegend.trimEnd().endsWith("92")).toBe(true);

    const shadeLegend = renderGallery("matrix", "shades", 48).buffer.textLines().at(-1)!;
    const shadeBar = shadeLegend.split(" ")[1] ?? "";
    expect(shadeBar.length).toBeGreaterThanOrEqual(16);
    expect(shadeBar).toContain("░▒▓█");
  });

  it("renders mini as one 2-char square per 2×2 block of data cells (four half-blocks)", () => {
    const mini = renderGallery("matrix", "mini", 48);
    const lines = mini.buffer.textLines();
    const text = lines.join("\n");
    expect(text).toContain("周一/周二 · 周三/周四 · 周五/周六 · 周日");
    expect(text).toContain("00–08");
    expect(text).toContain("08–16");
    expect(text).toContain("16–24");
    expect(text).not.toContain("00–04 ");
    const bandRows = lines.filter((line) => /^(00|08|16)–/.test(line));
    expect(bandRows).toHaveLength(3);
    expect(text).not.toContain("│");
    expect(lines).toContain("      " + "─".repeat(8)); // top divider spans the 4 packed 2-cell squares
    for (const row of bandRows) {
      // label + space + four adjacent 2-char squares = 8 characters in the body.
      expect(row[5]).toBe(" ");
      const body = row.slice(6);
      expect(textWidth(body)).toBe(8);
      for (let g = 0; g < 4; g++) expect(textWidth(body.slice(g * 2, g * 2 + 2)), `square ${g}`).toBe(2);
    }
    expect(bandRows[0]).toBe("00–08 ▀▀▀▀▀▀▀·");

    // Row "08–16" packs rows 08–12 (top) and 12–16 (bottom):
    // top-left 58 / bottom-left 78 → fg heat-4, bg heat-6.
    // top-right 64 / bottom-right 86 → fg heat-5, bg heat-7.
    const y = lines.findIndex((line) => line.startsWith("08–16"));
    const spans = mini.buffer.spans(y);
    expect(spans.some((s) => s.style.fg === "heat-4" && s.style.bg === "heat-6" && s.text.includes("▀"))).toBe(true);
    expect(spans.some((s) => s.style.fg === "heat-5" && s.style.bg === "heat-7" && s.text.includes("▀"))).toBe(true);
    // Background roles paint lower halves; foreground roles paint upper halves.
    expect(spans.flatMap((s) => (s.style.bg ? [s.style.bg] : [])).length).toBeGreaterThan(0);
  });

  it("renders numeric mode with row labels, nulls and values", () => {
    const output = plain(
      {
        type: "matrix",
        style: "solid",
        title: "Table",
        rows: ["A", "B", "C"],
        cols: ["X", "Y", "Z", "W"],
        values: [
          [1, 2, null, 4],
          [-5, 0, 3, 2.5],
          [7, 8, 9, 10],
        ],
        showValues: true,
      },
      56,
    );
    expect(output).toContain("A");
    expect(output).toContain("B");
    expect(output).toContain("C");
    expect(output).toContain("–");
    expect(output).toContain("2.5");
    expect(output).toContain("10");
  });

  it("keeps the lowest numeric heatmap values readable by using the upper half of the heat ramp", () => {
    const result = renderVizValue(
      {
        type: "matrix",
        rows: ["row"],
        cols: ["A", "B", "C", "D"],
        values: [[0, 1, 7, 8]],
        showValues: true,
        min: 0,
        max: 8,
      },
      { width: 48 },
    );
    expect(result.ok).toBe(true);
    // Inspect only the data row (the legend gradient intentionally uses the full heat ramp).
    const dataRow = result.buffer.textLines().findIndex((line) => line.startsWith("row"));
    expect(dataRow).toBeGreaterThanOrEqual(0);
    const heatSpans = result.buffer.spans(dataRow).filter((s) => s.style.fg?.startsWith("heat-"));
    const allowed = new Set(["heat-4", "heat-5", "heat-6", "heat-7"]);
    expect(heatSpans.length).toBeGreaterThanOrEqual(4);
    for (const span of heatSpans) expect(allowed.has(span.style.fg as string), `${span.text} → ${span.style.fg}`).toBe(true);
    // 0 and 1 map to heat-4 (visible accent), 7 and 8 to heat-7: every number still carries colour.
    expect(heatSpans.find((s) => s.text.trim() === "0")?.style.fg).toBe("heat-4");
    expect(heatSpans.find((s) => s.text.trim() === "1")?.style.fg).toBe("heat-4");
    expect(heatSpans.find((s) => s.text.trim() === "8")?.style.fg).toBe("heat-7");
  });

  it("clips columns with an explicit note instead of silently dropping data", () => {
    const rows = ["r"];
    const cols = Array.from({ length: 20 }, (_, i) => `c${i}`);
    const output = plain({ type: "matrix", style: "solid", rows, cols, values: [cols.map((_, i) => i)] }, 30);
    expect(output).toMatch(/… \d+ columns hidden \(narrow\)/);
  });

  it("marks an all-null matrix as empty", () => {
    const output = plain({ type: "matrix", rows: ["r"], cols: ["c"], values: [[null]] }, 40);
    expect(output).toContain("No numeric values in the matrix");
  });
});

describe("documents and fallback", () => {
  it("stacks multiple components, title and caption", () => {
    const result = renderVizValue(SHOWCASE_DOC, { width: 56 });
    expect(result.ok).toBe(true);
    const text = result.buffer.text();
    expect(text.startsWith("◆ 一周交付概览")).toBe(true);
    expect(text).toContain("精力分配");
    expect(text).toContain("每日完成任务数");
    expect(text).toContain("净现金流");
    expect(text).toContain("示例数据");
    for (const line of result.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(56);
  });

  it("shows a compact diagnostic plus the raw source for invalid JSON", () => {
    const result = renderViz("{ this is not json }", { width: 40 });
    expect(result.ok).toBe(false);
    const text = result.buffer.text();
    expect(text).toContain("viz · cannot render");
    expect(text).toContain("JSON parse failed");
    expect(text).toContain("Raw content (fallback)");
    expect(text).toContain("{ this is not json }");
    for (const line of result.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(40);
  });

  it("reports schema errors with paths and still returns fallback content", () => {
    const source = JSON.stringify({ v: 1, items: [{ type: "bar", style: "unknown", labels: ["A"], series: [{ values: [1] }] }] });
    const result = renderViz(source, { width: 50 });
    expect(result.ok).toBe(false);
    expect(result.errors[0].path).toBe("$.items[0].style");
    expect(result.buffer.text()).toContain("$.items[0].style");
    expect(result.buffer.text()).toContain("Raw content (fallback)");
  });

  it("truncates documents that exceed the maximum height with a visible warning", () => {
    const items = Array.from({ length: 8 }, () => ({
      type: "bar",
      labels: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"],
      series: [{ values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }],
    }));
    const result = renderVizValue({ v: 1, items }, { width: 60, maxHeight: 40 });
    expect(result.buffer.height).toBeLessThanOrEqual(40);
    expect(result.buffer.text()).toContain("truncated");
  });

  it("keeps agent names, units and labels free of ANSI injection in style roles", () => {
    const output = plain(
      {
        type: "bar",
        title: "\u001b[31mHacked\u001b[0m\nTitle",
        labels: ["\u001b[32mA\u001b[0m", "B"],
        series: [{ values: [1, 2] }],
      },
      44,
    );
    expect(output).not.toContain("\u001b[");
    expect(output).toContain("Hacked Title");
  });
});

describe("helpers", () => {
  it("wraps captions on cell boundaries", () => {
    const lines = wrapText("一二三四五六七八", 6);
    expect(lines.every((line) => textWidth(line) <= 6)).toBe(true);
    expect(lines.join("")).toBe("一二三四五六七八");
  });

  it("parses every code block from the resident prompt and viz skill as valid viz input", () => {
    for (const text of [VISUALIZE_INSTRUCTIONS, VIZ_SKILL_CONTENT]) {
      const blocks = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
      expect(blocks.length).toBeGreaterThanOrEqual(2);
      for (const block of blocks) {
        const result = renderViz(block, { width: 60 });
        expect(result.ok, result.errors.map((e) => `${e.path}: ${e.message}`).join("; ") + "\n" + block).toBe(true);
      }
    }
  });
});
