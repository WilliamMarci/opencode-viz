import { parseVizSource } from "../core/parse.ts";
import type { Diagnostic, VizComponent, VizDocument } from "../core/types.ts";
import { renderBar } from "./bar.ts";
import { cleanText, componentTitle } from "./common.ts";
import { renderComposition } from "./composition.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { renderMathComponent } from "./math.ts";
import { renderMatrix } from "./matrix.ts";
import { nativeColor } from "./palette.ts";
import { renderPlot } from "./plot.ts";
import { renderSparkline } from "./sparkline.ts";
import { renderSvgComponent } from "./svg.ts";
import { renderTimeline } from "./timeline.ts";

export interface GuiSourceResult {
  ok: boolean;
  node: GuiNode;
  errors: Diagnostic[];
}

/** Native error card for invalid viz JSON/schema or unresolved SVG imports. */
export function buildGuiErrorCard(kit: GuiKit, source: string, errors: readonly Diagnostic[]): GuiNode {
  const { ui, palette } = kit;
  const children: (GuiNode | false)[] = [
    ui.row({ gap: 6, align: "center", w: "full" }, [
      ui.text("◆", { color: nativeColor("danger", palette), size: 13, weight: "bold" }),
      ui.text("viz · cannot render", {
        color: nativeColor("danger", palette),
        size: 12,
        weight: "semibold",
        selectable: true,
      }),
    ]),
  ];
  for (const error of errors.slice(0, 6)) {
    children.push(
      ui.rich(
        [
          { text: `${error.path}: `, color: nativeColor("danger", palette), mono: true, size: 11, weight: "medium" },
          { text: cleanText(error.message), color: nativeColor("muted", palette), size: 11 },
        ],
        { w: "full", wrap: true, selectable: true },
      ),
    );
  }
  if (errors.length > 6) {
    children.push(
      ui.text(`… ${errors.length - 6} more errors`, {
        color: nativeColor("faint", palette),
        size: 11,
        selectable: true,
      }),
    );
  }
  children.push(
    ui.text("Raw block", { color: nativeColor("faint", palette), size: 11, weight: "medium" }),
    ui.code({ content: source, language: "json", w: "full", maxLines: 10, wrap: false }),
  );
  return ui.col({ w: "full", gap: 6, fill: "surface-1", radius: 8, pad: 12, role: "alert" }, children);
}

function renderComponentBody(component: VizComponent, kit: GuiKit): GuiNode {
  switch (component.type) {
    case "composition":
      return renderComposition(component, kit);
    case "bar":
      return renderBar(component, kit);
    case "sparkline":
      return renderSparkline(component, kit);
    case "plot":
      return renderPlot(component, kit);
    case "matrix":
      return renderMatrix(component, kit);
    case "timeline":
      return renderTimeline(component, kit);
    case "svg":
      return renderSvgComponent(component, kit);
    case "math":
      return renderMathComponent(component, kit);
  }
}

/** Build the native UI tree for an already parsed and validated document. */
export function buildGuiDocument(doc: VizDocument, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  const children: GuiNode[] = [];

  if (doc.title) {
    children.push(
      ui.row({ w: "full", gap: 6, align: "center", wrap: false }, [
        ui.text("◆", { color: nativeColor("accent", palette), size: 13, weight: "bold", noWrap: true }),
        ui.text(cleanText(doc.title), {
          color: nativeColor("text", palette),
          size: 15,
          weight: "semibold",
          grow: 1,
          wrap: true,
          selectable: true,
        }),
      ]),
    );
  }

  for (const component of doc.items) {
    const body = renderComponentBody(component, kit);
    const title = "title" in component ? component.title : undefined;
    children.push(componentTitle(kit, title, body));
  }

  if (doc.caption) {
    children.push(
      ui.text(cleanText(doc.caption), {
        color: nativeColor("faint", palette),
        size: 11,
        wrap: true,
        selectable: true,
      }),
    );
  }

  return ui.col({ w: "full", gap: 14 }, children);
}

/** Parse and build one viz block. Throws only on an unexpected renderer bug. */
export function renderGuiSource(source: string, kit: GuiKit): GuiSourceResult {
  const parsed = parseVizSource(source);
  if (!parsed.ok) {
    return { ok: false, node: buildGuiErrorCard(kit, source, parsed.errors), errors: parsed.errors };
  }
  return { ok: true, node: buildGuiDocument(parsed.doc, kit), errors: [] };
}
