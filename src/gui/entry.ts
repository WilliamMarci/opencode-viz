import plugin from "@opencode/plugin";
import ui from "@opencode/ui";
import { parseVizSource } from "../core/parse.ts";
import { buildGuiDocument, buildGuiErrorCard } from "./render.ts";
import type { GuiKit, GuiNode, GuiPalette, GuiUi, GuiView } from "./host.ts";
import { createSvgImageCache } from "./images.ts";
import { createGuiPalette } from "./palette.ts";
import { createSvgSourceResolver, resolveDocSvgSources } from "./sources.ts";

const runtimeUi = ui as unknown as GuiUi;

const half = plugin.defineWindow((ctx) => {
  const Images = ctx.GetService("Images");
  const Workspace = ctx.GetService("Workspace");
  const Sessions = ctx.GetService("Sessions");
  const Theme = ctx.GetService("Theme");
  const System = (() => {
    try {
      return ctx.GetService("System");
    } catch {
      return undefined;
    }
  })();
  const changed = ctx.CreateSignal();

  const imageCache = createSvgImageCache({
    FromSvg: (svg) => Images.FromSvg(svg),
    Release: (image) => Images.Release(image as never),
  });

  const sourceResolver = createSvgSourceResolver({
    read: (path) => Workspace.ReadFileAsync(path),
    onChange: () => changed.Fire(),
  });

  Theme.Changed.Connect(() => changed.Fire());
  ctx.Disposing.Connect(() => imageCache.dispose());

  function directoryFor(sessionId: string | undefined): string {
    if (!sessionId) return "";
    try {
      return Sessions.Get(sessionId)?.directory ?? "";
    } catch {
      return "";
    }
  }

  function paletteFor(view: GuiView): GuiPalette {
    return createGuiPalette(view.dark ? "dark" : "light", (token) => {
      try {
        const resolved = Theme.Resolve(token as never);
        return typeof resolved === "string" ? resolved : undefined;
      } catch {
        return undefined;
      }
    });
  }

  function workspacePath(directory: string, relative: string): string {
    const base = directory.replace(/[\\/]+$/, "");
    const rel = relative.replace(/^\.\//, "");
    if (!base) return rel;
    if (/^([/\\]|[A-Za-z]:)/.test(rel)) return rel;
    const sep = base.includes("\\") && !base.includes("/") ? "\\" : "/";
    return `${base}${sep}${rel.replaceAll("/", sep)}`;
  }

  function kitFor(view: GuiView, sessionId?: string): GuiKit {
    const palette = paletteFor(view);
    const directory = directoryFor(sessionId);
    return {
      ui: runtimeUi,
      palette,
      imageForSvg: (svg) => imageCache.imageForSvg(svg),
      copySvgPath: System
        ? (src) => {
            System.CopyText(workspacePath(directory, src));
          }
        : undefined,
    };
  }

  function renderBlock(view: GuiView, props: { code: string; sessionId?: string; streaming?: boolean }): GuiNode | null | undefined {
    const source = props.code;
    if (!source.trim()) return undefined;
    const kit = kitFor(view, props.sessionId);

    const parsed = parseVizSource(source);
    if (!parsed.ok) {
      // While a reply streams an incomplete/invalid document, keep the host's code block;
      // only surface diagnostics once the reply has finished.
      if (props.streaming) return undefined;
      return buildGuiErrorCard(kit, source, parsed.errors);
    }

    const resolved = resolveDocSvgSources(parsed.doc, sourceResolver, directoryFor(props.sessionId));
    if (resolved.errors.length > 0) {
      if (props.streaming) return undefined;
      return buildGuiErrorCard(kit, source, resolved.errors);
    }
    if (resolved.pending) return undefined;

    return buildGuiDocument(resolved.doc, kit);
  }

  ctx.AddCodeBlock({
    id: "viz",
    languages: ["viz"],
    render: (view, props) => {
      const guiView = view as unknown as GuiView;
      const version = [
        props.sessionId ?? "",
        props.streaming ? "1" : "0",
        view.dark ? "dark" : "light",
        String(changed.Version()),
        props.code,
      ].join("\u0000");
      return view.Memo("opencode-visualize:gui", version, () => {
        try {
          return renderBlock(guiView, props);
        } catch {
          // A renderer bug must never break the transcript; fall back to the host's code block.
          return undefined;
        }
      });
    },
  });
});

export = half;
