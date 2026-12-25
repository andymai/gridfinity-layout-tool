import { describe, expect, it } from 'vitest';
import { isSnowSeason, nextSeasonChange } from './season';

const at = (y: number, month: number, day: number, hour = 0): Date =>
  new Date(y, month - 1, day, hour);

describe('isSnowSeason', () => {
  it.each([
    [at(2026, 11, 30, 23), false],
    [at(2026, 12, 1), true],
    [at(2026, 12, 31, 23), true],
    [at(2027, 1, 15, 23), true],
    [at(2027, 1, 16), false],
    [at(2027, 7, 1), false],
    [at(2027, 12, 1), true],
  ])('on %s is %s', (now, expected) => {
    expect(isSnowSeason(now)).toBe(expected);
  });
});

describe('nextSeasonChange', () => {
  it.each([
    [at(2026, 12, 25), at(2027, 1, 16)],
    [at(2027, 1, 15), at(2027, 1, 16)],
    [at(2027, 1, 16), at(2027, 12, 1)],
    [at(2027, 6, 1), at(2027, 12, 1)],
  ])('after %s is %s', (now, expected) => {
    expect(nextSeasonChange(now)).toEqual(expected);
  });
});
