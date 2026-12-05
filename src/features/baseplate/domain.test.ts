import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import { createTestLayout } from '@/test/testUtils';
import { splitDefaultBaseplate, splitLayoutBaseplate } from './domain';

describe('splitDefaultBaseplate', () => {
  it('keeps a plate that fits the bed whole, and splits one that does not', () => {
    expect(splitDefaultBaseplate({ width: 5, depth: 5 }, { width: 256, depth: 256 }).isSplit).toBe(
      false
    );
    const split = splitDefaultBaseplate({ width: 10, depth: 8 }, { width: 256, depth: 256 });
    expect(split.isSplit).toBe(true);
    expect(split.pieces.reduce((sum, piece) => sum + piece.widthUnits * piece.depthUnits, 0)).toBe(
      80
    );
  });
});

describe('splitLayoutBaseplate', () => {
  const layout = createTestLayout({ printBedSize: mm(256) });
  const sized = { ...layout, drawer: { ...layout.drawer, width: 6, depth: 6 } } as typeof layout;

  it('splits a default plate as splitDefaultBaseplate does', () => {
    expect(splitLayoutBaseplate(sized).pieces).toEqual(
      splitDefaultBaseplate({ width: 6, depth: 6 }, { width: 256, depth: 256 }).pieces
    );
  });

  it('follows the print bed and the padding of the layout', () => {
    expect(splitLayoutBaseplate(sized).isSplit).toBe(false);
    expect(splitLayoutBaseplate({ ...sized, printBedDepth: mm(180) }).isSplit).toBe(true);
    const padded = {
      ...sized,
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(30) },
    };
    expect(splitLayoutBaseplate(padded).isSplit).toBe(true);
  });
});
