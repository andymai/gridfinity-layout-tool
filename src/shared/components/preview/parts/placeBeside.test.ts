import { expect, it } from 'vitest';
import { placeAtPoint, placeBeside } from './placeBeside';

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

it('goes under a part that reaches a taller toolbar', () => {
  const place = { left: 400, top: 108, right: 600, bottom: 300 };
  expect(placeBeside(place, OWN, VIEW)?.y).toBe(56);
  expect(placeBeside(place, OWN, VIEW, { topPx: 70 })?.y).toBe(312);
});

it('stays in the view beside a part that fills it or has left it', () => {
  expect(at(0, 10, 1000, 690)).toEqual({ x: 400, y: 48 });
  expect(at(-300, 300, -100, 400)).toEqual({ x: 8, y: 248 });
  expect(at(1100, 900, 1200, 950)).toEqual({ x: 792, y: 652 });
});

it('stays clear of what is at the bottom of the view', () => {
  const place = { left: 100, top: 100, right: 300, bottom: 200 };
  const phone = { width: 390, height: 330 };
  const panel = { left: 8, right: 382, top: 230, bottom: 322 };
  const corner = { left: 300, right: 382, top: 294, bottom: 322 };
  expect(placeBeside(place, OWN, phone, { atBottom: [panel] })).toEqual({ x: 95, y: 182 });
  expect(placeBeside(place, { ...OWN, width: 260 }, phone, { atBottom: [corner] })).toEqual({
    x: 65,
    y: 246,
  });
  expect(placeBeside(place, { ...OWN, width: 100 }, phone, { atBottom: [corner] })).toEqual({
    x: 145,
    y: 282,
  });
});

it('goes left of a panel at the right, or under it where there is no room', () => {
  const place = { left: 600, top: 200, right: 900, bottom: 400 };
  const panel = { left: 752, right: 992, top: 48, bottom: 284 };
  expect(placeBeside(place, OWN, VIEW, { atRight: [panel] })).toEqual({ x: 544, y: 148 });
  const lower = { ...place, top: 360, bottom: 500 };
  expect(placeBeside(lower, OWN, VIEW, { atRight: [panel] })).toEqual({ x: 650, y: 308 });
  const wide = { ...OWN, width: 750 };
  expect(placeBeside(place, wide, VIEW, { atRight: [panel] })).toEqual({ x: 242, y: 292 });
  const small = { width: 500, height: 480 };
  const taken = {
    atRight: [{ left: 252, right: 492, top: 48, bottom: 300 }],
    atBottom: [{ left: 388, right: 500, top: 340, bottom: 480 }],
  };
  const atSide = { left: 300, right: 480, top: 200, bottom: 300 };
  expect(placeBeside(atSide, { ...OWN, width: 270 }, small, taken)).toEqual({ x: 8, y: 308 });
  expect(placeBeside(atSide, { ...OWN, width: 400 }, small, taken)).toBeNull();
});

it('stays clear of a second panel beside the first', () => {
  const place = { left: 760, top: 200, right: 960, bottom: 400 };
  const panel = { left: 752, right: 992, top: 48, bottom: 284 };
  const menu = { left: 500, right: 740, top: 48, bottom: 250 };
  expect(placeBeside(place, OWN, VIEW, { atRight: [panel, menu] })).toEqual({ x: 292, y: 148 });
  const wide = { ...OWN, width: 500 };
  expect(placeBeside(place, wide, VIEW, { atRight: [panel, menu] })).toEqual({ x: 492, y: 292 });
});

it('keeps to the bottom of a narrow view', () => {
  const place = { left: 100, top: 100, right: 300, bottom: 200 };
  expect(placeBeside(place, OWN, { width: 390, height: 330 })).toEqual({ x: 95, y: 282 });
  const tall = { left: 206, right: 462, top: 48, bottom: 596 };
  expect(
    placeBeside(place, { ...OWN, width: 180 }, { width: 470, height: 600 }, { atRight: [tall] })
  ).toEqual({ x: 18, y: 552 });
});

it('goes beside a menu and under a panel at once', () => {
  const place = { left: 300, top: 200, right: 500, bottom: 400 };
  const menu = { left: 200, right: 456, top: 48, bottom: 592 };
  const panel = { left: 552, right: 792, top: 48, bottom: 284 };
  const view = { width: 800, height: 600 };
  expect(placeBeside(place, OWN, view, { atRight: [panel, menu] })).toEqual({ x: 464, y: 292 });
});

it('goes right of a menu that has more room there', () => {
  const place = { left: 160, top: 200, right: 360, bottom: 300 };
  const menu = { left: 80, right: 336, top: 48, bottom: 350 };
  expect(placeBeside(place, OWN, { width: 600, height: 400 }, { atRight: [menu] })).toEqual({
    x: 344,
    y: 148,
  });
});

it('stands over a point, and under one near the bar at the top', () => {
  expect(placeAtPoint({ x: 500, y: 300 }, OWN, VIEW)).toEqual({ x: 400, y: 248 });
  expect(placeAtPoint({ x: 500, y: 90 }, OWN, VIEW)).toEqual({ x: 400, y: 102 });
  expect(placeAtPoint({ x: 500, y: 110 }, OWN, VIEW, 70)).toEqual({ x: 400, y: 122 });
});

it('stays in the view beside a point at its edge', () => {
  expect(placeAtPoint({ x: 3, y: 300 }, OWN, VIEW).x).toBe(8);
  expect(placeAtPoint({ x: 995, y: 300 }, OWN, VIEW).x).toBe(792);
});

it('stays under the bar at the top for a point beside the bar', () => {
  expect(placeAtPoint({ x: 100, y: 20 }, OWN, VIEW, 80).y).toBe(80);
});

it('stays in a view too short for it over or under the point', () => {
  const card = { width: 200, height: 90 };
  expect(placeAtPoint({ x: 150, y: 150 }, card, { width: 300, height: 240 }, 100).y).toBe(142);
});
