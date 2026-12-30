import { parseSvg } from "../core/svg/parse.ts";
import { DEFAULT_LIMITS, type Diagnostic, type SvgSpec, type VizDocument } from "../core/types.ts";

export interface SourceReadResult {
  text?: string;
  error?: string;
}

export interface SvgSourceState {
  status: "loading" | "loaded" | "error";
  text?: string;
  error?: string;
}

export interface SvgSourceResolver {
  state(directory: string, src: string): SvgSourceState;
  clear(): void;
}

export interface SvgSourceResolverOptions {
  read(path: string): Promise<SourceReadResult>;
  onChange(): void;
  maxChars?: number;
}

/** Desktop imports must stay workspace-relative; absolute paths are terminal-only. */
export function validateGuiSvgPath(src: string): { path?: string; error?: string } {
  const clean = src.trim();
  if (!clean) return { error: "src must not be empty" };
  if (/^([/\\]|[A-Za-z]:)/.test(clean)) {
    return {
      error: "Desktop SVG imports require a workspace-relative path ending in .svg (absolute paths are only supported in the terminal UI)",
    };
  }
  if (clean.includes("\\")) {
    return { error: "Desktop SVG imports must use forward-slash workspace-relative paths" };
  }
  if (clean.split("/").includes("..")) {
    return { error: "Relative SVG paths cannot contain .." };
  }
  if (!/\.svg$/i.test(clean)) {
    return { error: "src must point to an .svg file" };
  }
  return { path: clean.replace(/^\.\//, "") };
}

/**
 * Asynchronous cache for `{type:"svg", src}` imports on Desktop. Rendering is
 * synchronous, so a missing entry starts `Workspace.ReadFileAsync` and redraws
 * through `onChange` once the file lands or fails.
 */
export function createSvgSourceResolver(options: SvgSourceResolverOptions): SvgSourceResolver {
  const maxChars = options.maxChars ?? DEFAULT_LIMITS.maxSvgChars;
  const entries = new Map<string, SvgSourceState>();
  const keyOf = (directory: string, path: string): string => `${directory}\n${path}`;

  const start = (key: string, path: string): SvgSourceState => {
    const entry: SvgSourceState = { status: "loading" };
    entries.set(key, entry);
    Promise.resolve()
      .then(() => options.read(path))
      .then((result) => {
        if (!result || typeof result.text !== "string") {
          entry.status = "error";
          entry.error = result?.error?.trim() || `Cannot read SVG file: ${path}`;
        } else if (result.text.length > maxChars) {
          entry.status = "error";
          entry.error = `SVG file too large (max ${maxChars} characters)`;
        } else {
          entry.status = "loaded";
          entry.text = result.text;
        }
      })
      .catch((error: unknown) => {
        entry.status = "error";
        entry.error = error instanceof Error ? error.message : `Cannot read SVG file: ${path}`;
      })
      .finally(() => {
        try {
          options.onChange();
        } catch {
          // A refresh callback failure must not break the cache.
        }
      });
    return entry;
  };

  return {
    state(directory: string, src: string): SvgSourceState {
      const validation = validateGuiSvgPath(src);
      if (validation.error || !validation.path) return { status: "error", error: validation.error ?? "Invalid SVG src" };
      const key = keyOf(directory, validation.path);
      return entries.get(key) ?? start(key, validation.path);
    },
    clear(): void {
      entries.clear();
    },
  };
}

export interface ResolvedSources {
  doc: VizDocument;
  pending: boolean;
  errors: Diagnostic[];
}

/** Replace loaded SVG `src` imports with inline SVG content and validate each. */
export function resolveDocSvgSources(doc: VizDocument, resolver: SvgSourceResolver, directory: string): ResolvedSources {
  const errors: Diagnostic[] = [];
  let pending = false;
  let changed = false;
  const items = doc.items.map((item, index) => {
    if (item.type !== "svg" || !item.src) return item;
    const state = resolver.state(directory, item.src);
    if (state.status === "loading") {
      pending = true;
      return item;
    }
    if (state.status === "error" || typeof state.text !== "string") {
      errors.push({ path: `$.items[${index}].src`, message: state.error ?? `Cannot read SVG file: ${item.src}` });
      return item;
    }
    try {
      parseSvg(state.text);
    } catch (error) {
      errors.push({
        path: `$.items[${index}].src`,
        message: `${item.src}: ${error instanceof Error ? error.message : "SVG parsing failed"}`,
      });
      return item;
    }
    changed = true;
    const resolved: SvgSpec = { ...item, svg: state.text, src: undefined, sourcePath: item.sourcePath ?? item.src };
    return resolved;
  });
  return { doc: changed ? { ...doc, items } : doc, pending, errors };
}
