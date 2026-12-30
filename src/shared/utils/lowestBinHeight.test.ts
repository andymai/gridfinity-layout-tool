import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { designId, heightUnits } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { validateDesignerShare } from '../../../api/_lib/designerValidation.js';
import { registerLinkedSlantResolver } from './linkedDesignFacts';
import type { LinkedSlantFacts } from './linkedDesignFacts';
import { lowestBinHeight } from './lowestBinHeight';

const designs = new Map<string, LinkedSlantFacts>([
  ['spacer', { height: 1 }],
  ['mesh', { itemHeight: 1, blocked: true }],
  ['normal', { height: 3 }],
  ['tall', { height: 6 }],
]);
const lowest = (design: string | undefined, height: number) =>
  lowestBinHeight({
    height: heightUnits(height),
    linkedDesignId: design === undefined ? undefined : designId(design),
  });

describe('lowestBinHeight', () => {
  beforeEach(() => registerLinkedSlantResolver((id) => designs.get(id)));
  afterEach(() => registerLinkedSlantResolver(null));

  it('is 2 for a bin with no design, also for one of 1u', () => {
    expect(lowest(undefined, 3)).toBe(2);
    expect(lowest(undefined, 1)).toBe(2);
  });

  it('is the height of a linked design below 2u, of any kind', () => {
    expect(lowest('spacer', 3)).toBe(1);
    expect(lowest('mesh', 1)).toBe(1);
    expect(lowest('tall', 3)).toBe(2);
  });

  it('is 2 for a bin of 1u that is linked to a normal design, which the account accepts', () => {
    const height = lowest('normal', 1);
    expect(height).toBe(2);
    expect(lowest('tall', 1)).toBe(2);
    const design = { type: 'designer', version: 1, params: { ...DEFAULT_BIN_PARAMS, height } };
    expect(validateDesignerShare(design, 2000)).toMatchObject({ valid: true });
  });

  it('keeps the height of a linked bin whose design this device does not hold', () => {
    expect(lowest('missing', 1)).toBe(1);
    expect(lowest('missing', 5)).toBe(2);
  });
});
