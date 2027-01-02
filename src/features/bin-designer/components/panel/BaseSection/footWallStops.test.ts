import { describe, expect, it } from 'vitest';
import { FOOT_WALL_STOPS, needsThinWallSetting } from './footWallStops';

describe('FOOT_WALL_STOPS', () => {
  it('runs from 0.4 to 3 mm in steps of 0.2 mm, without float drift', () => {
    expect(FOOT_WALL_STOPS.map(({ value }) => value)).toEqual([
      0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3,
    ]);
  });

  it.each([
    [0.4, 'minimal'],
    [0.6, 'thin'],
    [1, 'thin'],
    [1.2, 'medium'],
    [2, 'standard'],
    [2.4, 'strong'],
    [3, 'strong'],
  ])('describes a %s mm wall as %s', (wall, name) => {
    expect(FOOT_WALL_STOPS.find(({ value }) => value === wall)?.key).toBe(
      `binDesigner.footWallThickness.${name}`
    );
  });
});

describe('needsThinWallSetting', () => {
  it.each([
    [0.4, 0.4, true],
    [0.6, 0.4, false],
    [0.6, 0.6, true],
    [0.8, 0.6, false],
    [0.4, 0.2, false],
  ])('for a %s mm wall and a %s mm nozzle is %s', (wall, nozzle, expected) => {
    expect(needsThinWallSetting(wall, nozzle)).toBe(expected);
  });
});
