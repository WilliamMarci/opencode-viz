import { appendFileSync } from "node:fs";
import { Plugin } from "@opencode/plugin/tui";
import { TextRenderable, type CliRenderer } from "@opentui/core";
import { mapOpenCodeTheme } from "./adapters/opencode-theme.ts";
import { bufferToStyledText } from "./adapters/opentui.ts";
import { renderViz } from "./core/render.ts";
import { prepareVizSource } from "./svg-import.ts";

const DEBUG = process.env.OPENCODE_VISUALIZE_DEBUG === "1";
const DEBUG_LOG = "/tmp/opencode-visualize.log";

function debug(message: string): void {
  if (!DEBUG) return;
  try {
    appendFileSync(DEBUG_LOG, `${new Date().toISOString()} ${message}\n`);
  } catch {
    // Debug logging must never affect rendering.
  }
}

let blockSequence = 0;

interface VizRenderableOptions {
  id: string;
  source: string;
  /** Project directory used to resolve relative SVG `src` imports. */
  baseDir: string;
  estimatedWidth: number;
  getColors: () => ReturnType<typeof mapOpenCodeTheme>;
  onRender?: (info: { width: number; ok: boolean; height: number; error?: string }) => void;
}

/**
 * A TextRenderable that re-renders the viz DSL whenever its layout width changes.
 * Markdown's code-block hook only gives us a Renderable, not the column width, so
 * width awareness lives here in onResize().
 */
class VizRenderable extends TextRenderable {
  private readonly source: string;
  private readonly baseDir: string;
  private readonly getColors: () => ReturnType<typeof mapOpenCodeTheme>;
  private readonly onRender?: VizRenderableOptions["onRender"];
  private lastWidth = 0;
  private built = false;
  private disposed = false;

  constructor(renderer: CliRenderer, options: VizRenderableOptions) {
    const initialColors = options.getColors();
    super(renderer, {
      id: options.id,
      content: "",
      width: "100%",
      fg: initialColors.text,
      wrapMode: "none",
      selectable: true,
    });
    this.source = options.source;
    this.baseDir = options.baseDir;
    this.getColors = options.getColors;
    this.onRender = options.onRender;
    this.applyWidth(options.estimatedWidth);
  }

  private applyWidth(columnWidth: number): void {
    if (this.disposed || !(columnWidth > 0)) return;
    const width = Math.max(12, Math.min(140, Math.floor(columnWidth)));
    if (this.built && width === this.lastWidth) return;
    this.lastWidth = width;
    try {
      // Resolve `{type:"svg", src:"…"}` imports against the project directory before
      // handing the document to the pure rendering core.
      const prepared = prepareVizSource(this.source, this.baseDir);
      const result = renderViz(prepared, { width });
      this.content = bufferToStyledText(result.buffer, this.getColors());
      this.built = true;
      this.onRender?.({ width, ok: result.ok, height: result.height });
    } catch (error) {
      // Keep the last good content if one exists; otherwise let the caller fall back.
      const message = error instanceof Error ? error.message : String(error);
      this.onRender?.({ width, ok: false, height: 0, error: message });
      if (!this.built) throw error;
    }
  }

  protected override onResize(width: number, height: number): void {
    super.onResize(width, height);
    this.applyWidth(width);
  }

  protected override destroyOwnedResources(): void {
    this.disposed = true;
    super.destroyOwnedResources();
  }
}

export default Plugin.define({
  id: "opencode.visualize.tui",
  setup(context) {
    const getColors = () => mapOpenCodeTheme(context.theme, context.themeMode === "light" ? "light" : "dark");
    const renderer = context.renderer;
    const baseDir = context.location?.directory ?? process.cwd();
    const estimatedWidth = (): number => {
      const total = typeof renderer.width === "number" && renderer.width > 20 ? renderer.width : 80;
      return Math.max(24, Math.min(100, total - 12));
    };

    const unregister = context.markdown.registerCodeBlockRenderer("viz", (block, render) => {
      // While a fence is still streaming, show the native code block. Once it is
      // closed, swap in the rendered visualization; incomplete JSON never flashes an error.
      if (!block.closed) return render.defaultRender();
      try {
        const id = `viz-block-${++blockSequence}`;
        debug(`register id=${id} index=${block.index} textLength=${block.text.length} closed=${block.closed}`);
        return new VizRenderable(renderer, {
          id,
          source: block.text,
          baseDir,
          estimatedWidth: estimatedWidth(),
          getColors,
          onRender: (info) => debug(`render id=${id} ${JSON.stringify(info)}`),
        });
      } catch (error) {
        const message = error instanceof Error ? error.stack ?? error.message : String(error);
        debug(`fallback id=block-${block.index}: ${message}`);
        return render.defaultRender();
      }
    });

    // Display math ($$...$$ / \[...\]) is rendered through utftex into Unicode 2D text
    // with its own colour, independent from surrounding Markdown text. Set
    // options.math = false in the plugin entry to keep OpenCode's native math renderer,
    // and options.mathColor (role name or #rrggbb) to change the default formula colour.
    let unregisterMath: (() => void) | undefined;
    if (context.options.math !== false) {
      const mathColor = typeof context.options.mathColor === "string" ? context.options.mathColor : undefined;
      unregisterMath = context.markdown.registerCodeBlockRenderer("math", (block, render) => {
        if (!block.closed) return render.defaultRender();
        try {
          let latex = block.text.trim();
          if (latex.startsWith("$$") && latex.endsWith("$$")) latex = latex.slice(2, -2).trim();
          else if (latex.startsWith("\\[") && latex.endsWith("\\]")) latex = latex.slice(2, -2).trim();
          const doc = { type: "math", latex, ...(mathColor ? { color: mathColor } : {}) };
          const id = `viz-math-${++blockSequence}`;
          debug(`register math id=${id} textLength=${block.text.length} color=${mathColor ?? "default"}`);
          return new VizRenderable(renderer, {
            id,
            source: JSON.stringify(doc),
            baseDir,
            estimatedWidth: estimatedWidth(),
            getColors,
            onRender: (info) => debug(`render math id=${id} ${JSON.stringify(info)}`),
          });
        } catch (error) {
          const message = error instanceof Error ? error.stack ?? error.message : String(error);
          debug(`math fallback id=block-${block.index}: ${message}`);
          return render.defaultRender();
        }
      });
    }

    return () => {
      unregister();
      unregisterMath?.();
    };
  },
});
