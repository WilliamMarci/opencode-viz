# Viz block reference

Detailed field reference, defaults, styles, limits and examples for Chat's core `viz` components (`composition`, `bar`, `sparkline`, `matrix`, `timeline`). Load the `plot` skill for coordinate plots and the `minisvg` skill before writing an SVG sketch.

## Basics

- Format: a fenced ```viz block with strict JSON (no comments): `{"v":1,"title?":"…","caption?":"…","items":[…]}`; 1–8 components (a single component also works).
- **You supply the data; the renderer supplies the look.** Omit `style`, `fill` and colours unless the user asks for a specific look or one element/series needs highlighting.
- Use real data computed with Shell (python3/node/awk/jq); mark illustrative data in `caption`; give units and source. Limits: 8 items, 4000 points, 64 bins, 40 timeline items, SVG 60000 chars.
- For coordinate plots (line, scatter, function, histogram, box, vertical bars, scales, ranges, error bars, refs, annotations), load the `plot` skill.
- For SVG sketches, load the `minisvg` skill before writing the SVG markup.

## Styles (first = default)

- `composition`: **minimal** (slim segments, % under the bar, separate legend) · `line` · `pattern` · `solid`
- `bar`: **minimal** (no axes, labels/bars/values only) · `solid` · `shaded` · `lollipop`
- `sparkline`: **classic** (▲ green growth, ▼ red decline, ▬ flat; arrow is automatic) · `gradient` (symmetric gradient) · `braille` · `shades`
- `plot`: see the `plot` skill for styles and fields.
- `matrix`: **solid** · `shades` · `mini` (every data cell is a 2-character square; `mini` packs 2 columns × 2 rows = 4 half-block cells per square)
- `timeline`: **horizontal** · **vertical**
- `svg`: no style variants; see the `minisvg` skill for styles and the safe subset.

### fill (composition / bar / sparkline; optional customisation only)

`"fill":{"color":"auto","texture":"auto","thickness":1}` — every key optional; omit the whole object for defaults.
- `color`: `auto` | `blue` | `green` | `amber` | `red` | `violet` | `cyan` | array per series; sparkline also accepts `gradient` (symmetric: low cyan/blue → neutral → high amber/red; centre 0 if range crosses zero).
- `texture` (composition/bar): `auto` | `solid` █ | `shaded` ▓ | `soft` ▒ | `light` ░. `thickness`: 1–3 rows (lollipop stays 1).
- E.g. `{"type":"bar","fill":{"color":"amber","texture":"soft","thickness":2},…}` · `{"type":"sparkline","fill":{"color":"gradient"},…}`.

## Components

- **composition** — `segments:[{label,value}]` (values ≥ 0, sum > 0); `legend?`, `showValues?` (default true, raw amounts in legend), `unit?`, `fill?`. Percentages are computed.
- **bar** — `labels:[…]`, `series:[{name?,values:[number|null]}]`; `mode?: "single"|"grouped"|"stacked"|"waterfall"` (default: single for 1 series, grouped otherwise). `showValues?`, `unit?`, `fill?`. Negatives grow left of zero; stacked keeps signs on their own side.
  - **waterfall**: one series; `totals?: boolean[]` marks absolute-total bars (default: first and last). Non-total entries are signed increments; a `null` total = running sum. Colours: increase green, decrease red, total blue.
  - e.g. `{"type":"bar","mode":"waterfall","labels":["Open","Sales","Costs","Close"],"series":[{"values":[100,40,-25,null]}]}`
- **sparkline** — `values:[number|null]`, `label?`, `unit?`, `showDelta?` (start → end, Δ%, range), `min?/max?`, `fill?`. A `classic` sparkline uses trend colours unless `fill.color` names a colour or `gradient`.
- **matrix** — `rows:[…]`, `cols:[…]`, `values:[[number|null]…]`, `showValues?`, `min?/max?`, `unit?`. `mini` merges row pairs (`"00–04"` + `"04–08"` → `"00–08"`) and lists column-pair labels above; use it for dense matrices.
- **timeline** — `items:[{kind:"interval",label,start,end} | {kind:"milestone"|"event",label,at,hollow?}]`, `style?:"horizontal"|"vertical"`, `unit?`. Horizontal: `━` intervals, `◆` milestones, `●`/`○` events. Vertical is for dated events/milestones (intervals show a `━━` stub).
- **plot** — mix `line`, `scatter`, `function`, `histogram`, `box` and vertical `bar` series in one coordinate system; includes scales, ranges, error bars, refs and annotations. Load the `plot` skill for the full field reference and examples.
- **svg** — wireframe sketches for geometry, physics, 3D/spatial structures, circuits and similar schematics. Load the `minisvg` skill for the full block fields, style, palette, labels, safe subset and file workflow.

```json
{"type":"bar","mode":"waterfall","labels":["Open","Sales","Costs","Close"],"series":[{"values":[100,40,-25,null]}]}
```
```json
{"type":"sparkline","label":"CPU","values":[2,3,5,4],"unit":"%"}
```

## Before sending

- Strict JSON; required fields present; matrix rows/values align; `fill.color:"gradient"` is sparkline-only; matrix style is one of solid/shades/mini.
- Give each chart a title and units; label illustrative data; use `caption` for the takeaway, meaning or needed caveat, not to repeat values, labels or percentages already shown in the chart. Use Mermaid for diagrams that belong there.
- Check plot-specific rules in the `plot` skill and SVG rules in the `minisvg` skill when you use those components.
