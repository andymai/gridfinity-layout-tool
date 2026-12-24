import { expect, it } from 'vitest';
import { poseAbout } from './canvasViews';

const PANNED = { position: [90, -90, 80], target: [5, 0, 24], up: [0, 0, 1] } as const;

it('keeps the pan of a pose between two bins with the same middle', () => {
  expect(poseAbout([0, 0, 21], [0, 0, 21], PANNED)).toBe(PANNED);
});

it('looks from the same place at the middle of a bin of another height', () => {
  expect(poseAbout([0, 0, 21], [0, 0, 38.5], PANNED)).toEqual({ ...PANNED, target: [0, 0, 21] });
});
