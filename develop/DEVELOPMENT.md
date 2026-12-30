# 开发与架构

本文档收录 opencode-visualize 的开发、预览、架构与验证细节；面向使用者的介绍、安装与功能演示见根目录 [README](../README.md)。

## 当前状态

- OpenCode 插件：一个包同时提供服务端、TUI 与 Desktop GUI 三部分。服务端注册 **Chat** 主 Agent（id `chat`）；TUI 通过官方 `markdown.registerCodeBlockRenderer("viz", ...)` 在消息内渲染；Desktop 通过 `./gui-experimental`（`gui/plugin.toml` + `gui/init.js`）的 `AddCodeBlock("viz")` 渲染同一份 `viz` 块。
  - Chat 的 `system` 提示词 = 通用 Chat 助手基础提示（含 OpenCode 工作规范、安全与文件边界）+ 精简的可视化路由规则；字段参考拆分为按需加载的三个 skill：核心 `viz`（`src/skills/viz/SKILL.md`）、坐标图 `plot`（`src/skills/plot/SKILL.md`）和 SVG 子集 `minisvg`（`src/skills/minisvg/SKILL.md`），普通对话不再常驻注入完整规范。
  - 因为用 `system` 覆盖默认基础提示，Chat 不再带 Build 的编码 Agent 基底；仍保留工具与权限，可用 Shell 取数/计算。权限对齐为 `question: allow`、`edit: ask`（修改文件前询问）。
- 渲染核心：
  - Composition / Bar / Sparkline / Plot / Matrix（含 `fill` 颜色/纹理/粗细、对称渐变、`┊` 直角画框、方形 Matrix 与 2×2 mini matrix）。
  - Sparkline 末尾箭头自动随趋势：增长 ▲、负增长 ▼、持平 ▬。
  - Bar `waterfall` 瀑布图（初始/增量/累计总计）。
  - Plot 扩展：水平/垂直误差棒（对称/非对称，可叠加在 line/scatter 上）、单行紧凑 Box Plot、ROOT 风格阶梯直方图、非等宽 Bin、多系列/多绘制类型叠加、线性/对数坐标轴、横纵参考线与文字标注。
  - Timeline：横向区间图（━ 区间、◆ 里程碑、●/○ 事件）与纵向时间线。
  - **SVG 字符渲染器**：`svg` 组件自动转换到终端字符——线条为 2×4 点阵 Braille（Bresenham 像素级、单像素细线、自动修正字符宽高比），填充为覆盖率纹理，文字保留终端字符并支持 Unicode 大小档位、前景色与背景色；复杂图可用 Shell 在工作区 `.opencode/viz/` 下生成 `.svg` 文件后以工作区相对 `src` 导入（≤ 60000 字符）。
- **Desktop GUI 渲染器**（`src/gui/**` → esbuild 打包为 `gui/init.js`，≤ 2 MiB，无特权 capability）：
  - 同一份 `VizDocument` 在 Desktop 生成原生 `UiNode` 树：Composition / Bar / Matrix / 横向与纵向 Timeline 使用原生布局与文本；Sparkline 及均匀采样的简单折线/函数用 `ui.chart`；复杂 Plot（散点、误差棒、对数轴、直方图/阶梯/箱线图、参考线/标注、非均匀 X）生成自包含 SVG，再经 `Images.FromSvg` + `ui.image` 渲染；`svg` 组件先通过严格子集校验并归一化为具体 SVG（解析 `currentColor`/语义色、归一化线宽与字号、转换箭头 marker）后渲染并支持点开放大。
  - **文字可读性处理**：Desktop 的 SVG 图片栅格化器没有 CJK/emoji 字形。Horizontal Timeline 因此完全使用原生布局（轨道按时间轴百分比定位）；Plot 的轴标签、图例以及非拉丁参考线/标注文字用原生文本渲染或列在图表下方，竖向柱状图的非拉丁类别名会用原生文本对齐放在各自柱子正下方（较长标签倾斜，超长 CJK 竖排、拉丁文字转 90°）；`svg` 组件中非拉丁 `<text>` 从栅格图像中移除，并以原生 “Labels” 标签条显示在图形下方（拉丁文字仍保留在图内原位），避免缺字或方框。
  - Desktop 的 `src` 导入仅支持**工作区内相对 `.svg` 路径**，经 `Workspace.ReadFileAsync` 异步读取、缓存并触发重绘；绝对路径仅 TUI 支持，加载失败/越界/非法 SVG 显示原生错误卡。
  - 流式未完成的 JSON 保持宿主代码块；结束后非法 DSL 显示原生错误卡（诊断路径 + 原始 JSON）；渲染异常回退宿主代码块。主题色经 `Theme.Resolve` + 数据色板解析，支持明暗主题与主题切换重绘。
  - Desktop 插件运行时没有 WebAssembly，且 `ui.markdown` 不排版数学公式：`viz` 内的 `math` 组件用纯 JS LaTeX→Unicode 近似显示（保留独立颜色），不覆盖宿主消息 Markdown 的公式渲染；TUI 仍使用内置 utftex。
