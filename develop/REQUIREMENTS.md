# opencode-visualize 需求说明

> 状态：已确认  
> 暂定名称：`opencode-visualize`  
> 目标环境：OpenCode V2（当前本机 2.6.6），终端 TUI

## 1. 项目目标

开发一个独立的 OpenCode 插件，为 AI 提供终端原生的生成式可视化回答能力（Generative TUI）。

核心目标：

- 高颜值、高信息密度、强表现力。
- 使用 Unicode 字符与终端原生颜色，不把位图或网页截图塞进终端。
- 支持 DeepSeek 及其他 OpenCode 可用模型，不绑定特定模型。
- 可视化内容直接嵌入正常对话消息流，与文字、代码、表格共存。
- 新增与 Build、Plan 并列的 `Chat` Agent（id `chat`），既是普通对话助手，也输出终端原生可视化。
- 只使用 OpenCode 官方插件接口，不 fork、不修改 OpenCode 源码。
- 尽可能降低未来 OpenCode 更新带来的维护成本。
- 先在本地 Textual 测试环境中快速预览效果，再接入 OpenCode；接入后进行真实 TUI 微调。

## 2. 已确认决策

1. **DSL 使用 JSON**：模型在 Markdown 中输出 `viz` 围栏代码块，代码块内容是 JSON，带版本号。
2. **单一渲染核心**：渲染核心使用 TypeScript 实现。Textual 只作为同一核心的 ANSI 预览台，不在 Python 中重新实现图表。
3. **Chat Agent 允许执行 Shell**：它是 OpenCode 中的通用对话 Agent（id `chat`，显示名 Chat），同时负责让 AI 输出更好看的可视化；不按严格只读沙箱设计，编辑等敏感操作仍遵循 OpenCode 权限规则。
4. **SVG 采用终端原生转换管线**（原计划后续，现已实现，见第 13 条）：支持严格 SVG 子集，不做像素级 SVG 光栅化。
5. **初版每种图表提供多种样式供拍板**：Composition、Bar、Sparkline、Plot 各 4 款，Matrix 收敛为 `solid` / `shades` + 新增 `mini` 共 3 款；在 Textual 预览台中并排对比。
6. **默认样式已拍板**：Composition 与 Bar 默认 `minimal`；Sparkline 默认 `classic`；Plot 默认 `frame`；Matrix 默认 `solid`。只有需要其它外观时才显式写 `style`。
7. **填充可调**：Composition / Bar 支持 `fill.color`、`fill.texture`、`fill.thickness`（1–3 行）；Sparkline 支持 `fill.color`（`auto` 趋势色 / `gradient` 对称渐变 / 固定颜色）。
8. **Sparkline 语义色**：正增长绿色、负增长红色、持平用强调色；`gradient` 是以数值区间中点（跨零时为 0）为中心的对称发散渐变，低端青蓝、中间中性、高端琥珀红。
9. **Plot 默认外观**：`frame` 使用直角边框 `┌ ┐ └ ┘`；y 轴标签在左上角；x 轴标签在坐标轴下方居中；竖向网格用更密的 `┊`；横向辅助线保留 `·`。
10. **Matrix 方形约束**：每个数据格固定为 2 个字符宽（终端里约等于方形）；所有格子紧挨，列间不留空白 gap、不开分隔列；列标签纵向叠放，表头与数据之间只放一条顶部横线 `─`（与数据区等宽）。保留 `solid`、`shades`；新增 `mini`（一个 2 字符方形内放 2 列 × 2 行共 4 格 half-block）；移除 `half` 与 `braille`；底部色条加长到约 24 格。
11. **Mermaid 边界**：OpenCode V2 TUI 已原生支持 Mermaid（flowchart、sequence、state、gantt、gitGraph、timeline 等）。本插件不覆盖 `mermaid` 渲染器；流程图/时序图/状态图/甘特图/事件时间线优先用 Mermaid，`viz` 专注定量数据图表与简单 SVG 示意。
12. **Sparkline 箭头**：末尾箭头自动随首尾趋势变化：增长 ▲、负增长 ▼、持平 ▬；与 `fill.color` 着色方式无关。
13. **SVG 已实现（原 P2 提前）**：`viz` 文档新增 `svg` 组件，自动把 SVG 子集转换成终端字符插入消息。线条用 2×4 点 Braille 像素级绘制并自动修正字符宽高比；填充用覆盖率纹理（density/dots/solid）；文字保持原生终端字符，支持 Unicode 大小档位（small 上下标 / normal / large 全角 / huge 全角加粗）、前景色与背景色。仅支持严格安全子集（无脚本、事件、样式表、`<use>`/`<image>`、外部 URL、DTD/ENTITY）。
14. **Graph 补充设计已实现**：Timeline（horizontal/vertical）、Waterfall（Bar 模式）、Plot 扩展（水平/垂直误差棒、对称/非对称、单行 Box Plot、ROOT 阶梯直方图、非等宽 Bin、多系列/多类型叠加、线性/对数轴、横纵参考线与文字标注）。
15. **Prompt 精简**：可视化指令改为紧凑的规则 + 字段表 + 少量可校验示例（混合 Plot 与 SVG），避免冗长示例堆叠；Chat 的 `system` = 通用 Chat 基础提示 + 可视化指令。
16. **验证范围**：已在 TypeScript 核心、Textual 预览台及真实 OpenCode TUI（`--standalone` + DeepSeek）验证 Chat Agent 与新增图表/SVG 渲染。
17. **SVG 绘制建议与顺序**：提示词要求**尽量使用线框（wireframe / line-art）风格**：`fill="none"`、不给面填色、不再引导高亮面；只有用户明确要求填充/阴影区域时才用 `fill`。线框不等于单色：允许并鼓励彩色 `stroke` 线条与原生文字标签（可带文字色/背景色）。**SVG 没有隐式默认调色板**（自动默认配色仅属于 Plot 等数据图表）；省略 `stroke` 时跟随 `currentColor`（正文文字色），需要彩色时由 AI 显式用语义角色、终端色或 hex/rgb/颜色名设置每条线的 `stroke`，提示词示例使用彩色线框。按文档顺序合成：后画面可遮挡先画文字/填充，文字可遮挡先画线，后画线再盖回；前后景通过元素顺序控制。提示词不把具体主题绑定到 SVG：SVG 只作为可选的简单几何草图，AI 可优先自由发挥 Unicode 字符画或 Mermaid。
18. **Matrix 去 gap**：热力图取消列间 1 格空白，所有方形紧挨在一起；不增加分隔列。分割线只在顶部：列标签纵向叠放在上方，表头与数据之间放一条等宽横线 `─`。`showValues` 数字表与 `mini` 同样紧排 + 顶部横线。带数字的热图里，数字前景色使用热力色条的高对比上半段（桶 0–7 → `heat-4`…`heat-7`），最低的数字也保持清晰彩色；图例色条仍使用完整渐变。
19. **Chat 改名与提示词拼装**：原 `Visualize` 模式改名为 `Chat`（id `chat`）；基础提示按 DeepSeek Chat 的通用助手风格重写并删除所有 DeepSeek/厂商/模型相关内容；通过 `agent.system` 覆盖默认编码 Agent 基础提示，并拼接可视化指令（含 Mermaid 提示）。提示词不把任何具体主题绑定到某一种图/画法，SVG 只作为可选的简单草图工具。
20. **Plot 散点使用 Unicode 点字符**：scatter 不再用 Braille 点阵；默认按 scatter 系列循环推荐 `● ▲ ■ ◆ ✚ × ○ □ ★ ♢ # @`，允许 `marker` 自定义单个单宽字符（`+ x * ^ o ▪ ▫` 等）。纯 scatter 不产生 Braille，折线/函数/误差棒仍用 Braille；标记在折线/误差棒之上、标注之下。
21. **SVG 线条 1 像素宽（矢量感）**：所有描边固定为 1 个 Braille 像素宽的细线，`stroke-width` 不加粗；避免位图式粗线/虚线团块，更接近矢量显示器效果。
22. **默认配色范围仅限 Plot**：自动调色板只用于 Plot 等数据图表；SVG 没有隐式默认颜色，省略 `stroke` 即跟随正文文字色，需要彩色 SVG 时显式写 `stroke`（优先语义角色，hex 仅在用户指定时使用）。
23. **Chat 思考强度**：沿用 OpenCode 原生模型变体；新会话默认模型下页脚显示 `Chat · … · high`，`Ctrl+T` 循环、`/variants` 选择。历史会话若未选变体则按一次 `Ctrl+T` 后显示。
24. **LaTeX 行间公式自动用 utftex 渲染（不放进 viz 区块）**：提示词只需告诉 AI 可以用 LaTeX 行间公式（`$$...$$` / `\[...\]`）；TUI 插件注册 `math` 代码块渲染器，默认调用**随插件依赖内置的 utftex WASM 版**（npm `libtexprintf` 1.31，约 150 KB，跨平台，无需系统安装）输出 Unicode 二维排版；也可用 `OPENCODE_UTFTEX_BIN` 覆盖为本地二进制。整条公式使用独立颜色（默认 `accent`，可用插件选项 `mathColor` 改语义角色名、终端色 `ansi:*` 或 hex，`math:false` 可回退原生数学渲染）。**多行公式按整体块宽计算一个公共偏移，保留各行相对缩进**，禁止逐行独立居中导致分数/上下标/求和上下限错位。行内 `$...$` 不拦截；内置渲染器不可用或解析失败回退原始 LaTeX。AI 不需要写任何 viz math 组件。
25. **SVG 没有隐式调色板**：自动默认配色只属于 Plot；SVG 省略 `stroke` 时跟随 `currentColor`（正文文字色），需要彩色时由 AI 显式写 `stroke` 的角色名（`accent`、`warning`、`series-0…5` 等）或终端色，hex 仅在用户指定时使用；提示词示例显式着色。
26. **SVG 文件导入（`src`）**：复杂/高难度 SVG 由 AI 先用 Shell 生成 `.svg` 文件，再在 `viz` 中写 `{"type":"svg","src":"path.svg"}` 导入；相对路径按项目目录解析并限制在项目内，绝对路径可用；≤ 60000 字符且仍走严格安全子集。提示词明确要求不要为复杂图“绕弯”硬塞内联几何。
27. **热图对比度语义**：热力色阶按与主题背景的对比度排序，最高值永远是最亮/最醒目的元素（深色主题最亮、浅色主题对比最强）；图例与数值热图共用该排序，数字热图仍使用上半段高对比桶。
28. **Prompt 与插件运行时英文化**：Chat prompt（基础 + 可视化技能）全英文、结构对齐；插件运行时（核心解析/渲染错误、SVG/utftex 回退文本、默认系列名）的中文文本全部改为英文。Textual 预览台的中文标签与示例数据为本地开发工具，不随插件包发布。
29. **终端色扩展**：除语义角色色与 hex 外，`ColorToken` 新增终端 16 色 `ansi:0…15`（接受 `ansi:red`、`ansi:bright-blue` 等名字并规范化）。用于 LaTeX 公式颜色（`mathColor`）、SVG 的 `stroke`/`fill`、Plot 参考线 `color`。ANSI 输出使用原生 16 色 SGR（30–37/90–97、40–47/100–107），OpenTUI 使用 0–15 索引色以跟随终端配色；格式补全：公式色可在语义角色 / 终端色 / hex 中任选。
30. **AI 只提供数据，渲染与默认配色由插件负责**：默认样式、坐标轴、图例、纹理与主题调色板自动决定；提示词要求不要写 `style`/`fill`/颜色，除非用户明确要求定制或需要高亮。自定义入口保留：图表用 `style` + `fill`（命名色/数组/渐变/纹理/粗细），SVG 用 `stroke`/`fill` 的主题角色名（`accent`、`warning`、`success`、`danger`、`info`、`series-0…5`、`text`、`muted`）或用户指定的 `#rrggbb`。

