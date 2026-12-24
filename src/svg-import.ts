import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { DEFAULT_LIMITS } from "./core/types.ts";

export class SvgImportError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read an imported SVG file. Relative paths must stay inside the project directory. */
function readSvgFile(src: string, baseDir: string): string {
  const clean = src.trim();
  if (!clean) throw new SvgImportError("src must not be empty");
  if (/[\u0000-\u001F\u007F]/.test(clean)) throw new SvgImportError("src path contains control characters");
  if (!/\.svg$/i.test(clean)) throw new SvgImportError(`Imported file must be .svg: ${clean}`);
  const base = path.resolve(baseDir || process.cwd());
  const target = path.isAbsolute(clean) ? path.resolve(clean) : path.resolve(base, clean);
  let real: string;
  try {
    real = realpathSync(target);
  } catch {
    throw new SvgImportError(`SVG file not found: ${clean} (relative paths resolve from the project directory)`);
  }
  if (!path.isAbsolute(clean)) {
    const rel = path.relative(base, real);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new SvgImportError("Relative SVG paths must stay inside the project directory; use an absolute path for files outside");
    }
  }
  let stat;
  try {
    stat = statSync(real);
  } catch {
    throw new SvgImportError(`Cannot read SVG file: ${clean}`);
  }
  if (!stat.isFile()) throw new SvgImportError(`Not a file: ${clean}`);
  if (stat.size > DEFAULT_LIMITS.maxSvgChars * 4) {
    throw new SvgImportError(`SVG file too large (max ${DEFAULT_LIMITS.maxSvgChars} characters)`);
  }
  const content = readFileSync(real, "utf8");
  if (content.length > DEFAULT_LIMITS.maxSvgChars) {
    throw new SvgImportError(`SVG file too large (max ${DEFAULT_LIMITS.maxSvgChars} characters)`);
  }
  return content;
}

/**
 * Recursively resolve `{type:"svg", src:"…"}` items into inline SVG strings so the
 * pure core renderer can stay filesystem-free. Returns a new value; the input is not mutated.
 */
export function resolveSvgValue(value: unknown, baseDir: string): unknown {
  if (Array.isArray(value)) return value.map((entry) => resolveSvgValue(entry, baseDir));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = { ...value };
  if (Array.isArray(value.items)) out.items = value.items.map((entry) => resolveSvgValue(entry, baseDir));
  if (value.type === "svg" && typeof value.src === "string") {
    if (value.svg !== undefined) throw new SvgImportError("Provide either svg or src, not both");
    out.svg = readSvgFile(value.src, baseDir);
    delete out.src;
  }
  return out;
}

/** Parse a viz JSON source, import any referenced SVG files, then re-serialize it. */
export function prepareVizSource(source: string, baseDir: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return source; // leave JSON syntax errors to the core, which produces a nice diagnostic
  }
  return JSON.stringify(resolveSvgValue(parsed, baseDir));
}
