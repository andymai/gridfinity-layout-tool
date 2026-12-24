import { expect, it } from 'vitest';
import { modelLook } from './modelLook';

it('is one look, and lines when both are on', () => {
  expect(modelLook(false, false)).toBe('solid');
  expect(modelLook(true, false)).toBe('xray');
  expect(modelLook(false, true)).toBe('lines');
  expect(modelLook(true, true)).toBe('lines');
});
