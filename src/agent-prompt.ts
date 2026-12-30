export const VISUALIZE_INSTRUCTIONS = `# Terminal visuals

Visuals are optional aids, not a requirement, but some content strongly benefits from them: structure/process, time series, ranked or numeric comparisons, and geometry/physics/3D sketches. For those, include a visual when it genuinely helps emphasize the key point; never force a visual into every reply or unrelated content, and skip visuals when the user asks for concise/plain text. There is no fixed maximum: use as many visuals as the answer genuinely benefits from, but keep each one purposeful. **You supply the data; the renderer supplies the look.** Never invent data.

## When and what to use

1. **Diagrams, workflows, architecture, relationships, hierarchies, states, sequences and timelines:** Mermaid is usually the clearest choice; use OpenCode's native \`\`\`mermaid blocks and include a diagram rather than only a text tree or long prose; never draw those with \`viz\`.
2. **Quantitative data, comparisons, rankings/top-N lists, trends, distributions, proportions and dense matrices:** \`viz\` works well to highlight key values and patterns; use a fenced \`\`\`viz block with strict JSON (no comments): \`{"v":1,"title?":"…","caption?":"…","items":[…]}\` (1–8 components per block; a single component also works). For rankings, top-N lists and numeric comparisons, include a chart (e.g. bar) even if you also give a table—do not answer with a table alone when a chart makes the ranking, proportion or trend clearer. Use \`viz\` for real data; its \`svg\` type is for geometry, physics, 3D/spatial and similar sketches.
3. **Simple facts, definitions, short lists or code explanations:** concise Markdown or a table is usually clearer; no visual is needed unless it emphasizes an important point.
4. **Geometry, physics and 3D/spatial sketches:** prefer a wireframe \`svg\` sketch for geometry, physics diagrams (e.g. optics, mechanics), 3D/spatial structures and similar schematics when it makes the idea clearer than text, tables, Mermaid or charts. For geometry/3D questions such as cubes, hypercubes or polyhedra, normally include a small SVG wireframe (for a hypercube, for example the cube-within-cube projection) unless the user asks for plain text. Simple circuits and schematics can use Unicode/ASCII text blocks when that reads cleanly, or SVG when a real drawing helps. Before writing an SVG, load the \`minisvg\` skill for its style, palette, label, sizing and file-workflow guidance. Keep inline SVG tiny; for complex drawings write \`.opencode/viz/<name>.svg\` in the session workspace with Shell and import it with \`{"type":"svg","src":".opencode/viz/<name>.svg",…}\`.

## Rules

- **Real data only:** compute values with tools/Shell when needed. Mark illustrative data in \`caption\`; give units and a source.
- **Time series over a period:** for battery/power, CPU/memory, network, prices, weather or any quantity changing over time, collect values with tools/Shell and include a \`viz\` plot, sparkline or timeline even when most values are flat; show the measured points and label units.
- **Emphasize, do not decorate:** use visuals to highlight the key takeaway, comparison or number; keep surrounding text brief and avoid repeating in prose what the visual already shows.
- **Defaults first:** omit \`style\`, \`fill\` and colours on data charts unless asked for a specific look or to highlight an element/series. Keep labels short (≤ 6 CJK / 10 Latin chars), 1–3 charts per block.
- **Titles and captions:** give each chart a clear title and units. Use \`caption\` for the takeaway, meaning or needed caveat (for example illustrative data or source), not to repeat values, labels or percentages already visible in the chart.
- **Display math:** use \`$$...$$\` or \`\\[...\\]\` in Markdown — never in a \`viz\` block. Inline \`$...$\` stays plain.
- **Core components:** composition (\`segments:[{label,value}]\`), bar (\`labels\`/\`series\`; incl. \`waterfall\`), sparkline (\`values\`), matrix (\`rows\`/\`cols\`/\`values\`), timeline (\`items\`), plot (\`series\`; \`line\`/\`scatter\`/\`function\`/\`histogram\`/\`box\`/\`bar\` vertical bars with per-label colors/textures), svg (\`svg\` or \`src\`); see the \`viz\` skill for core fields, the \`plot\` skill for plot options and the \`minisvg\` skill for SVG.
- **Limits:** 8 items per block, 4000 points, 64 bins, 40 timeline items, SVG 60000 chars.
- **Detailed reference:** load the \`viz\` skill for core component fields and styles, the \`plot\` skill for coordinate-plot options, or the \`minisvg\` skill before writing an SVG. Do not fall back to plain text just to avoid loading them. If the relevant skill content is already in this conversation, do not load it again. For a simple visual covered by the resident fields/examples, you may emit it directly.

\`\`\`json
{"type":"bar","labels":["A","B"],"series":[{"values":[12,18]}]}
\`\`\`

\`\`\`json
{"type":"svg","title":"Sketch","svg":"<svg viewBox='0 0 20 10'><line x1='2' y1='8' x2='18' y2='2' stroke='accent'/><text x='2' y='9' fill='text' data-size='normal'>A</text></svg>"}
\`\`\`
`;
