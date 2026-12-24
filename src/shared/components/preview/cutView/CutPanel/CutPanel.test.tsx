import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { CutPlacement } from '../cutPlacement';
import { cutPlane } from '../cutPlacement';
import type { ResolvedCut } from '../useCut';
import { CutPanel } from './CutPanel';

const BODY = { min: [-63, -42, 0], max: [63, 42, 35] } as const;

function resolved(over: Partial<CutPlacement> = {}, offsetMm = 21): ResolvedCut {
  const placement: CutPlacement = { axis: 'y', offsetMm: null, flipped: false, ...over };
  return {
    placement,
    offsetMm,
    centerMm: 42,
    range: { min: 0.2, max: 83.8 },
    plane: cutPlane(placement, BODY, offsetMm),
  };
}

const handlers = { onChange: vi.fn(), onTurnOff: vi.fn(), onDone: vi.fn() };
const show = (cut = resolved(), compact = false) =>
  render(<CutPanel cut={cut} compact={compact} {...handlers} />);

beforeEach(() => vi.clearAllMocks());

describe.each([
  ['full', false],
  ['compact', true],
])('CutPanel, %s', (_, compact) => {
  it('starts a new direction where the design wants it', () => {
    show(resolved({ offsetMm: 5 }, 5), compact);
    fireEvent.click(screen.getByRole('radio', { name: 'Side' }));
    expect(handlers.onChange).toHaveBeenCalledWith({ axis: 'x', offsetMm: null, flipped: false });
  });

  it('moves the cut with the slider', () => {
    show(resolved(), compact);
    fireEvent.change(screen.getByRole('slider', { name: 'Position' }), { target: { value: '30' } });
    expect(handlers.onChange).toHaveBeenCalledWith({ axis: 'y', offsetMm: 30, flipped: false });
  });

  it('shows the other half without moving the cut', () => {
    show(resolved({ offsetMm: 5 }, 5), compact);
    fireEvent.click(screen.getByRole('button', { name: 'Show other half' }));
    expect(handlers.onChange).toHaveBeenCalledWith({ axis: 'y', offsetMm: 5, flipped: true });
  });

  it('tells Turn off from Done', () => {
    show(resolved(), compact);
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(handlers.onTurnOff).toHaveBeenCalledOnce();
    expect(handlers.onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(handlers.onDone).toHaveBeenCalledOnce();
  });
});

it('centers a cut that is not in the middle', () => {
  const { rerender } = show();
  fireEvent.click(screen.getByRole('button', { name: 'Center' }));
  expect(handlers.onChange).toHaveBeenCalledWith({ axis: 'y', offsetMm: 42, flipped: false });
  rerender(<CutPanel cut={resolved({}, 42)} {...handlers} />);
  expect(screen.getByRole('button', { name: 'Center' })).toBeDisabled();
});

it('leaves an Escape that something else owns', () => {
  render(<CutPanel cut={resolved()} {...handlers} ownsKey={(e) => e.key !== 'Escape'} />);
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  expect(handlers.onDone).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});

it('closes on Escape, but not on the Escape that leaves a number field', () => {
  show(resolved(), true);
  fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Position' }), { key: 'Escape' });
  expect(handlers.onDone).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(handlers.onDone).toHaveBeenCalledOnce();
});
