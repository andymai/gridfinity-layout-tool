import { expect, it } from 'vitest';
import { isOnViewCube } from './viewCubePlace';

it('knows the corner that the cube takes', () => {
  const canvas = { right: 1000, bottom: 700 };
  expect(isOnViewCube({ x: 940, y: 612 }, canvas)).toBe(true);
  expect(isOnViewCube({ x: 910, y: 580 }, canvas)).toBe(true);
  expect(isOnViewCube({ x: 880, y: 612 }, canvas)).toBe(false);
  expect(isOnViewCube({ x: 940, y: 690 }, canvas)).toBe(false);
});
