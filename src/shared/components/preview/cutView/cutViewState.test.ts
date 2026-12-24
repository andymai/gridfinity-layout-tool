import { expect, it } from 'vitest';
import { NO_CUT, pressCutButton, toggleCut } from './cutViewState';

it('turns on with its settings open, and off with them closed', () => {
  const on = toggleCut(NO_CUT);
  expect(on).toMatchObject({ on: true, panelOpen: true });
  expect(toggleCut(on)).toMatchObject({ on: false, panelOpen: false });
});

it('shows the same cut again after it was off', () => {
  const placed = {
    ...toggleCut(NO_CUT),
    placement: { axis: 'x', offsetMm: 12, flipped: true },
  } as const;
  expect(toggleCut(toggleCut(placed)).placement).toEqual(placed.placement);
});

it('closes and opens the settings from the button without ending the cut', () => {
  const on = pressCutButton(NO_CUT);
  expect(on).toMatchObject({ on: true, panelOpen: true });
  const closed = pressCutButton(on);
  expect(closed).toMatchObject({ on: true, panelOpen: false });
  expect(pressCutButton(closed)).toMatchObject({ on: true, panelOpen: true });
});
