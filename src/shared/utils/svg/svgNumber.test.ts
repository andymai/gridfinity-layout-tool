import { expect, it } from 'vitest';
import { svgNumber } from './svgNumber';

it.each([
  [12, '12'],
  [1.5, '1.5'],
  [0.1 + 0.2, '0.3'],
  [2 / 3, '0.667'],
  [-0.0004, '0'],
  [-12.3456, '-12.346'],
])('writes %s as %s', (value, text) => {
  expect(svgNumber(value)).toBe(text);
});
