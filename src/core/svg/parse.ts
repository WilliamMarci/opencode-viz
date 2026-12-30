/**
 * A deliberately small, strict SVG/XML parser for schematics. It supports basic
 * shapes, paths, groups, transforms and text — and rejects scripts, styles,
 * external resources, entities and unknown elements before anything is rendered.
 */

export class SvgError extends Error {}

export interface SvgElement {
  tag: string;
  attrs: Record<string, string>;
  children: SvgElement[];
  text: string;
}

export interface SvgDocument {
  root: SvgElement;
  viewBox: [number, number, number, number];
}

const ALLOWED_TAGS = new Set([
  "svg",
  "g",
  "title",
  "desc",
  "path",
  "line",
  "polyline",
  "polygon",
  "rect",
  "circle",
  "ellipse",
  "text",
]);

const MAX_ELEMENTS = 800;
const MAX_SVG_CHARS = 60000;

function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body === "amp") return "&";
    if (body === "lt") return "<";
    if (body === "gt") return ">";
    if (body === "quot") return '"';
    if (body === "apos") return "'";
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const cp = parseInt(body.slice(2), 16);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) return String.fromCodePoint(cp);
    } else if (body.startsWith("#")) {
      const cp = parseInt(body.slice(1), 10);
      if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) return String.fromCodePoint(cp);
    }
    throw new SvgError(`Unsupported XML entity &${body};`);
  });
}