## 3. 功能范围

### P0

#### Composition — 比例条

- 用一条 100% 堆叠条替代饼图、环形图和百分比构成图。
- 默认 `minimal`：细块分段，百分比标在分段下方，图例单独一行放在下面（与 `line` 的信息结构一致，但不画分段界线）。
- `fill` 可选颜色、纹理（`solid`/`shaded`/`soft`/`light`）与粗细（1–3 行）；`line`、`pattern`、`solid` 作为可选样式保留。
- 支持标签、百分比、图例和窄宽度退化。

```text
10%  25%  45%  20%
```

#### Bar — 横向条形图

- 支持比较、排名、分组、堆叠和正负数值。
- 默认 `minimal`：不画坐标轴，只留标签、柱条和数值；需要坐标轴或分段纹理时显式选择 `solid`/`shaded`/`lollipop`。
- `fill` 可选颜色、纹理与粗细（1–3 行；`lollipop` 固定单行）。
- `solid` 等带坐标轴的样式包含零基线和刻度；`minimal` 在出现负值时仍保留零线。
- 负值必须清晰落在零基线两侧，而不是取绝对值伪装成长度。

```text
A  90
B  65
C  42
```

#### Sparkline — 微型趋势图

- 默认 `classic`：一行显示数值趋势，使用 `▁▂▃▄▅▆▇█`。
- 正增长绿色、负增长红色、持平用强调色；末尾数值和变化率沿用同一语义。
- `fill.color` 设为 `gradient` 时使用对称渐变着色（低端青蓝、中间中性、高端琥珀红）；`gradient` 样式等价于 `classic` 字形加该着色；固定颜色名可整体单色。
- `braille`、`shades` 作为可选字形样式保留。
- 支持起止值、变化率和图例/标注。
- 需要正确处理常量序列、缺失值、单点和极小宽度。

