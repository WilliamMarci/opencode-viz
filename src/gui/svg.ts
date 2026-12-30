import type { SvgSpec } from "../core/types.ts";
import { cleanText } from "./common.ts";
import type { GuiKit, GuiNode } from "./host.ts";
import { svgAspect, svgImageNode } from "./images.ts";
import { nativeColor } from "./palette.ts";
import { normalizeSvgForGui } from "./svg-normalize.ts";

function withCopyPath(node: GuiNode, spec: SvgSpec, kit: GuiKit): GuiNode {
  const sourcePath = spec.sourcePath;
  if (!sourcePath || !kit.copySvgPath) return node;
  const { ui, palette } = kit;
  const icon = ui.icon?.("copy", { size: 16, color: nativeColor("text", palette) }) ??
    ui.text("⧉", { color: nativeColor("text", palette), size: 14, weight: "semibold" });
  const button = ui.box(
    {
      key: "copy-svg-path",
      w: 28,
      h: 28,
      radius: 6,
      align: "center",
      justify: "center",
      role: "button",
      label: "Copy path",
      help: `Copy path: ${sourcePath}`,
      helpSide: "left",
      cursor: "pointer",
      fill: "surface-2",
      hover: "surface-hover",
      press: "surface-press",
      pin: { top: 8, right: 8 },
      onPress: () => kit.copySvgPath?.(sourcePath),
    },
    [icon],
  );
  return ui.box({ w: "full", key: "svg-with-copy", hoverGroup: true }, [node, button]);
}

export function renderSvgComponent(spec: SvgSpec, kit: GuiKit): GuiNode {
  const { ui, palette } = kit;
  if (!spec.svg) {
    const reason = spec.src ? `SVG source was not loaded: ${spec.src}` : "SVG content is empty";
    return ui.col({ w: "full", gap: 4, fill: "surface-1", radius: 8, pad: 10 }, [
      ui.text("SVG preview unavailable", { color: nativeColor("warning", palette), size: 12, weight: "semibold" }),
      ui.text(reason, { color: nativeColor("muted", palette), size: 11, selectable: true }),
    ]);
  }

  const request = spec.cols || spec.height ? ` · ${spec.cols ? `${spec.cols} cols` : ""}${spec.cols && spec.height ? ", " : ""}${spec.height ? `${spec.height} rows` : ""}` : "";
  const label = `${cleanText(spec.title) || "SVG diagram"}${request}`;
  const aspect = svgAspect(spec.svg);
  let image: GuiNode | null = null;
  const externalText: string[] = [];
  try {
    // The host's SVG rasterizer takes SVG attributes literally; normalize the
    // terminal-oriented subset (currentColor, hairline widths, text size classes).
    const normalized = normalizeSvgForGui(spec.svg, palette, label, externalText);
    image = svgImageNode(kit, normalized, { aspect, label });
  } catch {
    image = null;
  }
  if (image) {
    const pending = [...new Set(externalText.map((text) => cleanText(text)).filter(Boolean))];
    if (pending.length === 0) return withCopyPath(image, spec, kit);
    const labels = ui.row({ w: "full", gap: 6, wrap: true, align: "center", role: "group", label: "SVG labels" }, [
      ui.text("Labels", { color: nativeColor("faint", palette), size: 11, weight: "medium", noWrap: true }),
      ...pending.map((text) =>
        ui.box({ fill: "surface-2", radius: 4, px: 6, py: 2, shrink: true }, [
          ui.text(text, { color: nativeColor("text", palette), size: 11, selectable: true }),
        ]),
      ),
    ]);
    return withCopyPath(ui.col({ w: "full", gap: 6 }, [image, labels]), spec, kit);
  }

  return ui.col({ w: "full", gap: 4, fill: "surface-1", radius: 8, pad: 10 }, [
    ui.text("SVG preview unavailable", { color: nativeColor("warning", palette), size: 12, weight: "semibold" }),
    ui.text("This client could not rasterize the SVG.", {
      color: nativeColor("muted", palette),
      size: 11,
      selectable: true,
    }),
  ]);
}
