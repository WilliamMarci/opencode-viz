export interface TickSet {
  lo: number;
  hi: number;
  step: number;
  ticks: number[];
}

/** A "nice" tick step (1, 2, 2.5 or 5 times a power of ten) for the requested tick count. */
export function niceStep(range: number, targetTicks: number): number {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const rough = range / Math.max(1, targetTicks);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / magnitude;
  let multiple: number;
  if (residual <= 1) multiple = 1;
  else if (residual <= 2) multiple = 2;
  else if (residual <= 2.5) multiple = 2.5;
  else if (residual <= 5) multiple = 5;
  else multiple = 10;
  return multiple * magnitude;
}

/** Expand [min, max] to nice tick boundaries. includeZero is useful for magnitude charts. */
export function niceTicks(
  min: number,
  max: number,
  targetTicks = 5,
  options: { includeZero?: boolean } = {},
): TickSet {
  let lo = Number.isFinite(min) ? min : 0;
  let hi = Number.isFinite(max) ? max : 1;
  if (options.includeZero) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  if (lo === hi) {
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.2 : 1;
    lo -= pad;
    hi += pad;
  }
  const step = niceStep(hi - lo, Math.max(1, targetTicks));
  const niceLo = Math.floor(lo / step + 1e-10) * step;
  const niceHi = Math.ceil(hi / step - 1e-10) * step;
  const ticks: number[] = [];
  const count = Math.round((niceHi - niceLo) / step);
  for (let i = 0; i <= count; i++) {
    const value = niceLo + i * step;
    ticks.push(Math.abs(value) < step * 1e-9 ? 0 : Number(value.toPrecision(12)));
  }
  return { lo: niceLo, hi: niceHi, step, ticks };
}

export function formatTick(value: number, step = 1): string {
  if (!Number.isFinite(value)) return "–";
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${trimZeros((value / 1_000_000_000).toFixed(1))}B`;
  if (abs >= 1_000_000) return `${trimZeros((value / 1_000_000).toFixed(1))}M`;
  if (abs >= 10_000) return `${trimZeros((value / 1_000).toFixed(1))}k`;
  const decimals = step > 0 ? Math.min(6, Math.max(0, -Math.floor(Math.log10(step) + 1e-9))) : 2;
  return trimZeros(value.toFixed(decimals));
}

export function formatValue(value: number): string {
  if (!Number.isFinite(value)) return "–";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${trimZeros((value / 1_000_000_000).toFixed(1))}B`;
  if (abs >= 1_000_000) return `${trimZeros((value / 1_000_000).toFixed(1))}M`;
  if (abs >= 100_000) return `${trimZeros((value / 1_000).toFixed(0))}k`;
  if (abs >= 10_000) return `${trimZeros((value / 1_000).toFixed(1))}k`;
  if (Number.isInteger(value)) return String(value);
  if (abs >= 100) return trimZeros(value.toFixed(1));
  if (abs >= 1) return trimZeros(value.toFixed(2));
  return trimZeros(value.toPrecision(3));
}

export function formatPercent(ratio: number, digits = 1): string {
  if (!Number.isFinite(ratio)) return "–";
  const pct = ratio * 100;
  const rounded = Math.abs(pct - Math.round(pct)) < 0.05 ? Math.round(pct).toString() : pct.toFixed(digits);
  return `${rounded}%`;
}

function trimZeros(text: string): string {
  if (!text.includes(".")) return text;
  return text.replace(/\.?0+$/, "");
}

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/** Map a value from domain [d0, d1] into [r0, r1]. */
export function linear(value: number, d0: number, d1: number, r0: number, r1: number): number {
  if (d1 === d0) return (r0 + r1) / 2;
  return r0 + ((value - d0) / (d1 - d0)) * (r1 - r0);
}

/** Quantize a finite value into one of eight heat roles. */
export function heatBucket(value: number | null, min: number, max: number): 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (max === min) return 4;
  const ratio = clamp((value - min) / (max - min), 0, 1);
  return Math.min(7, Math.round(ratio * 7)) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

export function sum(values: readonly (number | null)[]): number {
  let total = 0;
  for (const v of values) if (v !== null && Number.isFinite(v)) total += v;
  return total;
}

export function finiteNumbers(values: readonly (number | null)[]): number[] {
  return values.filter((v): v is number => v !== null && Number.isFinite(v));
}
