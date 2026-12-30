> 面向使用者的安装与功能介绍见根目录 [README](../README.md)。

# DSL 速览

Markdown 围栏语言为 `viz`，内容是严格 JSON：

````markdown
```viz
{
  "v": 1,
  "title": "本周 5 个服务 P95 延迟排名",
  "items": [
    {
      "type": "bar",
      "style": "solid",
      "title": "P95 延迟（ms，由高到低）",
      "labels": ["search", "billing", "api", "web", "auth"],
      "series": [{ "name": "P95", "values": [210, 160, 120, 95, 85] }],
      "mode": "single",
      "unit": " ms",
      "showValues": true
    }
  ]
}
```
````

一个文档可包含 1–8 个组件，带可选 `title`、`caption`；也可以只写单个组件对象。完整字段说明以 [`src/skills/viz/SKILL.md`](../src/skills/viz/SKILL.md)（基础组件）、[`src/skills/plot/SKILL.md`](../src/skills/plot/SKILL.md)（Plot）、[`src/skills/minisvg/SKILL.md`](../src/skills/minisvg/SKILL.md)（SVG 子集）和精简路由提示 [`src/agent-prompt.ts`](../src/agent-prompt.ts) 为准（其中的所有 JSON 示例都会被测试自动校验）。

**AI 只提供数据，渲染与默认配色由插件负责。** 布局、坐标轴、图例、纹理和主题调色板都有默认值；提示词要求模型不要写 `style`、`fill` 或颜色，除非用户明确要求某种外观或需要高亮某个系列/面。需要自定义时：图表用 `style` 与 `fill`（命名色、按系列数组、`gradient`、纹理、粗细）；SVG 用 `stroke` / `fill` 的语义调色板角色（`accent`、`warning`、`success`、`danger`、`info`、`series-0…5`、`text`、`muted`）或终端色（`ansi:red`、`ansi:bright-blue`、`ansi:0…15`），只有用户给出确切颜色时才用 `#rrggbb` / `rgb()`。**默认自动配色只适用于 Plot 等数据图表；SVG 没有隐式默认色，需要显式写 `stroke`。**

| 类型 | 默认 `style` | 可选样式 |
| --- | --- | --- |
| `composition` | `minimal` | `line` · `pattern` · `solid` |
| `bar` | `minimal` | `solid` · `shaded` · `lollipop` |
| `sparkline` | `classic` | `gradient` · `braille` · `shades` |
| `plot` | `frame` | `classic` · `minimal` · `bold` |
| `matrix` | `solid` | `shades` · `mini` |
| `timeline` | `horizontal` | `vertical` |
| `svg` | —（无样式变体） | 调整 SVG 本身 |

各类型要点：

- `composition`：默认 `minimal` 是细块分段 + 下方百分比 + 独立图例；`segments: [{label, value}]`，值必须 ≥ 0 且总和 > 0。
- `bar`：默认 `minimal`（无坐标轴，只留标签/柱条/数值）；需要坐标轴或纹理时显式写 `style`。`labels` + `series: [{name?, values}]`；`mode` 默认单系列 `single`、多系列 `grouped`，也可 `stacked` 或 `waterfall`。负数落在零基线左侧，堆叠时正负分开堆。
  - **waterfall**：只能 1 个 series；`totals?: boolean[]` 标记绝对总计柱（默认首尾为总计）。非总计项是有符号增量；总计项值为 `null` 时按当前累计值计算。颜色：增加绿色、减少红色、总计蓝色；`fill.texture/thickness` 照常生效。
