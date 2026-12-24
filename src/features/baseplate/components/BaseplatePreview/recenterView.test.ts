import { expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { followStack, shiftView } from './recenterView';

function viewAt(z: number) {
  const object = new PerspectiveCamera();
  object.position.set(42, -20, z + 50);
  return { target: new Vector3(42, 80, z), object, update: vi.fn() };
}

const APART = { middleMm: 35, strideMm: 30 };
const TOGETHER = { middleMm: 12.5, strideMm: 7.5 };
const PLATE = { middleMm: 2.5, strideMm: 0 };

it.each([
  ['the bottom copy', 2.5, 2.5],
  ['a copy further up', 17.5, 62.5],
])('keeps a close-up on %s of a stack that moves apart', (_name, from, to) => {
  expect(followStack(from, TOGETHER, APART, true)).toBe(to);
  expect(followStack(to, APART, TOGETHER, true)).toBe(from);
});

it('takes a close-up to the plate when the stack ends, and leaves it there when it starts', () => {
  expect(followStack(62.5, APART, PLATE, true)).toBe(2.5);
  expect(followStack(2.5, PLATE, APART, true)).toBe(2.5);
});

it('keeps a view of the whole stack on its middle', () => {
  expect(followStack(12.5, TOGETHER, APART, false)).toBe(35);
});

it('moves the eye along with what it looks at', () => {
  const view = viewAt(3);
  shiftView(view, [0, 0, 3], [0, 0, 7]);
  expect(view.target.toArray()).toEqual([42, 80, 7]);
  expect(view.object.position.toArray()).toEqual([42, -20, 57]);
  expect(view.update).toHaveBeenCalledOnce();
});
