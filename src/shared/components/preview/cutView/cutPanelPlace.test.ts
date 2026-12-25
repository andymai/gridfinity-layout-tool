import { expect, it } from 'vitest';
import { cutPanelPlace, fitsOnePanel } from './cutPanelPlace';

it('goes under the bar at the top right, and at the bottom of a phone', () => {
  expect(cutPanelPlace(false)).toContain('top-12 pointer-coarse:top-17');
  expect(cutPanelPlace(true)).toContain('inset-x-2 bottom-2');
});

it('takes turns with a tool on a phone, held either way', () => {
  expect(fitsOnePanel(true, 844)).toBe(true);
  expect(fitsOnePanel(false, 390)).toBe(true);
  expect(fitsOnePanel(false, 800)).toBe(false);
});
