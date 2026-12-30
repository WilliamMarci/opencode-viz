# opencode-visualize

仓库：<https://github.com/WilliamMarci/opencode-viz>

## 一键安装 Prompt（复制给 OpenCode）

> 将下面这段提示词直接发给 OpenCode，让它自动完成安装；如果目录或配置已存在，会先检查再合并，不会覆盖已有插件配置。

```text
请帮我安装 OpenCode 可视化插件 opencode-visualize：
1. 如果 ~/.config/opencode/plugins/opencode-viz 不存在，执行 git clone https://github.com/WilliamMarci/opencode-viz.git ~/.config/opencode/plugins/opencode-viz；如果已存在，先检查是否有未提交改动，不要直接覆盖。
2. 进入该目录执行 pnpm install；如果 gui/init.js 不存在或需要更新 GUI，再执行 pnpm build:gui。
3. 检查 ~/.config/opencode/opencode.json（或 opencode.jsonc）的 plugins 数组，保留已有配置，在缺少时加入 "./plugins/opencode-viz"，并确保 JSON 合法。
4. 执行 opencode reload；然后确认 Chat Agent（id: chat）以及 viz、plot、minisvg 三个 skill 已加载。
5. 最后告诉我安装结果和任何需要注意的事项。
```

OpenCode V2 的生成式可视化插件：AI 在 Markdown 中输出普通的 `viz` 代码块，**同一份 payload 由各客户端按自身能力原生渲染**——TUI 输出 Unicode / Braille 字符图形，OpenCode Desktop 输出原生 UI 组件与自包含 SVG；同一份 TypeScript 解析核心也驱动本地 Textual 样式预览台。

默认样式已针对“AI 只提供数据、渲染器负责好看”收敛：Composition / Bar 默认 `minimal`，Sparkline 默认 `classic`，Plot 默认 `frame`，Matrix 提供 `solid` / `shades` / `mini`。插件同时注册一个 **Chat** 主 Agent（`id: chat`），附带按需加载的 `viz` / `plot` / `minisvg` skill。

## 特性

- **数据图表**：Composition、Bar（single / grouped / stacked / waterfall）、Sparkline、Matrix（含 2×2 mini 热力表）、Timeline（横向/纵向）。
- **Plot 坐标图**：line / scatter / function / histogram / box / vertical bar；支持误差棒、对数轴、非等宽分箱、阶梯直方图、多系列叠加、参考线、标注与 `showValues`。
- **SVG 线框草图**：几何、物理（光路/机械）、3D/立体结构、电路等示意图；支持 Braille 线条、纹理填充、语义色和原生文本标签，复杂图可通过工作区文件导入。
- **双端渲染**：TUI 使用字符网格与 Braille；Desktop 使用原生控件、主题 token、响应式布局、图片放大查看与原生 hover tooltip（柱状图 hover 即显示类别和数值）。
- **AI 提示词与 skills**：Chat Agent 常驻精简提示词，需要时加载 `viz`（基础组件）、`plot`（坐标图）或 `minisvg`（SVG 子集）；默认不强制画图、不设数量上限、强调真实数据与突出关键结论。
- **可读性处理**：Desktop 自动把无法栅格化的 CJK/emoji 标签移到原生文本层；TUI 对竖向柱状图保持等距网格与统一柱宽，数值默认显示并可按柱子着色。
- **安全的声明式 DSL**：严格 JSON、组件级校验、安全 SVG 子集；非法内容显示诊断卡或原始 JSON 回退，不影响会话。

## 安装

### 环境要求

- OpenCode **2.6.7+**（TUI 与 Desktop GUI；Desktop 的 `viz` 代码块渲染需要 2.6.7 或更新版本）
- Node.js 20+ 与 `pnpm`（用于安装依赖和重新构建 Desktop GUI bundle；仓库已包含构建好的 `gui/init.js`）
- 可选：`uv`（仅在本地运行 Textual 样式预览台时需要）

### 全局安装（推荐）

```bash
git clone https://github.com/WilliamMarci/opencode-viz.git ~/.config/opencode/plugins/opencode-viz
cd ~/.config/opencode/plugins/opencode-viz
pnpm install
pnpm build:gui   # 仓库内 gui/init.js 已提交；修改 GUI 源码后需要重新构建
```

然后在 `~/.config/opencode/opencode.json`（或 `.jsonc`）的 `plugins` 中加入插件目录，路径相对于 `~/.config/opencode/`：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["./plugins/opencode-viz"]
}
```

重启 OpenCode，或执行：

```bash
opencode reload
```

升级与卸载：

```bash
# 升级
cd ~/.config/opencode/plugins/opencode-viz
git pull
pnpm install
pnpm build:gui
opencode reload

# 卸载：从 opencode.json 的 plugins 数组移除条目，再删除插件目录
rm -rf ~/.config/opencode/plugins/opencode-viz
```

### 在单个项目中安装

在目标项目的 `opencode.json` / `opencode.jsonc` 中写入插件绝对路径或相对路径（不要放进 `cli.json`）：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/home/you/.config/opencode/plugins/opencode-viz"]
}
```

