import { SvgError } from "./parse.ts";

export type Pt = [number, number];
export interface SubPath {
  points: Pt[];
  closed: boolean;
}

const CURVE_STEPS = 20;

class Scanner {
  i = 0;
  constructor(readonly src: string) {}

  private skip(): void {
    while (this.i < this.src.length && /[\s,]/.test(this.src[this.i])) this.i++;
  }

  peekCommand(): string | undefined {
    this.skip();
    const ch = this.src[this.i];
    return ch && /[A-Za-z]/.test(ch) ? ch : undefined;
  }

  atNumber(): boolean {
    this.skip();
    return this.i < this.src.length && /[+\-.\d]/.test(this.src[this.i]);
  }

  hasMore(): boolean {
    this.skip();
    return this.i < this.src.length;
  }

  readNumber(): number {
    this.skip();
    const m = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(this.src.slice(this.i));
    if (!m) throw new SvgError(`path expects a number at position ${this.i}`);
    this.i += m[0].length;
    const value = Number(m[0]);
    if (!Number.isFinite(value)) throw new SvgError(`Invalid path number: ${m[0]}`);
    return value;
  }

  readFlag(): number {
    this.skip();
    const ch = this.src[this.i];
    if (ch !== "0" && ch !== "1") throw new SvgError(`path arc flag must be 0 or 1 at position ${this.i}`);
    this.i++;
    return ch === "1" ? 1 : 0;
  }
}

function arcPoints(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  rotationDeg: number,
  largeArc: number,
  sweep: number,
  x2: number,
  y2: number,
): Pt[] {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) return [[x2, y2]];
  const phi = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const factor = Math.sqrt(Math.max(0, num / (den || 1))) * (largeArc === sweep ? -1 : 1);
  const cxp = (factor * rx * y1p) / ry;
  const cyp = (-factor * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
    const a = Math.acos(Math.max(-1, Math.min(1, dot / len)));
    return ux * vy - uy * vx < 0 ? -a : a;
  };
  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;
  const theta1 = angle(1, 0, ux, uy);
  let dTheta = angle(ux, uy, vx, vy);
  if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweep && dTheta < 0) dTheta += Math.PI * 2;
  const steps = Math.max(6, Math.ceil(Math.abs(dTheta) / (Math.PI / 16)));
  const out: Pt[] = [];
  for (let s = 1; s <= steps; s++) {
    const t = theta1 + (dTheta * s) / steps;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    out.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
  out[out.length - 1] = [x2, y2];
  return out;
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt): Pt[] {
  const out: Pt[] = [];
  for (let s = 1; s <= CURVE_STEPS; s++) {
    const t = s / CURVE_STEPS;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

function quad(p0: Pt, p1: Pt, p2: Pt): Pt[] {
  const out: Pt[] = [];
  for (let s = 1; s <= CURVE_STEPS; s++) {
    const t = s / CURVE_STEPS;
    const u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return out;
}

/** Parse path data into flattened subpaths (curves and arcs sampled into polylines). */
export function parsePath(d: string): SubPath[] {
  const sc = new Scanner(d);
  const paths: SubPath[] = [];
  let current: SubPath | null = null;
  let cur: Pt = [0, 0];
  let start: Pt = [0, 0];
  let lastCtrl: Pt | null = null;
  let lastCmd = "";
  let cmd: string | undefined;

  const ensure = (): SubPath => {
    if (!current) throw new SvgError("path must start with M/m");
    return current;
  };
  const closeCurrent = () => {
    if (!current) return;
    current.closed = true;
    cur = start;
    paths.push(current);
    current = null;
  };

  while (sc.hasMore()) {
    const nextCmd = sc.peekCommand();
    if (nextCmd) {
      cmd = nextCmd;
      sc.i++;
    } else if (!cmd) {
      throw new SvgError("path data must start with a command letter");
    }
    if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();
    const ox = rel ? cur[0] : 0;
    const oy = rel ? cur[1] : 0;

    if (upper === "Z") {
      if (current) {
        current.closed = true;
        paths.push(current);
        current = null;
      }
      cur = start;
      lastCtrl = null;
      lastCmd = upper;
      cmd = undefined;
      continue;
    }
    if (upper === "M") {
      const x = sc.readNumber() + ox;
      const y = sc.readNumber() + oy;
      if (current) paths.push(current);
      current = { points: [[x, y]], closed: false };
      cur = [x, y];
      start = [x, y];
      lastCtrl = null;
      cmd = rel ? "l" : "L";
      lastCmd = "M";
      continue;
    }
    const sp = ensure();
    if (upper === "L") {
      const x = sc.readNumber() + ox;
      const y = sc.readNumber() + oy;
      sp.points.push([x, y]);
      cur = [x, y];
      lastCtrl = null;
    } else if (upper === "H") {
      const x = sc.readNumber() + ox;
      cur = [x, cur[1]];
      sp.points.push([...cur]);
      lastCtrl = null;
    } else if (upper === "V") {
      const y = sc.readNumber() + oy;
      cur = [cur[0], y];
      sp.points.push([...cur]);
      lastCtrl = null;
    } else if (upper === "C" || upper === "S") {
      let c1: Pt;
      if (upper === "C") {
        c1 = [sc.readNumber() + ox, sc.readNumber() + oy];
      } else {
        c1 = lastCtrl && (lastCmd === "C" || lastCmd === "S") ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : [...cur];
      }
      const c2: Pt = [sc.readNumber() + ox, sc.readNumber() + oy];
      const end: Pt = [sc.readNumber() + ox, sc.readNumber() + oy];
      sp.points.push(...cubic(cur, c1, c2, end));
      cur = end;
      lastCtrl = c2;
    } else if (upper === "Q" || upper === "T") {
      let c1: Pt;
      if (upper === "Q") {
        c1 = [sc.readNumber() + ox, sc.readNumber() + oy];
      } else {
        c1 = lastCtrl && (lastCmd === "Q" || lastCmd === "T") ? [2 * cur[0] - lastCtrl[0], 2 * cur[1] - lastCtrl[1]] : [...cur];
      }
      const end: Pt = [sc.readNumber() + ox, sc.readNumber() + oy];
      sp.points.push(...quad(cur, c1, end));
      cur = end;
      lastCtrl = c1;
    } else if (upper === "A") {
      const rx = sc.readNumber();
      const ry = sc.readNumber();
      const rot = sc.readNumber();
      const large = sc.readFlag();
      const sweep = sc.readFlag();
      const end: Pt = [sc.readNumber() + ox, sc.readNumber() + oy];
      sp.points.push(...arcPoints(cur[0], cur[1], rx, ry, rot, large, sweep, end[0], end[1]));
      cur = end;
      lastCtrl = null;
    } else {
      throw new SvgError(`Unsupported path command ${cmd}`);
    }
    lastCmd = upper;
  }
  if (current) paths.push(current);
  return paths.filter((p) => p.points.length > 0);
}
