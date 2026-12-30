import { appendFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { Plugin } from "@opencode/plugin/tui";
import { TextRenderable, type CliRenderer } from "@opentui/core";
import { mapOpenCodeTheme } from "./adapters/opencode-theme.ts";
import { bufferToStyledText } from "./adapters/opentui.ts";
import { CellBuffer } from "./core/buffer.ts";
import type { CellStyle } from "./core/types.ts";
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
const COPY_ICON = "⧉";
const COPY_BUTTON_WIDTH = 4;

function svgSrcFromSource(source: string): string | undefined {
  try {
    const find = (value: unknown): string | undefined => {
      if (Array.isArray(value)) {
        for (const entry of value) {
          const found = find(entry);
          if (found) return found;
        }
        return undefined;
      }
      if (!value || typeof value !== "object") return undefined;
      const record = value as Record<string, unknown>;
      if (record.type === "svg" && typeof record.src === "string" && record.src.trim()) return record.src.trim();
      if ("items" in record) return find(record.items);
      return undefined;
    };
    return find(JSON.parse(source));
  } catch {
    return undefined;
  }
}

function resolveCopyPath(src: string, baseDir: string): string {
  return /^([/\\]|[A-Za-z]:)/.test(src) ? src : resolvePath(baseDir, src);
}

/**
 * TUI owns SVG sizing: drop model-provided `cols` so width is recalculated from
 * the current line width and viewBox aspect on every resize.
 */
function stripTuiSvgCols(source: string): string {
  try {
    const strip = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(strip);
      if (!value || typeof value !== "object") return value;
      const record = value as Record<string, unknown>;
      const out: Record<string, unknown> = { ...record };
      if (out.type === "svg") delete out.cols;
      if (Array.isArray(out.items)) out.items = out.items.map(strip);
      return out;
    };
    return JSON.stringify(strip(JSON.parse(source)));
  } catch {
    return source;
  }
}


interface VizRenderableOptions {
  id: string;
  source: string;
  /** Project directory used to resolve relative SVG `src` imports. */
  baseDir: string;
  estimatedWidth: number;
  getColors: () => ReturnType<typeof mapOpenCodeTheme>;
  /** Absolute path of an imported SVG file; shows the copy-path glyph when present. */
  copyPath?: string;
  onCopyPath?: (path: string) => void;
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
  private readonly copyPath?: string;
  private readonly onCopyPath?: (path: string) => void;
  private lastWidth = 0;
  private built = false;
  private disposed = false;
  private copyColumn = -1;
  private copyStart = -1;
  private copyEnd = -1;
  private copyIconColumn = -1;
  private copyBuffer?: CellBuffer;
  private copyHover = false;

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
    this.copyPath = options.copyPath;
    this.onCopyPath = options.onCopyPath;
    this.onRender = options.onRender;
    this.onMouseDown = (event) => {
      if (!this.copyHit(event)) return;
      event.stopPropagation();
      this.onCopyPath?.(this.copyPath!);
    };
    this.onMouseMove = (event) => this.updateCopyHover(event);
    this.onMouseOver = (event) => this.updateCopyHover(event);
    this.onMouseOut = () => this.setCopyHover(false);
    this.applyWidth(options.estimatedWidth);
  }

  private copyHit(event: { x?: number; y?: number }): boolean {
    if (!this.copyPath || this.copyStart < 0 || typeof event.x !== "number" || typeof event.y !== "number") return false;
    const localX = Math.floor(event.x - this.x);
    const localY = Math.floor(event.y - this.y);
    return localY === 0 && localX >= this.copyStart && localX <= this.copyEnd;
  }

  private updateCopyHover(event: { x?: number; y?: number }): void {
    this.setCopyHover(this.copyHit(event));
  }

  private setCopyHover(hover: boolean): void {
    if (this.copyHover === hover || !this.copyBuffer || this.copyStart < 0) return;
    this.copyHover = hover;
    // Highlight the full 4-cell button strip, not just the icon cell.
    for (let x = this.copyStart; x <= this.copyEnd; x++) {
      const cellStyle: CellStyle = hover ? { bg: "accent" } : {};
      this.copyBuffer.put(x, 0, " ", cellStyle);
    }
    const iconStyle: CellStyle = hover
      ? { fg: "on-solid", bg: "accent", bold: true }
      : { fg: "accent" };
    this.copyBuffer.putText(this.copyIconColumn, 0, COPY_ICON, iconStyle, 1);
    this.content = bufferToStyledText(this.copyBuffer, this.getColors());
  }

  private applyWidth(columnWidth: number): void {
    if (this.disposed || !(columnWidth > 0)) return;
    const width = Math.max(12, Math.min(140, Math.floor(columnWidth)));
    if (this.built && width === this.lastWidth) return;
    this.lastWidth = width;
    try {
      // Resolve `{type:"svg", src:"…"}` imports against the project directory before
      // handing the document to the pure rendering core. TUI ignores fixed `cols` so
      // SVG width tracks the current line width after every resize.
      const prepared = prepareVizSource(stripTuiSvgCols(this.source), this.baseDir);
      const result = renderViz(prepared, { width });
      let buffer = result.buffer;
      this.copyColumn = -1;
      this.copyStart = -1;
      this.copyEnd = -1;
      this.copyIconColumn = -1;
      this.copyBuffer = undefined;
      this.copyHover = false;
      if (this.copyPath && result.ok) {
        // A slim top row puts a 4-cell copy-path button strip at the top-right.
        const withCopy = new CellBuffer(width, buffer.height + 1);
        const buttonWidth = Math.min(COPY_BUTTON_WIDTH, width);
        const start = Math.max(0, width - buttonWidth);
        const end = width - 1;
        const iconCol = Math.max(start, width - 2);
        withCopy.putText(iconCol, 0, COPY_ICON, { fg: "accent" }, 1);
        withCopy.overlay(buffer, 0, 1);
        this.copyColumn = iconCol;
        this.copyStart = start;
        this.copyEnd = end;
        this.copyIconColumn = iconCol;
        this.copyBuffer = withCopy;
        buffer = withCopy;
      }
      this.content = bufferToStyledText(buffer, this.getColors());
      this.built = true;
      this.onRender?.({ width, ok: result.ok, height: buffer.height });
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
        const src = svgSrcFromSource(block.text);
        const copyPath = src ? resolveCopyPath(src, baseDir) : undefined;
        return new VizRenderable(renderer, {
          id,
          source: block.text,
          baseDir,
          estimatedWidth: estimatedWidth(),
          getColors,
          copyPath,
          onCopyPath: (path) => {
            const ok = renderer.copyToClipboardOSC52(path);
            context.ui.toast.show({
              message: ok ? `Copied path: ${path}` : "Could not copy SVG path",
              variant: ok ? "success" : "warning",
            });
          },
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
