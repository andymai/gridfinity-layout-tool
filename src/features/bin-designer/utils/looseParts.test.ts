import { expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { isLoosePart, looseParts } from './looseParts';
import { binParts } from './partRegions';

const D = DEFAULT_BIN_PARAMS;
const WITH_LID: BinParams = { ...D, lid: { ...D.lid, enabled: true } };
const ON_FEET: BinParams = { ...D, base: { ...D.base, feet: 'detachable' } };

it('has none in a plain bin', () => {
  expect(looseParts(D)).toEqual([]);
  expect(binParts(D).some(({ kind }) => isLoosePart(kind))).toBe(false);
});

it('has each part that is printed apart from the bin', () => {
  expect(looseParts(WITH_LID)).toEqual(['lid']);
  expect(looseParts(ON_FEET)).toEqual(['feet']);
  const slide = { ...D.slide, enabled: true };
  expect(looseParts({ ...D, width: 3, depth: 3, height: 8, slide })).toEqual(['tray']);
});

it('leaves out a part that is on but is not built', () => {
  const noLip = { ...WITH_LID, base: { ...D.base, stackingLip: false } };
  expect(looseParts(noLip)).toEqual([]);
  // Too low for a tray to run in.
  expect(looseParts({ ...D, height: 1, slide: { ...D.slide, enabled: true } })).toEqual([]);
});

it('has none in a slanted bin, which none of them fits', () => {
  const slant = { angleDeg: 15, side: 'back' } as const;
  const base = { ...D.base, stackingLip: false };
  expect(binParts({ ...WITH_LID, base, slant })).toEqual([]);
});
