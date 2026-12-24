import { expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import { buildFullParams } from './buildFullParams';
import { plateFootprint } from './plateFootprint';

it('judges a rectangle against the round corners, off the origin with uneven padding', () => {
  const stored = { ...DEFAULT_BASEPLATE_PARAMS, cornerRadius: mm(10), paddingLeft: mm(20) };
  const footprint = plateFootprint(
    buildFullParams(stored, 2, 1, 42, 'end', 'end', undefined, undefined)
  );
  // From -62 to 42, and from -21 to 21.
  expect(footprint(-62, 20, -61, 21)).toBe('outside');
  expect(footprint(-62, 10, -52, 21)).toBe('partial');
  expect(footprint(-52, -21, 32, 21)).toBe('inside');
  expect(footprint(41, -21, 42, -20)).toBe('outside');
  expect(footprint(41, 0, 42, 1)).toBe('inside');
});
