import { footprintRects, placedCellMask, type Footprint } from './binShape';
import { MASK_CELL_SIZE, maskToPolygon } from './cellMask';

export interface BinShapeOutline {
  /** The outline in `viewBox` units (grid units, y down). */
  readonly path: string;
  readonly viewBox: string;
  /** The same outline as fractions of the bin's box, for a `clipPathUnits="objectBoundingBox"` clip. */
  readonly clipPath: string;
  /** The largest rectangle of the shape, in percent of the bin's box, where its label and badges go. */
  readonly content: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  /** `content` as an absolute CSS box. */
  readonly contentBox: {
    readonly position: 'absolute';
    readonly left: string;
    readonly top: string;
    readonly width: string;
    readonly height: string;
  };
}

const outlines = new WeakMap<object, BinShapeOutline>();

/** How a shaped bin draws on the grid, or null for a plain rectangle. */
export function binShapeOutline(bin: Footprint): BinShapeOutline | null {
  const mask = placedCellMask(bin);
  if (!mask) return null;
  const cached = outlines.get(mask);
  if (cached) return cached;
  const w = mask.cols * MASK_CELL_SIZE;
  const d = mask.rows * MASK_CELL_SIZE;
  const loops = maskToPolygon(mask);
  const draw = (sx: number, sy: number): string =>
    loops
      .map(
        (loop) =>
          loop.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x * sx} ${(d - p.y) * sy}`).join(' ') + ' Z'
      )
      .join(' ');

  let largest = { x: 0, y: 0, width: 0, depth: 0 };
  for (const rect of footprintRects({ ...bin, x: 0, y: 0 })) {
    if (rect.width * rect.depth > largest.width * largest.depth) largest = rect;
  }
  const content = {
    left: (largest.x / w) * 100,
    top: ((d - largest.y - largest.depth) / d) * 100,
    width: (largest.width / w) * 100,
    height: (largest.depth / d) * 100,
  };
  const outline: BinShapeOutline = {
    path: draw(1, 1),
    viewBox: `0 0 ${w} ${d}`,
    clipPath: draw(1 / w, 1 / d),
    content,
    contentBox: {
      position: 'absolute',
      left: `${content.left}%`,
      top: `${content.top}%`,
      width: `${content.width}%`,
      height: `${content.height}%`,
    },
  };
  outlines.set(mask, outline);
  return outline;
}
