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

export function nameAfterResize(name: string, from: UnitSize, to: UnitSize): string {
  return name === sizeName(from) ? sizeName(to) : name;
}
