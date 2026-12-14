import { describe, it, expect } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { shouldOfferPlacingBins } from './placeBinsOffer';

describe('shouldOfferPlacingBins', () => {
  it('offers on a layout with no bins and a plate that follows it', () => {
    const layout = createTestLayout({ baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS } });
    expect(shouldOfferPlacingBins(layout)).toBe(true);
  });

  it('offers when the layout has no plate settings yet', () => {
    expect(shouldOfferPlacingBins(createTestLayout({ baseplateParams: undefined }))).toBe(true);
  });

  it('does not offer once the layout has a bin', () => {
    expect(shouldOfferPlacingBins(createTestLayout({ bins: [createTestBin()] }))).toBe(false);
  });

  it('does not offer for a plate with its own size, which is not the drawer', () => {
    const layout = createTestLayout({
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, syncWithLayout: false },
    });
    expect(shouldOfferPlacingBins(layout)).toBe(false);
  });
});