```text
▁▂▃▂▅▆█▅▄▃▅▇█
```

#### Plot — 二维坐标绘图

- 折线图、散点图、函数图、直方图及多数据系列。
- 默认 `frame`：直角边框 `┌ ┐ └ ┘`；y 轴标签在左上角独立一行；x 轴标签在刻度下方居中；竖向网格使用更密的 `┊`，横向辅助线用 `·`；`classic`、`minimal`、`bold` 为可选样式。
- 支持坐标轴、刻度、网格、图例和共享坐标系。
- 曲线和散点使用 Braille 等高分辨率字符绘制。
- 函数图不执行任意代码；表达式由白名单解析器处理，或由调用方提供采样点。

#### Matrix — 矩阵与热力图

- 每个数据格固定 2 个字符宽，保证在字符网格里是方形；列标签在 2 格内换行、底部对齐（如“周一”显示为上下两行“周 / 一”），不再截成省略号。
- 保留 `solid`（默认）与 `shades`；新增 `mini`：一个 2 字符方形内放 2 列 × 2 行共 4 格 half-block（前景色画上半格、背景色画下半格），行标签合并相邻两行、列对标签列在上方；移除 `half` 和 `braille`。
- 底部热力色条加长（目标 24 格，窄卡片自动缩短）；`showValues: true` 仍为数字表格模式。
- 支持行列标签、数值映射、缺失值、图例和窄宽度退化（列被裁掉时给出明确提示）。

