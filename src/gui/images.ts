import { parseSvg } from "../core/svg/parse.ts";
import type { GuiImage, GuiImageService, GuiKit, GuiNode } from "./host.ts";

export interface SvgImageCache {
  imageForSvg(svg: string): GuiImage | null;
  size(): number;
  dispose(): void;
}

/**
 * Caches decode handles returned by `Images.FromSvg` keyed by SVG source. The
 * host keeps a reference-counted image; releasing an evicted handle is safe once
 * no node draws it.
 */
export function createSvgImageCache(images: GuiImageService | undefined, limit = 64): SvgImageCache {
  const entries = new Map<string, GuiImage | null>();
  const release = (image: GuiImage | null): void => {
    if (image === null || image === undefined) return;
    try {
      images?.Release(image);
    } catch {
      // A failed release must not affect rendering.
    }
  };
  return {
    imageForSvg(svg: string): GuiImage | null {
      if (!images) return null;
      const cached = entries.get(svg);
      if (cached !== undefined) return cached;
      let image: GuiImage | null = null;
      try {
        image = images.FromSvg(svg) ?? null;
      } catch {
        image = null;
      }
      if (entries.size >= limit) {
        const oldest = entries.keys().next().value as string | undefined;
        if (oldest !== undefined) {
          release(entries.get(oldest) ?? null);
          entries.delete(oldest);
        }
      }
      entries.set(svg, image);
      return image;
    },
    size(): number {
      return entries.size;
    },
    dispose(): void {
      for (const image of entries.values()) release(image);
      entries.clear();
    },
  };
}

/** Best-effort aspect ratio from an SVG viewBox, or a 4:3 fallback. */
export function svgAspect(svg: string, fallback = 4 / 3): number {
  try {
    const doc = parseSvg(svg);
    const [, , w, h] = doc.viewBox;
    return w > 0 && h > 0 ? w / h : fallback;
  } catch {
    return fallback;
  }
}

/** Wrap a validated SVG string as a responsive, previewable native image. */
export function svgImageNode(
  kit: GuiKit,
  svg: string,
  options: { aspect: number; label: string; preview?: boolean; overlay?: GuiNode },
): GuiNode | null {
  const image = kit.imageForSvg?.(svg);
  if (image === null || image === undefined) return null;
  const { ui, palette } = kit;
  const label = options.label;
  const scene = ui.box(
    { w: "full", aspect: options.aspect > 0 ? options.aspect : 4 / 3 },
    [
      ui.image({
        image,
        w: "full",
        h: "full",
        fit: "contain",
        preview: options.preview !== false,
        label,
        radius: 4,
        placeholder: palette.surface,
      }),
      ...(options.overlay ? [options.overlay] : []),
    ],
  );
  return ui.box({ w: "full", fill: "surface-1", radius: 8, pad: 4 }, [scene]);
}
