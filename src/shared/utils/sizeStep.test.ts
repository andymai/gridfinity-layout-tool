import { describe, expect, it } from 'vitest';
import { sizeStepSizes } from './sizeStep';

const fixed = (fixedSize: number, minFontSize: number) =>
  ({ sizeMode: 'fixed', fixedSize, minFontSize }) as const;

describe('sizeStepSizes', () => {
  it('grows the fixed size, and the smallest size up to the tightest room, to a tenth of a millimetre below it', () => {
    expect(sizeStepSizes(fixed(6, 3), 9, 12)).toEqual({ fixedSize: 9, minFontSize: 9 });
    expect(sizeStepSizes(fixed(6, 3), 9, 4.86)).toEqual({ fixedSize: 9, minFontSize: 4.8 });
  });

  it('never lowers the smallest size', () => {
    expect(sizeStepSizes(fixed(6, 5), 9, undefined)).toEqual({ fixedSize: 9, minFontSize: 5 });
    expect(sizeStepSizes(fixed(6, 5), 9, 4)).toEqual({ fixedSize: 9, minFontSize: 5 });
  });

  it('grows a fixed size under the smallest size only to a room under the smallest size', () => {
    expect(sizeStepSizes(fixed(3, 5), 7.5, 4)).toEqual({ fixedSize: 4, minFontSize: 5 });
    expect(sizeStepSizes(fixed(4.5, 5), 7.5, 4.2)).toEqual({ fixedSize: 4.5, minFontSize: 5 });
    expect(sizeStepSizes(fixed(3, 5), 7.5, 6)).toEqual({ fixedSize: 7.5, minFontSize: 6 });
  });

  it('grows an auto-sized style in full, because its fixed size is not in use', () => {
    const auto = { sizeMode: 'auto', fixedSize: 3, minFontSize: 5 } as const;
    expect(sizeStepSizes(auto, 7.5, 4)).toEqual({ fixedSize: 7.5, minFontSize: 5 });
  });
});
