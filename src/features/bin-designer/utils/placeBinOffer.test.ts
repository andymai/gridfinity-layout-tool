import { beforeEach, describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import {
  claimPlaceBinOffer,
  resetPlaceBinOfferForTests,
} from '@/features/bin-designer/utils/placeBinOffer';

describe('claimPlaceBinOffer', () => {
  beforeEach(resetPlaceBinOfferForTests);

  it('gives the offer one time on a layout with no bins', () => {
    const empty = createTestLayout({ bins: [] });
    expect(claimPlaceBinOffer(empty)).toBe(true);
    expect(claimPlaceBinOffer(empty)).toBe(false);
  });

  it('keeps the offer for later when the layout has a bin, also in the stash', () => {
    const stashed = createTestBin({ layerId: STAGING_ID });
    expect(claimPlaceBinOffer(createTestLayout({ bins: [createTestBin()] }))).toBe(false);
    expect(claimPlaceBinOffer(createTestLayout({ bins: [stashed] }))).toBe(false);
    expect(claimPlaceBinOffer(createTestLayout({ bins: [] }))).toBe(true);
  });
});
