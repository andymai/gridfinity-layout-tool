import { describe, expect, it } from 'vitest';
import {
  formatProposeDesignChanges,
  proposeDesignChangesData,
  proposeDesignChangesInput,
} from './designChanges';

describe('a pack', () => {
  const input = { summary: 'Pack the pockets', target: 'open', set: [], pack: {} };

  it('needs no setting beside it, and takes no size', () => {
    expect(proposeDesignChangesInput.safeParse(input).success).toBe(true);
    expect(proposeDesignChangesInput.safeParse({ ...input, pack: undefined }).success).toBe(false);
    for (const path of ['width', 'depth']) {
      const sized = { ...input, set: [{ path, value: 3 }] };
      expect(proposeDesignChangesInput.safeParse(sized).error?.issues[0].path).toEqual(['set', 0]);
    }
    for (const pack of [null, true, { turn: 'yes' }, { gap: 1e9 }]) {
      expect(proposeDesignChangesInput.safeParse({ ...input, pack }).success).toBe(false);
    }
  });

  it('tells the model the size before and after, or that the bin kept it', () => {
    const packed = (to: { width: number; depth: number }): string =>
      formatProposeDesignChanges(
        proposeDesignChangesData.parse({
          outcome: 'applied',
          created: false,
          resized: 0,
          unlinked: 0,
          pockets: { added: 0, changed: 2, removed: 0 },
          packed: { from: { width: 4, depth: 3 }, to },
          findings: [],
        }),
        'Pack the pockets'
      );
    expect(packed({ width: 1, depth: 2 })).toContain('from 4 x 3 to 1 x 2 grid units');
    expect(packed({ width: 4, depth: 3 })).toContain('kept its size of 4 x 3 grid units');
  });
});

describe('raised shapes in a design change', () => {
  const peg = { shape: 'circle', x: 5, y: 5, width: 10, depth: 10 };
  const input = {
    summary: 'Add a peg',
    target: 'open',
    set: [],
    raised: [{ path: 'new.1', value: peg }],
  };

  it('go with settings and compartments, and not with pockets or a pack', () => {
    const settings = {
      set: [{ path: 'height', value: 8 }],
      compartmentSizes: { columns: [null, null], rows: [null] },
    };
    expect(proposeDesignChangesInput.safeParse(input).success).toBe(true);
    expect(proposeDesignChangesInput.safeParse({ ...input, ...settings }).success).toBe(true);
    for (const solid of [{ pack: {} }, { pockets: [{ path: 'p1.x', value: 3 }] }]) {
      const refused = proposeDesignChangesInput.safeParse({ ...input, ...solid });
      expect(refused.error?.issues[0].path).toEqual(['raised']);
    }
    for (const raised of [[], null, 'all', [{ path: 'new.1' }]]) {
      expect(proposeDesignChangesInput.safeParse({ ...input, raised }).success).toBe(false);
    }
  });

  it('tells the model what the Apply did with them', () => {
    const data = proposeDesignChangesData.parse({
      outcome: 'applied',
      created: false,
      resized: 0,
      unlinked: 0,
      raised: { added: 4, changed: 0, removed: 1 },
      findings: [],
    });
    expect(formatProposeDesignChanges(data, 'Add pegs')).toContain(
      'The same Apply added 4, changed 0 and removed 1 raised shapes.'
    );
  });
});

