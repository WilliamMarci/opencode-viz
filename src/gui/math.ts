import type { MathSpec } from "../core/types.ts";
import { cleanText } from "./common.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { latexToUnicode } from "./math-unicode.ts";
import { nativeColor } from "./palette.ts";

/**
 * Desktop's GUI runtime has no WebAssembly and `ui.markdown` does not typeset
 * LaTeX, so a math component inside `viz` is rendered as native, selectable
 * Unicode text. Host message Markdown keeps rendering display math outside `viz`.
 */
export function renderMathComponent(spec: MathSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const formula = latexToUnicode(spec.latex);
  const color = spec.color ? nativeColor(spec.color, palette) : nativeColor("accent", palette);
  return ui.col({ w: "full", gap: 4, align: spec.align === "left" ? "start" : "center" }, [
    ui.box(
      {
        w: "full",
        pad: 4,
        role: "img",
        label: `Math: ${cleanText(spec.latex)}`,
      },
      [
        ui.text(formula, {
          color,
          size: 18,
          lineHeight: 26,
          w: "full",
          wrap: true,
          textAlign: spec.align === "left" ? "start" : "center",
          selectable: true,
        }),
      ],
    ),
  ]);
}
