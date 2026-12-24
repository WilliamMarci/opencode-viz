declare module "libtexprintf" {
  export interface RenderOptions {
    onError?: (errors: string[]) => void;
    throwOnError?: boolean;
  }

  export interface RenderResult {
    output: string;
    errors: string[];
  }

  export type LatexRenderer = ((latex: string) => RenderResult) & {
    setFontstyle(name: string): void;
  };

  export function createRender(instance: WebAssembly.Instance, options?: RenderOptions): LatexRenderer;
  export function loadInstance(): Promise<WebAssembly.Instance>;
}
