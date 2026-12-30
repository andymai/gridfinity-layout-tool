// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDesignOrigin, setDesignOrigin } from '@/core/store/designOrigin';
import { useLayoutStore } from '@/core/store/layout';
import { binId, designId, layoutId } from '@/core/types';
import {
  claimLayoutExportOffer,
  countOfferedBins,
  resetLayoutExportOfferForTests,
} from '@/features/bin-designer/utils/layoutExportOffer';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';

const KEY = 'gridfinity-designer-downloaded-bins-v1';

function download(id: string, layout = 'drawer', canShow = true): number {
  const activeLayoutId = layoutId(layout);
  useLayoutStore.setState({
    layout: createTestLayout({ bins: [createTestBin()] }),
    activeLayoutId,
  });
  setDesignOrigin({ layoutId: activeLayoutId, binId: binId('bin'), designId: id });
  const claimed = claimLayoutExportOffer(designId(id), canShow);
  return claimed === null ? 0 : countOfferedBins(claimed, useLayoutStore.getState());
}

describe('claimLayoutExportOffer', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    clearDesignOrigin();
    resetLayoutExportOfferForTests();
  });
  afterEach(() => vi.restoreAllMocks());

  it('starts over for a new layout', () => {
    expect(download('a')).toBe(0);
    expect(download('b', 'shelf')).toBe(0);
    expect(download('c')).toBe(0);
    expect(download('d')).toBe(1);
  });

  it('counts a download that cannot show the offer, and keeps the offer', () => {
    download('a', 'drawer', false);
    expect(download('b', 'drawer', false)).toBe(0);
    expect(download('c')).toBe(1);
  });

  it('counts nothing when the origin is in another layout', () => {
    download('a');
    setDesignOrigin({ layoutId: layoutId('shelf'), binId: binId('bin'), designId: 'b' });
    expect(claimLayoutExportOffer(designId('b'), true)).toBeNull();
    expect(localStorage.getItem(KEY)).toBe('{"layoutId":"drawer","designIds":["a"]}');
  });

  it.each(['{', 'null', '{"layoutId":"drawer"}', '{"layoutId":"drawer","designIds":["x",1]}'])(
    'starts over from the record %s',
    (stored) => {
      localStorage.setItem(KEY, stored);
      expect(download('a')).toBe(0);
      expect(download('b')).toBe(1);
    }
  );

  it.each(['getItem', 'setItem'] as const)('gives no offer when %s is refused', (method) => {
    download('a');
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new Error('denied');
    });
    expect(download('b')).toBe(0);
  });
});
