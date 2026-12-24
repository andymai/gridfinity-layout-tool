import type { BinCellMask, FractionalEdge } from '@/core/types';
import { binShapeOutline } from '@/shared/utils/binShapeOutline';

export interface PlanMapSource {
  readonly grid: {
    readonly width: number;
    readonly depth: number;
    readonly fractionalEdgeX?: FractionalEdge;
    readonly fractionalEdgeY?: FractionalEdge;
  };
  readonly bins: readonly {
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly depth: number;
    readonly layer: number;
    readonly color: string;
    readonly cellMask?: BinCellMask;
    readonly halfTurned?: boolean;
  }[];
}

// Viewbox units per grid unit. A label character is about 0.55 of the font size.
export const CELL = 24;
export const FONT = 8;
const LINE = 10;
const MAX_LINES = 3;

const DARK_TEXT = '#1b1b1f';
const LIGHT_TEXT = '#ffffff';

export interface MapLine {
  readonly text: string;
  /** The middle of the line. */
  readonly y: number;
}

export interface MapBin {
  readonly key: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: string;
  readonly upper: boolean;
  /** The outline of a custom shape, in map units. */
  readonly shape?: string;
  /** The middle of the label: the bin's, or that of the largest rectangle of its shape. */
  readonly cx: number;
  readonly lines: readonly MapLine[];
  readonly textColor: string;
}

export interface PlanMapView {
  readonly width: number;
  readonly height: number;
  readonly columns: readonly number[];
  readonly rows: readonly number[];
  readonly bins: readonly MapBin[];
}

function luminance(hex: string): number | null {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (match === null) return null;
  const value = Number.parseInt(match[1], 16);
  const [r, g, b] = [value >> 16, (value >> 8) & 255, value & 255].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The text color with the higher WCAG contrast on a bin's fill. */
export function labelColor(fill: string): string {
  const fillL = luminance(fill);
  const darkL = luminance(DARK_TEXT);
  if (fillL === null || darkL === null) return DARK_TEXT;
  const onDark = (fillL + 0.05) / (darkL + 0.05);
  const onLight = 1.05 / (fillL + 0.05);
  return onDark >= onLight ? DARK_TEXT : LIGHT_TEXT;
}

const wordsOf = (label: string): string[] => label.split(/\s+/).filter((word) => word !== '');

const cut = (label: string, chars: number): string =>
  chars >= 2 ? `${label.slice(0, chars - 1).trimEnd()}…` : '';

export function fitLabel(label: string, chars: number): string {
  if (label.length <= chars) return label;
  const first = label.split(/\s+/)[0];
  return first.length <= chars ? first : cut(label, chars);
}

export function fitLines(label: string, chars: number, rows: number): string[] {
  const lines: string[] = [];
  for (const word of wordsOf(label)) {
    const joined = `${lines.at(-1) ?? ''} ${word}`;
    if (lines.length > 0 && joined.length <= chars) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  if (lines.length <= rows && lines.every((line) => line.length <= chars)) return lines;
  const one = fitLabel(label, chars);
  return one === '' ? [] : [one];
}

// An outline in grid units from the bin's back-left corner, moved to the bin in the map.
const inMap = (path: string, x: number, y: number): string =>
  path.replace(
    /([ML])([\d.]+) ([\d.]+)/g,
    (_, command: string, px: string, py: string) =>
      `${command}${x + Number(px) * CELL} ${y + Number(py) * CELL}`
  );

// The grid's origin is the front-left corner, so the front of the drawer is at
// the bottom of the map, as in the layout editor. A half unit sits at the end of
// its axis, the back or the right, unless its edge is the start.
export function planMapView(
  plan: PlanMapSource,
  canDraw: (line: string) => boolean = () => true
): PlanMapView {
  const { width, depth } = plan.grid;
  const inside = (size: number, edge: FractionalEdge = 'end'): number[] => {
    const first = edge === 'start' ? size - Math.floor(size) || 1 : 1;
    return Array.from({ length: Math.ceil(size) - 1 }, (_, i) => first + i);
  };
  const labeled = plan.bins
    .map((bin, key) => ({ bin, key }))
    .sort((a, b) => a.bin.layer - b.bin.layer || a.key - b.key)
    .map(({ bin, key }) => {
      const outline = binShapeOutline({ ...bin, x: 0, y: 0 });
      const area = outline?.content ?? { left: 0, top: 0, width: 100, height: 100 };
      const w = (bin.width * area.width) / 100;
      const d = (bin.depth * area.height) / 100;
      const chars = Math.max(0, Math.floor((w * CELL - 4) / (FONT * 0.55)));
      const rows = Math.max(1, Math.min(MAX_LINES, Math.floor((d * CELL - 6) / LINE)));
      const texts = fitLines(bin.label, chars, rows).filter(canDraw);
      return { bin, key, outline, area, chars, texts, name: wordsOf(bin.label).join(' ') };
    });
  const namesOf = new Map<string, Set<string>>();
  for (const { texts, name } of labeled) {
    const shown = texts.join(' ');
    namesOf.set(shown, (namesOf.get(shown) ?? new Set<string>()).add(name));
  }
  return {
    width: width * CELL,
    height: depth * CELL,
    columns: inside(width, plan.grid.fractionalEdgeX).map((x) => x * CELL),
    rows: inside(depth, plan.grid.fractionalEdgeY).map((y) => (depth - y) * CELL),
    bins: labeled.map(({ bin, key, outline, area, chars, texts, name }) => {
      const shown = texts.join(' ');
      // A first word alone can be the whole name of another bin, so the two would read as one thing.
      const clash = shown !== name && (namesOf.get(shown)?.size ?? 0) > 1;
      const kept = clash
        ? [cut(name, chars)].filter((text) => text !== '' && canDraw(text))
        : texts;
      const x = bin.x * CELL;
      const y = (depth - bin.y - bin.depth) * CELL;
      const w = bin.width * CELL;
      const h = bin.depth * CELL;
      const middle = y + (h * (area.top + area.height / 2)) / 100;
      return {
        key,
        x,
        y,
        w,
        h,
        color: bin.color,
        upper: bin.layer > 1,
        ...(outline ? { shape: inMap(outline.path, x, y) } : {}),
        cx: x + (w * (area.left + area.width / 2)) / 100,
        lines: kept.map((text, i) => ({
          text,
          y: middle + (i - (kept.length - 1) / 2) * LINE,
        })),
        textColor: labelColor(bin.color),
      };
    }),
  };
}
