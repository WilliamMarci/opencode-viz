import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");

interface FakeNode {
  kind: string;
  props: Record<string, any>;
  children: FakeNode[];
  content?: string | number;
}

function makeNode(kind: string, props: any, children: any[] = [], content?: string | number): FakeNode {
  return { kind, props: props ?? {}, children: children.filter(Boolean), content };
}

function allText(root: FakeNode | null | undefined): string {
  const parts: string[] = [];
  const visit = (n: FakeNode | null | undefined) => {
    if (!n) return;
    if (n.kind === "text" && n.content !== undefined) parts.push(String(n.content));
    if (n.kind === "rich") {
      for (const item of (n as any).__items ?? []) {
        if (item && typeof item === "object" && "text" in item) parts.push(String(item.text));
        else if (typeof item === "string" || typeof item === "number") parts.push(String(item));
      }
    }
    for (const child of n.children) visit(child);
  };
  visit(root);
  return parts.join("\n");
}

interface HarnessOptions {
  workspace?: Record<string, { text?: string; error?: string } | Promise<{ text?: string; error?: string }>>;
  themeColors?: Record<string, string>;
}

function loadBundle(options: HarnessOptions = {}) {
  const code = readFileSync(path.join(root, "gui", "init.js"), "utf8");
  const calls: { chart: number; image: number; markdown: number; code: number } = { chart: 0, image: 0, markdown: 0, code: 0 };
  const decoded: string[] = [];
  const released: unknown[] = [];
  let imageSeq = 0;
  const rich = (items: any[], props: any = {}) => {
    const n = makeNode("rich", props) as any;
    n.__items = items;
    return n;
  };
  const text = (content: any, props: any = {}) => makeNode("text", props, [], content);
  const ui = {
    box: (props: any = {}, children: any[] = []) => makeNode("box", props, children),
    row: (props: any = {}, children: any[] = []) => makeNode("row", props, children),
    col: (props: any = {}, children: any[] = []) => makeNode("col", props, children),
    text,
    rich,
    chart: (props: any) => {
      calls.chart++;
      return makeNode("chart", props);
    },
    image: (props: any) => {
      calls.image++;
      return makeNode("image", props);
    },
    code: (props: any) => {
      calls.code++;
      return makeNode("code", props);
    },
    markdown: (props: any) => {
      calls.markdown++;
      return makeNode("markdown", props);
    },
    divider: (props: any = {}) => makeNode("divider", props),
  };
  let capturedSetup: ((ctx: any) => void) | undefined;
  const plugin = {
    contract: "1.22",
    defineWindow(setup: (ctx: any) => void) {
      capturedSetup = setup;
      return { __kind: "half" };
    },
  };
  const module = { exports: {} as any };
  const sandbox = {
    module,
    exports: module.exports,
    console,
    require(id: string) {
      if (id === "@opencode/plugin") return plugin;
      if (id === "@opencode/ui") return ui;
      throw new Error(`Unexpected require: ${id}`);
    },
  };
  vm.runInNewContext(code, sandbox, { filename: "gui/init.js" });
  expect(capturedSetup).toBeTypeOf("function");
  expect(module.exports).toEqual({ __kind: "half" });

  const codeBlocks: any[] = [];
  const signals: { version: number; fires: number; Fire(): void; Version(): number }[] = [];
  const disposers: (() => void)[] = [];
  let themeChanged: (() => void) | undefined;
  const workspace = options.workspace ?? {};
  const ctx = {
    id: "opencode-visualize",
    half: "window",
    contract: "1.22",
    options: {},
    CreateSignal() {
      const sig = {
        version: 0,
        fires: 0,
        Connect() {
          return { Connected: true, Disconnect() {} };
        },
        Fire() {
          sig.version++;
          sig.fires++;
        },
        Version() {
          return sig.version;
        },
      };
      signals.push(sig);
      return sig;
    },
    AddCodeBlock(spec: any) {
      codeBlocks.push(spec);
      return { Withdraw() {}, Refresh() {} };
    },
    Disposing: {
      Connect(cb: () => void) {
        disposers.push(cb);
        return { Connected: true, Disconnect() {} };
      },
    },
    GetService(name: string) {
      if (name === "Images") {
        return {
          FromSvg(svg: string) {
            decoded.push(svg);
            return `image-${++imageSeq}`;
          },
          Release(image: unknown) {
            released.push(image);
          },
        };
      }
      if (name === "Workspace") {
        return {
          ReadFileAsync(p: string) {
            const entry = workspace[p];
            if (entry === undefined) return Promise.resolve({ error: `missing ${p}` });
            return Promise.resolve(entry);
          },
        };
      }
      if (name === "Sessions") {
        return { Get(id: string) { return id === "s1" ? { id, directory: "/work" } : null; } };
      }
      if (name === "Theme") {
        return {
          Changed: {
            Connect(cb: () => void) {
              themeChanged = cb;
              return { Connected: true, Disconnect() {} };
            },
          },
          Resolve(token: string) {
            return options.themeColors?.[token];
          },
        };
      }
      throw new Error(`Unknown service ${name}`);
    },
  };
  capturedSetup!(ctx);
  expect(codeBlocks.length).toBe(1);
  const block = codeBlocks[0];
  expect(block.languages).toEqual(["viz"]);

  let memoVersion = "";
  const view = {
    dark: true,
    Memo(_key: string, version: string, build: () => FakeNode | null | undefined) {
      memoVersion = version;
      return build() ?? null;
    },
  };
  return {
    block,
    view,
    calls,
    decoded,
    released,
    signals,
    disposers,
    ui,
    render(code: string, props: Record<string, unknown> = {}) {
      return block.render(view, { code, language: "viz", ...props }) as FakeNode | null;
    },
    get memoVersion() {
      return memoVersion;
    },
    fireThemeChanged() {
      themeChanged?.();
    },
    dispose() {
      for (const fn of disposers) fn();
    },
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("packaged GUI plugin", () => {
  it("publishes the manifest, export and a bundle within the desktop limit", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    expect(pkg.exports["./gui-experimental"]).toBe("./gui/plugin.toml");
    expect(pkg.files).toContain("gui");
    const toml = readFileSync(path.join(root, "gui", "plugin.toml"), "utf8");
    expect(toml).toContain('id = "opencode-visualize"');
    expect(toml).toContain('contract = "1.22"');
    expect(toml).toContain(`version = "${pkg.version}"`);
    const bundle = statSync(path.join(root, "gui", "init.js"));
    expect(bundle.size).toBeGreaterThan(10_000);
    expect(bundle.size).toBeLessThan(2 * 1024 * 1024);
    const source = readFileSync(path.join(root, "gui", "init.js"), "utf8");
    expect(source).toContain('require("@opencode/plugin")');
    expect(source).toContain('require("@opencode/ui")');
    expect(source).not.toContain("node:fs");
  });

  it("loads under a CommonJS host, registers viz and renders a native chart", () => {
    const h = loadBundle();
    const node = h.render(
      JSON.stringify({
        title: "Demo",
        caption: "Sample",
        items: [{ type: "plot", kind: "line", series: [{ name: "A", points: [[0, 1], [1, 2], [2, 3]] }] }],
      }),
    );
    expect(node).toBeTruthy();
    expect(h.calls.chart).toBe(1);
    expect(h.calls.image).toBe(0);
    expect(allText(node)).toContain("Demo");
    expect(allText(node)).toContain("Sample");
    expect(allText(node)).toContain("A");
  });

  it("keeps the raw block while streaming invalid JSON and shows diagnostics afterward", () => {
    const h = loadBundle();
    const broken = '{"type": "bar",';
    expect(h.render(broken, { streaming: true })).toBeNull();
    const node = h.render(broken, { streaming: false });
    expect(node).toBeTruthy();
    expect(node!.props.role).toBe("alert");
    expect(allText(node)).toContain("JSON parse failed");
    expect(h.calls.code).toBe(1);
  });

  it("renders valid complete JSON during streaming", () => {
    const h = loadBundle();
    const node = h.render(JSON.stringify({ type: "sparkline", values: [1, 2, 3] }), { streaming: true });
    expect(node).toBeTruthy();
    expect(h.calls.chart).toBe(1);
  });

  it("returns undefined for an unexpected rendering bug instead of throwing", () => {
    const h = loadBundle();
    // Break one host method so building the tree throws.
    h.ui.row = () => {
      throw new Error("host failure");
    };
    expect(h.render(JSON.stringify({ type: "sparkline", values: [1, 2] }))).toBeNull();
  });

  it("loads workspace SVG src asynchronously, redraws once, and shows workspace errors", async () => {
    const svg = `<svg viewBox="0 0 20 10"><rect width="20" height="10" fill="#123456"/></svg>`;
    let resolveRead!: (value: { text?: string; error?: string }) => void;
    const pending = new Promise<{ text?: string; error?: string }>((resolve) => {
      resolveRead = resolve;
    });
    const h = loadBundle({
      workspace: {
        "pic.svg": pending,
        "bad.svg": { text: "<svg><script/></svg>" },
        "huge.svg": { text: "<svg>" + "x".repeat(61_000) + "</svg>" },
      },
    });
    const doc = JSON.stringify({ type: "svg", title: "Pic", src: "pic.svg" });
    expect(h.render(doc, { sessionId: "s1" })).toBeNull();
    expect(h.decoded.length).toBe(0);
    resolveRead({ text: svg });
    await flush();
    expect(h.signals[0].fires).toBe(1);
    const node = h.render(doc, { sessionId: "s1" });
    expect(node).toBeTruthy();
    expect(h.decoded.length).toBe(1);
    expect(h.decoded[0]).toContain("<svg");
    expect(h.decoded[0]).toContain("<rect");
    expect(h.decoded[0]).toContain('fill="#123456"');
    expect(h.decoded[0]).toContain('width="720"');
    expect(h.calls.image).toBe(1);
    // The decoded image is cached, so a second render does not decode again.
    const again = h.render(doc, { sessionId: "s1" });
    expect(again).toBeTruthy();
    expect(h.decoded.length).toBe(1);
    // Second block gets a distinct memo version and can reuse the cache.
    expect(h.memoVersion).toContain("s1");

    // Absolute paths are rejected with a clear native error card.
    const absolute = h.render(JSON.stringify({ type: "svg", src: "/tmp/pic.svg" }));
    expect(absolute!.props.role).toBe("alert");
    expect(allText(absolute)).toContain("workspace-relative");

    // Invalid fetched SVG and oversized files surface as diagnostics too.
    const badDoc = JSON.stringify({ type: "svg", src: "bad.svg" });
    expect(h.render(badDoc)).toBeNull();
    const hugeDoc = JSON.stringify({ type: "svg", src: "huge.svg" });
    expect(h.render(hugeDoc)).toBeNull();
    await flush();
    await flush();
    const bad = h.render(badDoc);
    expect(bad!.props.role).toBe("alert");
    expect(allText(bad)).toContain("bad.svg");
    const huge = h.render(hugeDoc);
    expect(huge!.props.role).toBe("alert");
    expect(allText(huge)).toContain("too large");

    h.dispose();
    expect(h.released.length).toBe(1);
  });

  it("rebuilds with the theme palette when the host theme changes", () => {
    const h = loadBundle({ themeColors: { "text-base": "#112233", accent: "#445566" } });
    const doc = JSON.stringify({ type: "composition", segments: [{ label: "A", value: 1 }] });
    const first = h.render(doc);
    expect(allText(first)).toContain("A");
    const before = h.memoVersion;
    expect(h.signals[0].fires).toBe(0);
    h.fireThemeChanged();
    expect(h.signals[0].fires).toBe(1);
    const second = h.render(doc);
    expect(allText(second)).toContain("A");
    expect(h.memoVersion).not.toBe(before);
    expect(h.signals.length).toBe(1);
  });
});
