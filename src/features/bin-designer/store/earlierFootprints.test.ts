import { beforeEach, describe, expect, it } from 'vitest';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '../constants';
import { registerDesign } from './customBinRegistry';
import { earlierFootprints } from './earlierFootprints';

const save = (id: string, width: number, depth: number, height = 3): void => {
  const params = { ...DEFAULT_BIN_PARAMS, width, depth, height };
  registerDesign({ id: designId(id), name: 'Bin', updatedAt: '2026-12-26T00:00:00.000Z', params });
};

describe('earlierFootprints', () => {
  beforeEach(() => localStorage.clear());

  it('gives the footprints before the saved one, the newest first and each once', () => {
    save('grown', 3, 1);
    save('grown', 4, 1);
    save('grown', 3, 1);
    save('grown', 5, 1);

    expect(earlierFootprints('grown')).toEqual([
      { width: 3, depth: 1 },
      { width: 4, depth: 1 },
    ]);
  });

  it('has nothing for a design that kept its footprint', () => {
    save('taller', 3, 1);
    save('taller', 3, 1, 6);

    expect(earlierFootprints('taller')).toEqual([]);
  });
});
