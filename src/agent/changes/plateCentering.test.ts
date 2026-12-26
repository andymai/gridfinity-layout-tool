import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { proposeBaseplateChangesInput } from '@/agent/contract';
import { prepareBaseplateChanges } from './baseplateChanges';
import type { DrawerShiftContext, PreparedBaseplate } from './baseplateChanges';

const params = (over: Partial<StoredBaseplateParams> = {}): StoredBaseplateParams => ({
  ...DEFAULT_BASEPLATE_PARAMS,
  paddingLeft: mm(12),
  paddingRight: mm(0),
  paddingFront: mm(0),
  paddingBack: mm(8),
  ...over,
});

const open = (
  drawer: Partial<DrawerShiftContext['drawer']> = {},
  stashed = 0
): DrawerShiftContext => ({
  drawer: { width: gridUnits(4), depth: gridUnits(3), ...drawer },
  gridUnitMm: 42,
  gridUnitMmY: 42,
  stashedBy: () => stashed,
});

const prepare = (
  stored: StoredBaseplateParams,
  input: object,
  context: DrawerShiftContext | undefined = open()
): PreparedBaseplate =>
  prepareBaseplateChanges(stored, { summary: 'Center', ...input }, context?.drawer, context);

const preview = (prepared: PreparedBaseplate) => {
  if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared.data));
  return prepared;
};
const reasonOf = (prepared: PreparedBaseplate): string => {
  if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') throw new Error('taken');
  return prepared.data.reason;
};