describe('compartment merges', () => {
  const FRONT_LEFT = { firstColumn: 1, lastColumn: 2, firstRow: 1, lastRow: 1 };
  const issue = (compartmentMerges: unknown): PropertyKey[] | undefined =>
    proposeDesignChangesInput.safeParse({
      summary: 'Merge',
      target: 'open',
      set: [],
      compartmentMerges,
    }).error?.issues[0].path;

  it('needs no setting beside it, and bounds the groups and their places', () => {
    expect(issue([FRONT_LEFT])).toBeUndefined();
    expect(issue(new Array(72).fill(FRONT_LEFT))).toBeUndefined();
    for (const groups of [[], new Array(73).fill(FRONT_LEFT), null, 'all', {}]) {
      expect(issue(groups)).toEqual(['compartmentMerges']);
    }
    for (const lastColumn of [0, 13, 1.5, -1, 1e9, Number.NaN, '2', null, undefined]) {
      expect(issue([{ ...FRONT_LEFT, lastColumn }])).toEqual([
        'compartmentMerges',
        0,
        'lastColumn',
      ]);
    }
    expect(issue([{ ...FRONT_LEFT, cells: [0, 1] }])).toEqual(['compartmentMerges', 0]);
  });
});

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

  it('names the size before and after of a bin that grew for a tool set', () => {
    const from = { width: 2, depth: 1, height: 3 };
    const plain = applied({});
    expect(applied({ grown: { from, to: { width: 4, depth: 3, height: 3 } } })).toBe(
      `${plain} The tool set did not fit, so the app made the bin bigger: from 2 x 1 to 4 x 3 grid units.`
    );
    expect(applied({ grown: { from, to: { width: 4, depth: 3, height: 5 } } })).toBe(
      `${plain} The tool set did not fit, so the app made the bin bigger: from 2 x 1 to 4 x 3 grid units, and from 3 to 5 height units.`
    );
    expect(applied({ grown: { from, to: { ...from, height: 5 } } })).toBe(
      `${plain} The tool set did not fit, so the app made the bin bigger: from 3 to 5 height units.`
    );
    const replaced = { replaced: true, grown: { from, to: { width: 4, depth: 3, height: 3 } } };
    expect(applied(replaced)).toContain('made the proposed bin bigger: from 2 x 1 to 4 x 3');
  });

  it('names the settings that moved beside the asked ones, and how many more', () => {
    const plain = applied({});
    const alsoChanged = [
      { path: 'compartments.cols', from: 3, to: 1 },
      { path: 'label.text', from: 'Say "hi"', to: null },
      { path: 'label.enabled', from: true, to: false },
      { path: 'walls.front' },
    ];
    const list =
      '"compartments.cols" from 3 to 1, "label.text" from "Say \\"hi\\"" to null, "label.enabled" from true to false, "walls.front"';
    const sentence = ' These settings, which the call did not name, changed with it: ';
    expect(applied({ alsoChanged })).toBe(`${plain}${sentence}${list}.`);
    expect(applied({ alsoChanged, moreChanged: 3 })).toBe(
      `${plain}${sentence}${list}, and 3 more settings.`
    );
    expect(applied({ alsoChanged, moreChanged: 1 })).toContain(', and 1 more setting.');
    expect(plain).not.toContain('did not name');
    expect(applied({ alsoChanged: [] })).toBe(plain);
  });

  it('takes at most 12 moved settings, with short plain values only', () => {
    const takes = (alsoChanged: unknown): boolean =>
      proposeDesignChangesData.safeParse({
        outcome: 'applied',
        created: false,
        resized: 0,
        unlinked: 0,
        alsoChanged,
      }).success;
    const entries = (length: number) => Array.from({ length }, () => ({ path: 'height' }));
    expect(takes(undefined)).toBe(true);
    expect(takes(entries(12))).toBe(true);
    expect(takes(entries(13))).toBe(false);
    expect(takes([{ path: 'a', from: 'x'.repeat(40), to: null }])).toBe(true);
    expect(takes([{ path: 'a', from: 'x'.repeat(41), to: null }])).toBe(false);
    expect(takes([{ path: 'a', from: [1], to: { b: 1 } }])).toBe(false);
  });

  it('takes replaced only as true', () => {
    const data = { outcome: 'applied', created: false, resized: 0, unlinked: 0 };
    expect(proposeDesignChangesData.safeParse({ ...data, replaced: false }).success).toBe(false);
    expect(proposeDesignChangesData.safeParse({ ...data, replaced: true }).success).toBe(true);
  });
});
