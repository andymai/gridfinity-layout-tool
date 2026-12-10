import { describe, expect, it } from 'vitest';
import { assignDrawers, unitFits } from './assignDrawers';
import type { DrawerSpace, DrawerUnit } from './assignDrawers';

const top: DrawerSpace = { name: 'Top', width: 4, depth: 4, height: 6 };
const deep: DrawerSpace = { name: 'Deep', width: 4, depth: 4, height: 12 };
const unit = (label: string, more: Partial<DrawerUnit> = {}): DrawerUnit => ({
  label,
  width: 2,
  depth: 2,
  height: 3,
  ...more,
});

describe('assignDrawers', () => {
  it('turns a unit to fit, and holds the height', () => {
    expect(unitFits(unit('long', { width: 1, depth: 4 }), { ...top, width: 4, depth: 1 })).toBe(
      true
    );
    expect(unitFits(unit('tall', { height: 7 }), top)).toBe(false);
  });

  it('sends a unit that may not turn to a drawer that holds it as given', () => {
    const narrow: DrawerSpace = { name: 'Narrow', width: 1, depth: 4, height: 6 };
    const wide: DrawerSpace = { name: 'Wide', width: 4, depth: 1, height: 6 };
    const long = unit('long', { width: 4, depth: 1 });
    expect(unitFits({ ...long, turn: false }, narrow)).toBe(false);
    expect(assignDrawers([narrow, wide], [long], []).byDrawer).toEqual([[0], []]);
    expect(assignDrawers([narrow, wide], [{ ...long, turn: false }], []).byDrawer).toEqual([
      [],
      [0],
    ]);
    expect(assignDrawers([narrow], [{ ...long, turn: false }], []).left).toEqual([
      { unit: 0, reason: 'too-large' },
    ]);
  });

  it('keeps a category whole in the first drawer with the room', () => {
    const units = [
      ...Array.from({ length: 3 }, (_, i) => unit(`a${i}`, { category: 'A' })),
      ...Array.from({ length: 2 }, (_, i) => unit(`b${i}`, { category: 'B' })),
    ];
    const { byDrawer, left } = assignDrawers([top, deep], units, ['A', 'B']);
    expect(byDrawer).toEqual([
      [0, 1, 2],
      [3, 4],
    ]);
    expect(left).toEqual([]);
  });

  it('puts the categories that people use most in the top drawers', () => {
    const units = [
      unit('rare', { category: 'Rare', use: 'occasional', width: 4, depth: 4 }),
      unit('daily', { category: 'Daily', use: 'everyday', width: 4, depth: 4 }),
    ];
    expect(assignDrawers([top, deep], units, ['Rare', 'Daily']).byDrawer).toEqual([[1], [0]]);
  });

  it('sends a tall unit to the drawer that is high enough', () => {
    const units = [unit('tall', { height: 9 }), unit('low')];
    expect(assignDrawers([top, deep], units, []).byDrawer).toEqual([[1], [0]]);
  });

  it('puts a unit in the drawer that it names, before the others', () => {
    const units = [unit('free', { width: 4, depth: 4 }), unit('fixed', { drawer: 'top' })];
    const { byDrawer } = assignDrawers([top, deep], units, []);
    expect(byDrawer).toEqual([[1], [0]]);
  });

  it('splits a category that no drawer holds whole, the largest unit first', () => {
    const units = [
      unit('small', { category: 'A', width: 1, depth: 1 }),
      unit('big 1', { category: 'A', width: 4, depth: 4 }),
      unit('big 2', { category: 'A', width: 4, depth: 3 }),
    ];
    const { byDrawer, left } = assignDrawers([top, deep], units, ['A']);
    expect(byDrawer).toEqual([[1], [0, 2]]);
    expect(left).toEqual([]);
  });

  it('names why a unit is left', () => {
    const units = [
      unit('tall', { height: 20 }),
      unit('wide', { width: 5, depth: 5 }),
      unit('fixed', { drawer: 'Top', height: 9 }),
      unit('one', { width: 4, depth: 4 }),
      unit('two', { width: 4, depth: 4 }),
      unit('three', { width: 4, depth: 4 }),
    ];
    const { left } = assignDrawers([top, deep], units, []);
    expect(left).toEqual([
      { unit: 0, reason: 'too-tall' },
      { unit: 1, reason: 'too-large' },
      { unit: 2, reason: 'too-tall' },
      { unit: 5, reason: 'no-room' },
    ]);
  });

  it('holds 60 units in a drawer at most', () => {
    const wide: DrawerSpace = { name: 'Wide', width: 20, depth: 20, height: 6 };
    const units = Array.from({ length: 61 }, (_, i) => unit(`u${i}`, { width: 1, depth: 1 }));
    const { byDrawer, left } = assignDrawers([wide], units, []);
    expect(byDrawer[0]).toHaveLength(60);
    expect(left).toEqual([{ unit: 60, reason: 'no-room' }]);
  });
});
