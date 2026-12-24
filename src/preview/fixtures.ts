import type { ComponentType, VizComponent } from "../core/types.ts";
import { CUBE_SVG, FEYNMAN_SVG, MECHANICAL_SVG, OPTICS_SVG, PYRAMID_SVG, SPHERE_SVG } from "./svg-fixtures.ts";

export interface StyleVariant {
  style: string;
  name: string;
  tagline: string;
  isDefault?: boolean;
  /** SVG boards carry a complete component instead of a base + style. */
  item?: VizComponent;
}

export interface GalleryChart {
  /** Unique board id; equals the component type for the standard chart types. */
  type: string;
  /** Short label for the preview tabs. */
  short?: string;
  name: string;
  en: string;
  blurb: string;
  /** Component without `style`; the worker injects the selected style. */
  base?: Record<string, unknown>;
  variants: StyleVariant[];
}

// 30 days of next-day retention, drifting down from 34.2% to 27.1% with noise.
const SPARK_VALUES = [
  34.2, 33.8, 34.0, 33.1, 32.7, 33.0, 32.2, 31.8, 32.4, 31.6, 31.1, 31.5, 30.6, 30.2, 30.8, 29.9, 29.4, 29.7, 28.8,
  28.4, 29.0, 28.1, 27.7, 28.2, 27.4, 27.0, 27.6, 26.9, 26.6, 27.1,
];

// Matrices: 6 time bands x 7 days, values roughly 0..100.
const MATRIX_VALUES = [
  [8, 6, 5, 6, 7, 10, 9],
  [14, 12, 11, 13, 15, 18, 16],
  [58, 64, 71, 66, 62, 28, 24],
  [78, 86, 92, 88, 74, 36, 31],
  [66, 72, 80, 76, 68, 48, 42],
  [32, 28, 30, 34, 44, 58, 52],
];