#### 样式清单（当前实现）

| 类型 | 默认 | 可选样式 | 视觉方向 |
| --- | --- | --- | --- |
| Composition | `minimal` | `line` / `pattern` / `solid` | 细块+下方百分比+独立图例 / 标尺线 / 字形纹理 / 背景色块 |
| Bar | `minimal` | `solid` / `shaded` / `lollipop` | 去坐标轴极简 / 实心条+坐标轴 / 纹理+实心收口 / 细线+圆点 |
| Sparkline | `classic` | `gradient` / `braille` / `shades` | 经典方块语义色 / 对称渐变着色 / Braille 连线 / 四级阴影密度 |
| Plot | `frame` | `classic` / `minimal` / `bold` | 直角画框+`┊` 竖网格+轴标签归位 / 网格+双轴 / 无网格极简 / 粗 Braille+重坐标轴 |
| Matrix | `solid` | `shades` / `mini` | 2 字符方形色块 / 四级阴影方形 / 2×2 四格 block mini matrix |

预览台一次展示当前图表的全部样式（Composition/Bar/Sparkline/Plot 为 4 款，Matrix 为 3 款），并支持聚焦单款、切换宽度与配色、检查纯文本回退、保存快照。

#### 公共能力

- 同一消息中支持多个 `viz` 代码块。
- 一个 `viz` 代码块可以组合多个组件，带标题、说明、图例和诊断信息。
- 所有组件根据可用宽度响应式布局与退化。
- 无法渲染时回退到可读文本，不破坏正常消息流，不抛出未捕获异常导致 TUI 崩溃。

