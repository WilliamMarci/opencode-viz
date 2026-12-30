import { describe, expect, it } from "vitest";
import { CUBE_SVG } from "../src/preview/svg-fixtures.ts";
import type { GuiImageService, GuiKit, GuiNode, GuiUi } from "../src/gui/host.ts";
import { createSvgImageCache } from "../src/gui/images.ts";
import { createGuiPalette, nativeColor, readableInk, resolveColor, resolveRefColor } from "../src/gui/palette.ts";
import { isReadableUnicodeMath, latexToUnicode } from "../src/gui/math-unicode.ts";
import { normalizeSvgForGui } from "../src/gui/svg-normalize.ts";
import { buildGuiDocument, buildGuiErrorCard, renderGuiSource } from "../src/gui/render.ts";
import { createSvgSourceResolver, resolveDocSvgSources, validateGuiSvgPath } from "../src/gui/sources.ts";
import { parseVizSource } from "../src/core/parse.ts";

interface FakeNode {
  kind: string;
  props: Record<string, any>;
  children: FakeNode[];
  content?: string | number;
  items?: any[];
}

function node(kind: string, props: any, children?: FakeNode[], extra?: Partial<FakeNode>): FakeNode {
  return {
    kind,
    props: props ?? {},
    children: (children ?? []).filter(Boolean),
    ...extra,
  };
}

interface FakeKitResult {
  kit: GuiKit;
  palette: Record<string, string>;
  svgImages: string[];
  calls: { chart: number; image: number; markdown: number };
}

function makeKit(
  options: { dark?: boolean; images?: boolean; imageForSvg?: (svg: string) => unknown; copySvgPath?: (src: string) => void } = {},
): FakeKitResult {
  const palette = createGuiPalette(options.dark === false ? "light" : "dark");
  const svgImages: string[] = [];
  const calls = { chart: 0, image: 0, markdown: 0 };
  const imageForSvg =
    options.imageForSvg ??
    (options.images === false
      ? undefined
      : (svg: string) => {
          svgImages.push(svg);
          return { image: svgImages.length };
        });
  const ui: GuiUi = {
    box: (props, children) => node("box", props, (children ?? []) as unknown as FakeNode[]) as unknown as GuiNode,
    row: (props, children) => node("row", props, (children ?? []) as unknown as FakeNode[]) as unknown as GuiNode,
    col: (props, children) => node("col", props, (children ?? []) as unknown as FakeNode[]) as unknown as GuiNode,
    text: (content, props) => node("text", props ?? {}, undefined, { content }) as unknown as GuiNode,
    rich: (items, props) => node("rich", props ?? {}, undefined, { items }) as unknown as GuiNode,
    chart: (props) => {
      calls.chart++;
      return node("chart", props) as unknown as GuiNode;
    },
    image: (props) => {
      calls.image++;
      return node("image", props) as unknown as GuiNode;
    },
    icon: (name, props) => node("icon", { ...(props ?? {}), name }) as unknown as GuiNode,
    iconButton: (props) => node("iconButton", props ?? {}) as unknown as GuiNode,
    code: (props) => node("code", props) as unknown as GuiNode,
    markdown: (props) => {
      calls.markdown++;
      return node("markdown", props) as unknown as GuiNode;
    },
    divider: (props) => node("divider", props ?? {}) as unknown as GuiNode,
  };
  return { kit: { ui, palette, imageForSvg, copySvgPath: options.copySvgPath }, palette, svgImages, calls };
}

function asFake(node: GuiNode | null | undefined): FakeNode {
  expect(node).toBeTruthy();
  return node as unknown as FakeNode;
}

function walk(root: FakeNode | null | undefined, visit: (n: FakeNode) => void): void {
  if (!root) return;
  visit(root);
  for (const child of root.children) walk(child, visit);
  for (const item of root.items ?? []) {
    if (item && typeof item === "object" && "kind" in item) walk(item as FakeNode, visit);
  }
}

function all(root: FakeNode | null | undefined): FakeNode[] {
  const out: FakeNode[] = [];
  walk(root, (n) => out.push(n));
  return out;
}

function byKind(root: FakeNode | null | undefined, kind: string): FakeNode[] {
  return all(root).filter((n) => n.kind === kind);
}

function textOf(root: FakeNode | null | undefined): string {
  const parts: string[] = [];
  walk(root, (n) => {
    if (n.kind === "text" && n.content !== undefined) parts.push(String(n.content));
    if (n.kind === "rich") {
      for (const item of n.items ?? []) {
        if (item && typeof item === "object" && "text" in item) parts.push(String(item.text));
        else if (typeof item === "string" || typeof item === "number") parts.push(String(item));
      }
    }
  });
  return parts.join("\n");
}

function render(doc: unknown, options: Parameters<typeof makeKit>[0] = {}) {
  const fake = makeKit(options);
  const result = renderGuiSource(JSON.stringify(doc), fake.kit);
  expect(result.ok, JSON.stringify(result.errors)).toBe(true);
  return { ...fake, node: asFake(result.node) };
}

