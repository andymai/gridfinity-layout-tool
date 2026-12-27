import { beforeEach, describe, expect, it } from 'vitest';
import { binId, designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_FLOOR_PATTERN_CONFIG,
} from '@/features/bin-designer/constants';
import { loadDesign, saveDesign } from '@/features/bin-designer/storage';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { noteVariantStored, noteResize } from '../domain';
import { withOwnSizes } from './variantSizes';

const PARENT = designId('parent');
const STEP = 7001;
const at = (width: number, more: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width,
  depth: 2,
  height: 3,
  ...more,
});

describe('withOwnSizes', () => {
  let variant: SavedDesign;
  const storedParams = async (id: DesignId) => expectOk(await loadDesign(id)).params;

  beforeEach(async () => {
    resetAllStores();
    const [previous, next] = [at(2), at(3)];
    noteResize(STEP, PARENT, { binId: binId('bin'), previous, next }, new Set([STEP]));
    variant = expectOk(
      await saveDesign({ name: 'Tall', thumbnail: null, exportFileNameConfig: null, params: at(2) })
    );
  });

  it('gives a variant the size that it had on that side of the step', async () => {
    noteVariantStored(STEP, { id: variant.id, binId: binId('bin') }, at(4), at(3));

    const [undone] = await withOwnSizes([variant], { step: STEP, direction: 'undo' });
    expect(undone.params?.width).toBe(4);
    expect((await storedParams(variant.id))?.width).toBe(4);

    const [redone] = await withOwnSizes([undone], { step: STEP, direction: 'redo' });
    expect(redone.params?.width).toBe(3);
    expect((await storedParams(variant.id))?.width).toBe(3);
  });

  it('leaves a variant that the step does not know as its parent made it', async () => {
    const other = expectOk(
      await saveDesign({ name: 'Low', thumbnail: null, exportFileNameConfig: null, params: at(2) })
    );
    expect(await withOwnSizes([other], { step: STEP, direction: 'undo' })).toEqual([other]);
  });

  it('leaves a variant that could not hold its old size any more', async () => {
    noteVariantStored(STEP, { id: variant.id, binId: binId('bin') }, at(17), at(3));
    const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
    const patterned = { ...variant, params: at(2, { floorPattern }) };
    expect(await withOwnSizes([patterned], { step: STEP, direction: 'undo' })).toEqual([patterned]);
    expect((await storedParams(variant.id))?.width).toBe(2);
  });
});
