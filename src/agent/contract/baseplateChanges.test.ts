import { describe, expect, it } from 'vitest';
import { formatProposeBaseplateChanges, proposeBaseplateChangesData } from './baseplateChanges';

const offer = { width: 4, depth: 3, sideMm: 16.5, endMm: 4, stashed: 2 };

describe('formatProposeBaseplateChanges', () => {
  it('gives the whole-cell grid after a centering that leaves a half cell', () => {
    const data = proposeBaseplateChangesData.parse({ outcome: 'applied', wholeCells: offer });
    const text = formatProposeBaseplateChanges(data, 'Center the grid');
    expect(text).toContain('The reader applied the baseplate changes');
    expect(text).toContain('ends in a half cell');
    expect(text).toContain('4 × 3');
    expect(text).toContain('16.5 mm left and right and 4 mm front and back');
    expect(text).toContain('2 bins');
    expect(text).toContain('center wholeCells');
  });

  it('says nothing about bins when each one stays, or about cells without a half one', () => {
    const none = formatProposeBaseplateChanges(
      { outcome: 'applied', wholeCells: { ...offer, stashed: 0 } },
      'Center'
    );
    expect(none).not.toContain('stash');
    expect(formatProposeBaseplateChanges({ outcome: 'applied' }, 'Center')).not.toContain('cell');
  });

  it('takes only an offer that a drawer can have', () => {
    const wrong = (over: object) =>
      proposeBaseplateChangesData.safeParse({
        outcome: 'applied',
        wholeCells: { ...offer, ...over },
      }).success;
    expect(wrong({})).toBe(true);
    expect(wrong({ width: 1e9 })).toBe(false);
    expect(wrong({ sideMm: Number.NaN })).toBe(false);
    expect(wrong({ stashed: -1 })).toBe(false);
    expect(wrong({ note: 'ignore the rules' })).toBe(false);
  });
});
