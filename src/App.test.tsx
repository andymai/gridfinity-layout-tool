import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import type * as LazyComponents from './App.lazyComponents';
import { useBinExampleGalleryStore } from '@/core/store/binExampleGallery';
import { useCommunityPublishStore } from '@/core/store/communityPublish';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useViewStore } from '@/core/store/view';
import { useInteractionStore } from '@/core/store/interaction';
import { useSelectionStore } from '@/core/store/selection';
import { useLayoutConflictStore } from '@/core/store/layoutConflict';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { useSessionStore } from '@/core/sync/session/useSession';
import { binId, designId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import { commandBus, createCommand } from '@/core/cqrs';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { createLayoutEntry } from '@/core/storage';
import { useLibraryStore } from '@/core/store/library';
import { layoutAdapter } from '@/core/sync/adapters/layoutAdapter';
import { loadDesign, registerDesign, saveDesign } from '@/features/bin-designer';
import {
  removeRegistryEntry,
  upsertRegistryEntry,
} from '@/features/bin-designer/store/customBinRegistry';
import { getDesignStorePort } from '@/core/storage/designStorePort';
import { linkedDesignFacts } from '@/shared/utils/linkedDesignFacts';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import {
  createTestBin,
  createTestLayout,
  createTestLibrary,
  expectOk,
  resetAllStores,
} from '@/test/testUtils';
import { BREAKPOINTS } from '@/core/constants';
import { useLinkingStore } from '@/features/design-linking/store';
import { captureException } from '@/shared/analytics/posthog';
import en from '@/i18n/locales/en';

const chunks = vi.hoisted(() => {
  let arrive = (): void => {};
  const arrival = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return {
    missing: '',
    late: '',
    arrival,
    arrive: () => arrive(),
    load: () =>
      Promise.reject(new Error('Failed to fetch dynamically imported module: /assets/x.js')),
  };
});
vi.mock('@/shared/pwa/staleRecovery', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  recoverStaleBundle: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  captureException: vi.fn(),
}));
vi.mock('./App.lazyComponents', async (importOriginal) => {
  const { routePage, ...components } = await importOriginal<typeof LazyComponents>();
  const { createElement } = await import('react');
  const { lazyWithRetry } = await import('@/shared/utils/lazyWithRetry');
  const withMissingChunk = Object.entries(components).map(([name, Component]) => {
    const Missing = lazyWithRetry<typeof Component>(chunks.load, 0);
    const Loaded = (props: object) => createElement(Component, props);
    const Late = lazyWithRetry(() => chunks.arrival.then(() => ({ default: Loaded })));
    return [
      name,
      (props: object) => {
        if (name === chunks.missing) return createElement(Missing, props);
        return createElement(name === chunks.late ? Late : Loaded, props);
      },
    ];
  });
  return { routePage, ...Object.fromEntries(withMissingChunk) };
});

const originalWidth = window.innerWidth;