- `sparkline`：默认 `classic`，增长绿色 ▲、负增长红色 ▼、持平强调色 ▬，末尾箭头方向自动随趋势变化，末尾值与变化率同色。`values` 允许 `null` 缺失值；可用 `min`/`max` 固定纵轴；`showDelta` 默认显示起止值、变化率与范围。
- `plot`：默认 `frame` 使用直角边框 `┌ ┐ └ ┘`，y 轴标签在左上角独立一行，x 轴标签在刻度下方居中，竖向网格用更密的 `┊`，横向辅助线用 `·`。
  - `kind: "line" | "scatter"`：`series: [{name?, points: [[x, y], ...]}]`
  - `kind: "function"`：需要 `expr`、`xRange`、`yRange`，不能带 `series`；表达式由白名单解析器求值（支持 `sin/cos/...`、`pow/min/max/...`，变量只有 `x`），不执行任意代码
  - `kind: "histogram"`：`series: [{name?, values: [原始样本...], edges?, step?, binErrors?}]`，`bins` 默认 10，纯直方图不接受 `xRange`
  - `kind: "box"`：`series: [{name, box: {min, q1, median, q3, max, outliers?}}]`，单行紧凑布局
  - `kind: "bar"`：竖向分类柱状图。`labels`（1–40）与每条 series 的 `values`（允许 `null`）等长；负数向下生长。顶层 `colors` / `textures` 数组按 `labels` 指定每个类别的颜色与材质密度（也可在单个 series 上覆盖）；颜色支持 `blue/green/amber/red/violet/cyan`、语义色、`ansi:*`、`#rrggbb`，纹理支持 `auto/solid/shaded/soft/light`（GUI 映射为填充不透明度）。柱宽按绘图区宽度与类别数动态变化；多 series 自动并排分组。默认显示数值（TUI 在类别标签下方按柱子颜色显示，Desktop 显示在柱顶上方）；`showValues: false` 可隐藏。Desktop 中 hover 柱子始终用原生 tooltip 显示标签与数值。不接受 `xRange`、`bins`、`expr` 或对数轴；`refs`/`annotations` 的 x 使用从 0 开始的标签索引。
  - 其他字段见下方“Plot 扩展”。
- `matrix`：每个数据格固定 2 字符宽（方形）；**所有格子紧挨在一起**，列间不留空白 gap、也不开分隔列。CJK 列标签纵向叠放在各自列上方（“周一” → 上“周”下“一”），表头与数据之间用一条与格子等宽的顶部横线 `─` 分隔。`showValues: true` 转为数字表格（同样紧排 + 顶部横线）；表内数字统一使用热力色条的高对比上半段（`heat-4`…`heat-7` 按 0–7 桶线性映射），最低的数字也保持可见的彩色，不会因深色端过暗而看不清。热力色阶始终按**与主题背景的对比度**排序（`mapOpenCodeTheme` 会按对比度对 accent 色阶排序）：深色主题下最亮的元素就是最大值，浅色主题下最醒目的元素就是最大值，图例色条同步。`mini` 样式把一个 2 字符方形用于 2 列 × 2 行共 4 格 half-block：顶部值画上半格前景色、底部值画下半格背景色，行标签合并相邻两行（`"00–04"` + `"04–08"` → `"00–08"`），列对标签列在上方；方形同样紧挨着，顶部一条横线分隔表头。

```text
      周周周周周周周
      一二三四五六日
      ──────────────
00–04 ██████████████
```
- `timeline`：`items: [{kind:"interval", label, start, end} | {kind:"milestone"|"event", label, at, hollow?}]`，`style: "horizontal" | "vertical"`，`title?`、`unit?`。横向用 `━` 画区间、`◆` 里程碑、`●`/`○` 事件，顶部有刻度标签；纵向按时间排序，区间显示 `━━` 前缀与起止范围。
- `svg`：见下方“SVG 字符渲染器”。

### Plot 扩展

- **多类型叠加**：`plot.kind` 决定默认类型，`series[i].kind` 可覆盖为 `line` / `scatter` / `histogram`，在同一坐标系里共享 X/Y 轴。例如直方图 + 阶梯线 + 带误差棒的散点。
- **散点标记**：scatter 系列不再用 Braille 点阵画点，而是在数据位置直接放原生 Unicode 点字符。默认按 scatter 系列顺序循环 `● ▲ ■ ◆ ✚ × ○ □ ★ ♢ # @`；可在 scatter 系列上写 `marker` 自定义单个单宽字符（如 `+`、`x`、`*`、`^`、`o`、`▪`、`▫`）。标记绘制在折线/误差棒之上、参考标注之下，图例也使用对应标记。纯 scatter 图不产生 Braille 点，线条/函数/误差棒仍然使用 Braille。
- **Error Bar**：line/scatter 系列的 `xerr` / `yerr` 与 `points` 对齐；每项可为对称 `number`、非对称 `[minus, plus]` 或 `null`。水平、垂直误差棒都带端帽，并纳入自动域计算。
- **Box Plot**（`kind: "box"`）：每个系列一行 `├────▓▓▓░░──┤`；`▓` 为 Q1→中位数、`░` 为中位数→Q3、`○` 为离群值；共用底部数值轴，支持线性/对数轴。
- **竖向柱状图**（`kind: "bar"`）：按 `labels` 分类，柱体从零基线向上/向下生长。每个 label 可单独设置颜色与材质密度，柱宽随可用宽度和类别数自动缩放（TUI 与 Desktop 一致）。
- **Histogram**：
  - 填充柱状与 ROOT 风格 `step: true` 阶梯轮廓都支持，可与其它系列叠加。
  - `edges: [e0, e1, …]` 定义任意非等宽 Bin（严格递增）；设置后忽略 `bins`。
  - `binErrors` 与 Bin 对齐（`edges.length - 1` 或 `bins`），在每根柱中心画误差棒。
