/**
 * Minimal structural view of the OpenCode Desktop GUI plugin API used by the
 * renderer. Keeping it local lets the pure builders run in Node tests without
 * loading the desktop host. The published desktop types live in
 * `@opencode/plugin/gui-experimental/opencode.d.ts`.
 */

export type GuiSize = number | "full" | `${number}%`;
export type GuiColor = string;
export type GuiWeight = "regular" | "medium" | "semibold" | "bold" | number;
export type GuiAlign = "start" | "center" | "end" | "stretch";
export type GuiJustify = "start" | "center" | "end" | "between";
export type GuiImage = unknown;

/** Opaque node returned by the host's `ui.*` factories. */
export interface GuiNode {
  readonly __guiNode?: unknown;
}

export type GuiChild = GuiNode | string | number | null | undefined | false;

export interface GuiLayoutProps {
  key?: string;
  w?: GuiSize;
  h?: GuiSize;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  pin?: GuiPin;
  hoverGroup?: boolean;
  grow?: number;
  shrink?: boolean;
  pad?: number;
  px?: number;
  py?: number;
  pt?: number;
  pr?: number;
  pb?: number;
  pl?: number;
  m?: number;
  mx?: number;
  my?: number;
  mt?: number;
  mr?: number;
  mb?: number;
  ml?: number;
  opacity?: number;
  role?: string;
  label?: string;
  help?: string;
  helpSide?: "top" | "bottom" | "left" | "right";
  helpOpen?: boolean;
  gap?: number;
  align?: GuiAlign;
  justify?: GuiJustify;
  wrap?: boolean;
  fill?: GuiColor;
  hover?: GuiColor;
  press?: GuiColor;
  radius?: number;
  border?: GuiColor;
  borderWidth?: number;
  cursor?: string;
  /** Visual rotation in degrees (does not change layout bounds). */
  rotate?: number;
  /** Transform origin in normalized coordinates; defaults to the node centre. */
  origin?: { x: number; y: number };
  onPress?: (event: unknown) => void;
  scrollX?: boolean;
  scrollY?: boolean;
  aspect?: number;
}

export interface GuiIconProps extends GuiLayoutProps {
  name?: string;
  size?: number;
  color?: GuiColor;
}

export interface GuiTextProps extends GuiLayoutProps {
  size?: number;
  weight?: GuiWeight;
  lineHeight?: number;
  color?: GuiColor;
  mono?: boolean;
  tabular?: boolean;
  wrap?: boolean;
  noWrap?: boolean;
  truncate?: boolean;
  selectable?: boolean;
  textAlign?: "start" | "center" | "end";
  maxLines?: number;
}

export interface GuiRichSegment {
  text: string | number;
  color?: GuiColor;
  bold?: boolean;
  weight?: GuiWeight;
  italic?: boolean;
  mono?: boolean;
  size?: number;
}

export type GuiRichItem = string | number | GuiRichSegment | false | null | undefined;

export interface GuiChartSeries {
  name?: string;
  values: number[];
  color?: GuiColor;
}

export interface GuiChartProps extends GuiLayoutProps {
  kind: "line" | "bar" | "sparkline";
  labels?: string[];
  series: GuiChartSeries[];
  range?: number[];
  horizontal?: boolean;
  height?: number;
}

export interface GuiImageProps extends GuiLayoutProps {
  image?: GuiImage;
  src?: string;
  fit?: "contain" | "cover" | "fill";
  preview?: boolean;
  placeholder?: GuiColor;
}

export interface GuiCodeProps extends GuiLayoutProps {
  content: string;
  language?: string;
  wrap?: boolean;
  lineNumbers?: boolean;
  maxLines?: number;
}

export interface GuiMarkdownProps extends GuiLayoutProps {
  source: string;
  size?: number;
  selectable?: boolean;
  streaming?: boolean;
}

/** The subset of `@opencode/ui` the GUI renderer calls. */
export interface GuiPin {
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
}

export interface GuiIconButtonProps extends GuiLayoutProps {
  icon: string;
  label?: string;
  help?: string;
  helpSide?: "top" | "bottom" | "left" | "right";
  helpOpen?: boolean;
  variant?: string;
  size?: "small" | "normal" | "large";
  disabled?: boolean;
  onPress?: (event: unknown) => void;
}

export interface GuiUi {
  box(props?: GuiLayoutProps, children?: GuiChild[]): GuiNode;
  row(props?: GuiLayoutProps, children?: GuiChild[]): GuiNode;
  col(props?: GuiLayoutProps, children?: GuiChild[]): GuiNode;
  text(content: string | number, props?: GuiTextProps): GuiNode;
  rich(items: GuiRichItem[], props?: GuiTextProps): GuiNode;
  chart(props: GuiChartProps): GuiNode;
  image(props: GuiImageProps): GuiNode;
  icon?(name: string, props?: GuiIconProps): GuiNode;
  iconButton?(props: GuiIconButtonProps): GuiNode;
  code(props: GuiCodeProps): GuiNode;
  markdown(props: GuiMarkdownProps): GuiNode;
  divider(props?: GuiLayoutProps): GuiNode;
}

export interface GuiView {
  readonly dark: boolean;
  Memo(key: string, version: string, build: () => GuiNode | null | undefined): GuiNode | null;
}

export interface GuiImageService {
  FromSvg(svg: string): GuiImage | null | undefined;
  Release(image: unknown): void;
}

export interface GuiPalette {
  [role: string]: string;
}

export interface GuiKit {
  ui: GuiUi;
  palette: GuiPalette;
  /** Returns a cached host image for an SVG document, or null when unavailable. */
  imageForSvg?: (svg: string) => GuiImage | null | undefined;
  /** Copies the resolved SVG source path for imported SVG blocks. */
  copySvgPath?: (src: string) => void;
}
