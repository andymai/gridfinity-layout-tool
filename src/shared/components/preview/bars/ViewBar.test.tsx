import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ViewBar } from './ViewBar';

type Props = Parameters<typeof ViewBar>[0];
const props = (over: Partial<Props> = {}): Props => ({
  views: {
    active: 'isometric',
    onPreset: vi.fn(),
    onSide: vi.fn(),
    onFit: vi.fn(),
    perspective: true,
    onTogglePerspective: vi.fn(),
  },
  cut: { on: false, panelOpen: false, onPress: vi.fn() },
  display: { look: 'solid', onLook: vi.fn() },
  apart: { parts: [] },
  isMobile: false,
  showKeys: true,
  ...over,
});
const bar = () => within(screen.getByRole('toolbar', { name: 'View controls' }));
const names = () =>
  bar()
    .getAllByRole('button')
    .map((el) => el.textContent);

describe('ViewBar', () => {
  it('has only what the model and the view call for', () => {
    const { rerender } = render(<ViewBar {...props()} />);
    expect(names()).toEqual(['Views', 'Cut view', 'Display']);
    const onReset = vi.fn();
    const pieces = { apart: false, onChange: vi.fn() };
    rerender(<ViewBar {...props({ onReset, apart: { parts: [], pieces } })} />);
    expect(names()).toEqual(['Reset view', 'Views', 'Cut view', 'Display', 'Take apart']);
    fireEvent.click(bar().getByRole('button', { name: 'Reset view' }));
    expect(onReset).toHaveBeenCalledOnce();
  });

  it('has a list of features last, which can close itself', () => {
    const list = (close: () => void) => (
      <button type="button" onClick={close}>
        Finger scoop
      </button>
    );
    render(<ViewBar {...props({ features: { label: 'Bin features', list } })} />);
    expect(names()).toEqual(['Views', 'Cut view', 'Display', 'Bin features']);
    fireEvent.click(bar().getByRole('button', { name: 'Bin features' }));
    const menu = screen.getByRole('dialog', { name: 'Bin features' });
    fireEvent.click(within(menu).getByRole('button', { name: 'Finger scoop' }));
    expect(menu).not.toBeInTheDocument();
  });

  it('shows a cut that is on', () => {
    const cut = { on: true, panelOpen: false, onPress: vi.fn() };
    render(<ViewBar {...props({ cut })} />);
    const button = bar().getByRole('button', { name: 'Cut view' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(cut.onPress).toHaveBeenCalledOnce();
  });

  it('names no keys on a touch screen', () => {
    render(<ViewBar {...props({ showKeys: false, onReset: vi.fn() })} />);
    for (const el of bar().getAllByRole('button')) expect(el).not.toHaveAttribute('title');
  });

  it('opens each menu', () => {
    const parts = [
      {
        id: 'lid',
        name: 'Lid',
        value: 0,
        max: 90,
        unit: 'mm',
        together: 'Closed',
        apart: 'Open',
        action: 'Lift the lid',
        onChange: vi.fn(),
      },
    ];
    render(<ViewBar {...props({ apart: { parts } })} />);
    for (const name of ['Views', 'Display', 'Take apart']) {
      fireEvent.click(bar().getByRole('button', { name }));
      expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
      fireEvent.keyDown(document.body, { key: 'Escape' });
    }
  });
});
