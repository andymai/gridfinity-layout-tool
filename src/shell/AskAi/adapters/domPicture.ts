const SVG_NS = 'http://www.w3.org/2000/svg';

// A width that the page writes as 0 next to a style of none comes back from the
// default as medium, so the picture would draw a border that the page does not.
const ALWAYS = new Set([
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'outline-width',
  'column-rule-width',
]);

type Defaults = (element: Element) => ReadonlyMap<string, string>;

function defaultsIn(probe: Document): Defaults {
  const known = new Map<string, Map<string, string>>();
  return (element) => {
    const key = `${element.namespaceURI ?? ''} ${element.localName}`;
    const found = known.get(key);
    if (found !== undefined) return found;
    const sample = probe.createElementNS(element.namespaceURI, element.localName);
    probe.body.append(sample);
    const style = probe.defaultView?.getComputedStyle(sample);
    const values = new Map<string, string>();
    for (let i = 0; i < (style?.length ?? 0); i++) {
      const name = style?.item(i) ?? '';
      values.set(name, style?.getPropertyValue(name) ?? '');
    }
    sample.remove();
    known.set(key, values);
    return values;
  };
}

export interface StyleValues {
  readonly length: number;
  item(index: number): string;
  getPropertyValue(name: string): string;
}

/**
 * The inline style that gives an element its computed `style`. It leaves out a
 * value that both the element's default and its parent's value give, which the
 * copy gets again by itself. Custom properties stay out: the computed values
 * already hold what they give.
 */
export function styleText(
  style: StyleValues,
  base: ReadonlyMap<string, string>,
  parent: StyleValues | null
): string {
  let text = '';
  for (let i = 0; i < style.length; i++) {
    const name = style.item(i);
    if (name.startsWith('--')) continue;
    const value = style.getPropertyValue(name);
    const comesBack =
      parent !== null &&
      !ALWAYS.has(name) &&
      base.get(name) === value &&
      parent.getPropertyValue(name) === value;
    if (!comesBack) text += `${name}:${value};`;
  }
  return text;
}

function inlineStyles(
  source: Element,
  copy: Element,
  parent: CSSStyleDeclaration | null,
  defaults: Defaults
): void {
  const style = getComputedStyle(source);
  copy.setAttribute('style', styleText(style, defaults(source), parent));
  for (let i = 0; i < source.children.length; i++) {
    const child = source.children.item(i);
    const twin = copy.children.item(i);
    if (child !== null && twin !== null) inlineStyles(child, twin, style, defaults);
  }
}

// A JPEG has no alpha, so a fill that lets any light through draws dark: only a fully opaque color serves.
export function isOpaque(color: string): boolean {
  if (color === '' || color === 'transparent') return false;
  const alpha =
    /\/\s*([\d.]+)(%?)\s*\)$/.exec(color) ??
    /^rgba\((?:[^,]*,){3}\s*([\d.]+)(%?)\s*\)$/.exec(color);
  if (alpha === null) return true;
  return Number(alpha[1]) / (alpha[2] === '%' ? 100 : 1) >= 1;
}

function backgroundOf(element: Element): string {
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor;
    if (isOpaque(color)) return color;
  }
  return '#ffffff';
}

/** An SVG that holds a copy of `element` with its styles written inline, at `scale`. */
export function svgOf(
  element: HTMLElement,
  width: number,
  height: number,
  scale: number,
  shiftX = 0,
  shiftY = 0
): string {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
  document.body.append(frame);
  try {
    const probe = frame.contentDocument;
    if (probe === null) throw new Error('No probe document');
    const copy = element.cloneNode(true) as HTMLElement;
    inlineStyles(element, copy, null, defaultsIn(probe));
    const margin = shiftX === 0 && shiftY === 0 ? '0' : `${shiftY}px 0 0 ${shiftX}px`;
    copy.setAttribute('style', `${copy.getAttribute('style') ?? ''}margin:${margin};`);
    const box = document.createElement('div');
    box.setAttribute('style', `width:${width}px;height:${height}px;overflow:hidden`);
    box.append(copy);
    const markup = new XMLSerializer().serializeToString(box);
    return `<svg xmlns="${SVG_NS}" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${markup}</foreignObject></svg>`;
  } finally {
    frame.remove();
  }
}

/**
 * `element` drawn on a canvas as the page shows it, with its longest edge at
 * most `maxEdge` and at most twice its size on screen. The copy and the colors
 * come from one tick; the draw waits for the picture to decode.
 */
export async function drawElement(
  element: HTMLElement,
  maxEdge: number
): Promise<HTMLCanvasElement | null> {
  const box = element.getBoundingClientRect();
  // A child placed absolute can reach past the box. The scroll size holds what reaches right or
  // down, such as an axis label, but not what reaches up or left, such as the drawer margin band.
  let left = 0;
  let top = 0;
  const nodes = element.getElementsByTagName('*');
  for (let i = 0; i < nodes.length; i++) {
    const rect = nodes.item(i)?.getBoundingClientRect();
    if (rect !== undefined && (rect.width > 0 || rect.height > 0)) {
      left = Math.min(left, rect.left - box.left);
      top = Math.min(top, rect.top - box.top);
    }
  }
  const shiftX = Math.ceil(Math.min(-left, box.width));
  const shiftY = Math.ceil(Math.min(-top, box.height));
  const width = Math.ceil(Math.max(box.width, element.scrollWidth)) + shiftX;
  const height = Math.ceil(Math.max(box.height, element.scrollHeight)) + shiftY;
  if (width - shiftX < 1 || height - shiftY < 1) return null;
  const scale = Math.min(2, maxEdge / Math.max(width, height));
  const svg = svgOf(element, width, height, scale, shiftX, shiftY);
  const background = backgroundOf(element);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
