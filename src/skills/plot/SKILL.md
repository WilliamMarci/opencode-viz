# Plot reference

Detailed field reference for the `plot` component in Chat's `viz` blocks. Load this when emitting a `plot` with custom fields, multiple kinds or non-default options; load the `viz` skill for common block basics, styles, fill and captions.

## Styles (first = default)

- `plot`: **frame** (right-angle frame `┌─┐└─┘`, y label top-left, x label bottom-centre, dense `┊` vertical rules) · `classic` · `minimal` · `bold`

## Fields

### plot (mix series kinds in one coordinate system)

Fields: `kind?: "line"|"scatter"|"function"|"histogram"|"box"|"bar"` (default line), `series`, `height?` 6–18, `xLabel?`, `yLabel?`, `xScale?/yScale?: "linear"|"log"`, `xRange?/yRange?: [min,max]`, `bins?` 2–64 (default 10), `showLegend?`, `showValues?` (bar plots only, default `true`; set `false` to hide numbers, which are shown below labels in TUI or above bars in Desktop), `refs?`, `annotations?`.

`series` entries (max 6) may override `kind` to overlay types:
- **line / scatter**: `{name?,kind?,points:[[x,y],…],xerr?,yerr?,marker?}`. Each error entry is `number` (± symmetric), `[minus,plus]` (asymmetric offsets) or `null`; arrays align with `points`. Both horizontal and vertical error bars are drawn; they work on line, scatter and overlaid series. Scatter points use native Unicode markers (default cycle ● ▲ ■ ◆ ✚ × ○ □ ★ ♢ # @); optionally set `marker` to one single-width character for a scatter series. Lines and error bars stay Braille.
- **histogram**: `{name?,kind:"histogram",values:[raw…],edges?,step?,binErrors?}`. `edges` (≥ 2 increasing numbers) gives arbitrary non-uniform bins and overrides `bins`; `step:true` draws a ROOT-style step outline instead of filled bars; `binErrors` aligns with the bins (edges−1 or bins). Pure histograms reject `xRange`; with any point overlay `xRange` is allowed. Filled and step histograms from multiple series overlay in one plot.
- **function**: use `kind:"function"`, `expr`, `xRange`, `yRange`; no series. `expr` supports `x`, `pi tau e`, `+ - * / % ^`, parentheses and `sin cos tan asin acos atan sinh cosh tanh sqrt cbrt abs ln log log10 log2 exp floor ceil round sign pow min max mod atan2`.
- **box**: `kind:"box"`, series `{name,box:{min,q1,median,q3,max,outliers?}}` (min ≤ q1 ≤ median ≤ q3 ≤ max, 1–8 series). Single-row compact layout: `├──▓▓▓░░──┤`, `○` = outlier, shared x-axis; no `yRange`.
- **bar** (vertical categorical columns): `kind:"bar"`, `labels:[…]` (1–40), `series:[{name?,values:[number|null]…,colors?,textures?}]` where each `values` array matches `labels` length (`null` leaves a gap). Bars grow up/down from zero; negatives go below zero. Give different labels different colours and texture densities with top-level `colors`/`textures` arrays aligned to `labels` (a single string applies to all), or override per series with the series' own `colors`/`textures`. Colours: `blue green amber red violet cyan`, semantic `accent muted warning danger success info`, `ansi:*`, or `#rrggbb`. Textures: `auto` | `solid` █ | `shaded` ▓ | `soft` ▒ | `light` ░ (Desktop maps density to fill opacity). Bar width adapts automatically to plot width and label count; multiple series are grouped side by side. No `xRange`, `bins`, `expr`, or log scales; `refs`/`annotations` use 0-based label indices as x. Numbers are shown by default (TUI under labels, coloured by bar; Desktop above each bar); set `showValues: false` to hide them for a cleaner chart. In Desktop, hovering a bar always shows a native tooltip with its label and values.

Scale and decoration:
- `log` axes need every plotted coordinate/edge/box value and reference on that axis to be > 0; ticks are generated automatically. `xRange`/`yRange` clamp the view; explicit error bars still draw unless outside.
- `refs:[{axis:"x"|"y",value,label?,line?:"solid"|"dashed"|"dotted",color?}]` (max 12; default dashed, warning). Colours: `accent muted warning danger success info blue green amber red violet cyan`, terminal `ansi:red` / `ansi:bright-blue` / `ansi:0`…`ansi:15`, or `#rrggbb`.
- `annotations:[{x,y,text}]` (max 20) put text at data coordinates with a surface background. Reference labels and annotations sit on top of the chart.

```json
{"type":"plot","title":"Latency + bin means","kind":"histogram","bins":4,"xLabel":"ms","series":[{"name":"hits","values":[12,14,13,15,18,16,22,19,25,21],"binErrors":[0.5,1,0.5,1]},{"name":"miss","kind":"histogram","step":true,"values":[24,28,35,31,42,38,51,46]},{"name":"mean","kind":"scatter","points":[[15,3],[25,5]],"yerr":[1,[0.5,2]]}],"refs":[{"axis":"x","value":30,"label":"SLO"}],"annotations":[{"x":48,"y":2,"text":"tail"}]}
```
```json
{"type":"plot","title":"Benchmark by service","kind":"bar","labels":["API","Web","Worker","Cache"],"colors":["blue","green","amber","violet"],"textures":["solid","shaded","soft","light"],"series":[{"name":"p95 ms","values":[120,80,240,45]}]}
```

## Before sending

- Strict JSON; required fields present; `function` has `expr/xRange/yRange` and no series; pure histogram has no `xRange`; `box` has valid five-number summaries.
- Align series/points/error arrays and log axes use positive values; vertical `bar` labels match every series length and reject `xRange`, `bins`, `expr` or log scales.
- Give each plot a title and units; label illustrative data; use `caption` for the takeaway, meaning or needed caveat, not to repeat values, labels or percentages already shown in the chart.
