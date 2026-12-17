import { describe, expect, it } from 'vitest';
import { sameJson, stableJson } from './stableJson';

describe('stableJson', () => {
  it('reads as JSON does, with its keys sorted at every level', () => {
    const value = { b: [1, { d: 'x"', c: null }], a: true, gone: undefined, list: [undefined] };
    expect(stableJson(value)).toBe('{"a":true,"b":[1,{"c":null,"d":"x\\""}],"list":[null]}');
    expect(JSON.parse(stableJson(value))).toEqual(JSON.parse(JSON.stringify(value)));
  });

  it('reads an empty slot of a list as null, as JSON does', () => {
    const list: unknown[] = [];
    list[2] = 1;
    expect(stableJson(list)).toBe('[null,null,1]');
  });
});

describe('sameJson', () => {
  it('ignores the order of keys and members without a value', () => {
    expect(sameJson({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1, e: undefined })).toBe(
      true
    );
  });

  it.each([
    ['lists in another order', [1, 2], [2, 1]],
    ['a list and an object with its indexes', [0, 1], { 0: 0, 1: 1 }],
    ['null and no value', null, undefined],
    ['null and a member without a value', { a: null }, { a: undefined }],
    ['a number and its text', 1, '1'],
  ])('tells %s apart', (_title, a, b) => {
    expect(sameJson(a, b)).toBe(false);
  });
});
