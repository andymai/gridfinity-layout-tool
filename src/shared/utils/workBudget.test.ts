import { expect, it } from 'vitest';
import { isWorkCounted, spendWork, withinWork } from './workBudget';

it('counts nothing outside a budget', () => {
  expect(() => spendWork(1e12)).not.toThrow();
  expect(withinWork(undefined, () => isWorkCounted())).toBe(false);
});

it('gives null for a step past the budget, also when the step catches the error', () => {
  const quiet = (units: number) => (): string => {
    try {
      spendWork(units);
    } catch {
      return 'caught';
    }
    return 'made';
  };
  const budget = { left: 10 };
  expect(withinWork(budget, quiet(10))).toBe('made');
  expect(withinWork(budget, quiet(1))).toBeNull();
  expect(withinWork(budget, () => 'needs no work')).toBe('needs no work');
  expect(isWorkCounted()).toBe(false);
});

it('passes on an error that is not about the budget', () => {
  const fails = (): unknown => JSON.parse('{');
  expect(() => withinWork({ left: 10 }, fails)).toThrow(SyntaxError);
});
