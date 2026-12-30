# MiniSVG reference

SVG subset reference for Chat's `viz` blocks. Load this before writing an SVG sketch; load the `viz` skill for common block basics and captions.

## Block

- **svg** — `{"type":"svg","title?":"…","height?":40,"texture?":"density|dots|solid","svg":"<svg viewBox='0 0 W H'>…</svg>"}` or import a workspace-relative file with `"src":".opencode/viz/foo.svg"` instead of `svg` (not both). `src` must be a workspace-relative `.svg` path. `height` is the max rows 4–80 (default 40). Use single quotes inside inline SVG so the JSON needs no escaping.

Do not overwrite existing workspace files without permission; files must be `.svg` and ≤ 60000 chars, with the same safe subset as inline SVG.

## Style and geometry

Use `svg` for geometry, physics diagrams (e.g. optics, mechanics), 3D/spatial structures, circuits and similar schematics where a drawing makes the idea clearer than text, tables, Mermaid or charts. You can also use a plain Unicode/ASCII text block for simple circuit-like schematics when that reads more cleanly.

**Minimal wireframe / line art style:** outlines only (`fill="none"`), no background or filled panels, no highlight faces, no decorative title/subtitle text (use the `viz` title/caption), and no thick/glowing/rounded strokes, opacity or `font-family` styling. Minimal applies to styling, not explanatory geometry: keep necessary axes, dimension and extension lines, ticks/arrows, centerlines, guide lines and short labels; do not omit them just to look minimal. Use coloured strokes and native text labels freely to distinguish parts, not for decoration. Use `fill` only when the user explicitly asks for shaded/filled regions.

**Colour:** prefer theme semantic roles — `accent`, `warning`, `success`, `danger`, `info`, `series-0`…`series-5`, `text` for labels and `muted` for secondary guides — to distinguish elements. Terminal palette colours (`ansi:red`, `ansi:cyan`, `ansi:bright-blue`, `ansi:0`…`ansi:15`, etc.) and raw `#rrggbb` / `rgb()` are also available when you need a specific colour. There is no implicit palette colour: set `stroke`/`fill` explicitly on coloured elements (an omitted stroke follows the text colour).

**Canvas and labels:** choose the viewBox aspect to fit the drawing, with little empty margin. Let S = min(viewBox width, viewBox height); set ordinary label `font-size` to about 6–10% of S (default 9%) or use `data-size="normal"`, never below ~5% of S just because the viewBox is large, and do not set `data-size="small"` on ordinary labels (reserve small for deliberate tiny annotations). Keep inline sketches tiny (`viewBox`, ≤ 12 shapes, short labels); for complex or hard drawings, do not overthink inline geometry — write a full `.svg` file with Shell in the session workspace at `.opencode/viz/<name>.svg` and import it via `"src":".opencode/viz/<name>.svg"`. Do not overwrite existing workspace files without permission; files must be ≤ 60000 chars and use the same safe subset as inline SVG.

- Allowed elements: `svg, g, title, desc, path, line, polyline, polygon, rect, circle, ellipse, text`. Basic path commands M L H V C S Q T A Z.
- Attributes: `fill`, `stroke`, `stroke-width`, `stroke-dasharray`, `opacity`, `fill-opacity`, `stroke-opacity`, `transform` (translate, scale, rotate, matrix, skewX/Y), `marker-end` / `marker-start` (any value except "none" draws an arrowhead) or `data-arrow="start|end|both"`.
- Colour attributes: set `stroke` and `fill` explicitly (see Colour above); `muted` works well for secondary guides and construction lines, semantic roles or `series-*` for main elements. Keep `fill="none"` for wireframe drawings; `fill` is reserved for the explicit case where the user asks for shaded/filled regions.
- **Painter order:** later elements cover earlier ones; if fills are used (only when requested), draw back elements/labels first and foreground elements last. Fills render as coverage textures (`density` ░▒▓█, `dots`, `solid`; override with `data-texture`); strokes are one-pixel-wide Braille hairlines (`stroke-width` ignored) with automatic aspect correction.
- Text: `x`, `y`, `fill` = text colour, `background="…"` or `data-bg="…"` = cell background, `text-anchor="start|middle|end"`, `font-weight="bold"`. Size comes from `font-size` relative to the shorter side of the viewBox (default 9% of min(width, height); ratio ≤ 5% = small, ≤ 18% = normal, ≤ 28% = large, else huge) or set `data-size="small|normal|large|huge"`: small = Unicode superscripts, large = fullwidth, huge = fullwidth + bold. Use `normal` for labels that must stay instantly readable. Keep text inside SVG short and prefer Latin/ASCII: some GUI SVG rasterizers lack CJK glyphs, so non-Latin SVG text and non-Latin plot reference/annotation labels are shown below the visual as native text instead of in place. Native titles, legends, axis labels and tables handle CJK normally.
- Forbidden: scripts, event attributes, style sheets, `<use>`, `<image>`, `<foreignObject>`, href/xlink, external or data URLs, DTDs/entities. Unknown elements or broken XML reject the whole block (raw JSON fallback).

```json
{"type":"svg","title":"Cube wireframe","svg":"<svg viewBox='0 0 24 20'><polygon points='3,7 13,7 13,18 3,18' fill='none' stroke='accent'/><polyline points='3,7 10,2 20,2 20,13 13,18' fill='none' stroke='accent'/><line x1='13' y1='7' x2='20' y2='2' stroke='accent'/><line x1='10' y1='2' x2='10' y2='13' stroke='muted' stroke-dasharray='1.5 1'/><line x1='10' y1='13' x2='20' y2='13' stroke='muted' stroke-dasharray='1.5 1'/><text x='8' y='14' text-anchor='middle' fill='text' data-size='normal'>front</text></svg>"}
```

## Before sending

- Keep SVG in the safe subset with explicit `stroke`/`fill` colours; prefer semantic roles, with `ansi:*` or hex when a specific colour is needed.
- Keep the drawing wireframe/minimal in styling and include the explanatory geometry and short labels that make it understood.
- Give the sketch a clear title and units where useful; use `caption` for the takeaway, meaning or needed caveat, not to repeat values, labels or percentages already shown in the chart.
