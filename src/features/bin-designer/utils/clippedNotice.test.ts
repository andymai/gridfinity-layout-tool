import { describe, expect, it } from 'vitest';
import type { TFunction } from '@/i18n';
import { MAX_LID_CUTOUTS, MAX_RAISED_SHAPES } from '@/features/bin-designer/types';
import { clippedNotice, fullNotice } from './clippedNotice';

const t: TFunction = (key, vars) => `${key} ${JSON.stringify(vars)}`;

describe('clippedNotice', () => {
  it('names the cap of the board that clipped the batch', () => {
    expect(clippedNotice(t, 'raised', 1, 3)).toBe(
      `toast.raisedClipped ${JSON.stringify({ added: 1, requested: 3, max: MAX_RAISED_SHAPES })}`
    );
    expect(clippedNotice(t, 'lid', 2, 5)).toBe(
      `toast.cutoutsClipped ${JSON.stringify({ added: 2, requested: 5, max: MAX_LID_CUTOUTS })}`
    );
  });

  it('names the cap of the board that refused one shape', () => {
    expect(fullNotice(t, 'raised')).toBe(
      `binDesigner.raisedShapes.full ${JSON.stringify({ max: MAX_RAISED_SHAPES })}`
    );
    expect(fullNotice(t, 'lid')).toBe(
      `binDesigner.lid.editCutoutsFull ${JSON.stringify({ max: MAX_LID_CUTOUTS })}`
    );
  });
});
