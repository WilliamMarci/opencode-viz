/**
 * A small pure-JavaScript LaTeX to Unicode converter for the desktop GUI.
 * Desktop's plugin runtime has no WebAssembly and its `ui.markdown` node does not
 * typeset math, so math components are presented as readable Unicode text.
 */

const SYMBOLS: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  varepsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  varpi: "ϖ",
  rho: "ρ",
  varrho: "ϱ",
  sigma: "σ",
  varsigma: "ς",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Upsilon: "Υ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
  times: "×",
  div: "÷",
  pm: "±",
  mp: "∓",
  cdot: "·",
  cdots: "⋯",
  ldots: "…",
  dots: "…",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  approx: "≈",
  equiv: "≡",
  sim: "∼",
  simeq: "≃",
  propto: "∝",
  infty: "∞",
  partial: "∂",
  nabla: "∇",
  sum: "∑",
  prod: "∏",
  int: "∫",
  iint: "∬",
  iiint: "∭",
  oint: "∮",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  Rightarrow: "⇒",
  Leftarrow: "⇐",
  leftrightarrow: "↔",
  Leftrightarrow: "⇔",
  mapsto: "↦",
  forall: "∀",
  exists: "∃",
  neg: "¬",
  lnot: "¬",
  land: "∧",
  lor: "∨",
  cap: "∩",
  cup: "∪",
  subset: "⊂",
  subseteq: "⊆",
  supset: "⊃",
  supseteq: "⊇",
  emptyset: "∅",
  varnothing: "∅",
  in: "∈",
  notin: "∉",
  ni: "∋",
  angle: "∠",
  perp: "⊥",
  parallel: "∥",
  degree: "°",
  circ: "∘",
  prime: "′",
  ell: "ℓ",
  hbar: "ℏ",
  Re: "ℜ",
  Im: "ℑ",
  aleph: "ℵ",
  wp: "℘",
  langle: "⟨",
  rangle: "⟩",
  lvert: "|",
  rvert: "|",
  vert: "|",
  Vert: "‖",
  lfloor: "⌊",
  rfloor: "⌋",
  lceil: "⌈",
  rceil: "⌉",
};

const FUNCTIONS = new Set([
  "sin",
  "cos",
  "tan",
  "cot",
  "sec",
  "csc",
  "arcsin",
  "arccos",
  "arctan",
  "sinh",
  "cosh",
  "tanh",
  "log",
  "ln",
  "lg",
  "exp",
  "lim",
  "max",
  "min",
  "sup",
  "inf",
  "det",
  "gcd",
  "arg",
  "deg",
  "dim",
  "ker",
  "Pr",
]);

const BLACKBOARD: Record<string, string> = {
  R: "ℝ",
  N: "ℕ",
  Z: "ℤ",
  Q: "ℚ",
  C: "ℂ",
  P: "ℙ",
  H: "ℍ",
  E: "𝔼",
  F: "𝔽",
};

const SUPERSCRIPT: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "-": "⁻",
  "−": "⁻",
  "=": "⁼",
  "(": "⁽",
  ")": "⁾",
  a: "ᵃ",
  b: "ᵇ",
  c: "ᶜ",
  d: "ᵈ",
  e: "ᵉ",
  f: "ᶠ",
  g: "ᵍ",
  h: "ʰ",
  i: "ⁱ",
  j: "ʲ",
  k: "ᵏ",
  l: "ˡ",
  m: "ᵐ",
  n: "ⁿ",
  o: "ᵒ",
  p: "ᵖ",
  r: "ʳ",
  s: "ˢ",
  t: "ᵗ",
  u: "ᵘ",
  v: "ᵛ",
  w: "ʷ",
  x: "ˣ",
  y: "ʸ",
  z: "ᶻ",
  "′": "′",
};

const SUBSCRIPT: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "-": "₋",
  "−": "₋",
  "=": "₌",
  "(": "₍",
  ")": "₎",
  a: "ₐ",
  e: "ₑ",
  h: "ₕ",
  i: "ᵢ",
  j: "ⱼ",
  k: "ₖ",
  l: "ₗ",
  m: "ₘ",
  n: "ₙ",
  o: "ₒ",
  p: "ₚ",
  r: "ᵣ",
  s: "ₛ",
  t: "ₜ",
  u: "ᵤ",
  v: "ᵥ",
  x: "ₓ",
};