- **Chat prompt 全英文并经回归测试**：常驻 prompt（`CHAT_BASE_INSTRUCTIONS + VISUALIZE_INSTRUCTIONS`）保持精简，覆盖助手行为、工具使用、权限/确认、安全边界、平台相关的公式说明和文件写入边界，以及建议性的可视化策略：视觉是可选项而非强制、不设数量上限；结构/流程/关系类内容推荐 Mermaid，真实定量数据推荐 `viz` 来强调关键数据或文字，几何/物理（如光路/机械）/立体等示意图建议用 SVG 线框，简单事实/定义/短列表用文本或表格；简单电路也可用 Unicode 字符拼在文本块里，或用 SVG 画得更直观；允许把小型生成 SVG 存入会话工作区（如 `.opencode/viz/`）以兼容 Desktop，覆盖已有文件前需征得同意；整体强调“突出要点而非装饰”、无真实数据不得造图；`caption` 用于表达结论/意义或必要注释，不重复图上已有的数值与标签。详细的样式、fill 和基础组件移入 `viz` skill，Plot 字段移入 `plot` skill，SVG 样式/颜色/大小/文件规范移入 `minisvg` skill，按需加载。两者均由测试校验无模型/厂商名称、无中文、JSON 示例可解析/可渲染。插件运行时（核心、解析、SVG/公式错误与回退文本）的中文提示也已全部改为英文；Textual 预览台的中文标签与示例数据仅用于本地开发（不随 npm 包发布）。
- 已在真实 OpenCode 2.6.6 TUI（`--standalone` + DeepSeek）实测 Chat Agent：
  - 普通对话：以 “Chat / OpenCode 通用助手” 身份中文回复，不出现 DeepSeek 身份。
  - 默认样式折线图（直边框 / `┊` 竖网格 / 轴标签归位）。
  - 同一 `viz` 块：瀑布图 + 横向时间线 + Sparkline（显示 `30.2% ▼` 与 `Δ -11.7%`）。
  - 同一 `viz` 块：SVG 立方体线稿（顶面 `accent` 高亮、主题色线条）、`mini` 热力图、对数坐标散点图（带误差棒与 `SLO 100` 参考线）。
  - LaTeX 行间公式：Chat 直接输出 `$$e^{i\pi}+1=0$$`（不需要 `viz` 块），TUI 插件用内置的 utftex（libtexprintf 1.31 的 WASM 版，随插件安装，无需系统安装）自动渲染成上下对齐的 Unicode 公式并独立着色；`mathColor` 与 `ColorToken` 支持语义角色、终端色 `ansi:*`、hex。
  - SVG 文件导入：Chat 用 Shell 生成 `/tmp/opencode-viz-demo.svg` 后以 `"src"` 导入，TUI 正常渲染（日志确认 `render ... ok=true`）。
  - Chat 思考强度：新会话默认模型下页脚显示 `Chat · … · high`，`Ctrl+T` 可在 none/low/high/max 间循环，`/variants` 可选择。
  - 此前还验证过 DeepSeek / Kimi 生成基础 `viz` 块、TUI 内嵌渲染与窗口缩放重排。
