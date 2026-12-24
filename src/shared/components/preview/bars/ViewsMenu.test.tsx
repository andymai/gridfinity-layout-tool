import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ViewsMenu } from './ViewsMenu';

function show(showKeys = true) {
  const views = {
    active: 'top' as const,
    onPreset: vi.fn(),
    onSide: vi.fn(),
    onFit: vi.fn(),
    perspective: true,
    onTogglePerspective: vi.fn(),
  };
  render(<ViewsMenu views={views} showKeys={showKeys} />);
  return views;
}
const press = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('ViewsMenu', () => {
  it('turns to each side of the model', () => {
    const { onPreset, onSide, onFit } = show();
    press(/^Front/);
    press(/^Right/);
    press(/^Corner/);
    expect(onPreset.mock.calls).toEqual([['front'], ['side'], ['isometric']]);
    press(/^Back/);
    press(/^Left/);
    expect(onSide.mock.calls).toEqual([[[0, 1, 0]], [[-1, 0, 0]]]);
    press(/^Fit to view/);
    expect(onFit).toHaveBeenCalledOnce();
  });

  it('marks the view that is shown', () => {
    show();
    expect(screen.getByRole('button', { pressed: true })).toHaveTextContent('Top');
  });

  it('shows the keys only where there is a keyboard', () => {
    show(false);
    expect(screen.getByRole('button', { name: 'Front' })).toHaveTextContent(/^Front$/);
  });

  it('switches the perspective', () => {
    const { onTogglePerspective } = show();
    fireEvent.click(screen.getByRole('switch', { name: 'Perspective' }));
    expect(onTogglePerspective).toHaveBeenCalledOnce();
  });
});
