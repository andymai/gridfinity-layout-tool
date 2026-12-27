import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { binId, designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_FLOOR_PATTERN_CONFIG,
} from '@/features/bin-designer/constants';
import { loadDesign, saveDesign, updateDesignParams } from '@/features/bin-designer/storage';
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
  const UNDO = { step: STEP, direction: 'undo' } as const;
  const written = (variants: readonly SavedDesign[], width = 3) => ({
    variants,
    variantsBefore: new Map(variants.map((each) => [each.id, at(width)])),
    variantsFailed: [],
  });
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

    const [undone] = (await withOwnSizes(written([variant]), UNDO)).variants;
    expect(undone.params?.width).toBe(4);
    expect((await storedParams(variant.id))?.width).toBe(4);

    const again = { step: STEP, direction: 'redo' } as const;
    const [redone] = (await withOwnSizes(written([undone], 4), again)).variants;
    expect(redone.params?.width).toBe(3);
    expect((await storedParams(variant.id))?.width).toBe(3);
  });

  it('leaves a variant that the step does not know as its parent made it', async () => {
    const other = expectOk(
      await saveDesign({ name: 'Low', thumbnail: null, exportFileNameConfig: null, params: at(2) })
    );
    expect((await withOwnSizes(written([other]), UNDO)).variants).toEqual([other]);
  });

  it('keeps the size from before the undo when the old one does not fit any more', async () => {
    noteVariantStored(STEP, { id: variant.id, binId: binId('bin') }, at(17), at(3));
    const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
    const patterned = expectOk(await updateDesignParams(variant.id, at(2, { floorPattern })));
    const variantsBefore = new Map([[variant.id, at(3, { floorPattern })]]);

    const { variants } = await withOwnSizes(
      { variants: [patterned], variantsBefore, variantsFailed: [] },
      UNDO
    );
    expect(variants[0].params?.width).toBe(3);
    expect((await storedParams(variant.id))?.width).toBe(3);
  });

  it('names a variant that its parent could not write, or that cannot be read again', async () => {
    noteVariantStored(STEP, { id: variant.id, binId: binId('bin') }, at(4), at(3));
    expectOk(await updateDesignParams(variant.id, at(2, { height: 6 })));
    const missed = designId('missed');
    const { get } = IDBObjectStore.prototype;
    let reads = 0;
    const failing = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (
      this: IDBObjectStore,
      key: IDBValidKey | IDBKeyRange
    ) {
      if (key === variant.id && (reads += 1) > 1) throw new DOMException('gone', 'UnknownError');
      return get.call(this, key);
    });
    onTestFinished(() => failing.mockRestore());

    const { variants, failed } = await withOwnSizes(
      { ...written([variant]), variantsFailed: [missed] },
      UNDO
    );
    expect(failed).toEqual([missed, variant.id]);
    expect(variants).toEqual([variant]);
  });

  it('gives its own size to an edit of the variant that was stored since its parent wrote it', async () => {
    noteVariantStored(STEP, { id: variant.id, binId: binId('bin') }, at(4), at(3));
    expectOk(await updateDesignParams(variant.id, at(2, { height: 6 })));

    const { variants, failed } = await withOwnSizes(written([variant]), UNDO);
    expect(variants).toMatchObject([{ params: { width: 4, height: 6 } }]);
    expect(failed).toEqual([]);
    expect(await storedParams(variant.id)).toMatchObject({ width: 4, height: 6 });
  });

  it('leaves an edit as it is when its own size does not fit that one', async () => {
    noteVariantStored(STEP, { id: variant.id, binId: binId('bin') }, at(17), at(3));
    const floorPattern = { ...DEFAULT_FLOOR_PATTERN_CONFIG, enabled: true };
    const edited = expectOk(await updateDesignParams(variant.id, at(2, { floorPattern })));

    const { variants, failed } = await withOwnSizes(written([variant]), UNDO);
    expect(variants).toEqual([edited]);
    expect(failed).toEqual([]);
    expect((await storedParams(variant.id))?.width).toBe(2);
  });

  it('keeps a width that the variant claimed since, which changes no setting', async () => {
    noteVariantStored(STEP, { id: variant.id, binId: binId('bin') }, at(4), at(3));
    const claimed = { ...variant, overrides: { dimensions: { width: 2 } } };
    expectOk(await saveDesign(claimed));

    await withOwnSizes(written([variant]), UNDO);
    expect(await storedParams(variant.id)).toMatchObject({ width: 2 });
  });
});