- OpenCode V2 原生支持 Mermaid（flowchart、sequence、state、gantt、gitGraph、timeline 等）；本插件不覆盖 `mermaid` 渲染器。Chat 的可视化提示词中保留 Mermaid 规则，并建议几何、物理（如光路/机械）和 3D/立体等草图使用 SVG 线框表达；简单电路示意图则建议 AI 用 Unicode/ASCII 字符在普通文本块里拼。
- 不包含：Error Band、Interactive Inspect、专用费曼/电路组件、饼图/环形图、独立三维渲染引擎。

完整需求见 [`develop/REQUIREMENTS.md`](develop/REQUIREMENTS.md)。

## Textual 样式预览台

需要 Node.js（开发用 24.x）与 `uv`：

```bash
pnpm install
pnpm preview          # 打开 Textual 样式预览台
```

预览台快捷键：

| 键 | 作用 |
| --- | --- |
| `[` / `]` | 上一类 / 下一类图表 |
| `w` | 切换预览宽度：36 / 44 / 52 / 60 列（窗口变窄时自动收缩并切为单列） |
| `t` | 切换配色：Midnight / Paper / Mono（Mono 用于检查不依赖颜色的可读性） |
| `f` | 全部样式并排 ↔ 聚焦第 1…N 款循环（N 随面板变化，2–4 款；SVG 面板为示例切换） |
| `p` | ANSI 渲染 ↔ 纯文本回退 |
| `c` | 开启/关闭颜色（关闭后只保留粗体、弱化和字符形状） |
| `s` | 把当前全部样式（或聚焦款）的 `.ansi` 与 `.txt` 快照保存到 `.snapshots/` |
| `r` | 重启 Node 渲染进程并重新加载，用于改完核心代码后快速查看 |
| `q` | 退出 |

预览台只是查看器：Python 不实现任何图表逻辑。它通过常驻 Node 进程调用 `src/preview/worker.ts`，输出的 ANSI 由 `rich` 显示。命令行快速查看单类图表：

```bash
pnpm dev -- --type plot --width 48 --plain
pnpm dev -- --type matrix --style mini --theme paper
pnpm dev -- --type svg-3d --width 48           # 立方体 / 四棱锥 / 球体
pnpm dev -- --type svg-tech --style feynman --width 48
pnpm dev -- --type waterfall --width 48 --plain
```

## 在 OpenCode 中使用（详细）

