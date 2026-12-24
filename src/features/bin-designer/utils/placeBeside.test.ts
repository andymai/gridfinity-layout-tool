import { expect, it } from 'vitest';
import { placeBeside } from './placeBeside';

const OWN = { width: 200, height: 40 };
const VIEW = { width: 1000, height: 700 };
const at = (left: number, top: number, right: number, bottom: number) =>
  placeBeside({ left, top, right, bottom }, OWN, VIEW);

it('stands over the middle of the part', () => {
  expect(at(400, 300, 600, 500)).toEqual({ x: 400, y: 248 });
});

it('goes under a part that reaches the toolbar at the top', () => {
  expect(at(400, 60, 600, 300)).toEqual({ x: 400, y: 312 });
});

it('stays in the view beside a part that fills it or has left it', () => {
  expect(at(0, 10, 1000, 690)).toEqual({ x: 400, y: 48 });
  expect(at(-300, 300, -100, 400)).toEqual({ x: 8, y: 248 });
  expect(at(1100, 900, 1200, 950)).toEqual({ x: 792, y: 652 });
});

it('keeps to the bottom of a narrow view', () => {
  const place = { left: 100, top: 100, right: 300, bottom: 200 };
  expect(placeBeside(place, OWN, { width: 390, height: 330 })).toEqual({ x: 95, y: 282 });
});
