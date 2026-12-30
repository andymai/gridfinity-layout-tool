import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { binHasText, designHasText, engravedCutoutLabelCount } from './binText';

const withParams = (over: Partial<BinParams>): BinParams => ({ ...DEFAULT_BIN_PARAMS, ...over });

// A fully-typed base so the compiler keeps these inputs honest if binHasText
// grows to read more cutout fields.
const cut = (over: Partial<Cutout>): Cutout => ({
  id: 'c1',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 20,
  depth: 20,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 2,
  label: '',
  groupId: null,
  locked: false,
  hidden: false,
  ...over,
});

describe('binHasText', () => {
  it('is false for a stock bin with no captions', () => {
    expect(binHasText(DEFAULT_BIN_PARAMS)).toBe(false);
  });

  it('is false for whitespace-only text', () => {
    expect(binHasText(withParams({ surfaceText: { lidText: '   ' } }))).toBe(false);
  });

  it('sees lid and wall text', () => {
    expect(binHasText(withParams({ surfaceText: { lidText: 'HELLO' } }))).toBe(true);
    expect(binHasText(withParams({ surfaceText: { walls: { left: 'X' } } }))).toBe(true);
  });

  it('sees compartment tab captions', () => {
    expect(
      binHasText(
        withParams({
          compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['A'] },
        })
      )
    ).toBe(true);
  });

  it('sees spanning-tab row captions', () => {
    expect(
      binHasText(withParams({ label: { ...DEFAULT_BIN_PARAMS.label, rowTexts: ['Row'] } }))
    ).toBe(true);
  });

  it('sees engraved cutout labels but not plain cavity names', () => {
    expect(binHasText(withParams({ cutouts: [cut({ shape: 'text', label: 'T' })] }))).toBe(true);
    expect(
      binHasText(
        withParams({ cutouts: [cut({ shape: 'circle', engraveLabel: true, label: 'L' })] })
      )
    ).toBe(true);
    // A named cavity that does not engrave is editor metadata, not text.
    expect(
      binHasText(
        withParams({ cutouts: [cut({ shape: 'circle', engraveLabel: false, label: 'name' })] })
      )
    ).toBe(false);
  });

  it('sees per-instance array labels on an engraving cutout', () => {
    expect(
      binHasText(
        withParams({
          cutouts: [
            cut({
              shape: 'circle',
              engraveLabel: true,
              label: '',
              array: { labels: ['', 'A'] } as Cutout['array'],
            }),
          ],
        })
      )
    ).toBe(true);
  });

  it('sees a label on a swappable plate, which the typography settings also style', () => {
    expect(
      binHasText(
        withParams({ cutouts: [cut({ engraveLabel: true, labelMode: 'socket', label: 'P' })] })
      )
    ).toBe(true);
  });

  it('sees the text on the wide plate of a low front', () => {
    const front = (text: string): BinParams =>
      withParams({
        height: 6,
        lowFront: { side: 'front', heightMm: 13, angleDeg: 45, label: { plates: 'wide', text } },
      });
    expect(binHasText(front('Screws'))).toBe(true);
    expect(binHasText(front(''))).toBe(false);
  });

  it('sees engraved labels on lid cutouts', () => {
    expect(
      binHasText(
        withParams({
          lid: { ...DEFAULT_BIN_PARAMS.lid, cutouts: [cut({ shape: 'text', label: 'X' })] },
        })
      )
    ).toBe(true);
  });
});

describe('engravedCutoutLabelCount', () => {
  it('counts engraving cutouts on the bin and the lid, and skips plain cavities', () => {
    const params = withParams({
      cutouts: [
        cut({ id: 'a', shape: 'text', label: 'T' }),
        cut({ id: 'b', shape: 'circle', engraveLabel: true, label: 'L' }),
        cut({ id: 'c', shape: 'circle', engraveLabel: false, label: 'name' }),
        cut({ id: 'd', shape: 'circle', engraveLabel: true, label: '  ' }),
      ],
      lid: { ...DEFAULT_BIN_PARAMS.lid, cutouts: [cut({ id: 'e', shape: 'text', label: 'X' })] },
    });
    expect(engravedCutoutLabelCount(params)).toBe(3);
    expect(engravedCutoutLabelCount(DEFAULT_BIN_PARAMS)).toBe(0);
  });

  it('skips hidden text cutouts, which build nothing', () => {
    const params = withParams({
      cutouts: [
        cut({ id: 'a', shape: 'text', label: 'T' }),
        cut({ id: 'b', shape: 'text', label: 'H', hidden: true }),
      ],
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        cutouts: [cut({ id: 'c', shape: 'text', label: 'X', hidden: true })],
      },
    });
    expect(engravedCutoutLabelCount(params)).toBe(1);
  });

  it('skips labels that sit on a swappable plate, on the bin and the lid', () => {
    const params = withParams({
      cutouts: [
        cut({ id: 'a', shape: 'circle', engraveLabel: true, label: 'L' }),
        cut({ id: 'b', shape: 'circle', engraveLabel: true, labelMode: 'socket', label: 'P' }),
        cut({ id: 'c', shape: 'text', labelMode: 'socket', label: 'T' }),
      ],
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        cutouts: [cut({ id: 'd', engraveLabel: true, labelMode: 'socket', label: 'X' })],
      },
    });
    expect(engravedCutoutLabelCount(params)).toBe(2);
  });
});

describe('designHasText', () => {
  const tabbed = withParams({ label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } });

  it('counts floor text that takes the label of a linked bin', () => {
    const follows = withParams({ surfaceText: { floorTextFromBin: true } });
    expect(designHasText(follows, ['', 'M3'], undefined)).toBe(true);
    expect(designHasText(follows, [''], undefined)).toBe(false);
  });

  it('counts the caption a blank single tab takes from a linked bin', () => {
    expect(binHasText(tabbed)).toBe(false);
    expect(designHasText(tabbed, ['Bolts'], undefined)).toBe(true);
  });

  it('ignores linked bins with blank labels', () => {
    expect(designHasText(tabbed, ['', '  '], undefined)).toBe(false);
  });

  it('ignores linked labels when the design has no tab to caption', () => {
    expect(designHasText(DEFAULT_BIN_PARAMS, ['Bolts'], undefined)).toBe(false);
  });

  it('sees the design text without linked bins', () => {
    const captioned = withParams({
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['A'] },
    });
    expect(designHasText(captioned, [], undefined)).toBe(true);
  });
});