### P1（已实现）

#### Timeline — 时间线与区间图

- 支持两种布局：`horizontal`（横向区间图：甘特/排期；`━` 区间、`◆` 里程碑、`●`/`○` 事件，顶部刻度标签）与 `vertical`（纵向时间线：日程/历史事件，按时间排序；区间以 `━━` 前缀与起止范围展示）。
- 区间使用 `start`/`end`，里程碑与事件使用 `at`；事件可用 `hollow: true` 显示为空心 `○`。
- 未实现多泳道并行重叠布局（每个条目占一行）。

### P2 — SVG（已实现，提前交付）

`svg` 组件把 SVG 子集统一落到 `CellBuffer`（详见 README 与 `src/core/svg/`）：

```text
SVG
 │
 ├── 几何路径 ──→ Braille / Unicode 线条
 ├── 填充区域 ──→ Block Elements
 └── 文本元素 ──→ 原生终端文字
                       │
                   CellBuffer
```

实现细节与约束：

- 线条：Braille 2×4 点阵 + Bresenham，每根描边固定 1 个 Braille 像素宽（矢量显示器式细线；`stroke-width` 不会加粗），按 `viewBox` 等比映射到点阵像素（对约 1:2 的终端格子自动保持方形）。
- 填充：8 子像素覆盖率采样 → `density`（░▒▓█）/ `dots` / `solid` 纹理；`fill-opacity` 调整纹理密度；后画填充遮挡先画线条。
- 文本：原生终端字符；`fill` 字色、`background`/`data-bg` 背景色；`data-size="small|normal|large|huge"` 或 `font-size` 相对 viewBox 选择 Unicode 大小（small 上下标、large 全角、huge 全角加粗）。
- 路径：`M L H V C S Q T A Z`（曲线与弧线展平）；基础形状 rect/circle/ellipse/line/polyline/polygon；`<g>` 继承样式与变换；transform 支持 translate/scale/rotate/matrix/skewX/skewY；`stroke-dasharray` 与 `marker-*`/`data-arrow` 实心箭头。
- 颜色：`#rgb`/`#rrggbb`、`rgb()`、基础颜色名、`currentColor`、语义角色；`ColorToken = ColorRole | #rrggbb`，ANSI 与 OpenTUI 适配器都支持直接十六进制色。
- 严格子集：仅 `svg/g/title/desc/path/line/polyline/polygon/rect/circle/ellipse/text`；禁止脚本、on* 事件、`<style>`、`<use>`、`<image>`、`<foreignObject>`、href/xlink、外部/数据 URL、DTD/ENTITY 和未知标签。
- 测试案例：立方体、四棱锥、球体（`SVG 3D` 面板，仅高亮部分面、其余保持线稿）；费曼图、光路图、机械结构图（`SVG 工程` 面板）及对应单元测试。预览中的 SVG 工程示例仅用于验证渲染器能力，不作为提示词中的主题映射。
- 绘制顺序：按 SVG 文档顺序（画家算法）合成；后画的填充面可遮挡先画文字/填充，文字可遮挡先画线条，后画线条盖回。提示词默认推荐线稿（`fill="none"`），仅在高亮某个面时使用 `fill`/`fill-opacity`；线条颜色通过各自 `stroke` 调整。
- 不包含：渐变、滤镜、clipPath、文本自动换行、tspan、use、CSS、独立三维渲染引擎。

## 4. 总体架构

