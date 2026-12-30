import { expect, it } from 'vitest';
import { err, ok } from '@/core/result';
import { spendCrossings, spendWork, withinWork } from './workBudget';

it('counts nothing outside a budget', () => {
  expect(withinWork(undefined, () => spendWork(1e12))).toEqual(ok(undefined));
});

it('gives an error for a step past the budget, also when the step catches the error', () => {
  const quiet = (units: number) => (): string => {
    try {
      spendWork(units);
    } catch {
      return 'caught';
    }
    return 'made';
  };
  const budget = { left: 10 };
  expect(withinWork(budget, quiet(10))).toEqual(ok('made'));
  expect(withinWork(budget, quiet(1))).toEqual(err('workSpent'));
  expect(withinWork(budget, () => 'needs no work')).toEqual(ok('needs no work'));
  expect(() => spendWork(1)).not.toThrow();
});

it('counts rings that cross above the same rings apart', () => {
  const line = (x: number) => [0, 9].map((d): [number, number] => [x + d, d]);
  const [near, apart] = [5, 20].map((x) => {
    const budget = { left: 1e6 };
    withinWork(budget, () => spendCrossings([line(0), line(x)]));
    return budget.left;
  });
  expect(near).toBeLessThan(apart);
});

it('passes on an error that is not about the budget', () => {
  expect(() => withinWork({ left: 10 }, () => new Array(-1))).toThrow(RangeError);
});
