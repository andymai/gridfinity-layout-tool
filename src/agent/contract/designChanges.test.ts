import { describe, expect, it } from 'vitest';
import { formatProposeDesignChanges, proposeDesignChangesData } from './designChanges';

describe('formatProposeDesignChanges', () => {
  const applied = (extra: object): string =>
    formatProposeDesignChanges(
      proposeDesignChangesData.parse({
        outcome: 'applied',
        created: false,
        resized: 0,
        unlinked: 0,
        ...extra,
      }),
      'A scissors box'
    );

  it('tells the model that a new design went into the open design, with no new id', () => {
    const text = applied({ replaced: true, resized: 2, unlinked: 1 });
    expect(text).toContain('into the open design instead of making a new design');
    expect(text).toContain('keeps its name and id');
    expect(text).toContain('no new design id');
    expect(text).toContain('2 linked bins resized to match and 1 could not');
    expect(text).not.toContain('applied the design changes');
  });

  it('keeps the plain wording for a change to the open design', () => {
    expect(applied({})).toContain('The reader applied the design changes ("A scissors box")');
  });

  it('takes replaced only as true', () => {
    const data = { outcome: 'applied', created: false, resized: 0, unlinked: 0 };
    expect(proposeDesignChangesData.safeParse({ ...data, replaced: false }).success).toBe(false);
    expect(proposeDesignChangesData.safeParse({ ...data, replaced: true }).success).toBe(true);
  });
});
