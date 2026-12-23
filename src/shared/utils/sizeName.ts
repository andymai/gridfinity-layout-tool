import { formatDimension } from './validation';

interface UnitSize {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

/** The name of a design made from a bin with no label, such as "2×2×3 Bin". */
export function sizeName({ width, depth, height }: UnitSize): string {
  return `${formatDimension(width)}×${formatDimension(depth)}×${formatDimension(height)} Bin`;
}

/**
 * The name a design has after its size changes. A name that states the old size
 * follows to the new one, and any other name is the user's own and stays.
 */
export function nameAfterResize(name: string, from: UnitSize, to: UnitSize): string {
  return name === sizeName(from) ? sizeName(to) : name;
}
