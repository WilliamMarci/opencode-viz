import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bufferToAnsi } from "../src/ansi/ansi.ts";
import { renderCustom } from "../src/preview/worker.ts";
import { SvgImportError, prepareVizSource } from "../src/svg-import.ts";
import { svgSizeClass } from "../src/core/svg/size.ts";
import { parseVizValue } from "../src/core/parse.ts";
import { renderVizValue } from "../src/core/render.ts";
import { textWidth } from "../src/core/width.ts";
import {
  CUBE_SVG,
  FEYNMAN_SVG,
  MECHANICAL_SVG,
  OPTICS_SVG,
  PYRAMID_SVG,
  SPHERE_SVG,
} from "../src/preview/svg-fixtures.ts";

function render(doc: unknown, width = 60) {
  const result = renderVizValue(doc, { width });
  expect(result.ok, JSON.stringify(result.errors)).toBe(true);
  return result;
}

function brailleCount(text: string): number {
  return (text.match(/[\u2800-\u28FF]/g) ?? []).length;
}

describe("sparkline trend arrow", () => {
  it("points up for growth, down for decline and stays flat otherwise", () => {
    const up = render({ type: "sparkline", values: [1, 2, 3, 4] }).buffer.text();
    expect(up).toContain("4 ▲");
    const down = render({ type: "sparkline", values: [4, 3, 2, 1] }).buffer.text();
    expect(down).toContain("1 ▼");
    const flat = render({ type: "sparkline", values: [3, 3, 3] }).buffer.text();
    expect(flat).toContain("3 ▬");
    // Gradient / braille variants keep the same trend arrow.
    const braille = render({ type: "sparkline", style: "braille", values: [4, 3, 2, 1] }).buffer.text();
    expect(braille).toContain("1 ▼");
  });
});

