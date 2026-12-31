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

  describe('the facts of the applied plate', () => {
    const was = { widthMm: 252, depthMm: 168, pieces: 1, rails: 0 };
    const textOf = (plate?: object) =>
      formatProposeBaseplateChanges(
        proposeBaseplateChangesData.parse({ outcome: 'applied', ...(plate && { plate }) }),
        'Change it'
      );

    it('gives the new and the old size, and the new and the old number of pieces', () => {
      const text = textOf({ before: was, after: { ...was, widthMm: 262, pieces: 2 } });
      expect(text).toContain(
        'The plate is now 262 × 168 mm, and before the change it was 252 × 168 mm.'
      );
      expect(text).toContain(
        'On this print bed it now has 2 pieces to print, and before the change it had 1 piece.'
      );
    });

    it('says that the size and the pieces did not change', () => {
      const text = textOf({ before: was, after: was });
      expect(text).toContain('The width and depth of the plate did not change: 252 × 168 mm.');
      expect(text).toContain('The number of pieces to print did not change: 1 piece.');
      expect(text).not.toContain('magnet');
      expect(text).not.toContain('whole cells');
    });

    it('counts detached margin rails apart from the pieces', () => {
      expect(textOf({ before: was, after: { ...was, rails: 4 } })).toContain(
        'it now has 1 piece and 4 detached margin rails to print, and before the change it had 1 piece.'
      );
    });

    it('says where the magnet holes are', () => {
      expect(textOf({ before: was, after: was, cornerMagnets: true })).toContain(
        'Every whole pocket now has a magnet hole in each corner.'
      );
    });

    it('says that whole cells only does nothing on a plate with no shape', () => {
      const text = textOf({ before: was, after: was, wholeCellsIdle: true });
      expect(text).toContain('wholeCellsOnly changes nothing on this plate now');
      expect(text).toContain(
        'It drops the pockets that a drawer shape or a large corner radius cuts, and it does nothing to half cells.'
      );
    });

    it('takes a result without them, and sends the text of today', () => {
      expect(textOf()).toBe(
        'The reader applied the baseplate changes ("Change it"). One Undo in the app reverts all of them.'
      );
      expect(
        formatProposeBaseplateChanges(
          { outcome: 'refused', path: null, reason: 'No.' },
          'Change it'
        )
      ).toBe(
        'The app refused the changes: "No.". Nothing changed. Fix the changes and call propose_baseplate_changes again, or tell the reader what stops them.'
      );
    });
  });
});
