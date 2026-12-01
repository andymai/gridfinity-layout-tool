import { inject } from 'vitest';
import { timeBudget } from './timeBudget';

describe('timeBudget', () => {
  it('grows a budget only under coverage', () => {
    expect(timeBudget(1000)).toBe(inject('coverage') ? 3000 : 1000);
  });
});
