import { describe, expect, it } from "vitest";
import { CellBuffer } from "../src/core/buffer.ts";
import { sanitizeText, textWidth, truncateText } from "../src/core/width.ts";

describe("text width and sanitization", () => {
  it("measures CJK and combining marks in terminal cells", () => {
    expect(textWidth("abc")).toBe(3);
    expect(textWidth("图表")).toBe(4);
    expect(textWidth("A表")).toBe(3);
    expect(textWidth("e\u0301")).toBe(1);
    expect(textWidth("⠒⠒")).toBe(2);
  });

  it("strips ANSI escapes and control characters from labels", () => {
    const clean = sanitizeText("\u001b[31mred\u001b[0m\u001b]0;title\u0007\nnext\tcol");
    expect(clean).toBe("red next  col");
    expect(clean).not.toContain("\u001b");
  });

  it("truncates to a cell budget without splitting wide characters", () => {
    expect(truncateText("图表标题", 5)).toBe("图表…");
    expect(textWidth(truncateText("图表标题", 5))).toBe(5);
    expect(truncateText("abcdef", 4, "…")).toBe("abc…");
    expect(truncateText("abc", 0)).toBe("");
  });
});

describe("CellBuffer", () => {
  it("keeps continuation cells for wide characters", () => {
    const buf = new CellBuffer(6, 1);
    buf.putText(0, 0, "A表B", { fg: "text" });
    expect(buf.text()).toBe("A表B");
    expect(buf.get(1, 0)?.ch).toBe("表");
    expect(buf.get(2, 0)?.cont).toBe(true);
    expect(buf.get(3, 0)?.ch).toBe("B");
  });

  it("clears the other half when overwriting a wide character", () => {
    const buf = new CellBuffer(4, 1);
    buf.putText(0, 0, "图表", {});
    buf.put(2, 0, "x", {});
    expect(buf.text()).toBe("图x");
    buf.put(1, 0, "y", {});
    expect(buf.text()).toBe(" yx");
    expect(buf.get(2, 0)?.cont).toBe(false);
  });

  it("does not write a wide character that would be cut at the right edge", () => {
    const buf = new CellBuffer(3, 1);
    buf.putText(0, 0, "ab表", {});
    expect(buf.text()).toBe("ab");
  });

  it("merges equal styles into spans and clips overlays", () => {
    const buf = new CellBuffer(5, 1);
    buf.putText(0, 0, "aa", { fg: "accent" });
    buf.putText(2, 0, "bb", { fg: "accent", bold: true });
    buf.putText(4, 0, "c", {});
    const spans = buf.spans(0);
    expect(spans.map((s) => s.text)).toEqual(["aa", "bb", "c"]);
    expect(spans[0].style.fg).toBe("accent");
    expect(spans[1].style.bold).toBe(true);

    const frame = new CellBuffer(3, 1);
    frame.putText(0, 0, "xyz", {});
    const out = new CellBuffer(6, 1);
    out.overlay(frame, 3, 0);
    expect(out.text()).toBe("   xyz");
    expect(out.spans(0).map((s) => s.text).join("")).toHaveLength(6);
  });
});