仓库根目录已带一份开发用 `opencode.jsonc`：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["./."]
}
```

它让当前工作目录下的 OpenCode 加载本仓库。用到其他项目时，把插件目录（或指向本仓库的软链）放进 `~/.config/opencode/plugins/opencode-visualize`，或在对应 `opencode.jsonc` 的 `plugins` 中写这个目录的路径。同时带服务端和 TUI 入口的包配置在 `opencode.json(c)`，不要放进 `cli.json`。

生效后：

1. 在 OpenCode TUI 中把 Agent 切到 **Chat**（与 Build、Plan 并列，id 为 `chat`）。它不固定模型，继承会话当前模型；可以调用 Shell 从真实数据计算后作图，也能进行普通对话。
2. 让它画图，例如：`用 viz 展示本周 5 个服务的 P95 延迟排名……`。
3. 完整且合法的 `viz` 代码块会在消息中直接变成图表；生成过程中先显示原生代码块，闭合后替换为图表。
4. 任何 Agent 只要输出合法 `viz` 代码块也会被渲染。没有插件的客户端（或非法 DSL）会回退显示原始 JSON。
5. **思考强度**沿用 OpenCode 原生变体选择：新建会话在默认模型下 Chat 页脚会显示 `Chat · … · high`；`Ctrl+T` 循环变体，`/variants`（别名 `/thinking`、`/effort`）打开选择器。如果某个历史会话的页脚暂时没有变体后缀，按一次 `Ctrl+T` 选择强度后即会显示（这是 OpenCode 只在已选变体时显示徽标的会话状态，不是 Chat 插件缺失）。

服务端只注册 Agent，不要求先生成一次再回调工具；如果之后多模型实测发现 DSL 合法率不足，再按需求文档补充按需校验工具。

### LaTeX 行间公式（utftex）

- 提示词只告诉 Chat 可以直接写 LaTeX 行间公式；**公式不放进 `viz` 代码块**。AI 写 `$$...$$` 或 `\[...\]` 即可。
- **内置 utftex，无需系统安装**：插件通过 npm 依赖 `libtexprintf`（1.31，GPL-3.0-or-later，约 150 KB 的 WASM）内置 utftex 渲染器，Linux / macOS / Windows 都能用；进程内同步调用，不依赖系统 `utftex` 二进制。TUI 插件注册 `math` 代码块渲染器，把行间 LaTeX 排成 Unicode 二维公式（分数、根号、上下标、求和、积分等），整条公式使用独立的公式颜色（默认 `accent`，与正文文字色互不影响）。公式块整体按**同一个公共偏移**对齐，保留 utftex 各行的相对缩进，分子/分数线/分母、求和上下限、指数不会各自居中错位。
- 修改默认公式色：在插件配置的 options 里写 `mathColor`，可用语义角色名（`accent`、`warning`、`series-4` 等）、终端色（`ansi:red`、`ansi:bright-blue`、`ansi:0`…`ansi:15`）或 `#rrggbb`：

  ```jsonc
  {
    "plugins": [{ "package": "./.", "options": { "mathColor": "#ffb454" } }]
  }
  ```

- `options.math: false` 可关闭 TUI 的 utftex 公式渲染，回到 OpenCode 原生数学渲染；行内 `$...$` 不拦截。
- 内置渲染器无法加载或公式解析失败时回退显示原始 LaTeX（带提示），不会中断消息；仍可用 `OPENCODE_UTFTEX_BIN`（或 `UTFtex_BIN`）强制改用本机 `utftex` 二进制（此时恢复完整 CLI 行为，含 `-l` 行宽折行）。
- 渲染核心仍复用 `CellBuffer`；Textual 预览台当前不模拟 Markdown 消息，因此公式在 OpenCode TUI 中验证。

### OpenCode Desktop GUI

`package.json` 通过以下导出把 GUI 部分交给 OpenCode Desktop；`opencode.json(c)` 的 `plugins` 条目无需分开配置，Desktop 会自动加载同一个包的 GUI 部分：

```jsonc
{
  "exports": {
    ".": "./src/index.ts",
    "./tui": "./src/tui.ts",
    "./core": "./src/core/index.ts",
    "./gui-experimental": "./gui/plugin.toml"
  }
}
```

- GUI 目录包含 `plugin.toml`（`id = "opencode-visualize"`、`contract = "1.22"`）和由 `pnpm build:gui` 生成的 `init.js`。桌面端只读取 `gui/` 内的文件，所以不要把源码直接放进运行时目录；改完 `src/gui/**` 后重新构建。
- **版本要求：OpenCode Desktop 2.6.7 或更新。** 2.6.6 的 Desktop 还没有把通用 `AddCodeBlock` 接到 Markdown 围栏代码块的渲染路径（2.6.6 只有内置 `ui` fence 走 genui 特殊路径），所以在 2.6.6 中插件能加载、也能通过信任确认，但消息里的 `viz` 块仍会显示为原始 JSON。升级 Desktop 后无需改动插件或重新配置。
- **同一 `viz` 块的差异化呈现**：
  - TUI 保留字符网格、Braille、覆盖率纹理和列宽重排；
  - Desktop 使用原生控件、可选择的文本、明暗主题 token、响应式布局和图片放大查看；
  - 没有 GUI 插件运行时的客户端（例如当前官方 wasm32 Web 端、未安装插件的客户端）继续显示宿主原生的高亮 JSON 代码块。
