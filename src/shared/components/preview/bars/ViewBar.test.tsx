import { createRef } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureListHandle } from './ViewBar';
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

  describe('where not all of it fits', () => {
    let room = 0;
    beforeEach(() => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe(): void {}
          disconnect(): void {}
        }
      );
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
        this: HTMLElement
      ) {
        return this.querySelectorAll('button').length * 60;
      });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('gives Reset view, then the features, a row of their own before any label goes', () => {
      const features = { label: 'Bin features', list: () => null };
      const rowsIn = (px: number, isMobile = true) => {
        room = px;
        const { unmount } = render(
          <ViewBar {...props({ onReset: vi.fn(), features, isMobile })} />
        );
        const inBar = names();
        const all = screen.getAllByRole('button').map((el) => el.textContent);
        unmount();
        return [inBar, all.filter((name) => !inBar.includes(name))];
      };
      const three = ['Views', 'Cut view', 'Display'];
      expect(rowsIn(300)).toEqual([['Reset view', ...three, 'Bin features'], []]);
      expect(rowsIn(299)).toEqual([[...three, 'Bin features'], ['Reset view']]);
      expect(rowsIn(239)).toEqual([three, ['Reset view', 'Bin features']]);
      expect(rowsIn(179)[0]).toEqual(['', '', '']);
      // With a pointer, the icons have tooltips.
      expect(rowsIn(299, false)).toEqual([['', '', '', '', ''], []]);
    });

    it('keeps the list open, and the keyboard in it, while its button changes rows', () => {
      room = 240;
      const features = { label: 'Bin features', list: () => <button type="button">Add</button> };
      const { rerender } = render(<ViewBar {...props({ features, isMobile: true })} />);
      expect(names()).toContain('Bin features');
      fireEvent.click(screen.getByRole('button', { name: 'Bin features' }));
      const add = screen.getByRole('button', { name: 'Add' });
      expect(add).toHaveFocus();
      const apart = { parts: [], pieces: { apart: false, onChange: vi.fn() } };
      rerender(<ViewBar {...props({ features, isMobile: true, apart })} />);
      expect(names()).not.toContain('Bin features');
      expect(screen.getByRole('button', { name: 'Add' })).toBe(add);
      expect(add).toHaveFocus();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Bin features' })).toHaveFocus();
    });

    it('opens the list for another part of the page', () => {
      const handle = createRef<FeatureListHandle>();
      const features = {
        label: 'Bin features',
        handle,
        list: () => <button type="button">Add</button>,
      };
      render(<ViewBar {...props({ features })} />);
      act(() => handle.current?.open());
      expect(screen.getByRole('dialog', { name: 'Bin features' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add' })).toHaveFocus();
    });

    it('does not open the list again after it was away', () => {
      const features = { label: 'Bin features', list: () => null };
      const { rerender } = render(<ViewBar {...props({ features })} />);
      fireEvent.click(screen.getByRole('button', { name: 'Bin features' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      rerender(<ViewBar {...props()} />);
      rerender(<ViewBar {...props({ features })} />);
      expect(screen.queryByRole('dialog')).toBeNull();
    });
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
        slide: {
          value: 0,
          max: 90,
          unit: 'mm',
          together: 'Closed',
          apart: 'Open',
          action: 'Lift the lid',
          onChange: vi.fn(),
        },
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