const SPACING: Record<string, string> = {
  ",": " ",
  ";": " ",
  ":": " ",
  "!": "",
  " ": " ",
  quad: "  ",
  qquad: "    ",
  enspace: " ",
  thinspace: " ",
};

const SKIP_COMMANDS = new Set(["displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle", "limits", "nolimits"]);
const ACCENTS: Record<string, string> = {
  vec: "\u20d7",
  hat: "\u0302",
  widehat: "\u0302",
  tilde: "\u0303",
  widetilde: "\u0303",
  bar: "\u0304",
  overline: "\u0305",
  dot: "\u0307",
  ddot: "\u0308",
  acute: "\u0301",
  grave: "\u0300",
  check: "\u030c",
  breve: "\u0306",
};

interface Parser {
  input: string;
  index: number;
}

function isLetter(ch: string): boolean {
  return /[A-Za-z]/.test(ch);
}

function skipSpaces(p: Parser): void {
  while (p.index < p.input.length && /\s/.test(p.input[p.index])) p.index++;
}

/** Read one argument: a braced group, a command, or a single character. */
function readArgument(p: Parser): string {
  skipSpaces(p);
  if (p.index >= p.input.length) return "";
  const ch = p.input[p.index];
  if (ch === "{") {
    p.index++;
    const value = parseSequence(p, "}");
    if (p.index < p.input.length && p.input[p.index] === "}") p.index++;
    return value.trim();
  }
  if (ch === "\\") return parseCommand(p);
  if (ch === "^" || ch === "_") return ch;
  p.index++;
  return ch;
}

function formatFraction(numerator: string, denominator: string): string {
  const num = /^[A-Za-z0-9α-ωΑ-Ωπ∞]+$/.test(numerator) ? numerator : `(${numerator})`;
  const den = /^[A-Za-z0-9α-ωΑ-Ωπ∞]+$/.test(denominator) ? denominator : `(${denominator})`;
  return `${num}/${den}`;
}

function formatScript(content: string, marker: "^" | "_"): string {
  const clean = content.trim();
  if (!clean) return "";
  const table = marker === "^" ? SUPERSCRIPT : SUBSCRIPT;
  const chars = Array.from(clean);
  if (chars.every((ch) => table[ch] !== undefined)) return chars.map((ch) => table[ch]).join("");
  if (chars.length === 1) return `${marker}${clean}`;
  return `${marker}(${clean})`;
}

function applyAccent(content: string, mark: string): string {
  const chars = Array.from(content);
  return chars.map((ch) => (ch.trim() ? `${ch}${mark}` : ch)).join("");
}