- **组件映射**：Composition / Bar / Matrix / 横向与纵向 Timeline 用原生布局；Sparkline 与简单均匀折线/函数用 `ui.chart`；复杂 Plot 生成 SVG（轴标签/图例在原生层，刻度和拉丁标注在图内）；`svg` 组件与导入的 `.svg` 经归一化后用 `Images.FromSvg` 渲染。SVG 的画家顺序、显式 `stroke` 颜色、`fill`、文字锚点/大小档位和 `currentColor` 都会被解析成 Desktop 栅格化器可读的具体属性。
- **非拉丁文字**：Desktop 的 SVG 图片栅格化器缺少 CJK/emoji 字形，插件不会把这些字符留在图片里等待变成方框：横向 Timeline 和 Plot 轴标签/图例使用原生文本；Plot 的非拉丁参考线/标注列在图表下方，竖向柱状图的非拉丁类别名按槽位居中对齐在各柱下方（放不下时先倾斜，超长时 CJK 竖排、拉丁转 90°）；`svg` 组件中无法栅格化的标签以原生 “Labels” 标签条显示在图形下方。SVG 图内文字仍建议用短拉丁文字以保留原位标注。
- **SVG `src` 导入**：Desktop 只允许工作区内相对 `.svg` 路径（`diagrams/arch.svg`），异步读取期间先保留原始代码块，完成后自动重绘；绝对路径、越界路径、超大文件与非法 SVG 给出原生错误卡。TUI 的相对/绝对路径行为保持不变。
- **数学**：Desktop 不加载 WebAssembly，`ui.markdown` 也不排版 LaTeX，因此 `viz` 里的 `math` 组件会转成可选择的 Unicode 公式文本；常见符号、上下标、`\frac`、`\sqrt`、`\text`、`\mathbb` 等会转换，未知命令原样保留。宿主消息 Markdown 中的公式不在插件控制范围内。`math` / `mathColor` 仍是 TUI 选项。
- **字体提示**：Desktop 的 SVG 图片栅格化器使用自带字体，可能缺少 CJK 字形；提示词因此建议 SVG 内文字、坐标轴标签/标注尽量使用短的拉丁字符，组件标题、图例和表格等原生 UI 文本不受此限制。
- **构建与检查**：

  ```bash
  pnpm build:gui        # esbuild → gui/init.js（约 160 KiB，提交到仓库）
  pnpm typecheck:gui    # 按 @opencode/plugin/gui-experimental 的 1.22/1.23 声明检查 src/gui/entry.ts
  ```

- **验证状态**：`gui/init.js` 已在模拟 CommonJS 宿主中验证 `AddCodeBlock("viz")` 注册、Memo 版本、流式/错误回退、异步 `src` 加载和主题切换；原生组件、生成 SVG（散点/误差棒/直方图/箱线图/横向时间线）、SVG 归一化和明暗主题已在 OpenCode Desktop 的插件宿主中通过快照实测。**完整打包产物已在 OpenCode Desktop 2.6.7（`opencode-rune 2.6.7`）的围栏代码块回调中实测**：用真实会话里的 `viz` 内容（四维超立方体 SVG 线稿）触发 `AddCodeBlock`，能正确显示图形与 caption。Desktop 2.6.6 不具备该通用代码块回调，升级到 2.6.7 后同一插件无需修改即可生效。

### 和 Mermaid 怎么分工

