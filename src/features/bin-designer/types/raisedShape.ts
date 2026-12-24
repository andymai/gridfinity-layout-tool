/**
 * Raised shapes: pegs, spines and posts that rise from the floor of a hollow
 * bin. Each is a {@link Cutout} so the cutout editor draws it, with `cutDepth`
 * read as the height above the floor top.
 */

import type { Cutout, CutoutShape } from './cutout';

/**
 * Cap on `BinParams.raisedShapes`. Each element is a boolean fuse into the
 * body, and a repeat multiplies it. Mirrored server-side in
 * `api/_lib/designerValidationConstants.ts`.
 */
export const MAX_RAISED_SHAPES = 64;

/**
 * The cutout shapes that can stand as a raised shape. A mesh imprint, a knife
 * slot and a text element describe a cavity or a caption, not a solid.
 */
export const RAISED_SHAPE_KINDS = [
  'rectangle',
  'circle',
  'path',
  'polygon',
  'slot',
  'trapezoid',
] as const satisfies readonly CutoutShape[];

export type RaisedShapeKind = (typeof RAISED_SHAPE_KINDS)[number];

export function isRaisedShapeKind(shape: CutoutShape): shape is RaisedShapeKind {
  return (RAISED_SHAPE_KINDS as readonly CutoutShape[]).includes(shape);
}

const POCKET_ONLY_KEYS = [
  'cradle',
  'finger',
  'split',
  'openSides',
  'depthMode',
  'floorMm',
] as const satisfies readonly (keyof Cutout)[];

/**
 * The shape without the pocket fields and the label. The raised builder drops
 * them, but the board would still draw them, and a cradle would still square
 * its corners on each edit.
 */
export function asRaisedShape(c: Cutout): Cutout {
  if (c.label === '' && !POCKET_ONLY_KEYS.some((key) => key in c)) return c;
  const {
    cradle: _cradle,
    finger: _finger,
    split: _split,
    openSides: _openSides,
    depthMode: _depthMode,
    floorMm: _floorMm,
    ...rest
  } = c;
  return { ...rest, label: '' };
}