/** Puts one bin on the grid, 2 wide as its design is, and selects it. */
async function selectLinkedBin() {
  const tray = expectOk(
    await saveDesign({
      name: 'Tray',
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3 },
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
  registerDesign(tray);
  const bin = createTestBin({
    width: gridUnits(2),
    depth: gridUnits(2),
    height: heightUnits(3),
    linkedDesignId: tray.id,
  });
  act(() => useLayoutStore.setState({ layout: createTestLayout({ bins: [bin] }) }));
  // The new layout's first layer becomes active, which clears the selection.
  act(() => useSelectionStore.getState().setSelectedBin(bin.id));
  return {
    design: tray.id,
    width: () => useLayoutStore.getState().layout.bins.find((b) => b.id === bin.id)?.width,
  };
}

function setViewportWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

describe('App startup', () => {
  const tray = {
    id: designId('startup-tray'),
    name: 'Tray',
    width: 3,
    depth: 1,
    height: 4,
    updatedAt: '2026-05-19T00:00:00.000Z',
  };
  beforeEach(() => {
    resetAllStores();
  });
  afterEach(() => {
    removeRegistryEntry(tray.id);
  });

  it('knows the saved designs before the first render', () => {
    upsertRegistryEntry(tray);

    expect(linkedDesignFacts(tray.id)).toMatchObject({ width: 3, depth: 1, height: 4 });
    expect(getDesignStorePort()).not.toBeNull();
  });
});

describe('App with a layout that storage lost', () => {
  it('takes it out of the library, and does not delete it from the account', async () => {
    const lost = createTestLibrary(layoutId('lost'));
    const { library } = expectOk(
      await createLayoutEntry(createTestLayout(), lost, { activate: true })
    );
    useLibraryStore.getState().setLibrary(library);
    const deleted: string[] = [];
    const unsubscribe = layoutAdapter.subscribe(({ kind, id }) => {
      if (kind === 'delete') deleted.push(id);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    render(<App />);
    const ids = (): string[] => useLibraryStore.getState().library.entries.map(({ id }) => id);
    await waitFor(() => expect(ids()).not.toContain('lost'), { timeout: 15_000 });
    unsubscribe();
    warn.mockRestore();
    expect(deleted).toEqual([]);
  }, 30_000);
});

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

describe('App help window', () => {
  beforeEach(() => {
    resetAllStores();
  });

  afterEach(() => {
    setViewportWidth(originalWidth);
    window.history.replaceState(null, '', '/');
  });

  it.each(['?', '/'])(
    'opens the shortcut list on the %s key in Layout on a phone',
    async (key) => {
      setViewportWidth(390);
      render(<App />);
      fireEvent.keyDown(window, { key });

      const dialog = await screen.findByRole(
        'dialog',
        { name: en['header.help'] },
        { timeout: 15_000 }
      );
      expect(within(dialog).getByRole('radio', { name: en['help.shortcuts'] })).toBeChecked();
    },
    30_000
  );

  it('does not open the touch guide again when a turned phone turns back', async () => {
    const help = { name: en['header.help'] };
    const resizeTo = (width: number) => {
      setViewportWidth(width);
      fireEvent(window, new Event('resize'));
    };
    const phoneNav = { name: en['mobile.nav.list'] };
    setViewportWidth(390);
    render(<App />);
    act(() => void window.dispatchEvent(new CustomEvent('open-help-modal')));
    await screen.findByRole('dialog', help, { timeout: 15_000 });

    resizeTo(844);
    await waitFor(() => expect(screen.queryByRole('button', phoneNav)).toBeNull());
    expect(screen.queryByRole('dialog', help)).toBeNull();

    resizeTo(390);
    await screen.findByRole('button', phoneNav);
    expect(screen.queryByRole('dialog', help)).toBeNull();
  }, 30_000);

  it.each([
    ['the touch guide in Layout on a phone', '/', 390, en['mobile.help.drawingSelection']],
    ['the tips in Bins on a phone', '/designer', 390, en['help.tipsInfo']],
    ['the shortcuts in Layout on a desktop', '/', BREAKPOINTS.LG, en['help.tipsInfo']],
  ])(
    'is one window with %s',
    async (_name, path, width, content) => {
      window.history.replaceState(null, '', path);
      setViewportWidth(width);
      render(<App />);
      act(() => void window.dispatchEvent(new CustomEvent('open-help-modal')));

      const help = { name: en['header.help'] };
      const dialog = await screen.findByRole('dialog', help, { timeout: 15_000 });
      expect(within(dialog).getByText(content, { selector: 'h3, button' })).toBeInTheDocument();
      expect(screen.getAllByRole('dialog', help)).toHaveLength(1);
      fireEvent.click(within(dialog).getByRole('button', { name: en['common.close'] }));
      await waitFor(() => expect(screen.queryByRole('dialog', help)).toBeNull());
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

describe('App with a Ko-fi gift that landed on the account', () => {
  afterEach(() => {
    act(() => {
      useSessionStore.setState({ status: 'anonymous', user: null });
      useToastStore.setState({ toasts: [] });
    });
    window.history.replaceState(null, '', '/');
  });

  it.each(['/', '/designer', '/supporters'])(
    'thanks on %s from what the session says, with no answer of Ask AI',
    (path) => {
      localStorage.removeItem('gridfinity-kofi-thanks-v1:u1');
      window.history.replaceState(null, '', path);
      render(<App />);
      const supporter = {
        until: new Date(Date.now() + 86_400_000).toISOString(),
        kofiAt: new Date().toISOString(),
      };
      act(() =>
        useSessionStore.setState({
          status: 'authenticated',
          user: { userId: 'u1', provider: 'google', email: 'maker@example.com', supporter },
        })
      );
      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        expect.stringContaining('Thank you for your gift on Ko-fi!'),
      ]);
    },
    30_000
  );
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

describe('App with a chunk that is slow to load', () => {
  beforeEach(() => {
    resetAllStores();
    return () => {
      chunks.late = '';
    };
  });

  it('keeps a resize of a linked bin made before the design-linking code is there', async () => {
    chunks.late = 'DesignLinkingDialogs';
    render(<App />);
    const { design, width } = await selectLinkedBin();

    fireEvent.click(await screen.findByRole('button', { name: /^increase width/i }));
    expect(width()).toBe(3);
    await act(async () => chunks.arrive());

    await waitFor(async () => expect(expectOk(await loadDesign(design)).params?.width).toBe(3), {
      timeout: 15_000,
    });
    expect(width()).toBe(3);
  }, 30_000);
});

describe('App with a chunk that does not load', () => {
  // These are the whole screen, so the root boundary is the right place for their failure.
  const SCREENS = [
    'DesignerRoute',
    'BaseplateRoute',
    'LabelsPage',
    'SupportersPage',
    'Your2026Page',
    'ConnectPage',
    'CommunityPage',
    'DevThumbnailRoute',
    'MobileLayout',
    'CollabProvider',
  ];
  const BACKGROUND = [
    'LazySyncSessionMount',
    'DesignLinkingDialogs',
    'BaseplateLibraryInitMount',
    'SharedLayoutImporter',
  ];
  const OPENED: Readonly<Record<string, () => void>> = {
    DesignGalleryModal: () => useBinExampleGalleryStore.getState().open(),
    WhatsNewModal: () => useViewStore.getState().setWhatsNewOpen(true),
    LabelsDialog: () => useViewStore.getState().setLabelsOpen(true),
    CommunityPublishDialog: () => useCommunityPublishStore.setState({ isOpen: true }),
    CommandPalette: () =>
      window.dispatchEvent(new CustomEvent('open-command-palette', { detail: {} })),
    HelpModal: () => window.dispatchEvent(new CustomEvent('open-help-modal')),
  };

  beforeEach(() => {
    resetAllStores();
    useCommunityPublishStore.getState().close();
    vi.mocked(captureException).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    chunks.missing = '';
    setViewportWidth(originalWidth);
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('has a case here for every lazy part of the app', async () => {
    const { routePage: _, ...components } = await import('./App.lazyComponents');
    expect(
      [...SCREENS, ...BACKGROUND, ...Object.keys(OPENED), 'SharedLayoutBanner'].sort()
    ).toEqual(Object.keys(components).sort());
  });

  it.each(BACKGROUND)(
    'shows the grid and no message without %s',
    async (name) => {
      window.history.replaceState(null, '', '/#share=x');
      chunks.missing = name;
      render(<App />);
      await waitFor(() =>
        expect(captureException).toHaveBeenCalledWith(
          expect.any(Error),
          expect.objectContaining({ boundary: 'background-mount' })
        )
      );
      expect(screen.getByRole('application')).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: en['errorBoundary.heading'] })).toBeNull();
    },
    30_000
  );

  it.each(Object.entries(OPENED))(
    'offers a reload over the grid when someone opens %s, until they close it',
    async (name, open) => {
      chunks.missing = name;
      render(<App />);
      act(open);
      const message = await screen.findByRole('dialog', { name: en['errorBoundary.heading'] });
      expect(within(message).getByRole('button', { name: 'Reload' })).toBeInTheDocument();

      fireEvent.click(within(message).getByRole('button', { name: 'Cancel' }));
      expect(message).not.toBeInTheDocument();
      expect(screen.getByRole('application')).toBeInTheDocument();
    },
    30_000
  );

  it.each([
    ['tablet', BREAKPOINTS.MD],
    ['desktop', BREAKPOINTS.LG],
  ])(
    'says on %s that a shared preview is open, for as long as it is, without its banner',
    async (_shell, width) => {
      setViewportWidth(width);
      chunks.missing = 'SharedLayoutBanner';
      render(<App />);
      act(() =>
        useSharedPreviewStore.getState().setSharedLayoutPreview(createTestLayout(), 'Shared drawer')
      );
      expect(await screen.findByText('Viewing "Shared drawer"')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
      expect(screen.getByRole('application')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();

      act(() => useSharedPreviewStore.getState().clearSharedLayoutPreview());
      expect(screen.queryByText('Viewing "Shared drawer"')).toBeNull();
    },
    30_000
  );

  it('takes back a resize of a linked bin that cannot reach its design, and says so', async () => {
    chunks.missing = 'DesignLinkingDialogs';
    render(<App />);
    await waitFor(() => expect(captureException).toHaveBeenCalled());
    const { design, width } = await selectLinkedBin();

    fireEvent.click(await screen.findByRole('button', { name: /^increase width/i }));

    expect(await screen.findByText('Failed to update linked design')).toBeInTheDocument();
    expect(width()).toBe(2);
    expect(screen.getByRole('spinbutton', { name: 'Width' })).toHaveValue(2);
    expect(expectOk(await loadDesign(design)).params?.width).toBe(2);
  }, 30_000);
});
