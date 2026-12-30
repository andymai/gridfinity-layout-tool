import type { Bin } from '@/core/types';
import { binId, categoryId, gridUnits, heightUnits, layerId } from '@/core/types';

/**
 * Factory to create test bins with variations.
 * Prevents inline factory duplication across test files.
 *
 * @param overrides - Partial bin to merge with defaults
 * @returns A new Bin object
 *
 * @example
 * const bin = createTestBin({ id: binId('bin-1'), x: gridUnits(3), y: gridUnits(5) });
 * const stagingBin = createTestBin({ layerId: STAGING_ID });
 */
export function createTestBin(overrides: Partial<Bin> = {}): Bin {
  return {
    id: binId('test-bin'),
    layerId: layerId('layer1'),
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    height: heightUnits(3),
    category: categoryId('cat1'),
    label: '',
    notes: '',
    ...overrides,
  };
}