OpenCode V2 TUI 自带 Mermaid 渲染（flowchart、sequence、state、gantt、gitGraph、timeline 等）。本插件不注册 `mermaid` 代码块渲染器，避免把原生能力顶掉。Chat 的可视化提示词建议：框图、时序图、状态机、甘特图、git graph、事件时间线用 ```` ```mermaid ```` 来强调结构关系；`viz` 用于突出真实定量数据的关键值或模式；简单事实/定义/短列表用文本或表格；几何、物理（如光路/机械）和 3D/立体等示意图建议用 SVG 线框草图，简单电路也可用 Unicode 字符拼在文本块里或使用 SVG；不强制画图、不设数量上限。

> 注：DeepSeek 公开渠道没有唯一的长篇“官方 Chat system prompt”；本项目采用其 Chat 模式的通用助手风格（乐于助人、按用户语言、诚实、Markdown 表达）重写为简洁基础提示，再拼接本插件精简可视化规则，并移除所有 DeepSeek/厂商/模型相关内容。基础提示位于 `src/chat-prompt.ts`，可视化参考拆分为 `src/skills/viz/SKILL.md`、`src/skills/plot/SKILL.md`、`src/skills/minisvg/SKILL.md`（分别作为 `viz` / `plot` / `minisvg` skill 按需加载），可按需修改。

开发时打开调试日志：

```bash
OPENCODE_VISUALIZE_DEBUG=1 opencode
tail -f /tmp/opencode-visualize.log   # register / render 的宽度、耗时来源与回退原因
```

## 架构

```text
LLM
 │  Markdown + ```viz {JSON}```
 ▼
