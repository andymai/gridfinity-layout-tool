import { isFractional } from '@/core/constants';
import type { BinParams } from '@/features/bin-designer/types';
import type { SizeRange, SizeRanges } from '@/features/bin-designer/batchExport/sizeSet';

export interface SizeChoice {
  readonly ranges: SizeRanges;
  /** The footprints that the maker clicked. */
  readonly flipped: ReadonlySet<string>;
}

const STARTING_WIDTH = 3;

const footprintRange = (size: number): SizeRange => ({
  from: Math.min(1, size),
  to: Math.max(STARTING_WIDTH, size),
  step: isFractional(size) ? 0.5 : 1,
});

/** A small set around the open design, so the grid shows at once what it does. */
export const startRanges = ({ width, depth, height }: BinParams): SizeRanges => ({
  width: footprintRange(width),
  depth: footprintRange(depth),
  height: { from: height, to: height, step: 1 },
});
