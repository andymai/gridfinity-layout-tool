// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setDesignOrigin } from '@/core/store/designOrigin';
import { useLayoutStore } from '@/core/store/layout';
import { binId, designId, layoutId } from '@/core/types';
import * as offer from '@/features/bin-designer/utils/layoutExportOffer';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';

const openLayout = (id: string, ...designs: string[]): void => {
  const linked = designs.map((design) => createTestBin({ linkedDesignId: designId(design) }));
  const layout = createTestLayout({ bins: [...linked, createTestBin()] });
  useLayoutStore.setState({ layout, activeLayoutId: layoutId(id) });
};
const offersAfter = (id: string, origin = 'drawer'): boolean => {
  setDesignOrigin({ layoutId: layoutId(origin), binId: binId('bin'), designId: id });
  return offer.claimLayoutExportOffer(designId(id)) !== null;
};

beforeEach(() => {
  resetAllStores();
  localStorage.clear();
  offer.resetLayoutExportOfferForTests();
  window.history.replaceState(null, '', '/designer');
  openLayout('drawer', 'left');
});
afterEach(() => vi.restoreAllMocks());

it('comes once, with the second design and not with a second format', () => {
  expect(['a', 'a', 'b', 'c'].map((id) => offersAfter(id))).toEqual([false, false, true, false]);
});

it('stays away when only a bin with no design is left', () => {
  openLayout('drawer', 'a', 'b');
  expect([offersAfter('a'), offersAfter('b')]).toEqual([false, false]);
});

it('starts over for another layout, and ignores a design that came from one', () => {
  offersAfter('a');
  openLayout('shelf', 'left');
  const offers = [offersAfter('b', 'shelf'), offersAfter('c'), offersAfter('d', 'shelf')];
  expect(offers).toEqual([false, false, true]);
});

it('comes on a phone too', () => {
  vi.stubGlobal('innerWidth', 390);
  expect(['a', 'b'].map((id) => offersAfter(id))).toEqual([false, true]);
  vi.unstubAllGlobals();
});

it('waits for a repeated download when the second one ends after the designer closes', () => {
  offersAfter('a');
  window.history.replaceState(null, '', '/');
  expect(offersAfter('b')).toBe(false);
  window.history.replaceState(null, '', '/designer');
  expect(offersAfter('b')).toBe(true);
});

it.each(['{', 'null', '{"layoutId":"drawer"}', '{"layoutId":"drawer","designIds":["x",1]}'])(
  'starts over from the record %s',
  (stored) => {
    localStorage.setItem('gridfinity-designer-downloaded-bins-v1', stored);
    expect([offersAfter('a'), offersAfter('b')]).toEqual([false, true]);
  }
);

it.each(['getItem', 'setItem'] as const)('stays away when %s is refused', (method) => {
  offersAfter('a');
  vi.spyOn(Storage.prototype, method).mockImplementation(() => {
    throw new Error('denied');
  });
  expect(offersAfter('b')).toBe(false);
});
