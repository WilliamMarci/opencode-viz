/**
 * A deliberately small, allocation-light math expression compiler for function plots.
 * No JavaScript eval, no property access, no assignment: only arithmetic and a fixed
 * list of unary/binary math helpers. Division by zero and domain errors produce
 * non-finite values, which callers simply skip.
 */

type Node =
  | { kind: "num"; value: number }
  | { kind: "var" }
  | { kind: "unary"; op: "-" | "+"; arg: Node }
  | { kind: "binary"; op: "+" | "-" | "*" | "/" | "%" | "^"; left: Node; right: Node }
  | { kind: "call"; name: string; args: Node[] };

interface Token {
  type: "num" | "id" | "op" | "lparen" | "rparen" | "comma" | "end";
  text: string;
  pos: number;
}

const UNARY_FUNCTIONS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log,
  log10: Math.log10,
  log2: Math.log2,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
};

const BINARY_FUNCTIONS: Record<string, (a: number, b: number) => number> = {
  pow: Math.pow,
  min: Math.min,
  max: Math.max,
  mod: (a, b) => a % b,
  atan2: Math.atan2,
};

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
};

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));
      if (!match) throw new Error(`Invalid number at position ${i + 1}`);
      tokens.push({ type: "num", text: match[0], pos: i });
      i += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i))!;
      tokens.push({ type: "id", text: match[0].toLowerCase(), pos: i });
      i += match[0].length;
      continue;
    }
    if ("+-*/%^".includes(ch)) {
      tokens.push({ type: "op", text: ch, pos: i });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen", text: ch, pos: i++ });
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", text: ch, pos: i++ });
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma", text: ch, pos: i++ });
      continue;
    }
    throw new Error(`Expression contains unsupported character "${ch}"`);
  }
  tokens.push({ type: "end", text: "", pos: source.length });
  return tokens;
}

class Parser {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.index];
  }

  private next(): Token {
    return this.tokens[this.index++];
  }

  private expect(type: Token["type"]): Token {
    const token = this.peek();
    if (token.type !== type) throw new Error(`Incomplete expression at position ${token.pos + 1}`);
    return this.next();
  }

  parse(): Node {
    if (this.peek().type === "end") throw new Error("Expression is empty");
    const node = this.expression();
    if (this.peek().type !== "end") {
      const token = this.peek();
      throw new Error(`Unexpected trailing content at position ${token.pos + 1}`);
    }
    return node;
  }

  private expression(): Node {
    let left = this.term();
    while (this.peek().type === "op" && (this.peek().text === "+" || this.peek().text === "-")) {
      const op = this.next().text as "+" | "-";
      left = { kind: "binary", op, left, right: this.term() };
    }
    return left;
  }

  private term(): Node {
    let left = this.unary();
    while (this.peek().type === "op" && ["*", "/", "%"].includes(this.peek().text)) {
      const op = this.next().text as "*" | "/" | "%";
      left = { kind: "binary", op, left, right: this.unary() };
    }
    return left;
  }

  private unary(): Node {
    const token = this.peek();
    if (token.type === "op" && (token.text === "-" || token.text === "+")) {
      this.next();
      return { kind: "unary", op: token.text, arg: this.unary() };
    }
    return this.power();
  }

  private power(): Node {
    const base = this.primary();
    if (this.peek().type === "op" && this.peek().text === "^") {
      this.next();
      return { kind: "binary", op: "^", left: base, right: this.unary() };
    }
    return base;
  }

  private primary(): Node {
    const token = this.next();
    if (token.type === "num") {
      const value = Number(token.text);
      if (!Number.isFinite(value)) throw new Error(`Invalid number "${token.text}"`);
      return { kind: "num", value };
    }
    if (token.type === "lparen") {
      const node = this.expression();
      this.expect("rparen");
      return node;
    }
    if (token.type === "id") {
      if (this.peek().type === "lparen") {
        this.next();
        const args: Node[] = [];
        if (this.peek().type !== "rparen") {
          args.push(this.expression());
          while (this.peek().type === "comma") {
            this.next();
            args.push(this.expression());
          }
        }
        this.expect("rparen");
        const hasUnary = Object.hasOwn(UNARY_FUNCTIONS, token.text);
        const hasBinary = Object.hasOwn(BINARY_FUNCTIONS, token.text);
        if (hasUnary) {
          if (args.length !== 1) throw new Error(`Function ${token.text} expects 1 argument`);
        } else if (hasBinary) {
          if (args.length !== 2) throw new Error(`Function ${token.text} expects 2 arguments`);
        } else {
          throw new Error(`Unsupported function "${token.text}"`);
        }
        return { kind: "call", name: token.text, args };
      }
      if (token.text === "x") return { kind: "var" };
      if (token.text in CONSTANTS) return { kind: "num", value: CONSTANTS[token.text] };
      throw new Error(`Unknown identifier "${token.text}"; only variable x and built-in constants/functions are allowed`);
    }
    throw new Error(`Cannot parse expression at position ${token.pos + 1}`);
  }
}

export interface CompiledExpression {
  source: string;
  evaluate(x: number): number;
}

function evaluateNode(node: Node, x: number): number {
  switch (node.kind) {
    case "num":
      return node.value;
    case "var":
      return x;
    case "unary": {
      const value = evaluateNode(node.arg, x);
      return node.op === "-" ? -value : value;
    }
    case "binary": {
      const a = evaluateNode(node.left, x);
      const b = evaluateNode(node.right, x);
      switch (node.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return a / b;
        case "%":
          return a % b;
        case "^":
          return a ** b;
      }
    }
    // falls through (exhaustive above)
    case "call": {
      const args = node.args.map((arg) => evaluateNode(arg, x));
      const unaryFn = UNARY_FUNCTIONS[node.name];
      if (unaryFn) return unaryFn(args[0]);
      return BINARY_FUNCTIONS[node.name](args[0], args[1]);
    }
  }
}

/** Compile a whitelisted expression of x. Throws an Error with a readable message. */
export function compileExpression(source: string): CompiledExpression {
  if (source.length > 200) throw new Error("Expression too long (max 200 characters)");
  const ast = new Parser(tokenize(source)).parse();
  return { source, evaluate: (x) => evaluateNode(ast, x) };
}