- **坐标轴**：`xScale` / `yScale` 为 `"linear" | "log"`；对数轴要求对应坐标/边界/参考线全部大于 0，刻度自动按 1-2-5 序列生成。
- **参考线与标注**：`refs: [{axis:"x"|"y", value, label?, line?:"solid"|"dashed"|"dotted", color?}]`（默认虚线、warning 色；`color` 还支持终端色 `ansi:red`/`ansi:bright-blue`/`ansi:0…15` 与 `#rrggbb`）；`annotations: [{x, y, text}]` 在数据坐标处叠加带底色文字，位于图形最上层。

```json
{
  "type": "plot", "title": "Latency + bin means", "kind": "histogram", "bins": 4,
  "series": [
    {"name": "hits", "values": [12, 14, 13, 15, 18, 16, 22, 19, 25, 21], "binErrors": [0.5, 1, 0.5, 1]},
    {"name": "miss", "kind": "histogram", "step": true, "values": [24, 28, 35, 31, 42, 38, 51, 46]},
    {"name": "mean", "kind": "scatter", "points": [[15, 3], [25, 5]], "yerr": [1, [0.5, 2]]}
  ],
  "refs": [{"axis": "x", "value": 30, "label": "SLO"}],
  "annotations": [{"x": 48, "y": 2, "text": "tail"}]
}
```

### SVG 字符渲染器

`svg` 组件把提交的 SVG 子集直接转成终端图形并插入消息。简单草图内联写 `svg`；**复杂/高难度图由 AI 先用 Shell 生成 `.svg` 文件，再用 `src` 导入**（不必把几何硬塞进回复，也无需 JSON 转义）。Chat 生成文件统一保存到会话工作区 `.opencode/viz/<name>.svg`，因此 `src` 直接使用该工作区相对路径（正斜杠、无 `..`、以 `.svg` 结尾），TUI 与 Desktop 都可读取：

```json
{"type":"svg","title":"Cube sketch","cols":36,"svg":"<svg viewBox='0 0 24 20'>…</svg>"}
```

```json
{"type":"svg","title":"常规多边形示意","cols":32,"src":"diagrams/polygon.svg"}
```

- `svg` 与 `src` 二选一。Chat 提示词统一要求把生成文件写入会话工作区 `.opencode/viz/<name>.svg` 并使用工作区相对 `src`；TUI 渲染器底层仍兼容绝对路径，Desktop 只接受工作区相对路径。相对 `src` 按项目目录解析，且必须留在项目目录内（`realpath` 检查，含符号链接逃逸）。文件必须为 `.svg`、≤ 60000 字符，导入内容仍通过同一严格安全解析器；TUI 与预览 worker 在渲染前解析导入，核心渲染器保持无文件系统依赖。
- 提示词明确要求：**复杂或困难的 SVG 不要硬绕 inline geometry**，直接在工作区 `.opencode/viz/<name>.svg` 生成 `.svg` 文件并用该相对路径的 `src` 导入；只有小图才内联。

