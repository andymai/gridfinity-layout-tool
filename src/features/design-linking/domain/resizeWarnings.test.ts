import { describe, expect, it } from 'vitest';
import type { TFunction } from '@/i18n';
import { cascadeNotice, limitNotice, resizeWarnings } from './resizeWarnings';

const t = ((key: string, params?: object) =>
  [key.split('.').at(-1), ...Object.values(params ?? {})].join(' ')) as TFunction;

describe('what a resize of a design says', () => {
  it('counts the bins that took the size, and names those that did not', () => {
    expect(cascadeNotice({ resized: 3, refused: 0, locked: 0 }, t)).toEqual({
      message: 'cascadedResize 3',
      type: 'success',
      duration: 2000,
    });
    expect(cascadeNotice({ resized: 3, refused: 0, locked: 2 }, t).message).toBe(
      'withExceptions cascadedResize 3 syncSkippedLocked 2'
    );
    expect(cascadeNotice({ resized: 1, refused: 2, locked: 1 }, t)).toMatchObject({
      message: 'withExceptions cascadedResize 1 refusedNoRoom 2',
      type: 'info',
    });
  });

  it('names the limit that a size is past', () => {
    expect(limitNotice('pattern', 'Pens', t).message).toMatch(/^resizePastPatternLimit Pens \d+$/);
    expect(limitNotice('size', 'Pens', t).message).toMatch(/^resizePastSizeLimit Pens \d+ \d+$/);
  });

  it('warns only about what the new size breaks', () => {
    expect(resizeWarnings({}, t)).toEqual([]);
    expect(resizeWarnings({ clippedCutouts: 2, compartmentsTooSmall: true }, t)).toEqual([
      'offBoardWarning 2',
      'compartments',
    ]);
  });
});
