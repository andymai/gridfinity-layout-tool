import { describe, expect, it } from 'vitest';
import { isSameValue } from './isSameValue';

describe('isSameValue', () => {
  it.each([
    ['nested data', { a: [{ x: 1 }, null], b: 'c' }, { b: 'c', a: [{ x: 1 }, null] }],
    ['an undefined key and no key', { a: 1, b: undefined }, { a: 1 }],
    ['no key and an undefined key', { a: 1 }, { a: 1, b: undefined }],
    ['an undefined key that every object inherits', { toString: undefined }, {}],
  ])('takes %s as the same', (_label, a, b) => {
    expect(isSameValue(a, b)).toBe(true);
  });

  it.each([
    ['a changed leaf', { a: [{ x: 1 }] }, { a: [{ x: 2 }] }],
    ['an added key', { a: 1 }, { a: 1, b: 2 }],
    ['a removed key', { a: 1, b: 2 }, { a: 1 }],
    ['an added key that every object inherits', { a: 1 }, { a: 1, toString: 'x' }],
    ['a longer list', [1], [1, 2]],
    ['a shorter list', [1, 2], [1]],
    ['a list and an object', [], {}],
    ['null and an object', null, {}],
    ['a number and its text', 1, '1'],
  ])('tells %s apart', (_label, a, b) => {
    expect(isSameValue(a, b)).toBe(false);
  });
});
