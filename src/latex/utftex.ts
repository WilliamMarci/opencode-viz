import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createRender, type LatexRenderer } from "libtexprintf";

export interface UtftexOptions {
  /** Desired maximum line width in cells; 0 = unlimited. */
  lineWidth?: number;
  /** Override the renderer with a local utftex-compatible binary. */
  binary?: string;
}

export interface UtftexResult {
  ok: boolean;
  lines: string[];
  error?: string;
}

const cache = new Map<string, UtftexResult>();
const CACHE_LIMIT = 200;

function binaryOverride(options: UtftexOptions): string | undefined {
  const value = options.binary ?? process.env.OPENCODE_UTFTEX_BIN ?? process.env.UTFtex_BIN;
  return value && value.trim() ? value : undefined;
}

/** Remove control characters that could disturb the terminal; LaTeX itself stays untouched. */
function sanitizeLatex(source: string): string {
  return source
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
}

function formatOutput(stdout: string): UtftexResult {
  const lines = stdout
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+$/g, ""));
  while (lines.length > 0 && lines[0].trim() === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
  return lines.length > 0 ? { ok: true, lines } : { ok: false, lines: [], error: "utftex produced no output" };
}

let bundledRenderer: LatexRenderer | undefined;
let bundledLoaded = false;

/**
 * Load the bundled cross-platform libtexprintf WASM build of utftex.
 * Instantiating it synchronously keeps renderLatex() synchronous for the renderer pipeline.
 */
function loadBundledRenderer(): LatexRenderer | undefined {
  if (bundledLoaded) return bundledRenderer;
  bundledLoaded = true;
  try {
    const require = createRequire(import.meta.url);
    const wasmPath = require.resolve("libtexprintf/libtexprintf.wasm");
    const bytes = readFileSync(wasmPath);
    const module = new WebAssembly.Module(bytes);
    const imports = {
      wasi_snapshot_preview1: {
        proc_exit(code: number): never {
          throw new Error(`WASM requested proc_exit(${code})`);
        },
        fd_close: () => 0,
        fd_write: () => 0,
        fd_seek: () => 0,
      },
    };
    const instance = new WebAssembly.Instance(module, imports);
    bundledRenderer = createRender(instance);
  } catch {
    bundledRenderer = undefined;
  }
  return bundledRenderer;
}

function renderWithBinary(latex: string, width: number, binary: string): UtftexResult {
  const args = width > 0 ? ["-l", String(width)] : [];
  const result = spawnSync(binary, args, {
    input: latex + "\n",
    encoding: "utf8",
    timeout: 4000,
    maxBuffer: 1024 * 1024,
  });
  if (result.error) return { ok: false, lines: [], error: `utftex unavailable: ${result.error.message}` };
  if (result.status !== 0) return { ok: false, lines: [], error: `utftex exited with status ${result.status}` };
  return formatOutput(result.stdout ?? "");
}

function renderWithBundled(latex: string): UtftexResult | undefined {
  const renderer = loadBundledRenderer();
  if (!renderer) return undefined;
  try {
    const result = renderer(latex);
    if (result.errors.length > 0) {
      return { ok: false, lines: [], error: `utftex failed: ${result.errors.join("; ")}` };
    }
    return formatOutput(result.output ?? "");
  } catch (error) {
    return {
      ok: false,
      lines: [],
      error: `utftex failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Render one LaTeX display formula with the bundled utftex (WASM) or an explicit local binary. */
export function renderLatex(source: string, options: UtftexOptions = {}): UtftexResult {
  const latex = sanitizeLatex(source);
  if (!latex) return { ok: false, lines: [], error: "LaTeX formula is empty" };
  if (latex.length > 4000) return { ok: false, lines: [], error: "LaTeX formula is too long (max 4000 characters)" };
  const width = Math.max(0, Math.floor(options.lineWidth ?? 0));
  const binary = binaryOverride(options);
  const backend = binary ?? "bundled-wasm";
  const key = `${backend}\u0000${width}\u0000${latex}`;
  const cached = cache.get(key);
  if (cached) return cached;

  let response: UtftexResult;
  if (binary) {
    response = renderWithBinary(latex, width, binary);
  } else {
    response =
      renderWithBundled(latex) ??
      // Legacy fallback: if the bundled module cannot be loaded, try a system utftex on PATH.
      renderWithBinary(latex, width, "utftex");
  }
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, response);
  return response;
}

let availability: { backend: string; ok: boolean } | undefined;

/** Whether the bundled utftex renderer (or the explicit local binary override) is usable. */
export function hasUtftex(): boolean {
  const binary = binaryOverride({});
  const backend = binary ?? "bundled-wasm";
  if (availability && availability.backend === backend) return availability.ok;
  let ok: boolean;
  if (binary) {
    const result = spawnSync(binary, ["-l", "40"], { input: "x\n", encoding: "utf8", timeout: 3000 });
    ok = !result.error && result.status === 0 && Boolean(result.stdout?.trim());
  } else {
    const rendered = renderWithBundled("x");
    ok = Boolean(rendered?.ok);
    if (!ok) {
      const result = spawnSync("utftex", ["-l", "40"], { input: "x\n", encoding: "utf8", timeout: 3000 });
      ok = !result.error && result.status === 0 && Boolean(result.stdout?.trim());
    }
  }
  availability = { backend, ok };
  return ok;
}
