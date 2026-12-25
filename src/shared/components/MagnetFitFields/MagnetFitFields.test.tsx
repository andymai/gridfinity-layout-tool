import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMagnetClearance } from '@/shared/utils/magnetClearanceMemory';
import { MagnetFitFields } from './MagnetFitFields';

const onChange = vi.fn();

function show(hole: number, clearance?: number, crushRibs = false) {
  render(
    <MagnetFitFields
      label="Magnet diameter"
      hole={hole}
      clearance={clearance}
      limits={{ min: 4, max: 10 }}
      crushRibs={crushRibs}
      onChange={onChange}
    />
  );
}

const slide = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('slider', { name }), { target: { value } });

describe('MagnetFitFields', () => {
  beforeEach(() => {
    onChange.mockClear();
    localStorage.clear();
  });

  it('adds the clearance to the magnet that a person sets', () => {
    show(6.5);
    slide('Magnet diameter', '8');
    expect(onChange).toHaveBeenCalledWith({ hole: 8.5, clearance: undefined });
    expect(loadMagnetClearance()).toBeNull();
  });

  it('keeps the magnet when the clearance changes, and remembers the clearance', () => {
    show(6.5);
    slide('Clearance', '0');
    expect(onChange).toHaveBeenCalledWith({ hole: 6, clearance: undefined });
    expect(loadMagnetClearance()).toBe(0);
  });

  it('reaches the smallest hole with a clearance', () => {
    show(6.5);
    slide('Magnet diameter', '3.5');
    expect(onChange).toHaveBeenCalledWith({ hole: 4, clearance: 0.5 });
  });

  it('stops the magnet where the hole reaches its limit', () => {
    show(6.5);
    slide('Magnet diameter', '10');
    expect(onChange).toHaveBeenCalledWith({ hole: 10, clearance: 0.5 });
  });

  it('writes nothing when the magnet is already at its limit', () => {
    show(10, 0.5);
    slide('Magnet diameter', '9.8');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('turns the clearance off where the hole has no room left', () => {
    show(10);
    expect(screen.getByRole('slider', { name: 'Clearance' })).toBeDisabled();
  });

  it('gives the width between crush ribs', () => {
    show(6.5, 0.5, true);
    expect(screen.getByText('Hole: 6.5mm, 5.9mm between the ribs')).toBeInTheDocument();
    expect(screen.queryByText(/Too tight for crush ribs/)).toBeNull();
  });

  it('warns when the clearance is too small for crush ribs', () => {
    show(6, undefined, true);
    expect(screen.getByText(/Too tight for crush ribs/)).toBeInTheDocument();
  });
});