```text
LLM
 │  Markdown + ```viz {JSON}```
 ▼
OpenCode Transcript
 ├── 原生 Renderer：按普通代码块显示，保证非插件客户端仍可用
 └── Plugin Renderer
        │
        ▼
     Schema Parser / Validator
        │
        ▼
     Component Registry
        │
        ├── Layout / Scale
        └── CellBuffer
               │
               ├── OpenTUI Adapter（进入 OpenCode TUI）
               └── ANSI Adapter（进入 Textual 预览台）
```

分层要求：

- **核心层**不依赖 OpenCode、OpenTUI、Textual 或具体主题。
- **组件层**只负责测量和向 `CellBuffer` 绘制；坐标轴、图例、布局等公共能力放在公共层。
- **适配层**把核心输出的语义样式映射成实际颜色和宿主元素。核心不直接输出 ANSI 转义序列。
- **接入层**只使用官方插件 API，并把 OpenCode API 变化隔离在薄适配层内。

## 5. DSL 约定

- 语言标记：`viz`。
- 内容：JSON，建议顶层带版本字段 `v: 1`。
- 必须可被 Schema 校验，错误信息包含字段路径，便于定位。
- 合法文档应能在不知道宿主主题和最终宽度的情况下表达意图。
- 输出内容视为不可信输入：清理控制字符和 ANSI 转义，检查有限数值，限制数据点数量、文本长度和画布尺寸。
- 非法、不完整或过大的文档显示紧凑诊断与回退内容，不崩溃。
- 流式输出期间，未闭合代码块不能导致闪烁或错误刷屏。

## 6. 渲染约定

### CellBuffer

- 每个单元格包含字符（或字形簇）、显示宽度、前景语义角色、背景语义角色和文本属性。
- 正确处理 CJK 双宽字符、组合字符、裁切、覆盖和行宽。
- Braille 使用每格 2×4 子像素；Half Block 使用上下两半或四象限块。
- 支持在空白缓冲上叠加文字、线条、填充和子像素图层。

### 语义样式与主题

- 图表表达“系列 1”“警告”“热度 0.7”等语义，不写死十六进制颜色或 ANSI 编号。
- OpenTUI Adapter 将语义角色映射到 OpenCode 当前主题。
- ANSI Adapter 将其映射到预览台调色板，并支持无颜色/降级颜色验证。
- 不只依赖颜色区分数据系列；标签、形状或说明应提供冗余信息。

### 布局与缩放

- 布局必须接收目标宽度，窄宽度下主动降级。
- 支持线性、分类/带状和时间尺度，处理零基线、负值、空数据、常量序列和退化区间。
- 图表内部有自己的标题、单位、图例和数据标签。
- 不追求所有终端宽度下都长得一样；优先保证信息不被截断到产生误读。

## 7. Textual 预览台

- 使用 Python Textual 构建交互式画廊。
- 由常驻 Node 进程调用同一份 TypeScript 核心并返回 ANSI、尺寸和诊断。
- 支持切换组件、测试数据、宽度、主题色调、Unicode 模式和原始 `CellBuffer` 检查。
- 保存快照用于回归比较。
- Textual 结果代表核心布局与字符效果；真实 OpenTUI 的字体、换行和主题映射在 OpenCode 内再次验证。

## 8. OpenCode 接入

- 使用一个插件包同时导出服务端入口与 TUI 入口。
- 不注册 `mermaid` 代码块渲染器，避免覆盖 OpenCode V2 原生的 Mermaid 支持（TUI 官方已支持 flowchart、sequence、state、gantt、gitGraph、timeline 等）。
- 服务端入口注册 `Chat` 主 Agent（id `chat`）。
- TUI 入口通过官方 Markdown 围栏代码块渲染器注册 `viz`。
- `Chat` Agent 不固定模型，继承会话当前选择的模型。
- Agent 输出普通 Markdown 与 `viz` 代码块；其他 Agent 只要写出合法 `viz` 代码块也能被渲染。
- 本地开发优先使用本地插件目录；后续再考虑 npm 发布。
- 不修改 OpenCode 源码或内部文件；依赖版本需要记录并经过实测。

## 9. Chat Agent 行为