function securityCheck(source: string): void {
  const lower = source.toLowerCase();
  // Namespace declarations are metadata, not fetched resources; standard SVG output
  // commonly includes xmlns="http://www.w3.org/2000/svg".
  const withoutXmlns = lower.replace(/\sxmlns(?::[a-z0-9_.-]+)?\s*=\s*["'][^"']*["']/g, "");
  if (/<!doctype|<!entity|<!element|<!attlist/.test(lower)) throw new SvgError("SVG does not allow DTD / ENTITY declarations");
  if (/<\s*(script|foreignobject|iframe|image|use|style|object|embed|audio|video|link|meta)\b/.test(lower)) {
    throw new SvgError("SVG subset forbids scripts, style sheets, external resources and <use>/<image> elements");
  }
  if (/<[^>]*\son[a-z]+\s*=/.test(lower)) throw new SvgError("SVG does not allow event handler attributes (on*)");
  if (/javascript:|data:|https?:|file:|\/\/[a-z]/i.test(withoutXmlns)) throw new SvgError("SVG does not allow external or data URLs");
  if (/\b(href|xlink:href)\s*=/.test(lower)) throw new SvgError("SVG subset does not allow href / xlink:href references");
  if (/@import|expression\s*\(/.test(lower)) throw new SvgError("SVG does not allow CSS imports or expressions");
}

export function parseSvg(source: string): SvgDocument {
  if (typeof source !== "string" || !source.trim()) throw new SvgError("SVG content is empty");
  if (source.length > MAX_SVG_CHARS) throw new SvgError(`SVG too long (max ${MAX_SVG_CHARS} characters)`);
  securityCheck(source);
  const src = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

  let i = 0;
  const stack: SvgElement[] = [];
  let root: SvgElement | undefined;
  let count = 0;

  const skipUntil = (needle: string, what: string): void => {
    const end = src.indexOf(needle, i);
    if (end === -1) throw new SvgError(`Unclosed ${what}`);
    i = end + needle.length;
  };

  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt === -1) {
      const rest = src.slice(i).trim();
      if (rest && stack.length > 0) stack[stack.length - 1].text += rest;
      break;
    }
    const text = src.slice(i, lt);
    if (text.trim()) {
      if (stack.length === 0) throw new SvgError("Text is not allowed outside the root element");
      stack[stack.length - 1].text += decodeEntities(text);
    }
    i = lt;
    if (src.startsWith("<!--", i)) {
      i += 4;
      skipUntil("-->", "comment");
      continue;
    }
    if (src.startsWith("<?", i)) {
      i += 2;
      skipUntil("?>", "processing instruction");
      continue;
    }
    if (src.startsWith("<![CDATA[", i)) {
      i += 9;
      skipUntil("]]>", "CDATA");
      continue;
    }
    if (src.startsWith("</", i)) {
      const end = src.indexOf(">", i);
      if (end === -1) throw new SvgError("Closing tag is not closed");
      const name = src.slice(i + 2, end).trim();
      const open = stack.pop();
      if (!open || open.tag !== name) throw new SvgError(`Mismatched tag: </${name}>`);
      i = end + 1;
      continue;
    }
    // Opening tag.
    i++;
    const nameMatch = /^[A-Za-z][A-Za-z0-9-]*/.exec(src.slice(i));
    if (!nameMatch) throw new SvgError(`Unrecognized tag at position ${i}`);
    const tag = nameMatch[0];
    i += tag.length;
    if (!ALLOWED_TAGS.has(tag)) throw new SvgError(`SVG subset does not support <${tag}>`);
    const attrs: Record<string, string> = {};
    let selfClosing = false;
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (i >= src.length) throw new SvgError(`Unclosed <${tag}> tag`);
      if (src[i] === ">") {
        i++;
        break;
      }
      if (src.startsWith("/>", i)) {
        selfClosing = true;
        i += 2;
        break;
      }
      const attrMatch = /^([A-Za-z_:][A-Za-z0-9_.:-]*)/.exec(src.slice(i));
      if (!attrMatch) throw new SvgError(`Invalid attribute syntax on <${tag}> at position ${i}`);
      const name = attrMatch[1];
      i += name.length;
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] !== "=") throw new SvgError(`Attribute ${name} is missing "="`);
      i++;
      while (i < src.length && /\s/.test(src[i])) i++;
      const quote = src[i];
      if (quote !== '"' && quote !== "'") throw new SvgError(`Attribute ${name} value must be quoted`);
      const end = src.indexOf(quote, i + 1);
      if (end === -1) throw new SvgError(`Unclosed quote for attribute ${name}`);
      const raw = src.slice(i + 1, end);
      if (raw.includes("<")) throw new SvgError(`Attribute ${name} value cannot contain "<"`);
      attrs[name] = decodeEntities(raw);
      i = end + 1;
      count++;
      if (count > 5000) throw new SvgError("Too many SVG attributes");
    }
    const element: SvgElement = { tag, attrs, children: [], text: "" };
    count++;
    if (count > MAX_ELEMENTS) throw new SvgError(`Too many SVG elements (max ${MAX_ELEMENTS})`);
    if (stack.length > 0) stack[stack.length - 1].children.push(element);
    else if (root) throw new SvgError("SVG must have exactly one root element");
    else root = element;
    if (!selfClosing) {
      if (tag === "title" || tag === "desc") {
        const close = src.indexOf(`</${tag}>`, i);
        if (close === -1) throw new SvgError(`Unclosed <${tag}>`);
        element.text = decodeEntities(src.slice(i, close));
        i = close + tag.length + 3;
      } else {
        stack.push(element);
      }
    }
  }
  if (stack.length > 0) throw new SvgError(`Unclosed <${stack[stack.length - 1].tag}>`);
  if (!root || root.tag !== "svg") throw new SvgError("SVG root element must be <svg>");

  const rootAttrs = root.attrs;
  let viewBox: [number, number, number, number] | undefined;
  if (rootAttrs.viewBox) {
    const nums = rootAttrs.viewBox.trim().split(/[\s,]+/).map(Number);
    if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n)) || nums[2] <= 0 || nums[3] <= 0) {
      throw new SvgError("viewBox must be 4 numbers with positive width and height");
    }
    viewBox = [nums[0], nums[1], nums[2], nums[3]];
  } else {
    const w = Number((rootAttrs.width ?? "").replace(/px$/, ""));
    const h = Number((rootAttrs.height ?? "").replace(/px$/, ""));
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) viewBox = [0, 0, w, h];
  }
  if (!viewBox) throw new SvgError("svg requires viewBox=\"minX minY width height\" (or width and height attributes)");
  return { root, viewBox };
}
