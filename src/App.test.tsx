import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutConflictStore } from '@/core/store/layoutConflict';
import { useLayoutStore } from '@/core/store/layout';
import { binId, designId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import { commandBus, createCommand } from '@/core/cqrs';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLibraryStore } from '@/core/store/library';
import { loadDesign, registerDesign, saveDesign } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { createTestBin, createTestLayout, expectOk } from '@/test/testUtils';
import { BREAKPOINTS } from '@/core/constants';
import { useLinkingStore } from '@/features/design-linking/store';
import en from '@/i18n/locales/en';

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

// Its listeners sync designs and bins, so a second mount repeats every sync.
describe('App design-linking dialogs', () => {
  afterEach(() => {
    setViewportWidth(originalWidth);
    useLinkingStore.getState().hideDeleteWarning();
  });

  it.each([
    ['mobile', 390],
    ['tablet', BREAKPOINTS.MD],
    ['desktop', BREAKPOINTS.LG],
  ])(
    'mounts them once on %s',
    async (_shell, width) => {
      setViewportWidth(width);
      render(<App />);
      act(() => {
        useLinkingStore
          .getState()
          .showDeleteWarning(designId('d1'), 'Tray', [binId('b1')], vi.fn(), vi.fn());
      });

      const warning = { name: en['designLinking.deleteWarning.title'] };
      await screen.findByRole('dialog', warning, { timeout: 15_000 });
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
      expect(screen.getAllByRole('dialog', warning)).toHaveLength(1);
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

describe('App command palette', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('opens from the keyboard in the bin designer', async () => {
    window.history.replaceState(null, '', '/designer');
    render(<App />);
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    expect(
      await screen.findByPlaceholderText(en['commandPalette.placeholder'])
    ).toBeInTheDocument();
  }, 30_000);
});

describe('App drawer margin', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('writes a padding edit on the baseplate page into the design of an extended bin', async () => {
    window.history.replaceState(null, '', '/baseplate');
    const tray = expectOk(
      await saveDesign({
        name: 'Tray',
        params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3 },
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    registerDesign(tray);
    const baseplateParams = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(8) };
    const extended = createTestBin({
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(2),
      depth: gridUnits(2),
      height: heightUnits(3),
      linkedDesignId: tray.id,
      extendToMargin: true,
    });
    render(<App />);
    act(() => {
      useLibraryStore.setState((state) => ({ library: { ...state.library, entries: [] } }));
      useLayoutStore
        .getState()
        .importLayout(
          createTestLayout({ baseplateParams, bins: [extended] }),
          layoutId('margin'),
          'init'
        );
    });
    act(() => {
      commandBus.dispatch(
        createCommand('layout.setBaseplateParams', {
          params: { ...baseplateParams, paddingLeft: mm(11) },
        })
      );
    });
    await waitFor(
      async () =>
        expect(expectOk(await loadDesign(tray.id)).params?.overhang).toMatchObject({ left: 11 }),
      { timeout: 15_000 }
    );
  }, 30_000);
});
