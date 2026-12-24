import { expect, it } from 'vitest';
import { hasRoomForViewCube, isOnViewCube } from './viewCubePlace';

it('knows the corner that the cube takes', () => {
  const canvas = { right: 1000, bottom: 700 };
  expect(isOnViewCube({ x: 940, y: 612 }, canvas)).toBe(true);
  expect(isOnViewCube({ x: 910, y: 580 }, canvas)).toBe(true);
  expect(isOnViewCube({ x: 880, y: 612 }, canvas)).toBe(false);
  expect(isOnViewCube({ x: 940, y: 690 }, canvas)).toBe(false);
});

it('leaves a phone and a low window without a cube', () => {
  expect(hasRoomForViewCube(false, 800)).toBe(true);
  expect(hasRoomForViewCube(false, 400)).toBe(false);
  expect(hasRoomForViewCube(true, 800)).toBe(false);
});
