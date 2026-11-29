import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import App from './App';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutConflictStore } from '@/core/store/layoutConflict';
import { useLayoutStore } from '@/core/store/layout';
import { layoutId } from '@/core/types';
import { BREAKPOINTS } from '@/core/constants';

const originalWidth = window.innerWidth;

function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

describe('App live region', () => {
  beforeEach(() => {
    useInteractionStore.setState({ liveMessage: null });
  });

  afterEach(() => {
    setViewportWidth(originalWidth);
  });

  it.each([
    ['mobile', 390],
    ['tablet', BREAKPOINTS.MD],
    ['desktop', BREAKPOINTS.LG],
  ])(
    'reads an announcement into exactly one live region on %s',
    (_shell, width) => {
      setViewportWidth(width);
      render(<App />);

      act(() => {
        useInteractionStore.getState().announceToScreenReader('Share failed');
      });

      const regions = screen.getAllByText('Share failed');
      expect(regions).toHaveLength(1);
      expect(regions[0]).toHaveAttribute('role', 'status');
      expect(regions[0]).toHaveAttribute('aria-live', 'polite');
    },
    30_000
  );
});

describe('App conflict dialog', () => {
  afterEach(() => {
    useLayoutConflictStore.setState({ layoutId: null });
    window.history.replaceState(null, '', '/');
  });

  it('opens on a route outside the layout planner', async () => {
    window.history.replaceState(null, '', '/designer');
    const open = layoutId('open-layout');
    useLayoutStore.setState({ activeLayoutId: open });
    render(<App />);

    act(() => {
      useLayoutConflictStore.getState().raise(open);
    });

    expect(await screen.findByText('This layout changed in another window')).toBeInTheDocument();
  }, 30_000);
});
