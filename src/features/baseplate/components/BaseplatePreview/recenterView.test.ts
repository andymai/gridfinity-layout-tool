import { expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { followStack, shiftView } from './recenterView';

function viewAt(z: number) {
  const object = new PerspectiveCamera();
  object.position.set(42, -20, z + 50);
  return { target: new Vector3(42, 80, z), object, update: vi.fn() };
}

const APART = { heightMm: 65, strideMm: 30, topCutMm: null };
const TOGETHER = { heightMm: 20, strideMm: 7.5, topCutMm: null };

it.each([
  ['the bottom copy', 2.5, 2.5],
  ['a copy further up', 17.5, 62.5],
])('keeps a close-up on %s of a stack that moves apart', (_name, from, to) => {
  expect(followStack(from, TOGETHER, APART, true)).toBe(to);
  expect(followStack(to, APART, TOGETHER, true)).toBe(from);
});

it('looks at the stack again after a look between two copies of it', () => {
  expect(followStack(25, APART, TOGETHER, true)).toBe(20);
});

it.each([
  ['that stays where it is', 8, 8, 17.5],
  ['through the middle', 10, 32.5, 40],
])('keeps a close-up of a stack on a top cut %s', (_name, before, after, to) => {
  const cutAt = (topCutMm: number) => ({ topCutMm });
  expect(
    followStack(17.5, { ...TOGETHER, ...cutAt(before) }, { ...APART, ...cutAt(after) }, true)
  ).toBe(to);
});

it.each([true, false])('leaves a view above a plate that did not change (close-up: %s)', (near) => {
  const plate = { heightMm: 5, strideMm: 0, topCutMm: null };
  expect(followStack(40, plate, { ...plate }, near)).toBe(40);
});

it('keeps a view of the whole stack on its middle', () => {
  expect(followStack(10, TOGETHER, APART, false)).toBe(32.5);
});

it('moves the eye along with what it looks at', () => {
  const view = viewAt(3);
  shiftView(view, [0, 0, 3], [0, 0, 7]);
  expect(view.target.toArray()).toEqual([42, 80, 7]);
  expect(view.object.position.toArray()).toEqual([42, -20, 57]);
  expect(view.update).toHaveBeenCalledOnce();
});
