import { expect, it } from 'vitest';
import { surfaceOutline } from './surfaceOutline';

const segments = (corners: readonly number[]): number =>
  surfaceOutline(Float32Array.from(corners)).length / 6;

it('draws the rim of a flat surface and not the seam between its triangles', () => {
  expect(segments([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 0, 10, 10, 0, 0, 10, 0])).toBe(4);
});

it('draws a fold between two faces', () => {
  expect(segments([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 0, 10, 0, 0, 10, 0, 10])).toBe(5);
});