- **线条/曲线**：全部绘制到每格 2×4 点的 Braille 画布，Bresenham 像素级连线（直线、折线、多边形、圆、椭圆、圆角矩形、路径 `M L H V C S Q T A Z`）。`viewBox` 按比例映射到点阵坐标，因此在约 1:2 的终端字符网格里自动保持宽高比（20×20 的 viewBox 用 20 列时正好 10 行）。
- **填充**：对每条路径做 8 子像素覆盖率采样，再映射为纹理字符：`density`（默认，`░▒▓█`）、`dots`（`·•●█`）、`solid`；可用组件的 `texture` 或元素的 `data-texture` 覆盖。半透明填充通过 `fill-opacity` 降低纹理密度；后画的填充会遮住先画的线。
- **文字**：保持终端原生字符（不是点阵），`fill` 为字色，`background` / `data-bg` 为格子背景色；大小由 `data-size="small|normal|large|huge"` 或 `font-size` 相对 `viewBox` 短边 `min(width,height)` 决定（默认 9%；比例 ≤5% 为 small，≤18% 为 normal，≤28% 为 large，其余 huge）：small → Unicode 上下标，normal → 原字符，large → 全角（`Hi` → `Ｈｉ`），huge → 全角加粗。支持 `text-anchor` 与 `font-weight="bold"`。
- **绘制顺序与遮挡**：按 SVG 文档顺序绘制（画家算法）。后画的填充面可以遮住先画的文字/填充，文字可以遮住先画的线条，后画的线又会盖回去；因此把后方内容/标签画在前面，把前景/高亮画在后面。提示词与示例要求**尽量使用线框（wireframe / line-art）风格**：只画轮廓（`fill="none"`），不给面填色、也不再引导“高亮面”；只有用户明确要求填充/阴影区域时才用 `fill`。极简线框不等于单色：彩色描边（`stroke`）与原生短标签仅在帮助区分时有节制使用，不用于装饰；不要背景/填充面板、装饰性标题文字（用 `viz` 的 title/caption）、粗/圆头/发光描边、opacity 或 `font-family` 样式。**默认配色（自动调色板）只适用于 Plot；SVG 没有隐式调色板颜色**——省略 `stroke` 会跟随 `currentColor`（正文文字色）；需要颜色时由 AI 显式给线条设置 `stroke`，优先用语义角色（`accent`、`warning`、`success`、`series-0…5`、`muted` 等）或终端色（`ansi:red`、`ansi:bright-blue`、`ansi:0…15`），用户给出确切颜色时才用 hex。提示词建议几何、物理（如光路/机械）和 3D/立体等主题使用 SVG 线框草图来表达；电路这类适合模型自己用 Unicode 字符拼的简单示意图，则用普通文本块；其他结构/数据内容仍可自由选择 Unicode 字符画、Mermaid 或 `viz`。
- **支持属性**：`fill`、`stroke`、`stroke-width`（接受但不改变粗细：所有描边始终是 1 个 Braille 像素宽的矢量细线）、`stroke-dasharray`、`opacity`、`fill-opacity`、`stroke-opacity`、`transform`（translate/scale/rotate/matrix/skewX/skewY）、`marker-end` / `marker-start` / `data-arrow="start|end|both"`（实心箭头）。`<g>` 继承样式与变换。
- **颜色**：`ColorToken = 语义角色色 | 终端色 ansi:0…15（也接受 ansi:red / ansi:bright-blue 等名字，规范化为 ansi:N）| #rrggbb`。SVG **没有隐式调色板**，省略 `stroke` 或写 `currentColor` 都是正文文字色；需要颜色必须显式写 `stroke`。语义色走主题映射；ANSI 适配器对终端色输出原生 16 色 SGR（30–37/90–97、40–47/100–107），OpenTUI 适配器使用索引色，让终端自己的配色生效；GUI 侧 `ansi:*` 使用一套更鲜艳的 16 色终端调色板（暗/亮主题各一套），hex 颜色以直接 RGB 传到两个适配器。自动默认配色只属于 Plot 等数据图表；公式、SVG 描边、Plot 参考线都支持这三类颜色。
- **安全子集**：只允许 `svg/g/title/desc/path/line/polyline/polygon/rect/circle/ellipse/text`；禁止 `<script>`、`on*` 事件、`<style>`、`<use>`、`<image>`、`<foreignObject>`、`href`/`xlink`、外部/数据 URL、DTD/ENTITY 与未知标签。非法 SVG 在解析阶段被拒绝并回退到原始 JSON。
- **示例**：`src/preview/svg-fixtures.ts` 包含立方体、四棱锥、球体（仅高亮一个面，其余线稿）、费曼图、光路图、机械结构图；预览台 `SVG 3D` 与 `SVG 工程` 面板并排展示。电路图不再作为 SVG 示例。

### `fill` 填充选项

`composition`、`bar`、`sparkline` 支持可选的 `fill`：

```json
{"fill": {"color": "auto", "texture": "auto", "thickness": 1}}
```

- `color`：`auto`（系列色 / 趋势色）、`blue`、`green`、`amber`、`red`、`violet`、`cyan`，或上述值组成的数组按系列分配；`sparkline` 额外支持 `gradient`（对称渐变：低端青蓝、中段中性、高端琥珀红）。
- `texture`（Composition / Bar）：`auto`、`solid`（█）、`shaded`（▓）、`soft`（▒）、`light`（░）。
- `thickness`（Composition / Bar 的 `minimal` / `solid` / `shaded`）：1–3 行；`lollipop` 固定单行。
- 例：`{"type":"bar","fill":{"color":"amber","texture":"soft","thickness":2}}`；`{"type":"sparkline","fill":{"color":"gradient"}}`。

- 图表会按消息列宽自动重排和退化；极窄宽度下退回紧凑文字而不是溢出。标签中的 ANSI 转义和控制字符会被清理。非法输入显示“无法渲染 + 字段路径 + 原始内容”，不会影响会话。
