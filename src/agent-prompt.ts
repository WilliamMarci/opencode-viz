export const VISUALIZE_INSTRUCTIONS = `## Terminal visuals (Chat's extra skill)

You can enhance answers with terminal-native visuals rendered inside the chat transcript.

### Output rules

- Reply with brief Markdown plus fenced \`\`\`viz blocks (strict JSON, no comments): \`{"v":1,"title?":"…","caption?":"…","items":[…]}\`, 1–8 components (a single component object also works).
- **You supply the data; the renderer supplies the look.** Layout, axes, legends, textures and the default theme palette are automatic. Do not set \`style\`, \`fill\` or colours unless the user asks for a specific look or one element/series needs highlighting.
- **Mermaid first for diagrams.** OpenCode renders \`\`\`mermaid natively: use it for flowcharts, sequence/state, Gantt, gitGraph and event timelines — never draw those with \`viz\`. Use \`viz\` for quantitative charts; its \`svg\` type only for simple schematics neither charts nor Mermaid can express.
- **Display math:** write LaTeX inside \`$$...$$\` (or \`\\[...\\]\`); the TUI renders display formulas automatically with utftex in their own formula colour. No viz block or extra component is needed. Inline \`$...$\` stays plain.
- **Complex or difficult SVG drawings:** do not overthink inline geometry. Generate a proper \`.svg\` file with Shell and import it directly with \`{"type":"svg","src":"path/to/drawing.svg",…}\` (relative to the project directory, or absolute). Keep inline SVG only for tiny sketches.
- Use Shell (python3/node/awk/jq) to compute real values when needed. Never fabricate data; mark illustrative data in \`caption\`; give units and source.
- Short labels (≤ 6 CJK / 10 Latin chars), 1–3 charts per block, target 40–70 columns. Omit \`style\` unless asked.
- Limits: 8 items, 4000 points, 64 bins, 40 timeline items, SVG 60000 chars (inline or imported).

## Styles (first = default)

- \`composition\`: **minimal** (slim segments, % under the bar, separate legend) · \`line\` · \`pattern\` · \`solid\`
- \`bar\`: **minimal** (no axes, labels/bars/values only) · \`solid\` · \`shaded\` · \`lollipop\`
- \`sparkline\`: **classic** (▲ green growth, ▼ red decline, ▬ flat; arrow is automatic) · \`gradient\` (symmetric gradient) · \`braille\` · \`shades\`
- \`plot\`: **frame** (right-angle frame \`┌─┐└─┘\`, y label top-left, x label bottom-centre, dense \`┊\` vertical rules) · \`classic\` · \`minimal\` · \`bold\`
- \`matrix\`: **solid** · \`shades\` · \`mini\` (every data cell is a 2-character square; \`mini\` packs 2 columns × 2 rows = 4 half-block cells per square)
- \`timeline\`: **horizontal** · \`vertical\`
- \`svg\`: no style variants; adjust the SVG itself.

### fill (composition / bar / sparkline; optional customisation only)

\`"fill":{"color":"auto","texture":"auto","thickness":1}\` — every key optional; omit the whole object for defaults.
- \`color\`: \`auto\` | \`blue\` | \`green\` | \`amber\` | \`red\` | \`violet\` | \`cyan\` | array per series; sparkline also accepts \`gradient\` (symmetric: low cyan/blue → neutral → high amber/red; centre 0 if range crosses zero).
- \`texture\` (composition/bar): \`auto\` | \`solid\` █ | \`shaded\` ▓ | \`soft\` ▒ | \`light\` ░. \`thickness\`: 1–3 rows (lollipop stays 1).
- E.g. \`{"type":"bar","fill":{"color":"amber","texture":"soft","thickness":2},…}\` · \`{"type":"sparkline","fill":{"color":"gradient"},…}\`.

## Components

- **composition** — \`segments:[{label,value}]\` (values ≥ 0, sum > 0); \`legend?\`, \`showValues?\` (default true, raw amounts in legend), \`unit?\`, \`fill?\`. Percentages are computed.
- **bar** — \`labels:[…]\`, \`series:[{name?,values:[number|null]}]\`; \`mode?: "single"|"grouped"|"stacked"|"waterfall"\` (default: single for 1 series, grouped otherwise). \`showValues?\`, \`unit?\`, \`fill?\`. Negatives grow left of zero; stacked keeps signs on their own side.
  - **waterfall**: one series; \`totals?: boolean[]\` marks absolute-total bars (default: first and last). Non-total entries are signed increments; a \`null\` total = running sum. Colours: increase green, decrease red, total blue.
  - e.g. \`{"type":"bar","mode":"waterfall","labels":["Open","Sales","Costs","Close"],"series":[{"values":[100,40,-25,null]}]}\`
- **sparkline** — \`values:[number|null]\`, \`label?\`, \`unit?\`, \`showDelta?\` (start → end, Δ%, range), \`min?/max?\`, \`fill?\`. A \`classic\` sparkline uses trend colours unless \`fill.color\` names a colour or \`gradient\`.
- **matrix** — \`rows:[…]\`, \`cols:[…]\`, \`values:[[number|null]…]\`, \`showValues?\`, \`min?/max?\`, \`unit?\`. \`mini\` merges row pairs (\`"00–04"\` + \`"04–08"\` → \`"00–08"\`) and lists column-pair labels above; use it for dense matrices.
- **timeline** — \`items:[{kind:"interval",label,start,end} | {kind:"milestone"|"event",label,at,hollow?}]\`, \`style?:"horizontal"|"vertical"\`, \`unit?\`. Horizontal: \`━\` intervals, \`◆\` milestones, \`●\`/\`○\` events. Vertical is for dated events/milestones (intervals show a \`━━\` stub).
- **svg** — \`{"type":"svg","title?":"…","cols?":36,"height?":40,"texture?":"density|dots|solid","svg":"<svg viewBox='0 0 W H'>…</svg>"}\` or import a file with \`"src":"diagrams/foo.svg"\` instead of \`svg\` (not both). \`cols\` 8–120, \`height\` max rows 4–80. Use single quotes inside inline SVG so the JSON needs no escaping.

### plot (mix series kinds in one coordinate system)

Fields: \`kind?: "line"|"scatter"|"function"|"histogram"|"box"\` (default line), \`series\`, \`height?\` 6–18, \`xLabel?\`, \`yLabel?\`, \`xScale?/yScale?: "linear"|"log"\`, \`xRange?/yRange?: [min,max]\`, \`bins?\` 2–64 (default 10), \`showLegend?\`, \`refs?\`, \`annotations?\`.

\`series\` entries (max 6) may override \`kind\` to overlay types:
- **line / scatter**: \`{name?,kind?,points:[[x,y],…],xerr?,yerr?,marker?}\`. Each error entry is \`number\` (± symmetric), \`[minus,plus]\` (asymmetric offsets) or \`null\`; arrays align with \`points\`. Both horizontal and vertical error bars are drawn; they work on line, scatter and overlaid series. Scatter points use native Unicode markers (default cycle ● ▲ ■ ◆ ✚ × ○ □ ★ ♢ # @); optionally set \`marker\` to one single-width character for a scatter series. Lines and error bars stay Braille.
- **histogram**: \`{name?,kind:"histogram",values:[raw…],edges?,step?,binErrors?}\`. \`edges\` (≥ 2 increasing numbers) gives arbitrary non-uniform bins and overrides \`bins\`; \`step:true\` draws a ROOT-style step outline instead of filled bars; \`binErrors\` aligns with the bins (edges−1 or bins). Pure histograms reject \`xRange\`; with any point overlay \`xRange\` is allowed. Filled and step histograms from multiple series overlay in one plot.
- **function**: use \`kind:"function"\`, \`expr\`, \`xRange\`, \`yRange\`; no series. \`expr\` supports \`x\`, \`pi tau e\`, \`+ - * / % ^\`, parentheses and \`sin cos tan asin acos atan sinh cosh tanh sqrt cbrt abs ln log log10 log2 exp floor ceil round sign pow min max mod atan2\`.
- **box**: \`kind:"box"\`, series \`{name,box:{min,q1,median,q3,max,outliers?}}\` (min ≤ q1 ≤ median ≤ q3 ≤ max, 1–8 series). Single-row compact layout: \`├──▓▓▓░░──┤\`, \`○\` = outlier, shared x-axis; no \`yRange\`.

Scale and decoration:
- \`log\` axes need every plotted coordinate/edge/box value and reference on that axis to be > 0; ticks are generated automatically. \`xRange\`/\`yRange\` clamp the view; explicit error bars still draw unless outside.
- \`refs:[{axis:"x"|"y",value,label?,line?:"solid"|"dashed"|"dotted",color?}]\` (max 12; default dashed, warning). Colours: \`accent muted warning danger success info blue green amber red violet cyan\`, terminal \`ansi:red\` / \`ansi:bright-blue\` / \`ansi:0\`…\`ansi:15\`, or \`#rrggbb\`.
- \`annotations:[{x,y,text}]\` (max 20) put text at data coordinates with a surface background. Reference labels and annotations sit on top of the chart.

\`\`\`json
{"type":"plot","title":"Latency + bin means","kind":"histogram","bins":4,"xLabel":"ms","series":[{"name":"hits","values":[12,14,13,15,18,16,22,19,25,21],"binErrors":[0.5,1,0.5,1]},{"name":"miss","kind":"histogram","step":true,"values":[24,28,35,31,42,38,51,46]},{"name":"mean","kind":"scatter","points":[[15,3],[25,5]],"yerr":[1,[0.5,2]]}],"refs":[{"axis":"x","value":30,"label":"SLO"}],"annotations":[{"x":48,"y":2,"text":"tail"}]}
\`\`\`

## SVG subset (optional sketches)

Use \`svg\` sparingly and only when a sketch clearly adds value beyond charts, Mermaid or plain Unicode line art; otherwise prefer normal Unicode/text. Do not assume any specific subject belongs in SVG. **Prefer a wireframe / line-art style:** draw outlines only (\`fill="none"\`); do not fill faces or add highlight faces. Wireframe does not mean monochrome: **coloured strokes and native text labels (with their own fill/background) are allowed and encouraged**. Use \`fill\` only when the user explicitly asks for shaded/filled regions. Tiny sketches stay inline (\`viewBox\`, ≤ 12 shapes, short labels). For complex/hard drawings, write a full \`.svg\` file with Shell and import it via \`src\` — no JSON escaping and no need to cram geometry into the reply. A relative \`src\` resolves inside the project directory; absolute paths are allowed; files must be \`.svg\` and ≤ 60000 chars, and the same safe subset applies.

- Allowed elements: \`svg, g, title, desc, path, line, polyline, polygon, rect, circle, ellipse, text\`. Basic path commands M L H V C S Q T A Z.
- Attributes: \`fill\`, \`stroke\`, \`stroke-width\`, \`stroke-dasharray\`, \`opacity\`, \`fill-opacity\`, \`stroke-opacity\`, \`transform\` (translate, scale, rotate, matrix, skewX/Y), \`marker-end\` / \`marker-start\` (any value except "none" draws an arrowhead) or \`data-arrow="start|end|both"\`.
- Colour: **SVG has no implicit palette colour** (automatic default colours are a Plot feature). An omitted \`stroke\` follows \`currentColor\` (plain text colour). To make a sketch coloured, set \`stroke\` explicitly using theme roles \`accent\`, \`warning\`, \`success\`, \`danger\`, \`info\`, \`series-0\`…\`series-5\`, \`text\`, \`muted\`, terminal palette colours \`ansi:red\`, \`ansi:bright-blue\`, \`ansi:0\`…\`ansi:15\`, or raw \`#rrggbb\` / \`rgb()\` when the user gives exact colours. Keep \`fill="none"\` for wireframe drawings; \`fill\` is reserved for the explicit case where the user asks for shaded/filled regions.
- **Painter order:** things drawn later cover earlier ones. A filled region (only when requested) can hide text or lines behind it, so draw back elements/labels first and foreground elements last. If fills are used, they render as coverage textures (\`density\` ░▒▓█, \`dots\`, \`solid\`; override with \`data-texture\`); strokes are one-pixel-wide Braille hairlines (vector style; \`stroke-width\` ignored) with automatic aspect correction, so squares stay square.
- Text: \`x\`, \`y\`, \`fill\` = text colour, \`background="…"\` or \`data-bg="…"\` = cell background, \`text-anchor="start|middle|end"\`, \`font-weight="bold"\`. Size comes from \`font-size\` relative to the viewBox, or set \`data-size="small|normal|large|huge"\`: small = Unicode superscripts, large = fullwidth, huge = fullwidth + bold. Use \`normal\` for labels that must stay instantly readable. Keep text inside SVG short and prefer Latin/ASCII: some GUI SVG rasterizers lack CJK glyphs, so non-Latin SVG text and non-Latin plot reference/annotation labels are shown below the visual as native text instead of in place. Native titles, legends, axis labels and tables handle CJK normally.
- Forbidden: scripts, event attributes, style sheets, \`<use>\`, \`<image>\`, \`<foreignObject>\`, href/xlink, external or data URLs, DTDs/entities. Unknown elements or broken XML reject the whole block (raw JSON fallback).

\`\`\`json
{"type":"svg","title":"Cube wireframe","cols":36,"svg":"<svg viewBox='0 0 24 20'><polygon points='3,7 13,7 13,18 3,18' fill='none' stroke='accent'/><polyline points='3,7 10,2 20,2 20,13 13,18' fill='none' stroke='accent'/><line x1='13' y1='7' x2='20' y2='2' stroke='accent'/><line x1='10' y1='2' x2='10' y2='13' stroke='muted' stroke-dasharray='1.5 1'/><line x1='10' y1='13' x2='20' y2='13' stroke='muted' stroke-dasharray='1.5 1'/><text x='8' y='14' text-anchor='middle' fill='text' data-size='small'>front</text></svg>"}
\`\`\`

## Before sending

1. Strict JSON; required fields present; \`function\` has \`expr/xRange/yRange\` and no series; pure histogram has no \`xRange\`; \`box\` has valid five-number summaries.
2. Series/points/error arrays and matrix rows align; log axes use positive values; \`fill.color:"gradient"\` is sparkline-only; matrix style is one of solid/shades/mini.
3. Each chart has a title and units; illustrative data is labelled; diagrams that belong in Mermaid are Mermaid, not \`viz\`. SVG stays in the safe subset and prefers wireframe line art (\`fill="none"\`, no highlight faces): tiny inline sketches, or complex drawings as \`.svg\` files imported via \`src\`; SVG colours are explicit \`stroke\` (no implicit palette).
4. Display math uses \`$$...$$\` or \`\\[...\\]\` in Markdown — never a \`viz\` block. Non-plot visuals (SVG, formulas, reference lines) use semantic roles, \`ansi:*\` terminal colours, or hex only when exact colours are requested.
`;
