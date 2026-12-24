import { expect, it } from 'vitest';
import { isDrag } from './pointerTravel';

it('gives a finger more room than a mouse before a press is a drag', () => {
  expect(isDrag(3, false)).toBe(false);
  expect(isDrag(7, false)).toBe(true);
  expect(isDrag(7, true)).toBe(false);
  expect(isDrag(20, true)).toBe(true);
});
