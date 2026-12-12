import { FIT_EPSILON } from '@/design-system';
import type { SegmentMeasurement } from '@/design-system';

export type ColumnCount = 1 | 2 | 3;

export const COLUMN_CLASS: Record<ColumnCount, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
};

/** The most columns, up to `max`, whose cells each hold the widest label. */
export function fitColumns(
  { cellWidths, available, gap }: Pick<SegmentMeasurement, 'cellWidths' | 'available' | 'gap'>,
  max: ColumnCount
): ColumnCount {
  const widest = Math.max(0, ...cellWidths);
  for (let count = max; count > 1; count--) {
    if (widest <= (available - gap * (count - 1)) / count + FIT_EPSILON) return count;
  }
  return 1;
}
