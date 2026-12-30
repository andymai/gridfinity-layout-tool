import { expect, it } from 'vitest';
import { condensesFirst } from './condense';

it.each([
  ['a short chat', 3, 0.5, 'deep', false],
  ['a chat past two thirds on Deep', 3, 0.7, 'deep', true],
  ['the same chat on Standard', 3, 0.7, 'standard', false],
  ['a nearly full chat with no levels', 3, 0.95, undefined, true],
  ['many short turns', 40, 0.1, 'quick', true],
  ['a chat with no size yet', 0, null, 'deep', false],
] as const)('says of %s whether it condenses first', (_name, turns, fill, level, first) => {
  expect(condensesFirst(turns, fill, level)).toBe(first);
});
