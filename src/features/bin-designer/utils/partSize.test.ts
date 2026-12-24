import { describe, expect, it } from 'vitest';
import type { CompartmentConfig } from '@/features/bin-designer/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { planCompartmentResize } from './compartmentResize';
import { partSize } from './partSize';

const MERGED = { cols: 3, rows: 2, cells: [0, 1, 2, 0, 3, 4] };
const bin = (own: Partial<CompartmentConfig>) => ({
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 2,
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, ...own },
});

function rangeOf(own: Partial<CompartmentConfig>, key: string) {
  const params = bin(own);
  const size = partSize(params, key);
  if (!size) throw new Error(`no size for ${key}`);
  return size.axes.map((axis) =>
    planCompartmentResize(
      params.compartments,
      size.compartmentId,
      axis,
      dividedInterior(params),
      size.walls
    )
  );
}

describe('partSize', () => {
  it('gives a compartment both of its sizes', () => {
    expect(partSize(bin(MERGED), 'compartment:3')).toMatchObject({
      compartmentId: 3,
      axes: ['width', 'depth'],
    });
  });

  it('gives a divider the one size that moves it, and lets no other divider move', () => {
    expect(partSize(bin(MERGED), 'divider:y:2:0')).toMatchObject({
      compartmentId: 1,
      axes: ['width'],
      walls: [{ compartmentA: 1, compartmentB: 2 }],
    });
    expect(partSize(bin(MERGED), 'divider:x:1:2')).toMatchObject({
      compartmentId: 2,
      axes: ['depth'],
    });
    expect(rangeOf(MERGED, 'divider:y:2:0')[0]).toMatchObject({ direction: 1 });
    // Compartment 1 could grow on its other side, where another divider stands.
    expect(rangeOf({ cols: 3, rows: 2, cells: [0, 1, 2, 0, 1, 3] }, 'divider:y:2:0')[0]).toBeNull();
  });

  it('has none for a compartment that is no rectangle', () => {
    const corner = { cols: 2, rows: 2, cells: [0, 0, 0, 1] };
    expect(partSize(bin(corner), 'compartment:0')).toBeNull();
    expect(partSize(bin(corner), 'compartment:1')).not.toBeNull();
  });

  it('knows why a size is locked', () => {
    const locks = (own: Partial<CompartmentConfig>, key: string) => partSize(bin(own), key)?.locks;
    expect(locks(MERGED, 'compartment:0')).toEqual({ width: 'noNeighbor', depth: 'noNeighbor' });
    // The divider in front of it was moved, and ends on the one between 3 and 4.
    const offsets = { offsetStart: 5, offsetEnd: 5 };
    const moved = {
      ...MERGED,
      dividerOverrides: [{ compartmentA: 1, compartmentB: 2, ...offsets }],
    };
    const behind = [...bin(moved).compartments.cells].indexOf(3) % 3;
    expect(rangeOf(moved, `divider:y:${behind + 1}:1`)[0]).toBeNull();
    expect(locks(moved, `divider:y:${behind + 1}:1`)?.width).toBe('dividers');
  });

  it('moves no divider that a label tab hangs on', () => {
    const plain = bin(MERGED);
    const tabbed = { ...plain, label: { ...plain.label, enabled: true } };
    const size = partSize(tabbed, 'compartment:1');
    expect(size?.locks.depth).toBe('labelTabs');
    expect(size?.walls.map(({ axis }) => axis)).not.toContain('horizontal');
    expect(partSize(plain, 'compartment:1')?.walls.map(({ axis }) => axis)).toContain('horizontal');
  });

  it('has none for a part that is no divider or compartment', () => {
    expect(partSize(bin(MERGED), 'wall:front')).toBeNull();
    expect(partSize(bin(MERGED), 'compartment:9')).toBeNull();
    expect(partSize(bin(MERGED), null)).toBeNull();
  });
});