export const GALLERY: GalleryChart[] = [
  {
    type: "composition",
    short: "比例条",
    name: "比例条",
    en: "Composition",
    blurb:
      "默认 minimal：细块分段，百分比标在下方，图例单独放在下面；可用 fill 选择颜色、纹理和粗细。其余样式作为可选项对比。",
    base: {
      type: "composition",
      title: "Edge 流量构成",
      unit: " GB",
      segments: [
        { label: "静态资源", value: 45 },
        { label: "API 网关", value: 25 },
        { label: "流媒体", value: 20 },
        { label: "其他", value: 10 },
      ],
      legend: true,
      showValues: true,
    },
    variants: [
      { style: "minimal", name: "极简 · 默认", tagline: "thin 分段 + 下方百分比 + 独立图例", isDefault: true },
      { style: "line", name: "标尺线", tagline: "带分段界线的细线标尺" },
      { style: "pattern", name: "纹理分段", tagline: "不同密度字形区分分段" },
      { style: "solid", name: "实心分段", tagline: "背景色块，可通过 fill 调整纹理与粗细" },
    ],
  },
  {
    type: "bar",
    short: "条形图",
    name: "横向条形图",
    en: "Bar",
    blurb:
      "默认 minimal：去掉坐标轴，只留标签、柱条和数值。需要坐标轴或其它外观时显式设置 style；fill 可选颜色、纹理与粗细（1–3 行）。",
    base: {
      type: "bar",
      title: "产品线季度收入（万元）",
      labels: ["Q1", "Q2", "Q3", "Q4"],
      series: [
        { name: "产品 A", values: [32, 48, 41, 63] },
        { name: "产品 B", values: [24, 36, 58, 52] },
      ],
      mode: "grouped",
      showValues: true,
    },
    variants: [
      { style: "minimal", name: "极简 · 默认", tagline: "去坐标轴，只留标签、柱条和数据", isDefault: true },
      { style: "solid", name: "实心条", tagline: "经典柱形，带坐标轴和刻度" },
      { style: "shaded", name: "质感条", tagline: "纹理填充，末端用实心格收口" },
      { style: "lollipop", name: "棒棒糖", tagline: "细线加圆点，轻量灵动" },
    ],
  },
  {
    type: "sparkline",
    short: "趋势线",
    name: "微型趋势图",
    en: "Sparkline",
    blurb:
      "默认 classic：增长为绿、负增长为红、持平为强调色，末尾箭头自动随趋势向上/向下。fill.color 设为 gradient 可切换为对称渐变；其他字形样式可选。",
    base: {
      type: "sparkline",
      title: "近 30 天次日留存率",
      label: "留存",
      unit: "%",
      values: SPARK_VALUES,
      showDelta: true,
    },
    variants: [
      { style: "classic", name: "经典方块 · 默认", tagline: "负增长红色 + 向下箭头 ▼", isDefault: true },
      { style: "gradient", name: "对称渐变", tagline: "低端青蓝 ↔ 中性 ↔ 高端琥珀红" },
      { style: "braille", name: "Braille 线", tagline: "点阵连线，更接近折线图" },
      { style: "shades", name: "阴影密度", tagline: "░▒▓█ 四级纹理" },
    ],
  },
  {
    type: "plot",
    short: "坐标图",
    name: "二维坐标图",
    en: "Plot",
    blurb:
      "默认 frame：直角边框、x 轴标签在底部居中、y 轴标签在左上角，竖向网格使用更密的 ┊。支持误差棒、箱线图、阶梯/非等宽直方图、对数轴、参考线与标注。",
    base: {
      type: "plot",
      title: "并发与响应延迟",
      kind: "line",
      xLabel: "并发请求",
      yLabel: "延迟 ms",
      height: 10,
      showLegend: true,
      series: [
        {
          name: "p50",
          points: [
            [1, 30],
            [4, 33],
            [8, 38],
            [16, 46],
            [24, 55],
            [32, 66],
            [40, 78],
            [48, 94],
          ],
        },
        {
          name: "p95",
          points: [
            [1, 55],
            [4, 62],
            [8, 74],
            [16, 96],
            [24, 118],
            [32, 144],
            [40, 172],
            [48, 208],
          ],
        },
      ],
    },
    variants: [
      { style: "frame", name: "直角画框 · 默认", tagline: "直角边框、┊ 竖网格、轴标签贴边归位", isDefault: true },
      { style: "classic", name: "经典坐标", tagline: "点阵网格加双侧坐标轴" },
      { style: "minimal", name: "极简", tagline: "无网格、无纵轴，只留底线" },
      { style: "bold", name: "粗线", tagline: "加粗 Braille 线条与重坐标轴" },
    ],
  },
  {
    type: "matrix",
    short: "热力图",
    name: "矩阵热力图",
    en: "Matrix",
    blurb:
      "每个数据格固定两个字符宽（一个方形）。保留 solid 与 shades；mini 在一个方形里放 2×2 共 4 格 block。底部色条更长。",
    base: {
      type: "matrix",
      title: "一周各时段请求热度",
      rows: ["00–04", "04–08", "08–12", "12–16", "16–20", "20–24"],
      cols: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
      values: MATRIX_VALUES,
      showValues: false,
    },
    variants: [
      { style: "solid", name: "实心方块 · 默认", tagline: "两个字符一个方形，逐行展示", isDefault: true },
      { style: "shades", name: "阴影密度", tagline: "░▒▓█ 四级明暗，每格仍是方形" },
      { style: "mini", name: "Mini Matrix", tagline: "2 字符 = 2×2 四格 block" },
    ],
  },
  {
    type: "timeline",
    short: "时间线",
    name: "时间线",
    en: "Timeline",
    blurb:
      "两种布局：horizontal 用 ━ 画区间、◆ 标里程碑、● / ○ 标事件；vertical 纵向排列事件、里程碑与区间。",
    base: {
      type: "timeline",
      title: "v2 发布计划",
      unit: "d",
      items: [
        { kind: "interval", label: "设计", start: 0, end: 5 },
        { kind: "interval", label: "开发", start: 4, end: 14 },
        { kind: "event", label: "评审", at: 8 },
        { kind: "milestone", label: "Beta", at: 12 },
        { kind: "interval", label: "测试", start: 14, end: 18 },
        { kind: "event", label: "上线", at: 19, hollow: true },
      ],
    },
    variants: [
      { style: "horizontal", name: "横向区间 · 默认", tagline: "━ 区间 / ◆ 里程碑 / ● ○ 事件", isDefault: true },
      { style: "vertical", name: "纵向时间线", tagline: "日程与历史事件，自上而下" },
    ],
  },
  {
    type: "waterfall",
    short: "瀑布图",
    name: "瀑布图",
    en: "Waterfall",
    blurb:
      "Bar 的 waterfall 模式：首尾为总计，中间为正负增量；null 的末尾总计自动按累计值计算。增加用绿色、减少用红色、总计用蓝色。",
    base: {
      type: "bar",
      title: "现金流瀑布（万元）",
      labels: ["期初", "收入", "成本", "税费", "期末"],
      series: [{ name: "现金流", values: [100, 40, -25, -10, null] }],
      mode: "waterfall",
      showValues: true,
    },
    variants: [
      { style: "minimal", name: "极简 · 默认", tagline: "无坐标轴，颜色区分增/减/总计", isDefault: true },
      { style: "solid", name: "实心 + 坐标轴", tagline: "实心柱与数值刻度" },
    ],
  },
  {
    type: "svg-3d",
    short: "SVG 3D",
    name: "SVG 几何示意",
    en: "SVG 3D",
    blurb:
      "同一个 svg 组件由终端 SVG 子集渲染：线框用 2×4 点阵 Braille 像素级绘制（自动修正字符宽高比），填充用密度纹理，文字用带颜色的终端字符。",
    variants: [
      {
        style: "cube",
        name: "立方体",
        tagline: "斜二测线框 + 填充面 + 隐藏虚线",
        isDefault: true,
        item: { type: "svg", title: "立方体", cols: 36, svg: CUBE_SVG },
      },
      {
        style: "pyramid",
        name: "四棱锥",
        tagline: "透视底面、虚线隐藏边与半透明侧面",
        item: { type: "svg", title: "四棱锥", cols: 36, svg: PYRAMID_SVG },
      },
      {
        style: "sphere",
        name: "球体",
        tagline: "圆 + 经纬椭圆 + 填充纹理 + 高光",
        item: { type: "svg", title: "球体", cols: 36, svg: SPHERE_SVG },
      },
    ],
  },
  {
    type: "svg-tech",
    short: "SVG 工程",
    name: "SVG 工程示意",
    en: "SVG schematics",
    blurb:
      "费曼图、光路图、机械结构图都用同一套基础路径/变换/箭头/虚线渲染。直角电路类示意图不推荐用 SVG，交给 AI 直接用 Unicode 制表符或 Mermaid 更合适。",
    variants: [
      {
        style: "feynman",
        name: "费曼图",
        tagline: "费米子线、箭头与光子波浪线",
        isDefault: true,
        item: { type: "svg", title: "费曼图 · e⁻e⁺ → γ → e⁻e⁺", cols: 36, svg: FEYNMAN_SVG },
      },
      {
        style: "optics",
        name: "光路图",
        tagline: "凸透镜、焦点、三条光线与成像箭头",
        item: { type: "svg", title: "凸透镜成像光路", cols: 36, svg: OPTICS_SVG },
      },
      {
        style: "mechanical",
        name: "机械结构图",
        tagline: "杠杆、支点、负载、力与力臂",
        item: { type: "svg", title: "杠杆受力示意", cols: 36, svg: MECHANICAL_SVG },
      },
    ],
  },
];

