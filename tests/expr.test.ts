import { describe, expect, it } from "vitest";
import { compileExpression } from "../src/core/expr.ts";

describe("compileExpression", () => {
  it("evaluates arithmetic with correct precedence and associativity", () => {
    expect(compileExpression("2 + 3 * 4").evaluate(0)).toBe(14);
    expect(compileExpression("(2 + 3) * 4").evaluate(0)).toBe(20);
    expect(compileExpression("-x^2").evaluate(3)).toBe(-9);
    expect(compileExpression("2^3^2").evaluate(0)).toBe(512);
    expect(compileExpression("10 % 3").evaluate(0)).toBe(1);
  });

  it("supports x, constants and whitelisted functions", () => {
    expect(compileExpression("sin(pi/2)").evaluate(0)).toBeCloseTo(1);
    expect(compileExpression("ln(e)").evaluate(0)).toBeCloseTo(1);
    expect(compileExpression("pow(x, 2) + max(x, 1)").evaluate(2)).toBe(6);
    expect(compileExpression("x").evaluate(-3.5)).toBe(-3.5);
  });

  it("rejects arbitrary code and malformed input", () => {
    for (const bad of [
      "",
      "process.exit(1)",
      "x.constructor",
      "alert(1)",
      "sin(x",
      "sin(x,)",
      "sin()",
      "pow(1)",
      "__import__('os')",
      "x = 2",
      "2x",
      "1 /",
      "a".repeat(201),
    ]) {
      expect(() => compileExpression(bad), bad).toThrow();
    }
  });

  it("returns non-finite values for division by zero instead of throwing", () => {
    expect(Number.isFinite(compileExpression("1/x").evaluate(0))).toBe(false);
  });
});