describe("waterfall bars", () => {
  const waterfall = {
    type: "bar",
    title: "Cash flow",
    labels: ["Open", "Sales", "Costs", "Tax", "Close"],
    series: [{ name: "cash", values: [100, 40, -25, -10, null] }],
    mode: "waterfall",
    showValues: true,
    unit: "万",
  };

  it("computes the closing total and colours increases, decreases and totals", () => {
    const result = render(waterfall, 64);
    const text = result.buffer.text();
    expect(text).toContain("100万");
    expect(text).toContain("+40万");
    expect(text).toContain("-25万");
    expect(text).toContain("-10万");
    expect(text).toContain("105万");
    const spans = Array.from({ length: result.buffer.height }, (_, y) => result.buffer.spans(y)).flat();
    expect(spans.find((s) => s.text.includes("+40万"))?.style.fg).toBe("success");
    expect(spans.find((s) => s.text.includes("-25万"))?.style.fg).toBe("danger");
    expect(spans.find((s) => s.text.includes("105万"))?.style.fg).toBe("series-0");
    // Default style is minimal: no axis row; solid adds an axis.
    expect(text).not.toContain("┬");
    const solid = render({ ...waterfall, style: "solid" }, 64).buffer.text();
    expect(solid).toContain("┬");
  });

  it("honours explicit totals, fill thickness/texture and narrow fallback", () => {
    const explicit = render(
      {
        ...waterfall,
        labels: ["A", "B", "C", "D"],
        series: [{ values: [10, 5, 5, null] }],
        totals: [true, false, true, true],
      },
      60,
    ).buffer.text();
    // 10, +5, then C resets the running total to 5 and D(null) closes at 5.
    expect(explicit).toContain("10");
    expect(explicit).toContain("+5");
    expect((explicit.match(/5万/g) ?? []).length).toBeGreaterThanOrEqual(2);

    const thick = render({ ...waterfall, fill: { texture: "soft", thickness: 2 } }, 64).buffer.text();
    expect(thick).toContain("▒");
    const narrow = render(waterfall, 16);
    expect(narrow.buffer.text()).toContain("105万");
    for (const line of narrow.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(16);
  });

  it("rejects invalid waterfall configurations", () => {
    expect(parseVizValue({ ...waterfall, totals: [false, false, false, false, true] }).ok).toBe(false);
    expect(
      parseVizValue({
        type: "bar",
        labels: ["A", "B"],
        series: [{ values: [10, null] }],
        mode: "waterfall",
        totals: [true, false],
      }).ok,
    ).toBe(false);
    expect(
      parseVizValue({
        type: "bar",
        labels: ["A", "B"],
        series: [{ values: [10, 2] }, { values: [1, 1] }],
        mode: "waterfall",
      }).ok,
    ).toBe(false);
    expect(parseVizValue({ type: "bar", labels: ["A", "B"], series: [{ values: [1, 2] }], totals: [true, false] }).ok).toBe(false);
  });
});

describe("timeline", () => {
  const items = [
    { kind: "interval", label: "Design", start: 0, end: 5 },
    { kind: "interval", label: "Build", start: 4, end: 14 },
    { kind: "event", label: "Review", at: 8 },
    { kind: "milestone", label: "Beta", at: 12 },
    { kind: "event", label: "Launch", at: 16, hollow: true },
  ];

  it("renders horizontal intervals, milestones and filled/hollow events", () => {
    const text = render({ type: "timeline", title: "Release", unit: "d", items }, 60).buffer.text();
    expect(text).toContain("━");
    expect(text).toContain("◆");
    expect(text).toContain("●");
    expect(text).toContain("○");
    expect(text).toContain("Review");
    expect(text).toContain("Beta");
    expect(text).toContain("Launch");
    expect(text).toContain("0d–5d");
    // Default style is horizontal; explicit horizontal matches.
    const explicit = render({ type: "timeline", style: "horizontal", title: "Release", unit: "d", items }, 60);
    expect(explicit.buffer.text()).toBe(text);
  });

  it("renders a chronological vertical timeline with an interval stub", () => {
    const text = render(
      {
        type: "timeline",
        title: "History",
        style: "vertical",
        items: [
          { label: "Open sourced", at: 2023, hollow: true },
          { label: "Founded", at: 2021 },
          { kind: "milestone", label: "v1.0", at: 2022 },
          { kind: "interval", label: "Maintenance", start: 2024, end: 2026 },
        ],
      },
      50,
    ).buffer.text();
    const lines = text.split("\n");
    expect(lines[1]).toContain("2021");
    expect(lines[2]).toContain("◆");
    expect(lines[3]).toContain("○");
    expect(text.indexOf("Founded")).toBeLessThan(text.indexOf("v1.0"));
    expect(text.indexOf("v1.0")).toBeLessThan(text.indexOf("Open sourced"));
    expect(text).toContain("━━");
    expect(text).toContain("Maintenance");
    expect(text).toContain("2024–2026");
  });

  it("validates items", () => {
    expect(parseVizValue({ type: "timeline", items: [{ kind: "interval", label: "x", start: 5, end: 5 }] }).ok).toBe(false);
    expect(parseVizValue({ type: "timeline", items: [{ kind: "milestone", label: "x" }] }).ok).toBe(false);
    expect(parseVizValue({ type: "timeline", items: [] }).ok).toBe(false);
    expect(parseVizValue({ type: "timeline", style: "diagonal", items: [{ label: "x", at: 1 }] }).ok).toBe(false);
    // A single timeline component shorthand must not be mistaken for a document with items.
    const shorthand = parseVizValue({ type: "timeline", items: [{ label: "x", at: 1 }] });
    expect(shorthand.ok).toBe(true);
    if (shorthand.ok) expect(shorthand.doc.items[0].type).toBe("timeline");
  });
});

describe("plot extensions", () => {
  it("draws horizontal and vertical error bars on scatter/line series", () => {
    const base = {
      type: "plot",
      style: "minimal",
      xRange: [0, 4],
      yRange: [0, 10],
      series: [{ name: "p", kind: "scatter", points: [[2, 5]] }],
    };
    const plain = render(base, 48);
    const withErr = render(
      { ...base, series: [{ name: "p", kind: "scatter", points: [[2, 5]], yerr: [[1, 2]], xerr: [0.8] }] },
      48,
    );
    expect(brailleCount(withErr.buffer.text())).toBeGreaterThan(brailleCount(plain.buffer.text()) + 2);
    // Works on line series and overlays as well.
    const line = render(
      {
        ...base,
        series: [
          { name: "trend", kind: "line", points: [[1, 3], [2, 5], [3, 6]], yerr: [0.5, [0.3, 1.2], 0.4] },
          { name: "obs", kind: "scatter", points: [[1.5, 4], [2.5, 5.5]], yerr: [0.8, 0.6] },
        ],
      },
      52,
    );
    expect(line.buffer.text()).toContain("trend");
    expect(brailleCount(line.buffer.text())).toBeGreaterThan(10);

    expect(parseVizValue({ ...base, series: [{ points: [[2, 5]], yerr: [1, 2] }] }).ok).toBe(false);
    expect(parseVizValue({ ...base, series: [{ points: [[2, 5]], yerr: [-1] }] }).ok).toBe(false);
    expect(parseVizValue({ ...base, series: [{ points: [[2, 5]], xerr: [[1, -0.5]] }] }).ok).toBe(false);
  });

  it("renders scatter points as Unicode markers with a per-series cycle and custom glyphs", () => {
    const result = render(
      {
        type: "plot",
        title: "Scatter markers",
        kind: "scatter",
        xRange: [0, 10],
        yRange: [0, 10],
        series: [
          { name: "A", points: [[2, 5], [4, 6]] },
          { name: "B", points: [[6, 5], [8, 6]] },
          { name: "C", marker: "+", points: [[5, 8]] },
        ],
      },
      52,
    );
    const text = result.buffer.text();
    // Pure scatter no longer draws Braille dots; points are native glyphs on top.
    expect(brailleCount(text)).toBe(0);
    expect(text).toContain("●");
    expect(text).toContain("▲");
    expect(text).toContain("+");
    const spans = Array.from({ length: result.buffer.height }, (_, y) => result.buffer.spans(y)).flat();
    expect(spans.some((s) => s.text.includes("●") && s.style.fg === "series-0")).toBe(true);
    expect(spans.some((s) => s.text.includes("▲") && s.style.fg === "series-1")).toBe(true);
    expect(spans.some((s) => s.text.includes("+") && s.style.fg === "series-2")).toBe(true);
    // Legend uses each scatter series' own marker.
    const legend = text.split("\n").at(-1)!;
    expect(legend).toContain("● A");
    expect(legend).toContain("▲ B");
    expect(legend).toContain("+ C");

    // Markers overlay line plots without disturbing their Braille strokes or error bars.
    const mixed = render(
      {
        type: "plot",
        style: "minimal",
        series: [
          { name: "trend", kind: "line", points: [[1, 2], [3, 4], [5, 5]] },
          { name: "obs", kind: "scatter", points: [[2, 3], [4, 4.5]], yerr: [0.4, 0.3] },
        ],
      },
      48,
    );
    expect(mixed.buffer.text()).toContain("●");
    expect(brailleCount(mixed.buffer.text())).toBeGreaterThan(5);

    // Validation: marker is one single-width Unicode character and scatter-only.
    expect(parseVizValue({ type: "plot", kind: "scatter", series: [{ points: [[1, 1]], marker: "x" }] }).ok).toBe(true);
    expect(parseVizValue({ type: "plot", kind: "scatter", series: [{ points: [[1, 1]], marker: "*" }] }).ok).toBe(true);
    for (const marker of ["xx", "表", "", "  ", "😀"]) {
      expect(parseVizValue({ type: "plot", kind: "scatter", series: [{ points: [[1, 1]], marker }] }).ok, marker).toBe(false);
    }
    expect(parseVizValue({ type: "plot", kind: "line", series: [{ points: [[1, 1]], marker: "+" }] }).ok).toBe(false);
  });

  it("supports ROOT-style step histograms, non-uniform bins and mixed overlays", () => {
    const hist = {
      type: "plot",
      title: "Latency",
      kind: "histogram",
      style: "frame",
      bins: 6,
      xRange: [0, 30],
      series: [
        { name: "hits", kind: "histogram", values: [1, 2, 2, 3, 4, 5, 7, 8, 11, 13, 17, 21, 26], binErrors: [0.5, 1, 0.5, 0.8, 0.4, 0.5] },
        { name: "step", kind: "histogram", step: true, values: [2, 3, 5, 6, 9, 12, 15, 20, 24], edges: [0, 3, 8, 15, 30] },
        { name: "means", kind: "scatter", points: [[6, 3], [14, 5], [24, 4]], yerr: [1, 0.5, 1] },
      ],
    };
    const parsed = parseVizValue(hist);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.doc.items[0].type === "plot") {
      expect(parsed.doc.items[0].series.map((s) => s.kind)).toEqual(["histogram", "histogram", "scatter"]);
      expect(parsed.doc.items[0].series[1].step).toBe(true);
      expect(parsed.doc.items[0].series[1].edges).toEqual([0, 3, 8, 15, 30]);
    }
    const result = render(hist, 64);
    const text = result.buffer.text();
    expect(text).toContain("hits");
    expect(text).toContain("step");
    expect(text).toContain("means");
    expect(brailleCount(text)).toBeGreaterThan(20);
    expect(text).toContain("█");

    const invalid = parseVizValue({ ...hist, series: [{ ...hist.series[1], binErrors: [1, 2] }] });
    expect(invalid.ok).toBe(false);
    const badEdges = parseVizValue({ ...hist, series: [{ kind: "histogram", values: [1, 2], edges: [0, 5, 3] }] });
    expect(badEdges.ok).toBe(false);
    // Pure histogram still rejects xRange; overlay points allow it (as in `hist` above).
    expect(parseVizValue({ type: "plot", kind: "histogram", bins: 4, xRange: [0, 10], series: [{ values: [1, 2] }] }).ok).toBe(false);
  });

  it("renders compact single-row box plots with whiskers, boxes and outliers", () => {
    const doc = {
      type: "plot",
      kind: "box",
      title: "Latency by model",
      series: [
        { name: "Model A", box: { min: 10, q1: 22, median: 30, q3: 38, max: 55 } },
        { name: "Model B", box: { min: 5, q1: 15, median: 20, q3: 28, max: 42, outliers: [65, 72] } },
        { name: "Model C", box: { min: 18, q1: 31, median: 36, q3: 44, max: 60 } },
      ],
    };
    const result = render(doc, 64);
    const text = result.buffer.text();
    for (const token of ["├", "┤", "─", "▓", "░", "○"]) expect(text, token).toContain(token);
    expect(text).toContain("Model A");
    expect(text).toContain("Model B");
    expect(text).toContain("Model C");
    const rowA = result.buffer.textLines().find((l) => l.includes("Model A"))!;
    expect(rowA.indexOf("├")).toBeLessThan(rowA.indexOf("▓"));
    expect(rowA.indexOf("▓")).toBeLessThan(rowA.indexOf("░"));
    expect(rowA.indexOf("░")).toBeLessThan(rowA.indexOf("┤"));
    // Three box rows, not three-row-tall boxes.
    expect(result.buffer.textLines().filter((l) => /Model [ABC]/.test(l))).toHaveLength(3);

    expect(parseVizValue({ type: "plot", kind: "box", series: [{ box: { min: 1, q1: 5, median: 3, q3: 4, max: 6 } }] }).ok).toBe(false);
    expect(parseVizValue({ type: "plot", kind: "box", series: [{ name: "x" }] }).ok).toBe(false);
  });

  it("supports log axes, reference lines and annotations", () => {
    const doc = {
      type: "plot",
      title: "Growth",
      series: [
        { name: "A", points: [[1, 2], [10, 30], [100, 500]] },
        { name: "B", points: [[1, 1], [10, 10], [100, 100]] },
      ],
      xScale: "log",
      yScale: "log",
      refs: [
        { axis: "y", value: 100, label: "SLO 100", color: "amber" },
        { axis: "x", value: 10, label: "x=10", line: "dotted", color: "cyan" },
      ],
      annotations: [{ x: 100, y: 500, text: "peak" }],
    };
    const result = render(doc, 64);
    const text = result.buffer.text();
    expect(text).toContain("100");
    expect(text).toContain("SLO 100");
    expect(text).toContain("x=10");
    expect(text).toContain("peak");
    expect(brailleCount(text)).toBeGreaterThan(10);

    expect(parseVizValue({ ...doc, series: [{ points: [[0, 1], [1, 1]] }] }).ok).toBe(false);
    expect(parseVizValue({ ...doc, series: [{ points: [[1, 0]] }] }).ok).toBe(false);
    expect(parseVizValue({ ...doc, refs: [{ axis: "x", value: -1 }] }).ok).toBe(false);
    expect(parseVizValue({ ...doc, refs: [{ axis: "x", value: 10, color: "ultraviolet" }] }).ok).toBe(false);
    expect(parseVizValue({ ...doc, refs: [{ axis: "z", value: 1 }] }).ok).toBe(false);
    expect(parseVizValue({ ...doc, annotations: [{ x: 1, y: 1, text: "ok" }, { x: 1, y: 1 }] }).ok).toBe(false);

    // Reference lines also accept terminal palette colours (ansi:*).
    const terminalRef = render(
      { ...doc, refs: [{ axis: "y", value: 50, label: "term", line: "dashed", color: "ansi:bright-blue" }] },
      64,
    );
    const spans = Array.from({ length: terminalRef.buffer.height }, (_, y) => terminalRef.buffer.spans(y)).flat();
    expect(spans.some((s) => s.style.fg === "ansi:12" && (s.text.includes("term") || /[\u2800-\u28FF]/.test(s.text)))).toBe(true);
  });
});