当前仓库自身开发时，根目录的 `opencode.jsonc` 通过 `"plugins": ["./."]` 直接加载本目录。

### 验证安装

- 在 OpenCode TUI 中应能看到 **Chat** Agent（`id: chat`），以及按需加载的 `viz`、`plot`、`minisvg` 三个 skill。
- 在会话中发送 `用 viz 展示本周 5 个服务的 P95 延迟排名`，应直接显示图表。
- 开发检查：

```bash
pnpm typecheck
pnpm typecheck:gui
pnpm test
```

## 使用

1. 在 OpenCode 中把 Agent 切到 **Chat**（与 Build、Plan 并列，`id: chat`）。它继承会话当前模型，可以调用 Shell 从真实数据计算后作图，也能进行普通对话。
2. 让它画图，例如：`用 viz 展示本周 5 个服务的 P95 延迟排名`，或 `画一个立方体线框示意图`。
3. 闭合且合法的 `viz` 代码块会直接在消息中变成图表；生成过程中先显示原生代码块。任何 Agent 输出合法 `viz` 块也会被渲染，没有插件的客户端或非法 DSL 会回退显示原始 JSON。
4. **思考强度**沿用 OpenCode 原生变体选择：新会话默认模型下 Chat 页脚显示 `Chat · … · high`，`Ctrl+T` 循环变体，`/variants`（别名 `/thinking`、`/effort`）打开选择器。
5. TUI 与 Desktop 会自动按各自宽度重排；Desktop 的柱状图支持 hover 原生 tooltip，TUI 默认显示数值（`showValues: false` 可隐藏）。

字段与样式细节、AI 提示词全文和开发说明分别见下方文档。

## 功能演示

### 竖向柱状图

```json
{
  "type": "plot",
  "kind": "bar",
  "title": "各服务 P95 延迟",
  "yLabel": "ms",
  "labels": ["API", "Web", "Worker", "Cache"],
  "colors": ["blue", "green", "amber", "violet"],
  "series": [{ "name": "p95", "values": [120, 80, 240, 45] }]
}
```

默认在柱子顶端显示数值（TUI 显示在类别标签下方并着色）；Desktop hover 任意柱子显示 `类别 · 系列 数值` 原生 tooltip；`showValues: false` 可关闭常驻数字。

### 多组件面板

```json
{
  "v": 1,
  "title": "发布概览",
  "items": [
    { "type": "composition", "title": "流量来源", "segments": [{ "label": "API", "value": 62 }, { "label": "Web", "value": 38 }] },
    { "type": "bar", "mode": "waterfall", "title": "发布变更", "labels": ["Open", "Sales", "Costs", "Close"], "series": [{ "values": [100, 40, -25, null] }] },
    { "type": "sparkline", "title": "CPU", "values": [42, 45, 43, 51, 48, 53], "unit": "%" },
    { "type": "timeline", "title": "里程碑", "items": [{ "kind": "milestone", "label": "v1.0", "at": 1 }, { "kind": "interval", "label": "Beta", "start": 2, "end": 4 }] }
  ]
}
```

### 二维坐标图

```json
{
  "type": "plot",
  "title": "延迟分布",
  "kind": "histogram",
  "bins": 4,
  "xLabel": "ms",
  "series": [{ "name": "命中", "values": [12, 14, 13, 15, 18, 16, 22, 19, 25, 21] }],
  "refs": [{ "axis": "x", "value": 20, "label": "SLO" }]
}
```

也支持 line / scatter / function / box / 混合叠加、误差棒、对数轴和 annotation。

### SVG 线框示意

```json
{
  "type": "svg",
  "title": "立方体线框",
  "svg": "<svg viewBox='0 0 24 20'><polygon points='3,7 13,7 13,18 3,18' fill='none' stroke='accent'/><polyline points='3,7 10,2 20,2 20,13 13,18' fill='none' stroke='accent'/><line x1='13' y1='7' x2='20' y2='2' stroke='accent'/><line x1='10' y1='2' x2='10' y2='13' stroke='muted' stroke-dasharray='1.5 1'/><line x1='10' y1='13' x2='20' y2='13' stroke='muted' stroke-dasharray='1.5 1'/><text x='8' y='14' text-anchor='middle' fill='text' data-size='normal'>front</text></svg>"
}
```

几何、物理（光路/机械）、3D 结构等适合用 SVG 线框；SVG 样式、语义配色、标签与文件工作流在 `minisvg` skill 中说明。

## 文档

- [DSL 速览与完整示例](develop/DSL.md)
- [AI 提示词](develop/AI_PROMPTS.md)
- [开发、架构与验证](develop/DEVELOPMENT.md)
- [需求文档](develop/REQUIREMENTS.md)