- 与 Build、Plan 并列显示，可通过正常 Agent 切换方式选择。
- 负责分析用户想表达的信息、选择图形、组织数据并生成合法 `viz` DSL。
- 流程图、时序图、状态图、甘特图、gitGraph 与事件时间线优先输出原生 `mermaid` 代码块；不覆盖 OpenCode 内置 Mermaid 渲染器。`Timeline`（P1）仅在需要数据化区间/甘特数值视图时才与 Mermaid 重叠，届时再决定增量价值。
- 允许执行 Shell 来读取、统计或计算真实数据；不得捏造数据，必要时应标注数据来源和假设。
- 系统提示包含精简的 DSL 说明、图形选择规则和示例，控制常驻提示词长度。
- 若实测发现多模型 DSL 合法率不足，可增加按需调用的 Schema/校验工具，但不应让每次画图都必须多一轮工具调用。

## 10. 非功能要求

- **性能**：常规图表的解析、布局与绘制应在交互可接受时间内完成；渲染路径不做不必要的高频轮询。
- **稳定性**：任何单条非法可视化都不能影响会话和其他消息。
- **兼容性**：支持 OpenCode V2；支持不同可用模型；无插件或非 TUI 客户端至少能显示原始 DSL 文本。
- **可维护性**：核心逻辑与宿主适配分离；DSL 版本化；新增组件应是注册行为，而不是修改中央渲染分支。
- **可测试性**：核心具备单元测试、边界用例和黄金快照；Textual 提供人工视觉检查；OpenCode 内提供真实端到端冒烟验证。
- **配置**：主题、颜色能力等尽量从宿主读取；预览开关仅用于开发环境，不作为插件运行时必需依赖。

## 11. 交付与验收

### 阶段性交付

1. 贯穿验证：在真实 OpenCode TUI 中看到自定义 `viz` 代码块渲染结果和 `Chat` Agent；Textual 能预览同一渲染核心。
2. P0 渲染核心与公共布局/缩放/CellBuffer。
3. Composition、Bar、Sparkline、Plot、Matrix。
4. Chat Agent 基础提示 + 可视化提示的可用性验证。
5. P1 Timeline。
6. P2 SVG 子集。

### 验收要点

- 在 OpenCode 对话中，模型输出的合法 `viz` 块直接显示为可视化图形，而不是原始 JSON。
- 没有插件或 DSL 非法时，消息仍可读、会话不中断。
- 宽度变化、CJK 标签、空数据、负值、长标签和颜色禁用场景有明确且不误导的结果。
- Textual 预览与 OpenCode 中显示来自同一核心，不出现两套独立图表实现。
- 项目不依赖修改 OpenCode 源码。

## 12. Desktop GUI 适配

- 目标：同一个 `viz` 代码块及同一个解析模型，在 TUI 与 OpenCode Desktop 上按客户端能力原生呈现；DSL 不增加客户端字段，也不让模型为端选择画法。
- 范围：TUI + OpenCode Desktop GUI。远程手机/独立 Web（wasm32）不纳入本阶段；当前官方 wasm32 构建不加载第三方 GUI 插件，回退为宿主的原始高亮 JSON 代码块。
- 包结构：同一 npm 包导出 `.`（服务端 Chat Agent）、`./tui`（TUI 渲染器）、`./core` 与 `./gui-experimental` → `gui/plugin.toml`。`gui/` 包含 `plugin.toml`（`id = "opencode-visualize"`，`contract = "1.22"`，无 capability）与 esbuild 生成并提交的 `init.js`（CJS、ES2021，外部化 `@opencode/*`/`@rune/*`，单文件 < 2 MiB）。
- 共享边界：GUI 只依赖核心解析/校验/比例尺/表达式与类型，不引用 Node、ANSI 或 TUI `CellBuffer` 渲染链；布局与绘制原语完全按客户端选择。
- GUI 呈现策略：
  - Composition / Bar / Matrix / 横向与纵向 Timeline 使用原生 `UiNode` 布局与文本（横向 Timeline 轨道用百分比定位，全部标签/单位保持原生文本）；
  - Sparkline 及均匀采样的简单折线/函数使用宿主 `ui.chart`；
  - 复杂 Plot（散点、误差棒、对数轴、直方图/阶梯/箱线图、参考线/标注、非均匀 X、混合类型）生成自包含 SVG，经 `Images.FromSvg` + `ui.image` 渲染，支持放大预览；SVG 图像按内容缓存并在不再使用/插件销毁时释放；
  - 非拉丁文字：Desktop SVG 图片栅格化器缺少 CJK/emoji 字形。Plot 轴标签/图例使用原生文本，非拉丁参考线/标注列在图表下方；`svg` 组件中无法栅格化的 `<text>` 从 SVG 中移除并以原生标签条显示在图形下方；拉丁文字保留在 SVG 原位；
  - `svg` 组件先用严格子集校验，再归一化为具体 SVG（解析 `currentColor`/语义色/ANSI/hex、字号档位、细线线宽、箭头 marker、画家顺序），交给 `Images.FromSvg`；
  - `math` 组件在 Desktop 用纯 JS LaTeX→Unicode 近似显示（Desktop 插件运行时无 WebAssembly，`ui.markdown` 不排版公式），保留独立颜色；TUI 继续使用内置 utftex；不改写宿主消息 Markdown 的公式。