describe("SVG terminal renderer", () => {
  function svgDoc(svg: string, width = 56, extra: Record<string, unknown> = {}) {
    const result = renderVizValue({ type: "svg", svg, ...extra }, { width });
    expect(result.ok, JSON.stringify(result.errors)).toBe(true);
    return result;
  }

  it("accepts standard SVG xmlns and percentage rect geometry", () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">
      <rect width="100%" height="100%" fill="#0b1220"/>
      <rect x="25%" y="25%" width="50%" height="50%" fill="none" stroke="accent"/>
    </svg>`;
    const result = renderVizValue({ type: "svg", svg: source }, { width: 40 });
    expect(result.ok, JSON.stringify(result.errors)).toBe(true);
    expect(brailleCount(result.buffer.text())).toBeGreaterThan(0);
  });

  it("rejects unsafe or unsupported SVG before rendering", () => {
    const bad = [
      `<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>`,
      `<svg viewBox="0 0 10 10"><rect width="5" height="5" onclick="alert(1)"/></svg>`,
      `<svg viewBox="0 0 10 10"><image href="https://example.com/a.png" width="5" height="5"/></svg>`,
      `<svg viewBox="0 0 10 10"><use href="#x"/></svg>`,
      `<svg viewBox="0 0 10 10"><style>rect{fill:red}</style><rect width="2" height="2"/></svg>`,
      `<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg viewBox="0 0 10 10"/>`,
      `<svg viewBox="0 0 10 10"><path d="M0 0 L5 5" fill="url(http://evil)"/></svg>`,
      `<svg viewBox="0 0 10 10"><rect width="5" height="5" transform="translate(1 1)"></svg>`,
      `<svg><rect width="5" height="5"/></svg>`,
      `<svg viewBox="0 0 10 10"><unknown/></svg>`,
    ];
    for (const source of bad) {
      const result = parseVizValue({ type: "svg", svg: source });
      expect(result.ok, source).toBe(false);
      if (!result.ok) expect(result.errors[0].path, source).toBe("$.svg");
    }
    expect(parseVizValue({ type: "svg", svg: CUBE_SVG, cols: 4 }).ok).toBe(false);
    expect(parseVizValue({ type: "svg", svg: CUBE_SVG, height: 2 }).ok).toBe(false);
    expect(parseVizValue({ type: "svg", svg: CUBE_SVG, texture: "plaid" }).ok).toBe(false);
    expect(parseVizValue({ type: "svg", svg: CUBE_SVG, style: "solid" }).ok).toBe(false);
  });

  it("renders strokes as Braille, fills as textures and text as native characters", () => {
    const source = `<svg viewBox="0 0 24 16">
      <rect x="2" y="2" width="10" height="8" fill="#3b82f6" fill-opacity="0.5" stroke="none"/>
      <circle cx="17" cy="6" r="4" fill="none" stroke="#f59e0b" stroke-width="1.5"/>
      <line x1="2" y1="14" x2="22" y2="14" stroke="currentColor" stroke-dasharray="2 1"/>
      <text x="12" y="12" text-anchor="middle" fill="#ff0000" background="#0000ff" data-size="large">Hi 图</text>
    </svg>`;
    const result = svgDoc(source, 40);
    const text = result.buffer.text();
    expect(brailleCount(text)).toBeGreaterThan(10);
    expect(text).toMatch(/[░▒▓█]/);
    // data-size="large" maps ASCII to fullwidth Unicode; CJK stays as-is.
    expect(text).toContain("Ｈｉ");
    expect(text).toContain("图");
    const spans = Array.from({ length: result.buffer.height }, (_, y) => result.buffer.spans(y)).flat();
    // Fills keep their direct hex colours.
    expect(spans.some((s) => s.style.fg === "#3b82f6" && /[░▒▓█]/.test(s.text))).toBe(true);
    // Native text with foreground and background colours.
    const textSpan = spans.find((s) => s.text.includes("Ｈｉ"));
    expect(textSpan?.style.fg).toBe("#ff0000");
    expect(textSpan?.style.bg).toBe("#0000ff");
    // ANSI output emits true-colour codes for these direct colours.
    const ansi = bufferToAnsi(result.buffer, { theme: "midnight" });
    expect(ansi).toContain("38;2;255;0;0");
    expect(ansi).toContain("48;2;0;0;255");
    expect(ansi).toContain("38;2;59;130;246");
  });

  it("applies painter order: a later filled face hides earlier text, later text stays visible", () => {
    const behind = svgDoc(
      `<svg viewBox='0 0 24 12'>
        <text x='1' y='8' fill='#ffffff' data-size='normal'>HIDDEN</text>
        <rect x='0' y='0' width='12' height='12' fill='#ef4444' fill-opacity='0.8' stroke='none'/>
      </svg>`,
      24,
      { cols: 24 },
    );
    expect(behind.buffer.text()).not.toContain("HIDDEN");
    expect(behind.buffer.text()).toMatch(/[░▒▓█]/);

    const front = svgDoc(
      `<svg viewBox='0 0 24 12'>
        <rect x='0' y='0' width='12' height='12' fill='#ef4444' fill-opacity='0.8' stroke='none'/>
        <text x='1' y='8' fill='#ffffff' data-size='normal'>FRONT</text>
      </svg>`,
      24,
      { cols: 24 },
    );
    expect(front.buffer.text()).toContain("FRONT");

    // Text painted after a line hides earlier strokes in its cells; a line painted later draws back over.
    const textOverLine = svgDoc(
      `<svg viewBox='0 0 24 12'>
        <line x1='0' y1='4' x2='23' y2='4' stroke='#00ccff'/>
        <text x='1' y='4' fill='#ffffff' data-size='normal'>XXXXXX</text>
      </svg>`,
      24,
      { cols: 24 },
    );
    const lineRow = textOverLine.buffer.text().includes("XXXXXX");
    expect(lineRow).toBe(true);
  });

  it("has no implicit palette colour for SVG: omitted stroke follows text; explicit role/hex strokes colour lines", () => {
    // Automatic palette colours are a Plot feature only. Omitted stroke / currentColor = plain text colour.
    const plain = svgDoc(`<svg viewBox='0 0 20 10'><line x1='1' y1='5' x2='18' y2='5'/></svg>`, 24, { cols: 24 });
    const plainSpans = Array.from({ length: plain.buffer.height }, (_, y) => plain.buffer.spans(y)).flat();
    expect(plainSpans.some((s) => s.style.fg === "text" && /[\u2800-\u28FF]/.test(s.text))).toBe(true);
    expect(plainSpans.some((s) => s.style.fg === "accent")).toBe(false);
    // Colours must be requested explicitly, ideally via theme roles.
    const coloured = svgDoc(`<svg viewBox='0 0 20 10'><line x1='1' y1='2' x2='18' y2='2' stroke='accent'/><line x1='1' y1='8' x2='18' y2='8' stroke='warning'/></svg>`, 24, { cols: 24 });
    const colorSpans = Array.from({ length: coloured.buffer.height }, (_, y) => coloured.buffer.spans(y)).flat();
    expect(colorSpans.some((s) => s.style.fg === "accent" && /[\u2800-\u28FF]/.test(s.text))).toBe(true);
    expect(colorSpans.some((s) => s.style.fg === "warning" && /[\u2800-\u28FF]/.test(s.text))).toBe(true);
  });

  it("keeps every stroke one Braille pixel wide (vector hairlines regardless of stroke-width)", () => {
    const thin = svgDoc(`<svg viewBox='0 0 24 12'><line x1='1' y1='6' x2='22' y2='6' stroke='currentColor' stroke-width='0.5'/></svg>`, 24, { cols: 24 });
    const thick = svgDoc(`<svg viewBox='0 0 24 12'><line x1='1' y1='6' x2='22' y2='6' stroke='currentColor' stroke-width='6'/></svg>`, 24, { cols: 24 });
    expect(thin.buffer.text()).toBe(thick.buffer.text());
    expect(brailleCount(thin.buffer.text())).toBeGreaterThan(0);
    // One-pixel line: the row above and below the line row carry no Braille dots.
    const lines = thin.buffer.textLines();
    const lineRow = lines.findIndex((line) => /[\u2800-\u28FF]/.test(line));
    expect(lineRow).toBeGreaterThanOrEqual(0);
    let brailleRows = 0;
    lines.forEach((line) => {
      if (/[\u2800-\u28FF]/.test(line)) brailleRows++;
    });
    expect(brailleRows).toBe(1);
  });

  it("lets every stroke choose its own colour: hex, semantic role or terminal ansi palette", () => {
    const result = svgDoc(
      `<svg viewBox='0 0 24 16'>
        <line x1='1' y1='2' x2='22' y2='2' stroke='#ff8800'/>
        <line x1='1' y1='6' x2='22' y2='6' stroke='accent'/>
        <line x1='1' y1='10' x2='22' y2='10' stroke='ansi:bright-magenta'/>
        <line x1='1' y1='14' x2='22' y2='14' stroke='ansi:2'/>
      </svg>`,
      28,
      { cols: 28 },
    );
    const spans = Array.from({ length: result.buffer.height }, (_, y) => result.buffer.spans(y)).flat();
    const braille = (fg: string): boolean => spans.some((s) => s.style.fg === fg && /[\u2800-\u28FF]/.test(s.text));
    expect(braille("#ff8800")).toBe(true);
    expect(braille("accent")).toBe(true);
    expect(braille("ansi:13")).toBe(true);
    expect(braille("ansi:2")).toBe(true);
    const ansi = bufferToAnsi(result.buffer, { theme: "midnight" });
    expect(ansi).toContain("38;2;255;136;0");
    expect(ansi).toContain("95"); // bright magenta SGR
    expect(ansi).toContain("32"); // green SGR
  });

  it("maps font-size / data-size to Unicode size variants", () => {
    const source = `<svg viewBox="0 0 40 20">
      <text x="1" y="6" fill="currentColor" data-size="small">x2</text>
      <text x="1" y="12" fill="currentColor" data-size="normal">Ab</text>
      <text x="1" y="18" fill="currentColor" data-size="huge">Z</text>
      <text x="20" y="18" fill="currentColor" font-size="8">Big</text>
    </svg>`;
    const text = svgDoc(source, 44).buffer.text();
    expect(text).toContain("ˣ²"); // superscript small text
    expect(text).toContain("Ab");
    expect(text).toContain("Ｚ"); // fullwidth + bold huge text
    expect(text).toContain("Ｂｉｇ"); // font-size 8/20 = 0.4 → huge
  });

  it("prefers normal SVG text size across common font-size ratios", () => {
    expect(svgSizeClass(0.05)).toBe("small");
    expect(svgSizeClass(0.051)).toBe("normal");
    expect(svgSizeClass(0.09)).toBe("normal"); // default 9% of viewBox height
    expect(svgSizeClass(0.18)).toBe("normal");
    expect(svgSizeClass(0.181)).toBe("large");
    expect(svgSizeClass(0.28)).toBe("large");
    expect(svgSizeClass(0.281)).toBe("huge");
    const source = `<svg viewBox="0 0 100 100">
      <text x="1" y="10" fill="currentColor" font-size="6">Six</text>
      <text x="1" y="30" fill="currentColor" font-size="15">Fifteen</text>
      <text x="1" y="50" fill="currentColor" font-size="20">Twenty</text>
      <text x="1" y="70" fill="currentColor" font-size="30">Thirty</text>
    </svg>`;
    const text = svgDoc(source, 65).buffer.text();
    expect(text).toContain("Six"); // 6% → normal (was small before)
    expect(text).toContain("Fifteen"); // 15% → normal (was large before)
    expect(text).toContain("Ｔｗｅｎｔｙ"); // 20% → large
    expect(text).toContain("Ｔｈｉｒｔｙ"); // 30% → huge
  });

  it("classifies SVG label size against the shorter viewBox side for any aspect ratio", () => {
    // 8 / min(100, 400) = 8% → normal; height-only ratio would wrongly be 2% → small.
    const tall = svgDoc(`<svg viewBox="0 0 100 400"><text x="5" y="20" fill="currentColor" font-size="8">Tall</text></svg>`, 40, { cols: 24 });
    expect(tall.buffer.text()).toContain("Tall");
    const wide = svgDoc(`<svg viewBox="0 0 400 100"><text x="5" y="20" fill="currentColor" font-size="8">Wide</text></svg>`, 40, { cols: 24 });
    expect(wide.buffer.text()).toContain("Wide");
  });

  it("keeps square geometry square by mapping the viewBox onto a 2x4 Braille grid", () => {
    // A 20x20 viewBox at 20 columns needs ceil(20 * 20 / (2 * 20)) = 10 rows.
    const square = svgDoc(`<svg viewBox='0 0 20 20'><line x1='0' y1='0' x2='20' y2='20' stroke='currentColor'/></svg>`, 20, { cols: 20 });
    expect(square.buffer.height).toBe(10);
    // A 2:1 viewBox at 20 columns needs 5 rows.
    const wide = svgDoc(`<svg viewBox='0 0 40 20'><line x1='0' y1='0' x2='40' y2='20' stroke='currentColor'/></svg>`, 20, { cols: 20 });
    expect(wide.buffer.height).toBe(5);
    // Height cap shrinks the drawing.
    const capped = svgDoc(`<svg viewBox='0 0 20 20'><circle cx='10' cy='10' r='9' fill='none' stroke='currentColor'/></svg>`, 40, { cols: 40, height: 8 });
    expect(capped.buffer.height).toBeLessThanOrEqual(8);
  });

  it("supports paths (curves/arcs), transforms, dashes, arrows and texture overrides", () => {
    const source = `<svg viewBox="0 0 40 24">
      <g transform="translate(2 2)">
        <path d="M2 8 C6 -2 12 -2 16 8 S26 18 30 8" fill="none" stroke="currentColor" stroke-width="1"/>
        <path d="M2 18 A6 6 0 0 1 14 18 Z" fill="#22c55e" data-texture="dots" stroke="none"/>
        <polyline points="20,18 26,12 32,18" fill="none" stroke="#f97316" stroke-dasharray="2 1" data-arrow="end"/>
        <rect x="20" y="2" width="6" height="5" fill="#a855f7" data-texture="solid" stroke="none"/>
      </g>
    </svg>`;
    const result = svgDoc(source, 44);
    const text = result.buffer.text();
    expect(brailleCount(text)).toBeGreaterThan(10);
    expect(text).toContain("·"); // dots texture
    expect(text).toMatch(/█|▓/); // solid texture
    expect(result.buffer.height).toBeLessThanOrEqual(14);
    for (const line of result.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(44);
  });

  it("imports complex SVG from a file via src, resolved against the project directory", () => {
    const base = mkdtempSync(join(tmpdir(), "opencode-viz-svg-"));
    try {
      mkdirSync(join(base, "diagrams"), { recursive: true });
      writeFileSync(join(base, "diagrams", "cube.svg"), CUBE_SVG, "utf8");
      const doc = { v: 1, items: [{ type: "svg", title: "Imported cube", cols: 30, src: "diagrams/cube.svg" }] };

      // The pure parser accepts src by syntax; adapters resolve the file content.
      expect(parseVizValue(doc).ok).toBe(true);
      const prepared = JSON.parse(prepareVizSource(JSON.stringify(doc), base)) as { items: Record<string, unknown>[] };
      expect(typeof prepared.items[0].svg).toBe("string");
      expect(prepared.items[0].src).toBeUndefined();
      const result = renderVizValue(prepared, { width: 40 });
      expect(result.ok).toBe(true);
      expect(result.buffer.text()).toContain("Imported cube");
      expect(brailleCount(result.buffer.text())).toBeGreaterThan(10);

      // Absolute paths work from any base directory.
      const absolute = JSON.stringify({ type: "svg", title: "Absolute", cols: 24, src: join(base, "diagrams", "cube.svg") });
      const absResult = renderVizValue(JSON.parse(prepareVizSource(absolute, tmpdir())), { width: 32 });
      expect(absResult.ok).toBe(true);
      expect(absResult.buffer.text()).toContain("Absolute");

      // The preview worker resolves imports with an explicit baseDir as well.
      const viaWorker = renderCustom({ source: JSON.stringify(doc), baseDir: base, width: 40 });
      expect(viaWorker.ok).toBe(true);
      expect(viaWorker.plain).toContain("Imported cube");
      const missing = renderCustom({
        source: JSON.stringify({ type: "svg", src: "diagrams/missing.svg" }),
        baseDir: base,
        width: 40,
      });
      expect(missing.ok).toBe(false);
      expect(missing.plain).toContain("SVG file not found");

      // Relative imports cannot escape the project directory; missing files throw a clear error.
      expect(() => prepareVizSource(JSON.stringify({ type: "svg", src: "../outside.svg" }), join(base, "diagrams"))).toThrow(SvgImportError);
      expect(() => prepareVizSource(JSON.stringify({ type: "svg", src: "diagrams/missing.svg" }), base)).toThrow(SvgImportError);

      // Imported files still pass through the same strict SVG security filter at render time.
      writeFileSync(join(base, "diagrams", "evil.svg"), `<svg viewBox='0 0 10 10'><script>alert(1)</script></svg>`, "utf8");
      const evil = renderCustom({ source: JSON.stringify({ type: "svg", src: "diagrams/evil.svg" }), baseDir: base, width: 30 });
      expect(evil.ok).toBe(false);
      expect(evil.plain).toContain("cannot render");

      // Validation: svg and src are mutually exclusive; paths must end in .svg and avoid relative "..".
      expect(parseVizValue({ type: "svg", svg: CUBE_SVG, src: "a.svg" }).ok).toBe(false);
      expect(parseVizValue({ type: "svg", src: "diagram.txt" }).ok).toBe(false);
      expect(parseVizValue({ type: "svg", src: "../escape.svg" }).ok).toBe(false);
      expect(parseVizValue({ type: "svg", src: "" }).ok).toBe(false);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it("renders the cube, pyramid, sphere and engineering examples at several widths", () => {
    const cases: { name: string; svg: string; expect: string[] }[] = [
      { name: "cube", svg: CUBE_SVG, expect: ["[░▒▓]", "[\\u2800-\\u28FF]", "前", "顶"] },
      { name: "pyramid", svg: PYRAMID_SVG, expect: ["[░▒▓]", "[\\u2800-\\u28FF]"] },
      { name: "sphere", svg: SPHERE_SVG, expect: ["球体 · 经纬线", "[░▒▓]", "[\\u2800-\\u28FF]"] },
      { name: "feynman", svg: FEYNMAN_SVG, expect: ["e⁻", "e⁺", "γ", "[\\u2800-\\u28FF]"] },
      { name: "optics", svg: OPTICS_SVG, expect: ["物", "像", "凸透镜", "F′", "[\\u2800-\\u28FF]"] },
      { name: "mechanical", svg: MECHANICAL_SVG, expect: ["杠杆", "支点", "F", "[\\u2800-\\u28FF]"] },
    ];
    for (const width of [28, 40, 56, 80]) {
      for (const testCase of cases) {
        const result = svgDoc(testCase.svg, width, { cols: Math.min(36, width) });
        const text = result.buffer.text();
        for (const pattern of testCase.expect) expect(text, `${testCase.name}@${width}: ${pattern}`).toMatch(new RegExp(pattern));
        for (const line of result.buffer.textLines()) {
          expect(textWidth(line), `${testCase.name}@${width}`).toBeLessThanOrEqual(width);
        }
      }
    }
  });

  it("places SVG items inside multi-component documents", () => {
    const result = render(
      {
        v: 1,
        title: "Doc",
        items: [
          { type: "composition", segments: [{ label: "A", value: 1 }, { label: "B", value: 2 }] },
          { type: "svg", title: "Cube", cols: 30, svg: CUBE_SVG },
          { type: "timeline", items: [{ label: "Done", at: 1 }] },
        ],
      },
      50,
    );
    expect(result.buffer.text()).toContain("Cube");
    expect(result.buffer.text()).toContain("Done");
    for (const line of result.buffer.textLines()) expect(textWidth(line)).toBeLessThanOrEqual(50);
  });
});