OpenCode Transcript
 ├── 原生 Renderer：显示普通代码块（流式期间 / 无插件 / 非法 JSON 回退）
 ├── TUI Plugin（src/tui.ts）
 │      │  registerCodeBlockRenderer("viz")
 │      ▼
 │   renderViz / Schema Parser（src/core/parse.ts）
 │      │  VizDocument
 │      ├── TUI：组件渲染 → SVG 子集 → Braille/纹理/文字 → CellBuffer
 │      │        ├── OpenTUI Adapter（src/adapters/opentui.ts → StyledText）
 │      │        └── ANSI Adapter（src/ansi/ansi.ts → Textual 预览台）
 │      └── Desktop：src/gui/** → UiNode 树（原生布局 / ui.chart / 生成 SVG / Images.FromSvg）
 └── Desktop GUI Plugin（gui/plugin.toml + gui/init.js → AddCodeBlock("viz")）
```

- `src/core/`：纯 TypeScript，无 OpenCode/OpenTUI/Textual 依赖。语义颜色角色如 `series-0`、`heat-3`、`accent`，不写死颜色。TUI 与 GUI 共享解析/校验与数据模型，但各自决定布局与绘制原语。
- `src/gui/`：Desktop 渲染器，不引入 Node/ANSI 模块。`host.ts` 是 `@opencode/ui` 的最小结构接口（便于在 Node 中测试）；`palette.ts` 把语义角色映射到主题 token 与数据色板，并为 `ansi:*` 提供 GUI 鲜艳终端色板；`plot-svg.ts`/`timeline.ts` 生成自包含 SVG；`svg-normalize.ts` 把终端向 SVG 子集归一化为桌面栅格化器可读的属性（显式重置 dash/marker/opacity 状态，避免桌面栅格化器跨元素继承导致实线变虚线）；`math-unicode.ts` 做无 WebAssembly 的 LaTeX→Unicode 转换；`sources.ts` 负责工作区 SVG 的异步缓存；`entry.ts` 是 `plugin.defineWindow` 入口并用 esbuild 打包到 `gui/init.js`。
- `gui/`：发布用的 `plugin.toml` 与生成产物 `init.js`（不手工编辑）；`scripts/build-gui.mjs` 负责打包并检查 2 MiB 上限。
- `src/ansi/`：三套预览调色板与 ANSI 输出；无颜色模式只保留粗体/弱化/字形。
- `src/adapters/opencode-theme.ts`：把语义角色映射到 OpenCode 当前主题 token（`ResolvedTheme` 的 `hue`、`categorical`、`text.feedback`、`border` 等），缺失时回退到内置调色板。
- `src/tui.ts`：自定义 `VizRenderable`（继承 OpenTUI `TextRenderable`），在 `onResize(width)` 中用真实布局宽度重新渲染。
- `src/index.ts`：调用 `ctx.agent.transform` 注册 `chat` Agent（显示名 **Chat**，`mode: primary`；权限 `question: allow`、`edit: ask`），并用 `ctx.skill.transform` 注册按需加载的 `viz` / `plot` / `minisvg` skill。`agent.system = CHAT_SYSTEM_PROMPT`，由通用 Chat 基础提示（`src/chat-prompt.ts`）拼接精简 `VISUALIZE_INSTRUCTIONS` 组成，覆盖默认编码 Agent 基础提示，同时保留工具与权限。
- `src/chat-prompt.ts`：`CHAT_BASE_INSTRUCTIONS`（通用助手：用户语言、温暖直接、诚实、Markdown、必要时澄清；OpenCode 工作规范：先调查后行动、专用工具优先、遵循 AGENTS.md/skills、逐步验证、尊重权限、不绕过审批；安全与文件边界）+ `CHAT_SYSTEM_PROMPT`。不含 DeepSeek/厂商/模型名称，测试会自动检查。
- `src/skills/viz/SKILL.md`：核心 `viz` skill 参考（基础组件、样式、fill、限制与示例）；`src/skills/plot/SKILL.md` 为 Plot 字段与示例；`src/skills/minisvg/SKILL.md` 为 SVG 子集、样式、语义配色、标签与文件规范。由 `src/index.ts` 在服务端注册，Chat 按需读取。
- `src/core/svg/`：`parse.ts`（严格 XML/SVG 子集与安全过滤）、`path.ts`（路径/弧线展平）、`render.ts`（Braille 线条、纹理填充、原生文字与布局）。
- `src/core/components/timeline.ts`、`bar.ts` 的 waterfall 分支、`plot.ts` 的多类型/误差棒/箱线图/阶梯/对数/参考线实现均复用现有 `CellBuffer`、`BrailleCanvas`、比例尺与主题角色。
- `src/preview/` 与 `preview/`：fixture、SVG 示例、Node worker/CLI、Textual App 与无头冒烟测试。
- `CellStyle.fg/bg` 接受 `ColorToken = ColorRole | "#rrggbb"`；主题角色走现有映射，SVG 直接色在两个适配器中都按十六进制解析。

## 开发与验证

```bash
pnpm typecheck       # TypeScript 严格类型检查（核心、TUI、GUI 纯模块与测试）
pnpm typecheck:gui   # GUI 入口按 @opencode/plugin/gui-experimental 声明检查
pnpm build:gui       # 生成 gui/init.js（提交在仓库中）
pnpm test            # Vitest：TUI 核心、prompt、GUI 节点树、SVG 归一化、LaTeX→Unicode、源码缓存与打包产物宿主加载
pnpm preview:smoke   # Textual 无头冒烟：9 个面板、聚焦、宽度/配色/纯文本、快照、缩放、重载
pnpm check           # 以上全部（含 build:gui）
```

目录：

```text
src/core/        解析、CellBuffer、比例尺、表达式、TUI 组件、文档渲染（含默认样式与 fill 解析）
src/ansi/        调色板与 ANSI 适配
src/adapters/    OpenTUI StyledText 与 OpenCode 主题映射
src/gui/         Desktop GUI 纯渲染器（原生组件、SVG 生成/归一化、Unicode 数学、异步 src 缓存、入口）
gui/             Desktop 插件 manifest 与打包产物 init.js
scripts/         build-gui.mjs（esbuild 打包与大小检查）
src/index.ts     服务端入口（Chat Agent，id chat；注册 viz / plot / minisvg skill 与权限）
src/chat-prompt.ts  Chat 基础提示 + 精简可视化路由拼装
src/skills/viz/SKILL.md  核心 viz skill 参考（按需加载）
src/skills/plot/SKILL.md  Plot skill 字段参考（按需加载）
src/skills/minisvg/SKILL.md  MiniSVG skill 参考（按需加载）
src/tui.ts       TUI 入口（viz 与 math 代码块渲染）
src/preview/     fixtures、worker、CLI
preview/         Textual App、Node worker 客户端、冒烟测试
tests/           Vitest 测试（含 tests/gui.test.ts 与 tests/gui-bundle.test.ts）
tsconfig.gui.json GUI 入口独立类型检查配置
develop/         需求与后续规划
```

## 已知限制

- 本轮已在真实 OpenCode TUI 中用 `--standalone` + DeepSeek 验证 Chat Agent 的默认折线图、瀑布图、时间线、Sparkline 箭头、SVG 构图/高亮、`mini` 热力图、对数坐标/误差棒/参考线，以及 Chat 普通对话；其他模型的新功能表现、共享后台服务下的新 Agent 尚未重测（共享服务的后台进程未继承本地代理环境，测试用 `--standalone` 绕开网络问题）。
- Timeline 与原生 Mermaid 的 timeline/gantt 有部分重叠：提示词优先把事件时间线交给 Mermaid，`viz` 的 Timeline 用于带数值区间、里程碑和事件节点的数据化视图。
- SVG 子集不包含渐变、滤镜、裁剪路径、文本自动换行、`<tspan>`、`<use>`、内部 marker 定义和 CSS；`marker-*` / `data-arrow` 只画固定尺寸的实心箭头。一份 SVG 中不同颜色笔画落在同一字符格时，该格只保留最后绘制笔画的颜色。超出 viewBox 的几何会被画布裁掉。
- 不支持 Error Band、图表内交互 Inspect、专用费曼/电路组件、饼图/环形图与独立三维渲染引擎（按补充设计约定）。
- Matrix 的 `mini` 样式每平方格承载 2 列 × 2 行数据；列标签按列对列在上方，列数很多时会换行，极窄卡片下部分列会带提示地被裁掉。
- `plot` 在显式 `xRange`/`yRange` 下对范围外的折线点直接跳过，不做线段裁剪；误差棒端点会夹在坐标范围内；这避免画出误导性的边界值，但曲线可能在边界处提前断开。
- OpenCode 插件接口仍是较新的 V2 API；当前只针对已实测版本组合声明兼容性，升级 OpenCode 后先跑 `Chat` 冒烟会话。旧会话里选择的 `visualize` Agent 已改名为 `chat`，历史会话可能需要重新选择一次 Chat。
- OpenCode 2.7.0 的本地 TUI 插件加载器（`stage=read`）不解析插件自身 `node_modules` 里的非 peer 裸导入；以本地目录方式安装时，`src/latex/utftex.ts` 需要相对路径导入 `libtexprintf`（全局插件副本已应用该处理；作为 npm 包发布时保持裸导入）。
- **Desktop GUI 限制**：需要 **OpenCode Desktop 2.6.7+**；2.6.6 不会把普通围栏代码块交给第三方 `AddCodeBlock`，因此 `viz` 会保持原始 JSON。OpenCode Desktop 的第三方 GUI 插件 API 仍标记为实验性（当前目标契约 1.22，2.6.7 类型为 1.23；消息内代码块回调由 2.6.7 加入），升级 Desktop 后应先跑 `pnpm typecheck:gui` 并在真实会话验证。Desktop 插件运行时没有 WebAssembly，`ui.markdown` 不渲染 LaTeX，所以 `viz` 内 `math` 只能做 Unicode 近似（矩阵/多行对齐等复杂公式不如 TUI 的 utftex）；不拦截、也不改变宿主自身消息 Markdown 的公式。Desktop 的 SVG 图片栅格化器本身缺少 CJK/emoji 字形，因此 SVG 内的非拉丁文字会被移到图形下方的原生标签条/注释里，而不是保持原位；横向 Timeline 与 Plot 的轴标签/图例已经是原生文本。SVG 内希望原位显示的标签请用拉丁字符。
- GUI 的 `src` 导入缓存不监听工作区文件变更（同一会话内同路径只读一次）；仅支持工作区相对路径；没有导出/保存等写操作。Web/远程手机（wasm32）当前官方不加载第三方 GUI 插件，会回退显示原始 `viz` JSON，这是设计内的降级路径。
- Textual 预览与 OpenCode 使用同一核心和字符布局，但字体渲染、换行细节与主题 token 的最终观感仍以真实 OpenCode TUI 为准。