describe("GUI palette", () => {
  it("maps semantic roles to theme tokens and resolves data roles, ANSI and hex", () => {
    const palette = createGuiPalette("dark");
    expect(nativeColor("text", palette)).toBe("text-base");
    expect(nativeColor("danger", palette)).toBe("status-danger");
    expect(nativeColor("series-2", palette)).toBe(palette["series-2"]);
    expect(resolveColor("ansi:1", palette)).toBe("#f7768e");
    expect(resolveColor("ansi:12", palette)).toBe("#8ab4ff");
    expect(resolveColor("ansi:red" as any, palette)).toBe("#f7768e");
    expect(resolveColor("ansi:bright-blue" as any, palette)).toBe("#8ab4ff");
    expect(resolveColor("#abc", palette)).toBe("#aabbcc");
    expect(resolveColor("#ABCDEF", palette)).toBe("#abcdef");
    expect(resolveColor("accent", palette)).toBe(palette.accent);
    expect(resolveRefColor("blue", palette)).toBe(palette["series-0"]);
    expect(resolveRefColor("ansi:2", palette)).toBe("#9ece6a");
    const light = createGuiPalette("light");
    expect(resolveColor("ansi:1", light)).toBe("#dc2626");
    expect(resolveColor("ansi:6", light)).toBe("#0891b2");
  });

  it("applies theme-resolved colours only when they are valid hex values", () => {
    const palette = createGuiPalette("light", (token) => (token === "text-base" ? "#123456" : token === "accent" ? "not-a-color" : undefined));
    expect(palette.text).toBe("#123456");
    expect(palette.accent).toBe(createGuiPalette("light").accent);
  });

  it("orders heat ramps so the most contrasting step is the maximum in both schemes", () => {
    for (const mode of ["dark", "light"] as const) {
      const palette = createGuiPalette(mode);
      for (let i = 1; i <= 7; i++) {
        expect(palette[`heat-${i}`]).toMatch(/^#[0-9a-f]{6}$/);
      }
      expect(palette["heat-7"]).not.toBe(palette["heat-0"]);
    }
    expect(readableInk("#ffffff")).toBe("#0b1020");
    expect(readableInk("#000000")).toBe("#ffffff");
  });
});

describe("GUI composition", () => {
  it("draws proportional native segments and a legend with values and percentages", () => {
    const fake = render({
      type: "composition",
      title: "Traffic",
      unit: "GB",
      segments: [
        { label: "API", value: 60 },
        { label: "Web", value: 40 },
      ],
    });
    const boxes = byKind(fake.node, "box").filter((b) => b.props.label?.startsWith?.("API:") || b.props.label?.startsWith?.("Web:"));
    expect(boxes.map((b) => b.props.grow)).toEqual([60, 40]);
    expect(boxes.map((b) => b.props.fill)).toEqual([fake.palette["series-0"], fake.palette["series-1"]]);
    const text = textOf(fake.node);
    expect(text).toContain("Traffic");
    expect(text).toContain("API · 60% · 60GB");
    expect(text).toContain("Web · 40% · 40GB");
  });
});

describe("GUI bar", () => {
  it("draws signed values around zero with percentage offsets", () => {
    const fake = render({ type: "bar", labels: ["Up", "Down"], series: [{ values: [10, -5] }] });
    expect(fake.calls.chart).toBe(0);
    const rows = byKind(fake.node, "row").filter((r) => r.props.fill === "surface-1");
    expect(rows.length).toBe(2);
    // Domain [-5, 10]: zero sits at 33.333%.
    const downBoxes = rows[1].children.filter((c) => c.kind === "box");
    expect(downBoxes.map((b) => b.props.w)).toEqual(["33.333%"]);
    const upBoxes = rows[0].children.filter((c) => c.kind === "box");
    expect(upBoxes.map((b) => b.props.w)).toEqual(["33.333%", "66.667%"]);
    expect(textOf(fake.node)).toContain("10");
    expect(textOf(fake.node)).toContain("-5");
  });

  it("supports grouped, stacked and waterfall modes with semantic colours", () => {
    const grouped = render({
      type: "bar",
      mode: "grouped",
      labels: ["Q1", "Q2"],
      series: [
        { name: "A", values: [1, 2] },
        { name: "B", values: [3, 4] },
      ],
    });
    expect(textOf(grouped.node)).toContain("Q1");
    expect(textOf(grouped.node)).toContain("A");
    expect(textOf(grouped.node)).toContain("B");

    const stacked = render({
      type: "bar",
      mode: "stacked",
      labels: ["Q1"],
      series: [
        { name: "A", values: [2] },
        { name: "B", values: [3] },
      ],
      unit: "ms",
    });
    const stackedSegments = byKind(stacked.node, "box").filter((b) => b.props.grow !== undefined);
    expect(stackedSegments.map((b) => b.props.grow)).toEqual([2, 3]);
    expect(textOf(stacked.node)).toContain("5ms");

    const waterfall = render({
      type: "bar",
      mode: "waterfall",
      labels: ["Open", "Sales", "Costs", "Tax", "Close"],
      series: [{ values: [100, 40, -25, -10, null] }],
      unit: "万",
    });
    const text = textOf(waterfall.node);
    expect(text).toContain("105万");
    expect(text).toContain("+40万");
    expect(text).toContain("-25万");
    const values = all(waterfall.node).filter((n) => n.kind === "text" && ["+40万", "-25万"].includes(String(n.content)));
    expect(values.find((n) => n.content === "+40万")?.props.color).toBe("status-success");
    expect(values.find((n) => n.content === "-25万")?.props.color).toBe("status-danger");
  });

  it("treats signed stacked data as grouped instead of drawing an invalid stack", () => {
    const fake = render({
      type: "bar",
      mode: "stacked",
      labels: ["A"],
      series: [{ values: [2] }, { values: [-1] }],
    });
    expect(textOf(fake.node)).toContain("Series 1");
    expect(textOf(fake.node)).toContain("Series 2");
  });
});

describe("GUI sparkline", () => {
  it("uses the native sparkline and keeps trend, delta and explicit range semantics", () => {
    const fake = render({
      type: "sparkline",
      label: "Latency",
      unit: "ms",
      values: [1, 2, null, 4],
      min: 0,
      max: 10,
    });
    expect(fake.calls.chart).toBe(1);
    const chart = byKind(fake.node, "chart")[0];
    expect(chart.props.kind).toBe("sparkline");
    expect(chart.props.series[0].values).toEqual([1, 2, 4]);
    expect(chart.props.range).toEqual([0, 10]);
    const text = textOf(fake.node);
    expect(text).toContain("4ms ▲");
    expect(text).toContain("Δ +300%");
    expect(text).toContain("min 1 · max 4");
  });

  it("colours downward and flat sparklines by trend", () => {
    const down = render({ type: "sparkline", values: [4, 3, 2] });
    expect(textOf(down.node)).toContain("2 ▼");
    const chart = byKind(down.node, "chart")[0];
    expect(chart.props.series[0].color).toBe(down.palette.danger);
    const flat = render({ type: "sparkline", values: [3, 3, 3] });
    expect(textOf(flat.node)).toContain("3 ▬");
    expect(textOf(flat.node)).toContain("Δ 0%");
  });
});

describe("GUI matrix", () => {
  it("renders native heat cells with numeric labels lifted to the readable heat ramp", () => {
    const fake = render({
      type: "matrix",
      cols: ["X", "Y"],
      rows: ["A", "B"],
      values: [
        [1, 2],
        [null, 10],
      ],
      showValues: true,
      min: 0,
      max: 10,
      unit: "ms",
    });
    const cells = byKind(fake.node, "box").filter((b) => typeof b.props.help === "string" && b.props.help.includes(" · "));
    expect(cells.length).toBe(4);
    expect(cells[0].props.help).toContain("A · X: 1ms");
    // Low values are lifted into heat-4; the maximum uses heat-7.
    expect(cells[0].props.fill).toBe(fake.palette["heat-4"]);
    expect(cells[1].props.fill).toBe(fake.palette["heat-4"]);
    expect(cells[3].props.fill).toBe(fake.palette["heat-7"]);
    expect(cells[2].props.fill).toBe("surface-1");
    expect(textOf(fake.node)).toContain("10ms");
    // Heatmap typography follows the readable size hierarchy: row labels 14, values 13, headers/legend 12.
    expect(byKind(fake.node, "text").find((t) => t.content === "A")?.props.size).toBe(14);
    expect(byKind(fake.node, "text").find((t) => t.content === "1ms")?.props.size).toBe(13);
    expect(byKind(fake.node, "text").find((t) => t.content === "X")?.props.size).toBe(12);
    const swatches = byKind(fake.node, "box").filter((b) => b.props.key?.startsWith?.("heat-"));
    expect(swatches.map((b) => b.props.key)).toEqual(["heat-4", "heat-5", "heat-6", "heat-7"]);
  });

  it("shows the full ramp legend and hover help when values are hidden", () => {
    const fake = render({
      type: "matrix",
      style: "mini",
      cols: ["A"],
      rows: ["R"],
      values: [[7]],
      showValues: false,
      min: 0,
      max: 7,
    });
    const swatches = byKind(fake.node, "box").filter((b) => b.props.key?.startsWith?.("heat-"));
    expect(swatches.length).toBe(8);
    const cell = byKind(fake.node, "box").find((b) => b.props.help === "R · A: 7");
    expect(cell).toBeTruthy();
    expect(byKind(fake.node, "box").some((b) => b.props.scrollX === true)).toBe(true);
  });
});

describe("GUI timeline", () => {
  const timeline = {
    type: "timeline",
    unit: "h",
    items: [
      { kind: "milestone", label: "Launch", at: 10 },
      { kind: "interval", label: "Build", start: 2, end: 6 },
      { kind: "event", label: "Review", at: 7, hollow: true },
    ],
  };

  it("renders the vertical style natively, sorted by time", () => {
    const fake = render({ ...timeline, style: "vertical" });
    const text = textOf(fake.node);
    expect(text).toContain("2h");
    expect(text).toContain("Build");
    expect(text).toContain("6h");
    expect(text).toContain("Launch");
    expect(text.indexOf("Build")).toBeLessThan(text.indexOf("Review"));
    expect(text.indexOf("Review")).toBeLessThan(text.indexOf("Launch"));
    expect(byKind(fake.node, "text").some((n) => n.content === "○")).toBe(true);
    expect(byKind(fake.node, "text").some((n) => n.content === "◆")).toBe(true);
  });

  it("renders the horizontal style natively so CJK labels and units stay real text", () => {
    const fake = render({
      type: "timeline",
      style: "horizontal",
      unit: "天",
      items: [
        { kind: "interval", label: "环境搭建", start: 0, end: 5 },
        { kind: "interval", label: "数据迁移", start: 4, end: 14 },
        { kind: "event", label: "评审", at: 8, hollow: true },
        { kind: "milestone", label: "发布", at: 12 },
        { kind: "event", label: "Beta", at: 19 },
      ],
    });
    expect(fake.calls.image).toBe(0);
    expect(fake.svgImages.length).toBe(0);
    const text = textOf(fake.node);
    for (const expected of ["环境搭建", "数据迁移", "评审", "发布", "Beta", "0天–5天", "4天–14天", "8天", "12天", "19天"]) {
      expect(text).toContain(expected);
    }
    // The marker glyphs and labels are native nodes, not rasterized SVG text.
    expect(byKind(fake.node, "text").some((n) => n.content === "◆")).toBe(true);
    expect(byKind(fake.node, "text").some((n) => n.content === "○")).toBe(true);
  });

  it("shows axis ticks and keeps Latin labels in the native horizontal timeline too", () => {
    const fake = render({ ...timeline, style: "horizontal" });
    expect(fake.calls.image).toBe(0);
    const text = textOf(fake.node);
    expect(text).toContain("Launch");
    expect(text).toContain("Build");
    expect(text).toContain("10h");
    expect(text).toContain("2");
    expect(text).toContain("10");
  });
});

describe("GUI SVG and math components", () => {
  it("renders validated inline SVG as a normalized, previewable native image", () => {
    const fake = render({ type: "svg", title: "Cube", svg: CUBE_SVG });
    expect(fake.svgImages.length).toBe(1);
    const normalized = fake.svgImages[0];
    expect(normalized).toContain("<svg");
    // CJK labels are removed from the raster image and shown as native text below it.
    expect(normalized).not.toContain("前");
    expect(normalized).not.toContain("顶");
    expect(normalized).not.toContain("currentColor");
    expect(normalized).not.toContain("data-size");
    expect(normalized).toContain('fill="#3b82f6"');
    expect(normalized).toContain('fill-opacity="0.32"');
    expect(normalized).toMatch(/stroke-width="[\d.]+"/);
    const text = textOf(fake.node);
    expect(text).toContain("Labels");
    expect(text).toContain("前");
    expect(text).toContain("顶");
    expect(all(fake.node).some((n) => n.kind === "row" && n.props.label === "SVG labels")).toBe(true);
    const image = byKind(fake.node, "image")[0];
    expect(image.props.preview).toBe(true);
    expect(image.props.w).toBe("full");
    expect(image.props.label).toContain("Cube");
    const wrapper = all(fake.node).find((n) => n.kind === "box" && typeof n.props.aspect === "number");
    expect(wrapper?.props.aspect).toBeCloseTo(64 / 42, 5);
  });

  it("shows a top-right copy-path icon button for imported SVG files", async () => {
    const resolver = createSvgSourceResolver({ read: async () => ({ text: CUBE_SVG }), onChange: () => {} });
    const parsed = parseVizSource(JSON.stringify({ type: "svg", title: "Imported", src: ".opencode/viz/cube.svg" }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    resolveDocSvgSources(parsed.doc, resolver, "/work");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const resolved = resolveDocSvgSources(parsed.doc, resolver, "/work");
    const copied: string[] = [];
    const fake = makeKit({ copySvgPath: (src) => copied.push(src) });
    const node = buildGuiDocument(resolved.doc, fake.kit) as unknown as FakeNode;
    const button = byKind(node, "box").find((b) => b.props.key === "copy-svg-path");
    expect(button).toBeTruthy();
    expect(button!.props.role).toBe("button");
    expect(button!.props.label).toBe("Copy path");
    expect(button!.props.help).toContain(".opencode/viz/cube.svg");
    expect(button!.props.pin).toEqual({ top: 8, right: 8 });
    expect(button!.props.fill).toBe("surface-2");
    expect(button!.props.hover).toBe("surface-hover");
    expect(button!.props.press).toBe("surface-press");
    expect(button!.props.cursor).toBe("pointer");
    expect(byKind(node, "icon")[0]?.props.name).toBe("copy");
    expect(byKind(node, "box").some((b) => b.props.hoverGroup === true)).toBe(true);
    button!.props.onPress({});
    expect(copied).toEqual([".opencode/viz/cube.svg"]);
  });

  it("shows a warning when an unresolved SVG src reaches the pure renderer", () => {
    const fake = render({ type: "svg", src: "diagram.svg" });
    expect(fake.svgImages.length).toBe(0);
    expect(textOf(fake.node)).toContain("SVG preview unavailable");
    expect(textOf(fake.node)).toContain("diagram.svg");
  });

  it("renders math components as native Unicode text with the requested colour", () => {
    const fake = render({ type: "math", latex: "e^{i\\pi}+1=0", color: "danger", align: "left" });
    expect(fake.calls.markdown).toBe(0);
    expect(fake.calls.image).toBe(0);
    const text = byKind(fake.node, "text").find((n) => String(n.content).includes("π"));
    expect(text?.content).toBe("e^(iπ)+1=0");
    expect(text?.props.color).toBe("status-danger");
    expect(text?.props.textAlign).toBe("start");
    expect(byKind(fake.node, "box").some((b) => b.props.label === "Math: e^{i\\pi}+1=0")).toBe(true);
    // Default colour follows the terminal math default (accent) and centres the formula.
    const centered = render({ type: "math", latex: "\\frac{1}{2}" });
    const formula = byKind(centered.node, "text").find((n) => n.content === "1/2");
    expect(formula?.props.color).toBe("accent");
    expect(formula?.props.textAlign).toBe("center");
  });
});

describe("GUI plots", () => {
  it("uses the native line chart for uniformly sampled simple lines", () => {
    const fake = render({
      type: "plot",
      kind: "line",
      xLabel: "time",
      yLabel: "rps",
      series: [{ name: "A", points: [[0, 1], [1, 2], [2, 3]] }],
    });
    expect(fake.calls.chart).toBe(1);
    expect(fake.calls.image).toBe(0);
    const chart = byKind(fake.node, "chart")[0];
    expect(chart.props.kind).toBe("line");
    expect(chart.props.series[0]).toMatchObject({ name: "A", values: [1, 2, 3], color: fake.palette["series-0"] });
    expect(chart.props.labels).toEqual(["0", "1", "2"]);
    expect(chart.props.range).toBeUndefined();
    const text = textOf(fake.node);
    expect(text).toContain("rps");
    expect(text).toContain("time");
    expect(text).toContain("A");
  });

  it("uses the native chart for a function that stays inside its y range", () => {
    const fake = render({ type: "plot", kind: "function", expr: "x^2", xRange: [-2, 2], yRange: [0, 4] });
    expect(fake.calls.chart).toBe(1);
    const chart = byKind(fake.node, "chart")[0];
    expect(chart.props.kind).toBe("line");
    expect(chart.props.series[0].values.length).toBe(128);
    expect(chart.props.range).toEqual([0, 4]);
    expect(chart.props.series[0].name).toBe("y = x^2");
    expect(textOf(fake.node)).toContain("x ∈ [-2, 2]");
  });

  it("falls back to SVG for a function that leaves its y range", () => {
    const fake = render({ type: "plot", kind: "function", expr: "x^2", xRange: [-2, 2], yRange: [0, 1] });
    expect(fake.calls.chart).toBe(0);
    expect(fake.calls.image).toBe(1);
    const svg = fake.svgImages[0];
    expect(svg).toContain("Function plot y = x^2");
    expect(svg).toContain("<path");
  });

  it("falls back to SVG when x values are non-uniform or series are misaligned", () => {
    const uneven = render({
      type: "plot",
      kind: "line",
      series: [{ name: "A", points: [[0, 1], [1, 2], [3, 4]] }],
    });
    expect(uneven.calls.chart).toBe(0);
    expect(uneven.calls.image).toBe(1);
    expect(uneven.svgImages[0]).toContain("A");

    const misaligned = render({
      type: "plot",
      kind: "line",
      series: [
        { name: "A", points: [[0, 1], [1, 2]] },
        { name: "B", points: [[0, 2], [2, 3]] },
      ],
    });
    expect(misaligned.calls.chart).toBe(0);
    expect(misaligned.calls.image).toBe(1);
  });

  it("renders scatter plots with errors, refs and annotations as an SVG image", () => {
    const fake = render({
      type: "plot",
      title: "Latency",
      kind: "scatter",
      xLabel: "load",
      yLabel: "p95",
      xRange: [0, 10],
      yRange: [0, 10],
      series: [
        {
          name: "S1",
          points: [[2, 3], [5, 6]],
          marker: "★",
          xerr: [0.5, [0.2, 0.4]],
          yerr: [1, 0.5],
        },
      ],
      refs: [{ axis: "y", value: 7, label: "SLO 7", line: "dashed", color: "warning" }],
      annotations: [{ x: 4, y: 8, text: "<ok & \"yes\">" }],
    });
    expect(fake.calls.chart).toBe(0);
    expect(fake.calls.image).toBe(1);
    const svg = fake.svgImages[0];
    expect(svg).toContain("<polygon");
    expect(svg).not.toContain("★");
    expect(svg).toContain("SLO 7");
    expect(svg).toContain("&lt;ok &amp; &quot;yes&quot;&gt;");
    expect(svg).not.toContain("<ok &");
    expect(svg).toContain("stroke-dasharray");
    expect(svg).toContain("clipPath");
    expect(svg).toContain("<text");
    const text = textOf(fake.node);
    expect(text).toContain("p95");
    expect(text).toContain("load");
    expect(text).toContain("S1");
  });

  it("moves CJK axis labels, references and annotations out of the SVG into native text", () => {
    const fake = render({
      type: "plot",
      kind: "scatter",
      xLabel: "负载",
      yLabel: "延迟",
      xRange: [0, 10],
      yRange: [0, 10],
      series: [{ name: "请求", points: [[2, 3], [5, 6]] }],
      refs: [{ axis: "y", value: 7, label: "目标线", line: "dashed", color: "warning" }],
      annotations: [{ x: 4, y: 8, text: "峰值" }],
    });
    expect(fake.calls.image).toBe(1);
    const svg = fake.svgImages[0];
    for (const cjk of ["负载", "延迟", "目标线", "峰值"]) {
      expect(svg).not.toContain(cjk);
    }
    const text = textOf(fake.node);
    expect(text).toContain("负载");
    expect(text).toContain("延迟");
    expect(text).toContain("y = 7 · 目标线");
    expect(text).toContain("(4, 8) · 峰值");
    // Latin reference labels stay inside the image where they can sit beside the line.
    const latin = render({
      type: "plot",
      kind: "scatter",
      xRange: [0, 10],
      yRange: [0, 10],
      series: [{ points: [[2, 3], [5, 6]] }],
      refs: [{ axis: "y", value: 7, label: "SLO 7", line: "dashed", color: "warning" }],
    });
    expect(latin.svgImages[0]).toContain("SLO 7");
    expect(textOf(latin.node)).not.toContain("y = 7");
  });

  it("renders log axes, histograms, steps, bin errors and box plots without native charts", () => {
    const log = render({
      type: "plot",
      kind: "line",
      xScale: "log",
      yScale: "log",
      series: [{ name: "L", points: [[1, 1], [10, 100], [100, 1000]] }],
    });
    expect(log.calls.chart).toBe(0);
    expect(log.calls.image).toBe(1);
    expect(log.svgImages[0]).toContain("100");

    const hist = render({
      type: "plot",
      kind: "histogram",
      bins: 4,
      series: [{ name: "H", values: [1, 2, 2, 3, 4], binErrors: [0.2, 0.3, 0.1, null] }],
    });
    expect(hist.calls.image).toBe(1);
    expect(hist.svgImages[0]).toContain("<rect");
    expect(hist.svgImages[0]).toContain("<line");

    const step = render({
      type: "plot",
      kind: "histogram",
      series: [{ name: "S", values: [1, 2, 2], edges: [0, 1, 2, 3], step: true }],
    });
    expect(step.svgImages[0]).toContain("<path");

    const box = render({
      type: "plot",
      kind: "box",
      xLabel: "ms",
      series: [
        {
          name: "A",
          box: { min: 1, q1: 2, median: 3, q3: 4, max: 5, outliers: [6] },
        },
      ],
    });
    expect(box.calls.chart).toBe(0);
    expect(box.calls.image).toBe(1);
    expect(box.svgImages[0]).toContain("Box plot");
    expect(box.svgImages[0]).toContain("<rect");
    expect(box.svgImages[0]).toContain("<circle");
    expect(box.svgImages[0]).not.toContain("ms");
    expect(textOf(box.node)).toContain("ms");
  });

  it("renders a vertical bar chart with per-label colours, texture opacity and adaptive bar widths", () => {
    const make = (n: number) =>
      render({
        type: "plot",
        kind: "bar",
        labels: Array.from({ length: n }, (_, i) => `L${i + 1}`),
        colors: Array.from({ length: n }, (_, i) => (i === 0 ? "blue" : i === 1 ? "green" : "amber")),
        textures: Array.from({ length: n }, (_, i) => (i === 0 ? "solid" : i === 1 ? "shaded" : "soft")),
        series: [{ name: "Score", values: Array.from({ length: n }, (_, i) => (i + 1) * 5) }],
      });
    const few = make(3);
    expect(few.calls.image).toBe(1);
    const svg = few.svgImages[0];
    expect(svg).toContain("Bar chart: Score");
    expect(svg).toContain(`fill="${few.palette["series-0"]}" fill-opacity="0.9"`);
    expect(svg).toContain(`fill="${few.palette["series-1"]}" fill-opacity="0.66"`);
    expect(svg).toContain(`fill="${few.palette["series-2"]}" fill-opacity="0.46"`);
    const barWidths = (text: string): number[] =>
      [...text.matchAll(/<rect[^>]*width="([0-9.]+)"[^>]*fill-opacity/g)].map((m) => Number(m[1]));
    const fewWidths = barWidths(svg);
    expect(fewWidths.length).toBe(3);
    expect(new Set(fewWidths).size).toBe(1);
    const many = make(12);
    const manyWidths = barWidths(many.svgImages[0]);
    expect(manyWidths.length).toBe(12);
    expect(manyWidths[0]).toBeLessThan(fewWidths[0]);
    expect(textOf(few.node)).toContain("Score");
    // Values are drawn at the top of each bar as SVG text.
    const values = [...few.svgImages[0].matchAll(/<text[^>]*>([0-9.]+)<\/text>/g)].map((m) => m[1]);
    expect(values).toEqual(expect.arrayContaining(["5", "10", "15"]));
    // Values are on by default and can be hidden with showValues: false.
    const hidden = render({
      type: "plot",
      kind: "bar",
      labels: ["A", "B", "C"],
      showValues: false,
      series: [{ name: "Score", values: [7, 13, 17] }],
    });
    const hiddenValues = [...hidden.svgImages[0].matchAll(/<text[^>]*>([0-9.]+)<\/text>/g)].map((m) => m[1]);
    expect(hiddenValues).not.toEqual(expect.arrayContaining(["7", "13", "17"]));
    // Hover tooltips still expose values even when showValues is off.
    expect(all(hidden.node).some((n) => n.props.help === "A · Score 7")).toBe(true);
  });

  it("places CJK bar labels under their own bars as aligned native text", () => {
    const fake = render({
      type: "plot",
      kind: "bar",
      labels: ["苹果", "香蕉"],
      colors: ["blue", "amber"],
      series: [{ name: "销量", values: [12, 30] }],
    });
    expect(fake.calls.image).toBe(1);
    const svg = fake.svgImages[0];
    expect(svg).not.toContain("苹果");
    expect(svg).not.toContain("香蕉");
    const text = textOf(fake.node);
    expect(text).toContain("苹果");
    expect(text).toContain("香蕉");
    expect(text).not.toContain("1. 苹果");
    expect(svg).toContain(">12</text>");
    expect(svg).toContain(">30</text>");
    expect(text).not.toContain("12");
    expect(text).not.toContain("30");
    expect(text).toContain("销量");
    const tooltips = all(fake.node)
      .filter((n) => n.kind === "box" && typeof n.props.help === "string")
      .map((n) => n.props.help);
    expect(tooltips).toEqual(["苹果 · 销量 12", "香蕉 · 销量 30"]);
    const labels = byKind(fake.node, "box").find((n) => n.props.label === "Bar labels");
    expect(labels).toBeTruthy();
    const row = byKind(labels!, "row")[0];
    const spacers = byKind(row, "box").filter((n) => n.children.length === 0);
    expect(spacers.length).toBe(2);
    expect(String(spacers[0].props.w)).toMatch(/%$/);
    expect(String(spacers[1].props.w)).toMatch(/%$/);
    // Two spacers plus two equal-width label cells.
    expect(byKind(row, "box").length).toBe(4);
  });

  it("centres bar labels under their slots and tilts or stacks long labels", () => {
    const labels = [
      "很长的中文分类",
      "非常非常长的中文分类",
      "Extremely Long Category Name",
      "A", "B", "C", "D", "E", "F", "G", "H", "I",
    ];
    const fake = render({
      type: "plot",
      kind: "bar",
      labels,
      series: [{ name: "值", values: labels.map((_, i) => i + 1) }],
    });
    const nodes = all(fake.node);
    const group = nodes.find((n) => n.props.label === "Bar labels");
    expect(group).toBeTruthy();
    const cells = all(group).flatMap((n) => (n.kind === "box" && n.props.pt !== undefined ? [n] : []));
    expect(cells.length).toBe(12);
    for (const cell of cells) expect(cell.props.justify).toBe("center");
    // 8 CJK chars fit tilted, 10 CJK chars are stacked upright.
    expect(nodes.some((n) => n.props.rotate === -35)).toBe(true);
    expect(nodes.some((n) => n.props.rotate === -90)).toBe(true);
    const stacked = nodes.filter((n) => n.kind === "text" && n.content === "非");
    expect(stacked.length).toBeGreaterThanOrEqual(1);
    expect(nodes.some((n) => n.kind === "text" && n.content === "非常非常长的中文分类")).toBe(false);
    const raw = fake.svgImages[0];
    expect(raw).not.toContain("很长的中文分类");
  });

  it("falls back to a readable native summary when SVG images are unavailable", () => {
    const fake = render(
      {
        type: "plot",
        kind: "scatter",
        series: [{ name: "Points", points: [[1, 2], [3, 4]] }],
      },
      { images: false },
    );
    expect(fake.calls.image).toBe(0);
    const text = textOf(fake.node);
    expect(text).toContain("Points");
    expect(text).toContain("2 points");
  });

  it("shows a native legend for named line charts and hides it when showLegend is false", () => {
    const named = render({
      type: "plot",
      kind: "line",
      series: [
        { name: "A", points: [[0, 1], [1, 2]] },
        { name: "B", points: [[0, 2], [1, 3]] },
      ],
    });
    expect(textOf(named.node)).toContain("A");
    expect(textOf(named.node)).toContain("B");
    const hidden = render({
      type: "plot",
      kind: "line",
      showLegend: false,
      series: [
        { name: "A", points: [[0, 1], [1, 2]] },
        { name: "B", points: [[0, 2], [1, 3]] },
      ],
    });
    expect(textOf(hidden.node)).not.toContain("B");
  });
});

describe("GUI Unicode math conversion", () => {
  it("converts common LaTeX constructs into readable Unicode", () => {
    expect(latexToUnicode("e^{i\\pi}+1=0")).toBe("e^(iπ)+1=0");
    expect(latexToUnicode("\\frac{a+b}{c}")).toBe("(a+b)/c");
    expect(latexToUnicode("\\frac{1}{2}")).toBe("1/2");
    expect(latexToUnicode("\\sqrt{x^2+y^2}")).toBe("√(x²+y²)");
    expect(latexToUnicode("\\sqrt[3]{x}")).toBe("∛x");
    expect(latexToUnicode("\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}")).toBe("∑ᵢ₌₁ⁿ i = (n(n+1))/2");
    expect(latexToUnicode("\\alpha^2 + \\beta_1")).toBe("α² + β₁");
    expect(latexToUnicode("x_1 + x_2")).toBe("x₁ + x₂");
    expect(latexToUnicode("\\vec{F} = m\\vec{a}")).toBe("F⃗ = ma⃗");
    expect(latexToUnicode("\\mathbb{R}^n")).toBe("ℝⁿ");
    expect(latexToUnicode("\\left( \\frac{1}{2} \\right)")).toBe("( 1/2 )");
    expect(latexToUnicode("\\text{if } x > 0")).toBe("if  x > 0");
    expect(latexToUnicode("\\sin x + \\cos y")).toBe("sin x + cos y");
    expect(latexToUnicode("a \\times b \\le c \\ne d")).toBe("a × b ≤ c ≠ d");
    expect(latexToUnicode("\\foo{x}")).toBe("\\foox");
    expect(isReadableUnicodeMath("\\sqrt{x}")).toBe(true);
    expect(isReadableUnicodeMath("\\unknown{x}")).toBe(false);
  });
});

describe("GUI SVG normalization", () => {
  it("resolves currentColor, size classes and hairlines into concrete SVG", () => {
    const palette = createGuiPalette("dark");
    const out = normalizeSvgForGui(
      `<svg viewBox="0 0 64 42"><line x1="0" y1="0" x2="10" y2="10"/><text x="5" y="20" data-size="normal">Hi &amp; A</text></svg>`,
      palette,
      "Probe",
    );
    expect(out).toContain('width="560"');
    expect(out).toContain('viewBox="0 0 560 367.5"');
    expect(out).toContain("<title>Probe</title>");
    expect(out).toContain('aria-label="Probe"');
    expect(out).not.toContain("currentColor");
    expect(out).toContain(`stroke="${palette.text}"`);
    expect(out).toContain(`fill="${palette.text}"`);
    expect(out).toContain("Hi &amp; A");
    // scale = 560 / 64 = 8.75; normal text renders at 16px.
    const font = Number(/font-size="([\d.]+)"/.exec(out)?.[1]);
    expect(font * 8.75).toBeCloseTo(16, 1);
    const stroke = Number(/stroke-width="([\d.]+)"/.exec(out)?.[1]);
    expect(stroke * 8.75).toBeCloseTo(1, 1);
    expect(out).toContain('transform="translate(0 0) scale(8.75)"');
  });

  it("resolves SVG xmlns and percentage rect geometry for Desktop rasterization", () => {
    const palette = createGuiPalette("dark");
    const out = normalizeSvgForGui(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect width="100%" height="100%" rx="10%" fill="accent"/></svg>`,
      palette,
    );
    expect(out).toContain('width="100"');
    expect(out).toContain('height="50"');
    expect(out).toContain('rx="10"');
    expect(out).not.toContain('width="100%"');
  });

  it("resolves role, ANSI and named colours, keeps transforms and creates arrow markers", () => {
    const palette = createGuiPalette("dark");
    const out = normalizeSvgForGui(
      `<svg viewBox="0 0 100 50"><g transform="translate(10 5)"><line x1="0" y1="0" x2="20" y2="0" stroke="#ff0000" stroke-width="2" marker-end="url(#arrow)"/></g><rect x="1" y="2" width="3" height="4" fill="accent" stroke="none"/><circle cx="5" cy="5" r="2" fill="red" stroke="ansi:1"/><text x="1" y="10" data-size="small">s</text><text x="1" y="20" data-size="large">L</text></svg>`,
      palette,
    );
    expect(out).toContain('transform="matrix(1 0 0 1 10 5)"');
    expect(out).toContain(`fill="${palette.accent}"`);
    expect(out).toContain('fill="#ef4444"');
    expect(out).toContain('stroke="#f7768e"');
    expect(out).toContain("<defs>");
    expect(out).toContain("marker-end=\"url(#viz-arrow-end-0)\"");
    expect(out).not.toContain("url(#arrow)");
    expect(out).toContain('fill="#ff0000"');
    const sizes = [...out.matchAll(/<text[^>]*font-size="([\d.]+)"[^>]*>/g)].map((m) => Number(m[1]));
    expect(sizes[1]).toBeGreaterThan(sizes[0]);
    // stroke-width 2 renders at 2px after the outer scale.
    const line = /<line[^>]*stroke-width="([\d.]+)"/.exec(out)?.[1];
    expect(Number(line) * 5.6).toBeCloseTo(2, 1);
  });

  it("collects CJK text for native UI and omits it from the raster image", () => {
    const palette = createGuiPalette("dark");
    const collected: string[] = [];
    const out = normalizeSvgForGui(
      `<svg viewBox="0 0 100 50"><rect width="50" height="20" fill="none" stroke="accent"/><text x="5" y="15" data-size="normal">项目排期 · 天</text><text x="5" y="35" data-size="normal">Top</text></svg>`,
      palette,
      "Mixed",
      collected,
    );
    expect(collected).toEqual(["项目排期 · 天"]);
    expect(out).not.toContain("项目排期");
    expect(out).toContain("Top");
    expect(out).toContain("<rect");
  });

  it("preserves geometry and escapes text content", () => {
    const palette = createGuiPalette("light");
    const out = normalizeSvgForGui(
      `<svg viewBox="0 0 100 100"><polygon points="0,0 50,0 25,40" fill="series-1" stroke="none"/><path d="M 0 0 L 10 10" fill="none" stroke="muted" stroke-dasharray="2 1"/><text x="5" y="5" fill="warning">x &lt; y &amp; z</text></svg>`,
      palette,
    );
    expect(out).toContain('points="0,0 50,0 25,40"');
    expect(out).toContain(`fill="${palette["series-1"]}"`);
    expect(out).toContain('d="M 0 0 L 10 10"');
    expect(out).toContain(`stroke="${palette.muted}"`);
    expect(out).toContain("stroke-dasharray=");
    expect(out).toContain(`fill="${palette.warning}"`);
    expect(out).toContain("x &lt; y &amp; z");
  });

  it("scales dashes with the viewBox and resets solid strokes to stroke-dasharray none", () => {
    const palette = createGuiPalette("dark");
    const out = normalizeSvgForGui(
      `<svg viewBox="0 0 100 50"><circle cx="20" cy="20" r="10" fill="none" stroke="ansi:cyan" stroke-dasharray="2 1"/><line x1="0" y1="40" x2="100" y2="40" stroke="accent"/><polyline points="0,0 10,10" fill="none" stroke="warning"/></svg>`,
      palette,
    );
    expect(out).toContain('stroke-dasharray="2 1"');
    const line = /<line[^>]*>/.exec(out)?.[0] ?? "";
    expect(line).toContain('stroke-dasharray="none"');
    expect(line).toContain('marker-end="none"');
    const polyline = /<polyline[^>]*>/.exec(out)?.[0] ?? "";
    expect(polyline).toContain('stroke-dasharray="none"');
    expect(polyline).toContain('stroke-linecap="round"');
  });
});

describe("GUI error card and document shell", () => {
  it("renders a native alert with diagnostics and the raw block for invalid JSON", () => {
    const fake = makeKit();
    const result = renderGuiSource("{\"type\": \"bar\",", fake.kit);
    expect(result.ok).toBe(false);
    const node = asFake(result.node);
    expect(node.props.role).toBe("alert");
    const text = textOf(node);
    expect(text).toContain("viz · cannot render");
    expect(text).toContain("JSON parse failed");
    expect(text).toContain("$: ");
    const code = byKind(node, "code")[0];
    expect(code.props.content).toBe("{\"type\": \"bar\",");
    expect(code.props.language).toBe("json");
  });

  it("lists schema diagnostics and truncates beyond six errors", () => {
    const kit = makeKit().kit;
    const errors = Array.from({ length: 8 }, (_, i) => ({ path: `$.items[0].segments[${i}]`, message: "bad" }));
    const node = asFake(buildGuiErrorCard(kit, "{}", errors));
    expect(textOf(node)).toContain("… 2 more errors");
    expect(textOf(node)).toContain("$.items[0].segments[5]");
    expect(textOf(node)).not.toContain("$.items[0].segments[6]");
  });

  it("wraps document title, item titles and caption", () => {
    const fake = render({
      v: 1,
      title: "Weekly report",
      caption: "Source: metrics",
      items: [{ type: "sparkline", title: "Latency", values: [1, 2, 3] }],
    });
    const text = textOf(fake.node);
    expect(text).toContain("Weekly report");
    expect(text).toContain("Latency");
    expect(text).toContain("Source: metrics");
  });
});

describe("GUI image cache", () => {
  it("caches FromSvg handles, evicts oldest, releases on dispose and tolerates failures", () => {
    const released: unknown[] = [];
    let created = 0;
    const service: GuiImageService = {
      FromSvg: (svg) => {
        if (svg === "bad") throw new Error("boom");
        return `img-${++created}`;
      },
      Release: (image) => released.push(image),
    };
    const cache = createSvgImageCache(service, 2);
    expect(cache.imageForSvg("a")).toBe("img-1");
    expect(cache.imageForSvg("a")).toBe("img-1");
    expect(cache.imageForSvg("b")).toBe("img-2");
    expect(cache.size()).toBe(2);
    expect(cache.imageForSvg("c")).toBe("img-3");
    expect(released).toEqual(["img-1"]);
    expect(cache.imageForSvg("bad")).toBeNull();
    expect(cache.size()).toBe(2);
    cache.dispose();
    expect(released).toContain("img-2");
    expect(released).toContain("img-3");
    expect(cache.size()).toBe(0);
    const disabled = createSvgImageCache(undefined);
    expect(disabled.imageForSvg("a")).toBeNull();
    disabled.dispose();
  });
});

describe("GUI SVG source resolution", () => {
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  it("accepts only workspace-relative forward-slash .svg paths", () => {
    expect(validateGuiSvgPath("diagrams/arch.svg")).toEqual({ path: "diagrams/arch.svg" });
    expect(validateGuiSvgPath("./arch.SVG")).toEqual({ path: "arch.SVG" });
    expect(validateGuiSvgPath("/tmp/arch.svg").error).toContain("workspace-relative");
    expect(validateGuiSvgPath("C:\\arch.svg").error).toContain("workspace-relative");
    expect(validateGuiSvgPath("dir\\arch.svg").error).toContain("forward-slash");
    expect(validateGuiSvgPath("../arch.svg").error).toContain("..");
    expect(validateGuiSvgPath("arch.png").error).toContain(".svg");
    expect(validateGuiSvgPath("   ").error).toContain("empty");
  });

  it("loads files asynchronously, caches per workspace and fires a refresh once", async () => {
    const reads: string[] = [];
    let changes = 0;
    const resolver = createSvgSourceResolver({
      read: async (path) => {
        reads.push(path);
        return { text: `<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#f00"/></svg>` };
      },
      onChange: () => changes++,
      maxChars: 200,
    });
    expect(resolver.state("/w1", "a.svg").status).toBe("loading");
    expect(resolver.state("/w1", "a.svg").status).toBe("loading");
    expect(resolver.state("/w2", "a.svg").status).toBe("loading");
    expect(reads).toEqual([]);
    await flush();
    expect(reads).toEqual(["a.svg", "a.svg"]);
    expect(changes).toBe(2);
    const loaded = resolver.state("/w1", "a.svg");
    expect(loaded.status).toBe("loaded");
    expect(loaded.text).toContain("<svg");
    expect(reads.length).toBe(2);
    expect(resolver.state("/w1", "/abs.svg")).toMatchObject({ status: "error" });
  });

  it("reports read failures, oversized files and invalid SVG content", async () => {
    const resolver = createSvgSourceResolver({
      read: async (path) => {
        if (path === "missing.svg") return { error: "not found" };
        if (path === "huge.svg") return { text: "<svg>" + "x".repeat(250) + "</svg>" };
        return { text: "<svg><script>alert(1)</script></svg>" };
      },
      onChange: () => {},
      maxChars: 200,
    });
    expect(resolver.state("", "missing.svg").status).toBe("loading");
    expect(resolver.state("", "huge.svg").status).toBe("loading");
    expect(resolver.state("", "bad.svg").status).toBe("loading");
    await flush();
    expect(resolver.state("", "missing.svg")).toMatchObject({ status: "error", error: "not found" });
    expect(resolver.state("", "huge.svg")).toMatchObject({ status: "error" });
    expect(resolver.state("", "huge.svg").error).toContain("too large");
    const resolved = resolveDocSvgSources(
      { v: 1, items: [{ type: "svg", src: "huge.svg" }, { type: "svg", src: "bad.svg" }] },
      resolver,
      "",
    );
    expect(resolved.errors.length).toBe(2);
    expect(resolved.errors[1].message).toContain("script");
  });

  it("resolves loaded imports without mutating the parsed document", async () => {
    const svg = `<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#0f0"/></svg>`;
    const resolver = createSvgSourceResolver({
      read: async () => ({ text: svg }),
      onChange: () => {},
    });
    const parsed = parseVizSource(JSON.stringify({ v: 1, items: [{ type: "svg", title: "Imported", src: "pic.svg" }, { type: "sparkline", values: [1, 2] }] }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const first = resolveDocSvgSources(parsed.doc, resolver, "/project");
    expect(first.pending).toBe(true);
    expect(first.errors).toEqual([]);
    await flush();
    const second = resolveDocSvgSources(parsed.doc, resolver, "/project");
    expect(second.pending).toBe(false);
    expect(second.errors).toEqual([]);
    const svgItem = second.doc.items[0];
    expect(svgItem.type).toBe("svg");
    if (svgItem.type === "svg") {
      expect(svgItem.svg).toBe(svg);
      expect(svgItem.src).toBeUndefined();
      expect(svgItem.sourcePath).toBe("pic.svg");
    }
    expect(parsed.doc.items[0].type === "svg" && parsed.doc.items[0].src).toBe("pic.svg");
    // The resolved document renders as an SVG image.
    const fake = makeKit();
    const result = renderGuiSource(JSON.stringify(second.doc), fake.kit);
    expect(result.ok).toBe(true);
    expect(fake.svgImages.length).toBe(1);
    expect(fake.svgImages[0]).toContain("<svg");
    expect(fake.svgImages[0]).toContain("<rect");
    expect(fake.svgImages[0]).toContain('fill="#00ff00"');
  });
});