export function galleryFor(type: string): GalleryChart | undefined {
  return GALLERY.find((chart) => chart.type === type);
}

export function specFor(chart: GalleryChart, variantOrStyle: string | StyleVariant): VizComponent {
  if (typeof variantOrStyle !== "string" && variantOrStyle.item) return variantOrStyle.item;
  const style = typeof variantOrStyle === "string" ? variantOrStyle : variantOrStyle.style;
  return { ...(chart.base as object), style } as VizComponent;
}

/** A small showcase used by docs and OpenCode smoke tests. */
export const SHOWCASE_DOC = {
  v: 1,
  title: "一周交付概览",
  caption: "示例数据，仅用于展示 viz 渲染效果。",
  items: [
    {
      type: "composition",
      title: "精力分配",
      segments: [
        { label: "功能开发", value: 46 },
        { label: "测试与评审", value: 24 },
        { label: "修 bug", value: 20 },
        { label: "会议", value: 10 },
      ],
    },
    {
      type: "sparkline",
      title: "每日完成任务数",
      values: [4, 6, 5, 8, 7, 9, 6, 10, 12, 9, 11, 13, 12, 14],
      showDelta: true,
    },
    {
      type: "bar",
      title: "净现金流（万元）",
      labels: ["1 月", "2 月", "3 月", "4 月", "5 月", "6 月"],
      series: [{ name: "净现金流", values: [32, 18, -12, -26, 9, 41] }],
      mode: "single",
    },
  ],
} satisfies Record<string, unknown>;

export const STANDARD_GALLERY_TYPES = ["composition", "bar", "sparkline", "plot", "matrix", "timeline", "waterfall"] as const;
export const STANDARD_COMPONENT_TYPES: readonly ComponentType[] = ["composition", "bar", "sparkline", "plot", "matrix", "timeline"];