function parseCommand(p: Parser): string {
  // Consume the leading backslash.
  p.index++;
  if (p.index >= p.input.length) return "\\";
  const next = p.input[p.index];
  if (!isLetter(next)) {
    p.index++;
    if (next === "\\") return "\n";
    if (SPACING[next] !== undefined) return SPACING[next];
    if (next === "(" || next === ")" || next === "[" || next === "]") return "";
    if (next === "{" || next === "}" || next === "%" || next === "$" || next === "&" || next === "#" || next === "_") return next;
    if (next === "|") return "‖";
    return next;
  }
  let name = "";
  while (p.index < p.input.length && isLetter(p.input[p.index])) {
    name += p.input[p.index++];
  }
  if (name === "frac" || name === "dfrac" || name === "tfrac") {
    const numerator = readArgument(p);
    const denominator = readArgument(p);
    return formatFraction(numerator, denominator);
  }
  if (name === "sqrt") {
    skipSpaces(p);
    let root = "";
    if (p.input[p.index] === "[") {
      const end = p.input.indexOf("]", p.index + 1);
      if (end !== -1) {
        root = p.input.slice(p.index + 1, end).trim();
        p.index = end + 1;
      }
    }
    const value = readArgument(p);
    const body = /^[A-Za-z0-9α-ωΑ-Ωπ∞.]+$/.test(value) ? value : `(${value})`;
    if (root === "3") return `∛${body}`;
    if (root === "4") return `∜${body}`;
    if (root) return `${formatScript(root, "^")}√${body}`;
    return `√${body}`;
  }
  if (name === "text" || name === "textrm" || name === "mbox" || name === "operatorname") {
    skipSpaces(p);
    if (p.input[p.index] === "{") {
      p.index++;
      const value = parseSequence(p, "}", true);
      if (p.input[p.index] === "}") p.index++;
      return value;
    }
    return readArgument(p);
  }
  if (name === "mathrm" || name === "mathit" || name === "mathsf" || name === "mathtt" || name === "mathcal" || name === "mathbf" || name === "bm") {
    return readArgument(p);
  }
  if (name === "mathbb" || name === "mathfrak") {
    const value = readArgument(p);
    if (name === "mathbb") {
      const mapped = Array.from(value).map((ch) => BLACKBOARD[ch] ?? ch).join("");
      return mapped;
    }
    return value;
  }
  if (name === "left" || name === "right") {
    skipSpaces(p);
    if (p.input[p.index] === ".") {
      p.index++;
      return "";
    }
    if (p.input[p.index] === "\\") {
      const before = p.index;
      const cmd = parseCommand(p);
      if (cmd === "\\") {
        p.index = before + 1;
        return "";
      }
      return cmd;
    }
    if (p.input[p.index] === "{") {
      const value = readArgument(p);
      return value;
    }
    const ch = p.input[p.index] ?? "";
    p.index++;
    return ch === "." ? "" : ch;
  }
  if (name === "begin" || name === "end") {
    readArgument(p);
    return name === "end" ? "\n" : "";
  }
  if (ACCENTS[name]) {
    return applyAccent(readArgument(p), ACCENTS[name]);
  }
  if (SPACING[name] !== undefined) return SPACING[name];
  if (SKIP_COMMANDS.has(name)) return "";
  if (FUNCTIONS.has(name)) return name;
  if (SYMBOLS[name] !== undefined) return SYMBOLS[name];
  // Unknown command: keep the name readable instead of dropping the content.
  return `\\${name}`;
}

function parseSequence(p: Parser, stop?: string, rawText = false): string {
  let out = "";
  while (p.index < p.input.length) {
    const ch = p.input[p.index];
    if (stop && ch === stop) break;
    if (ch === "\\") {
      out += parseCommand(p);
      continue;
    }
    if (ch === "{") {
      p.index++;
      const inner = parseSequence(p, "}", rawText);
      if (p.input[p.index] === "}") p.index++;
      out += inner;
      continue;
    }
    if (ch === "^" || ch === "_") {
      p.index++;
      const arg = rawText ? readPlainGroup(p) : readArgument(p);
      out += formatScript(arg, ch === "^" ? "^" : "_");
      continue;
    }
    if (ch === "&") {
      p.index++;
      out += "  ";
      continue;
    }
    if (ch === "~") {
      p.index++;
      out += " ";
      continue;
    }
    if (ch === "$") {
      p.index++;
      continue;
    }
    if (ch === "%") {
      // LaTeX comment to end of line.
      while (p.index < p.input.length && p.input[p.index] !== "\n") p.index++;
      continue;
    }
    out += ch;
    p.index++;
  }
  return out;
}

function readPlainGroup(p: Parser): string {
  skipSpaces(p);
  if (p.input[p.index] === "{") {
    p.index++;
    const value = parseSequence(p, "}", true);
    if (p.input[p.index] === "}") p.index++;
    return value.trim();
  }
  if (p.input[p.index] === "\\") return parseCommand(p);
  const ch = p.input[p.index] ?? "";
  p.index++;
  return ch;
}

/**
 * Convert common LaTeX math into readable Unicode text for native display.
 * Unsupported commands are preserved verbatim so no content is silently lost.
 */
export function latexToUnicode(latex: string): string {
  const input = latex.replace(/\r\n?/g, "\n").trim();
  if (!input) return "";
  const p: Parser = { input, index: 0 };
  const result = parseSequence(p)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
  return result || input;
}

/** Whether a LaTeX formula can be converted without leaving raw commands behind. */
export function isReadableUnicodeMath(latex: string): boolean {
  const converted = latexToUnicode(latex);
  return Boolean(converted) && !/\\[A-Za-z]+/.test(converted);
}