describe('a baseplate change that centers the grid', () => {
  it('needs no setting beside it, and a call with neither is no change', () => {
    const summary = 'Center';
    expect(
      proposeBaseplateChangesInput.safeParse({ summary, center: 'equalMargins' }).success
    ).toBe(true);
    expect(proposeBaseplateChangesInput.safeParse({ summary, set: [] }).success).toBe(false);
    expect(proposeBaseplateChangesInput.safeParse({ summary }).success).toBe(false);
    expect(
      proposeBaseplateChangesInput.safeParse({ summary, center: 'middle', set: [] }).success
    ).toBe(false);
  });

  it('evens the margins on the same cells, and lists each setting that moves', () => {
    const prepared = preview(prepare(params(), { center: 'equalMargins' }));
    expect(prepared.params).toMatchObject({
      paddingLeft: 6,
      paddingRight: 6,
      paddingFront: 4,
      paddingBack: 4,
      paddingAnchor: 'c',
    });
    expect(prepared.changes.map(({ path }) => path)).toEqual([
      'paddingLeft',
      'paddingRight',
      'paddingFront',
      'paddingBack',
      'paddingAnchor',
    ]);
    expect(prepared.drawer).toBeUndefined();
    expect(prepared.wholeCells).toBeUndefined();
  });

  it('centers after the settings beside it', () => {
    const prepared = preview(
      prepare(params(), {
        set: [
          { path: 'paddingRight', value: 8 },
          { path: 'magnetHoles', value: true },
        ],
        center: 'equalMargins',
      })
    );
    expect(prepared.params).toMatchObject({ paddingLeft: 10, paddingRight: 10, magnetHoles: true });
    expect(prepared.changes.map(({ path }) => path)).toContain('magnetHoles');
  });

  it('gives the whole-cell grid when a half cell still makes it look off-center', () => {
    const prepared = preview(
      prepare(params(), { center: 'equalMargins' }, open({ width: gridUnits(4.5) }, 2))
    );
    expect(prepared.wholeCells).toEqual({ width: 4, depth: 3, sideMm: 16.5, endMm: 4, stashed: 2 });
    expect(prepared.drawer).toBeUndefined();
  });

  it('drops the half cell of a synced plate from the drawer, with the bins on their cells', () => {
    const context = open({ width: gridUnits(4.5), fractionalEdgeX: 'start' });
    const prepared = preview(prepare(params(), { center: 'wholeCells' }, context));
    expect(prepared.drawer).toEqual({ width: 4, depth: 3, shiftBins: { x: -0.5, y: 0 } });
    expect(prepared.params).toMatchObject({ paddingLeft: 16.5, paddingRight: 16.5 });
    expect(prepared.params.baseplateWidth).toBeUndefined();
    expect(prepared.changes).toContainEqual({ path: 'drawerWidth', from: 4.5, to: 4 });
    expect(prepared.changes.map(({ path }) => path)).not.toContain('drawerDepth');
    // The drawer keeps its size until Apply, so the plate on screen brings its own.
    expect(prepared.shown).toMatchObject({
      syncWithLayout: false,
      baseplateWidth: 4,
      baseplateDepth: 3,
      paddingLeft: 16.5,
    });
    expect(prepared.wholeCells).toBeUndefined();
  });

  it('resizes a plate with a size of its own, and leaves the drawer', () => {
    const own = params({
      syncWithLayout: false,
      baseplateWidth: gridUnits(3.5),
      baseplateDepth: gridUnits(2),
    });
    const prepared = preview(prepare(own, { center: 'wholeCells' }));
    expect(prepared.drawer).toBeUndefined();
    expect(prepared.shown).toBeUndefined();
    expect(prepared.changes).toContainEqual({ path: 'baseplateWidth', from: 3.5, to: 3 });
  });

  it('takes a custom split off the plate when the new size does not hold it', () => {
    const split = { cols: [gridUnits(2), gridUnits(2.5)], rows: [gridUnits(3)] };
    const context = open({ width: gridUnits(4.5) });
    const prepared = preview(
      prepare(params({ splitOverride: split }), { center: 'wholeCells' }, context)
    );
    expect(prepared.params.splitOverride).toBeUndefined();
    expect(prepared.changes).toContainEqual({ path: 'splitOverride', from: split, to: undefined });
    const kept = preview(
      prepare(params({ splitOverride: split }), { center: 'equalMargins' }, context)
    );
    expect(kept.params.splitOverride).toEqual(split);
  });

  it('refuses a grid that is centered already, with the margins and the whole-cell grid', () => {
    const even = params({ paddingLeft: mm(6), paddingRight: mm(6), paddingBack: mm(0) });
    const whole = reasonOf(prepare(even, { center: 'equalMargins' }));
    expect(whole).toContain('6 mm left and right, 0 mm front and back');
    expect(whole).not.toContain('half cell');
    const half = reasonOf(
      prepare(even, { center: 'equalMargins' }, open({ width: gridUnits(4.5) }, 1))
    );
    expect(half).toContain('4 × 3');
    expect(half).toContain('16.5 mm left and right');
    expect(half).toContain('1 bin');
    expect(half).toContain('wholeCells');
    expect(half.length).toBeLessThan(400);
    expect(reasonOf(prepare(even, { center: 'wholeCells' }))).toContain('no half cell');
    const quarter = open({ width: gridUnits(4.25), fractionalEdgeX: 'start' });
    expect(reasonOf(prepare(even, { center: 'wholeCells' }, quarter))).toContain('no half cell');
  });

  it('points a shaped drawer to its grid shift', () => {
    const corner = (x: number, y: number) => ({ x: mm(x), y: mm(y) });
    const outline = {
      vertices: [corner(0, 0), corner(168, 0), corner(168, 126), corner(60, 126), corner(0, 60)],
    };
    const context = open({ outline });
    expect(reasonOf(prepare(params(), { center: 'equalMargins' }, context))).toContain(
      'gridShiftX'
    );
  });

  it('needs the open layout', () => {
    const alone = prepareBaseplateChanges(params(), { summary: 'Center', center: 'equalMargins' });
    expect(alone).toMatchObject({ kind: 'refused', data: { path: 'center' } });
  });

  it('refuses whole cells whose margins would pass the limit, and does not offer them', () => {
    const wide = params({ paddingLeft: mm(100), paddingRight: mm(99) });
    const context = open({ width: gridUnits(4.5) });
    const reason = reasonOf(prepare(wide, { center: 'wholeCells' }, context));
    expect(reason).toContain('100 mm');
    expect(reason).toContain('equalMargins');
    const even = preview(prepare(wide, { center: 'equalMargins' }, context));
    expect(even.params).toMatchObject({ paddingLeft: 99.5, paddingRight: 99.5 });
    expect(even.wholeCells).toBeUndefined();
  });

  it('names the other reason when the half cell is the only cell', () => {
    const reason = reasonOf(
      prepare(params(), { center: 'wholeCells' }, open({ width: gridUnits(0.5) }))
    );
    expect(reason).toContain('no cell');
  });
});