- 生命周期与降级：
  - 流式期间 JSON 未完整或尚未通过校验时返回 `undefined`，保留宿主原生代码块；流式期间完整合法文档可提前渲染；
  - 流结束后非法 DSL 显示原生错误卡（最多 6 条诊断 + 原始 JSON）；
  - 渲染器自身异常返回 `undefined`，回退宿主代码块；
  - `src` 导入只接受工作区相对 `.svg` 路径（绝对路径仅 TUI 支持）；GUI 用 `Workspace.ReadFileAsync` 异步读取、缓存、以信号触发 Memo 版本重绘，加载中保留原代码块，失败/越界/超大/非法 SVG 显示错误卡；
  - Memo 版本包含代码内容、会话、流式状态、主题代次与重绘信号版本，主题切换会重绘。
- 主题与颜色：语义角色优先映射 GUI 主题 token，并用 `Theme.Resolve` 解析为具体 SVG/数据色；数据色板与热力色阶按明暗主题提供，保持“热力图最大值 = 与背景对比最强”；`ansi:*` 映射到标准 16 色；hex 原样通过。
- 测试与验收：
  - 纯模块单测覆盖各组件节点树、颜色映射、SVG 归一化、LaTeX→Unicode、异步 source 缓存、图像缓存与错误/降级；
  - 打包产物 `gui/init.js` 在模拟 CommonJS 宿主中验证 `AddCodeBlock("viz")` 注册、Memo、流式/错误、异步 `src`、主题重绘与 dispose 释放；检查导出、manifest、版本同步及 < 2 MiB；
  - 在 OpenCode Desktop 2.6.6（`opencode-rune`）插件宿主中通过 `composer.before` 槽位快照实测原生组件、生成 SVG（散点/误差棒/直方图/箱形/横向时间线）、SVG 归一化与明暗主题；
  - 在 OpenCode Desktop 2.6.7（`opencode-rune 2.6.7`）中实测打包产物的围栏代码块回调：将真实会话的 `viz` 内容送入同一 `AddCodeBlock` 路径后正确显示 SVG 图形与 caption；
  - 版本要求：**Desktop 2.6.7+**。2.6.6 的 Markdown `code_card` 路径不调用第三方 `AddCodeBlock`（仅内置 `ui` fence 经 genui 调用 `code_block`），因此插件在 2.6.6 中虽可加载并信任，但消息内 `viz` 块仍显示原始 JSON；升级到 2.6.7 后同一插件无需修改即可生效；
  - 已知宿主限制：宿主 SVG 图片栅格化器缺少 CJK/emoji 字形，插件已通过原生 Timeline/轴标签/图例、图表下方注释和 SVG 图形下方原生标签条避免缺字；SVG 内原位标签仍建议使用短拉丁文字。GUI `src` 缓存不监听文件变更。
