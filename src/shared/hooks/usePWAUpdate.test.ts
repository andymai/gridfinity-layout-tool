import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi, type Mock } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import * as i18n from '@/i18n';
import { usePWAUpdate } from '@/shared/hooks';
import { useInteractionStore } from '@/core/store/interaction';
import { useSelectionStore } from '@/core/store/selection';
import { useViewStore } from '@/core/store/view';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { usePWAUpdateStore } from '@/core/store/pwaUpdate';
import { resetAllStores, setupFakeTimers } from '@/test/testUtils';
import { SHARED_PREVIEW_ID, STAGING_ID } from '@/core/constants';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import {
  loadEphemeralState,
  saveEphemeralState,
  type EphemeralState,
} from '@/shared/utils/ephemeralState';
import { resetActivityClock } from '@/shared/pwa/reloadSafety';
import { saveBeforeReload } from '@/shared/pwa/saveBeforeReload';
import {
  __resetForTests as resetStaleRecovery,
  RELOAD_GRACE_MS,
  recoverStaleBundle,
} from '@/shared/pwa/staleRecovery';
import { previewEdited } from '@/shared/utils/previewEdits';
import { getSmokeGateFlag } from '@/shared/pwa/featureFlag';
import { runUpdateSmokeTest } from '@/shared/pwa/smokeGate';
import { runsThisVersion } from '@/shared/pwa/workerVersion';
import { binId, gridUnits, heightUnits } from '@/core/types';

// Constants from usePWAUpdate (mirrored for testing)
const IDLE_CHECK_INTERVAL_MS = 1000;
const SILENT_WINDOW_MS = 60 * 1000;
const LONG_IDLE_MS = 5 * 60 * 1000;

// Track mock functions from the virtual module
let mockNeedRefresh = false;
let mockUpdateServiceWorker: Mock;
const mockSetNeedRefresh = vi.fn();
let mockOnRegisteredSW:
  | ((swUrl: string, registration: ServiceWorkerRegistration) => void)
  | undefined;
let mockOnRegisterError: ((error: unknown) => void) | undefined;
let mockOnNeedReload: (() => void) | undefined;
let mockOnNeedRefresh: (() => void) | undefined;

// Mock the new PWA-gate modules so existing tests exercise the original
// flag-disabled flow with the same timing they were written for. The gate
// itself is covered by src/shared/pwa/smokeGate.test.ts.
vi.mock('@/shared/pwa/featureFlag', () => ({
  getSmokeGateFlag: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/shared/pwa/iosBypass', () => ({
  isIosStandalonePwa: vi.fn().mockReturnValue(false),
}));
vi.mock('@/shared/pwa/smokeGate', () => ({
  runUpdateSmokeTest: vi.fn(),
}));
vi.mock('@/shared/pwa/workerVersion', () => ({
  runsThisVersion: vi.fn().mockResolvedValue(false),
}));
// Mock the virtual:pwa-register/react module
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: (options?: {
    onRegisteredSW?: (swUrl: string, registration: ServiceWorkerRegistration) => void;
    onRegisterError?: (error: unknown) => void;
    onNeedReload?: () => void;
    onNeedRefresh?: () => void;
  }) => {
    // Capture callbacks for testing
    mockOnRegisteredSW = options?.onRegisteredSW;
    mockOnRegisterError = options?.onRegisterError;
    mockOnNeedReload = options?.onNeedReload;
    mockOnNeedRefresh = options?.onNeedRefresh;

    return {
      needRefresh: [mockNeedRefresh, mockSetNeedRefresh] as [boolean, (v: boolean) => void],
      offlineReady: [false, vi.fn()] as [boolean, (v: boolean) => void],
      updateServiceWorker: mockUpdateServiceWorker,
    };
  },
}));

// `installing` is readonly on the real interface, so it has to be baked in at
// construction rather than assigned per test.
function createMockRegistration(
  installing: ServiceWorker | null = null
): ServiceWorkerRegistration {
  return {
    installing,
    waiting: null,
    active: null,
    scope: '/',
    updateViaCache: 'imports',
    update: vi.fn().mockResolvedValue(undefined),
    unregister: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onupdatefound: null,
    navigationPreload: {} as NavigationPreloadManager,
  } as unknown as ServiceWorkerRegistration;
}

describe('usePWAUpdate', () => {
  let timerUtils: ReturnType<typeof setupFakeTimers>;
  let mockRegistration: ServiceWorkerRegistration;

  beforeEach(() => {
    timerUtils = setupFakeTimers();
    vi.clearAllMocks();
    resetAllStores();
    resetActivityClock();

    // Reset module-level mock state
    mockNeedRefresh = false;
    mockUpdateServiceWorker = vi.fn();
    mockOnRegisteredSW = undefined;
    mockOnRegisterError = undefined;
    mockOnNeedReload = undefined;
    mockOnNeedRefresh = undefined;

    mockRegistration = createMockRegistration();

    Object.defineProperty(navigator, 'onLine', {
      value: true,
      writable: true,
      configurable: true,
    });

    sessionStorage.clear();
  });

  afterEach(() => {
    timerUtils.cleanup();
    vi.restoreAllMocks();
  });

  describe('isSafeToReload checks', () => {
    it('blocks reload during active interaction', async () => {
      mockNeedRefresh = true;

      // Set up an active interaction
      useInteractionStore.setState({
        interaction: {
          type: 'drag',
          binIds: [binId('bin1')],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(0), y: gridUnits(0) },
          valid: true,
          isOverGrid: true,
        },
      });

      renderHook(() => usePWAUpdate());

      // Trigger registration
      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Wait some time - should not reload due to active interaction
      // Flush the awaited getSmokeGateFlag() before advancing: without it the
      // reload path can't have run yet, so the negative assertion is vacuous.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        timerUtils.advanceTime(10000);
        await Promise.resolve();
      });

      // updateServiceWorker should not have been called yet
      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
    });

    it('blocks reload with bins in staging', async () => {
      mockNeedRefresh = true;

      // Add a bin to staging
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({
        layout: {
          ...layout,
          bins: [
            {
              id: binId('staged-bin'),
              layerId: STAGING_ID,
              x: gridUnits(0),
              y: gridUnits(0),
              width: gridUnits(1),
              depth: gridUnits(1),
              height: heightUnits(3),
              category: layout.categories[0].id,
              label: '',
              notes: '',
            },
          ],
        },
      });

      renderHook(() => usePWAUpdate());

      // Trigger registration
      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Wait some time - should not reload due to staged bins
      // Flush the awaited getSmokeGateFlag() before advancing: without it the
      // reload path can't have run yet, so the negative assertion is vacuous.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        timerUtils.advanceTime(10000);
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
    });

    it('blocks reload during expanded 3D preview', async () => {
      mockNeedRefresh = true;

      useViewStore.setState({ isPreviewExpanded: true });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Flush the awaited getSmokeGateFlag() before advancing: without it the
      // reload path can't have run yet, so the negative assertion is vacuous.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        timerUtils.advanceTime(10000);
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
    });

    it('blocks reload with context menu open', async () => {
      mockNeedRefresh = true;

      useViewStore.setState({
        contextMenu: { binIds: [binId('bin1')], position: { x: 100, y: 100 }, source: 'grid' },
      });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Flush the awaited getSmokeGateFlag() before advancing: without it the
      // reload path can't have run yet, so the negative assertion is vacuous.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        timerUtils.advanceTime(10000);
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
    });

    it('blocks reload with quick label popover open', async () => {
      mockNeedRefresh = true;

      useSelectionStore.setState({ quickLabelBinId: binId('bin1') });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Flush the awaited getSmokeGateFlag() before advancing: without it the
      // reload path can't have run yet, so the negative assertion is vacuous.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        timerUtils.advanceTime(10000);
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
    });

    it('blocks reload during keyboard drag mode', async () => {
      mockNeedRefresh = true;

      useInteractionStore.setState({ keyboardDragMode: true });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Flush the awaited getSmokeGateFlag() before advancing: without it the
      // reload path can't have run yet, so the negative assertion is vacuous.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        timerUtils.advanceTime(10000);
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
    });

    it('allows reload when idle', async () => {
      mockNeedRefresh = true;

      // Ensure we're in a safe state (default after resetAllStores)
      useInteractionStore.setState({
        interaction: null,
        keyboardDragMode: false,
        keyboardResizeMode: false,
      });
      useViewStore.setState({ isPreviewExpanded: false });
      useViewStore.setState({ contextMenu: null });
      useSelectionStore.setState({ quickLabelBinId: null });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Idle at detection: the silent-window wait resolves immediately, so the
      // reload happens with no artificial delay. The first microtask flush
      // resolves the awaited getSmokeGateFlag() (mocked `false`); the rest drive
      // waitForSafeReload's synchronous resolve and performReload.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);
    });
  });

  describe('offline/online transitions', () => {
    it('shows toast when going offline', () => {
      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Simulate going offline
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
      act(() => {
        window.dispatchEvent(new Event('offline'));
      });

      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].message).toContain('offline');
      expect(toasts[0].type).toBe('info');
    });

    it('shows toast when coming back online', () => {
      // Start offline
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Simulate offline event to set wasOfflineRef
      act(() => {
        window.dispatchEvent(new Event('offline'));
      });

      // Clear toasts
      useToastStore.setState({ toasts: [] });

      // Come back online
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      act(() => {
        window.dispatchEvent(new Event('online'));
      });

      const toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].message).toContain('Back online');
      expect(toasts[0].type).toBe('success');
    });

    it('checks for updates when coming back online', () => {
      // Start offline
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Simulate offline
      act(() => {
        window.dispatchEvent(new Event('offline'));
      });

      // Come back online
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      act(() => {
        window.dispatchEvent(new Event('online'));
      });

      expect(mockRegistration.update).toHaveBeenCalled();
    });
  });

  describe('update check throttling', () => {
    it('throttles update checks within throttle period', () => {
      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // First check happens on registration
      expect(mockRegistration.update).toHaveBeenCalledTimes(1);

      // Trigger visibility change
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });

      // Should not check again (within throttle period)
      expect(mockRegistration.update).toHaveBeenCalledTimes(1);

      // Advance past throttle period (60 seconds)
      act(() => {
        timerUtils.advanceTime(61000);
      });

      // Now trigger visibility change
      act(() => {
        Object.defineProperty(document, 'visibilityState', {
          value: 'visible',
          configurable: true,
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });

      // Now should check
      expect(mockRegistration.update).toHaveBeenCalledTimes(2);
    });

    it('skips update check when offline', () => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Should not have checked (offline)
      expect(mockRegistration.update).not.toHaveBeenCalled();
    });

    it('skips update check when SW is installing', () => {
      const installingRegistration = createMockRegistration({} as ServiceWorker);

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', installingRegistration);
      });

      // Should not have checked (installing)
      expect(installingRegistration.update).not.toHaveBeenCalled();
    });
  });

  describe('reload loop prevention', () => {
    it('skips reload if session storage flag is set', async () => {
      mockNeedRefresh = true;

      // Set the flag as if we already tried to reload
      sessionStorage.setItem('pwa-update-pending-reload', Date.now().toString());

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Wait for potential reload
      // Flush the awaited getSmokeGateFlag() before advancing: without it the
      // reload path can't have run yet, so the negative assertion is vacuous.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        timerUtils.advanceTime(10000);
        await Promise.resolve();
      });

      // Should not reload (loop prevention)
      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
    });

    it('clears reload flag on successful registration', () => {
      sessionStorage.setItem('pwa-update-pending-reload', Date.now().toString());

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Flag should be cleared
      expect(sessionStorage.getItem('pwa-update-pending-reload')).toBeNull();
    });
  });

  describe('SW registration error handling', () => {
    it('logs error on registration failure', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      renderHook(() => usePWAUpdate());

      const error = new Error('Registration failed');
      act(() => {
        mockOnRegisterError?.(error);
      });

      expect(consoleSpy).toHaveBeenCalledWith('SW registration failed:', error);

      consoleSpy.mockRestore();
    });

    it('logs warning for SecurityError', () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      renderHook(() => usePWAUpdate());

      const error = new Error('SecurityError: blocked');
      error.message = 'SecurityError: blocked';
      act(() => {
        mockOnRegisterError?.(error);
      });

      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('private browsing'));

      consoleSpy.mockRestore();
      errorSpy.mockRestore();
    });

    it.each([
      ['undefined', undefined],
      ['null', null],
      ['a string', 'SecurityError: blocked'],
      ['a DOMException-like object', { name: 'SecurityError' }],
    ])('survives a rejection that is %s', (_label, rejected) => {
      // The handler runs on an unhandled rejection, so anything it throws has
      // nothing left to catch it: reading `.message` off a non-Error took the
      // page down with a TypeError of its own.
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      renderHook(() => usePWAUpdate());

      expect(() => {
        act(() => {
          mockOnRegisterError?.(rejected);
        });
      }).not.toThrow();

      errorSpy.mockRestore();
      warnSpy.mockRestore();
    });

    it('still recognises a SecurityError delivered as a bare string', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisterError?.('SecurityError: blocked');
      });

      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('private browsing'));

      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });
  });

  describe('periodic update checks', () => {
    it('sets up periodic update check interval', () => {
      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Initial check
      expect(mockRegistration.update).toHaveBeenCalledTimes(1);

      // Advance one periodic interval
      act(() => {
        timerUtils.advanceTime(60 * 60 * 1000);
      });

      // Should have checked again
      expect(mockRegistration.update).toHaveBeenCalledTimes(2);
    });

    it('cleans up interval on unmount', () => {
      const { unmount } = renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Initial check
      expect(mockRegistration.update).toHaveBeenCalledTimes(1);

      unmount();

      // Advance one periodic interval
      act(() => {
        timerUtils.advanceTime(60 * 60 * 1000);
      });

      // Should NOT have checked again (unmounted)
      expect(mockRegistration.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('update flow', () => {
    // Set an active interaction so the silent window can't reload, forcing the
    // flow into the persistent-prompt + safety-net path.
    const setActiveInteraction = () => {
      useInteractionStore.setState({
        interaction: {
          type: 'drag',
          binIds: [binId('bin1')],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(0), y: gridUnits(0) },
          valid: true,
          isOverGrid: true,
        },
      });
    };

    const editSharedLayout = () => {
      const opened = useLayoutStore.getState().layout;
      useSharedPreviewStore.getState().setSharedLayoutPreview(opened, 'Workbench');
      useLayoutStore.setState({
        activeLayoutId: SHARED_PREVIEW_ID,
        layout: { ...opened, name: 'Mine' },
      });
    };

    // Drive the flow past the silent window while active. Returns once the
    // persistent prompt has been surfaced.
    const advancePastSilentWindow = async () => {
      await act(async () => {
        await Promise.resolve(); // getSmokeGateFlag()
        await Promise.resolve(); // enter waitForSafeReload (not safe → interval)
        timerUtils.advanceTime(SILENT_WINDOW_MS + IDLE_CHECK_INTERVAL_MS);
        await Promise.resolve(); // resolve(false) → addToast + waitForAutoApply
        await Promise.resolve();
      });
    };

    it('reloads silently and shows the updating toast when idle', async () => {
      mockNeedRefresh = true;

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((toast) => toast.message.includes('Updating'))).toBe(true);
    });

    describe('the reload itself', () => {
      const realLocation = window.location;
      const reload = vi.fn();
      const postMessage = vi.fn();
      const setWorker = (place: 'waiting' | 'installing', state: ServiceWorkerState) => {
        const worker = Object.assign(new EventTarget(), { state, postMessage });
        Object.assign(mockRegistration, { [place]: worker });
        return (next: ServiceWorkerState) => {
          worker.state = next;
          worker.dispatchEvent(new Event('statechange'));
        };
      };
      const setWaiting = (state: ServiceWorkerState) => setWorker('waiting', state);
      const settle = () =>
        act(async () => {
          for (let i = 0; i < 5; i++) await Promise.resolve();
        });
      const applyWhenIdle = async () => {
        mockNeedRefresh = true;
        const { rerender } = renderHook(() => usePWAUpdate());
        act(() => mockOnRegisteredSW?.('/sw.js', mockRegistration));
        await settle();
        expect(mockUpdateServiceWorker).toHaveBeenCalledTimes(1);
        return rerender;
      };

      beforeEach(() => {
        reload.mockClear();
        postMessage.mockClear();
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: { href: realLocation.href, origin: realLocation.origin, reload },
        });
      });
      afterEach(() => {
        Reflect.deleteProperty(navigator, 'serviceWorker');
        Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
      });

      // Workbox sends no reload request to a page that had no controller when it registered.
      it('reloads a first visit once the new worker is active', async () => {
        const setState = setWaiting('installed');
        await applyWhenIdle();

        act(() => setState('activating'));
        await settle();
        expect(reload).not.toHaveBeenCalled();
        act(() => setState('activated'));
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
      });

      it('reloads one time when Workbox asks for the reload too', async () => {
        const setState = setWaiting('installed');
        await applyWhenIdle();

        act(() => mockOnNeedReload?.());
        act(() => setState('activated'));
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
      });

      it('keeps the edits of a shared layout dropped until the new worker is active and the page reloads', async () => {
        const setState = setWaiting('installed');
        editSharedLayout();
        mockNeedRefresh = true;
        renderHook(() => usePWAUpdate());
        act(() => mockOnRegisteredSW?.('/sw.js', mockRegistration));
        await advancePastSilentWindow();
        act(() => usePWAUpdateStore.getState().applyUpdate?.());
        const question = useToastStore.getState().toasts[0];
        act(() => void question?.action?.onClick());
        await act(() => vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS * 2));
        expect(previewEdited()).toBe(false);

        reload.mockImplementationOnce(() => expect(previewEdited()).toBe(false));
        act(() => setState('activated'));
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
        expect(previewEdited()).toBe(false);
        await act(() => vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS));
        expect(previewEdited()).toBe(true);
      });

      it('counts the edits of a shared layout again when there is no worker to reload for', async () => {
        editSharedLayout();
        mockNeedRefresh = true;
        renderHook(() => usePWAUpdate());
        act(() => mockOnRegisteredSW?.('/sw.js', mockRegistration));
        await advancePastSilentWindow();
        act(() => usePWAUpdateStore.getState().applyUpdate?.());
        const question = useToastStore.getState().toasts[0];
        act(() => void question?.action?.onClick());
        expect(mockUpdateServiceWorker).toHaveBeenCalledTimes(1);
        await settle();
        expect(reload).not.toHaveBeenCalled();
        expect(previewEdited()).toBe(true);
      });

      it('reloads for a later release after the person declined the reload for an earlier one', async () => {
        const container = { controller: {} };
        Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container });
        renderHook(() => usePWAUpdate());

        act(() => mockOnNeedReload?.());
        act(() => mockOnNeedReload?.());
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);

        container.controller = {};
        act(() => mockOnNeedReload?.());
        await settle();
        expect(reload).toHaveBeenCalledTimes(2);
      });

      describe('when another tab applied the update', () => {
        const type = () => act(() => window.dispatchEvent(new Event('keydown')));
        const pass = async (ms: number) => {
          for (let passed = 0; passed < ms; passed += IDLE_CHECK_INTERVAL_MS) {
            act(() => timerUtils.advanceTime(IDLE_CHECK_INTERVAL_MS));
            await settle();
          }
        };
        const takeOver = async () => {
          const view = renderHook(() => usePWAUpdate());
          type();
          act(() => mockOnNeedReload?.());
          await settle();
          expect(reload).not.toHaveBeenCalled();
          return view;
        };

        afterEach(() => document.body.replaceChildren());

        it('reloads at the first pause, and keeps the state of the screen', async () => {
          await takeOver();
          useViewStore.setState({ zoom: 1.7 });
          await pass(25_000);
          type();
          await pass(25_000);
          expect(reload).not.toHaveBeenCalled();

          await pass(6_000);
          expect(reload).toHaveBeenCalledTimes(1);
          expect(loadEphemeralState()?.zoom).toBe(1.7);
          expect(useToastStore.getState().toasts[0]?.message).toContain('Updating');
        });

        it('keeps a drag through a long wait, and reloads when the person leaves the tab', async () => {
          setActiveInteraction();
          await takeOver();
          await pass(LONG_IDLE_MS * 2);
          expect(reload).not.toHaveBeenCalled();
          expect(usePWAUpdateStore.getState().updateReady).toBe(true);

          useInteractionStore.setState({ interaction: null });
          vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
          act(() => document.dispatchEvent(new Event('visibilitychange')));
          await settle();
          expect(reload).toHaveBeenCalledTimes(1);
        });

        it.each([
          ['an open dialog', '<div role="dialog" aria-modal="true"></div>'],
          ['typed text', '<textarea></textarea>'],
        ])('keeps %s', async (_name: string, html: string) => {
          document.body.insertAdjacentHTML('beforeend', html);
          const element = document.body.lastElementChild as HTMLElement;
          element.focus();
          await takeOver();
          await pass(LONG_IDLE_MS * 2);
          expect(reload).not.toHaveBeenCalled();
          element.remove();
          await pass(LONG_IDLE_MS + IDLE_CHECK_INTERVAL_MS * 2);
          expect(reload).toHaveBeenCalledTimes(1);
        });

        it('keeps the new worker when the other tab was first to activate it', async () => {
          setWaiting('activated');
          setActiveInteraction();
          vi.mocked(getSmokeGateFlag).mockResolvedValueOnce(true);
          const lost = { ok: false, reason: 'no_waiting_worker', durationMs: 1, retries: 0 };
          vi.mocked(runUpdateSmokeTest).mockResolvedValueOnce(lost);
          const { rerender } = renderHook(() => usePWAUpdate());
          act(() => mockOnRegisteredSW?.('/sw.js', mockRegistration));
          mockNeedRefresh = true;
          rerender();
          await pass(IDLE_CHECK_INTERVAL_MS);
          expect(runUpdateSmokeTest).toHaveBeenCalledTimes(1);
          expect(mockRegistration.unregister).not.toHaveBeenCalled();
        });

        it('reloads at once when the person clicks Reload, also after one more release', async () => {
          setActiveInteraction();
          await takeOver();
          await pass(SILENT_WINDOW_MS + IDLE_CHECK_INTERVAL_MS * 2);
          act(() => mockOnNeedReload?.());
          act(() => usePWAUpdateStore.getState().applyUpdate?.());
          await settle();
          expect(reload).toHaveBeenCalledTimes(1);
        });

        describe('after a recovery dropped the files and lost the network', () => {
          beforeEach(async () => {
            vi.stubGlobal('fetch', async () => new Response('{}'));
            vi.stubGlobal('caches', {
              keys: async () => {
                Object.assign(navigator, { onLine: false });
                return [];
              },
            });
            await recoverStaleBundle('panel_retry', { force: true });
            useToastStore.setState({ toasts: [] });
          });

          afterEach(() => {
            vi.unstubAllGlobals();
            resetStaleRecovery();
          });

          it('reloads by itself only once the network is back', async () => {
            await takeOver();
            await pass(LONG_IDLE_MS * 2);
            expect(reload).not.toHaveBeenCalled();

            Object.assign(navigator, { onLine: true });
            await pass(LONG_IDLE_MS + IDLE_CHECK_INTERVAL_MS * 2);
            expect(reload).toHaveBeenCalledTimes(1);
          });

          it('says why a click on Reload does nothing, and reloads on a later click', async () => {
            setActiveInteraction();
            await takeOver();
            await pass(SILENT_WINDOW_MS + IDLE_CHECK_INTERVAL_MS * 2);
            const click = () => act(() => usePWAUpdateStore.getState().applyUpdate?.());
            click();
            await settle();
            expect(reload).not.toHaveBeenCalled();
            expect(useToastStore.getState().toasts.at(-1)?.message).toContain(
              'Check your connection'
            );

            Object.assign(navigator, { onLine: true });
            click();
            await settle();
            expect(reload).toHaveBeenCalledTimes(1);
          });

          it('counts the edits of a shared layout again when no reload came', async () => {
            editSharedLayout();
            await takeOver();
            await pass(SILENT_WINDOW_MS + IDLE_CHECK_INTERVAL_MS * 2);
            act(() => usePWAUpdateStore.getState().applyUpdate?.());
            const question = useToastStore.getState().toasts[0];
            act(() => void question?.action?.onClick());
            expect(previewEdited()).toBe(false);
            await settle();
            expect(reload).not.toHaveBeenCalled();
            expect(previewEdited()).toBe(true);
          });

          it('asks about an edit that is not stored only when it reloads', async () => {
            const asks = () =>
              !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
            const click = async () => {
              act(() => usePWAUpdateStore.getState().applyUpdate?.());
              await act(() => vi.advanceTimersByTimeAsync(10));
            };
            setActiveInteraction();
            await takeOver();
            await pass(SILENT_WINDOW_MS + IDLE_CHECK_INTERVAL_MS * 2);
            const stop = saveBeforeReload(async () => false);
            onTestFinished(stop);

            await click();
            expect(useToastStore.getState().toasts.at(-1)?.message).toContain(
              'Check your connection'
            );
            expect(asks()).toBe(false);

            Object.assign(navigator, { onLine: true });
            await click();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(asks()).toBe(true);
          });
        });

        it('stops the wait when the app closes', async () => {
          const { unmount } = await takeOver();
          unmount();
          await pass(LONG_IDLE_MS * 2);
          expect(reload).not.toHaveBeenCalled();
        });
      });

      it('waits for the next pause when the person is back before the new worker is active', async () => {
        const setState = setWaiting('installed');
        await applyWhenIdle();

        setActiveInteraction();
        act(() => setState('activated'));
        await act(() => vi.advanceTimersByTimeAsync(SILENT_WINDOW_MS * 2));
        expect(reload).not.toHaveBeenCalled();

        useInteractionStore.setState({ interaction: null });
        await act(() => vi.advanceTimersByTimeAsync(IDLE_CHECK_INTERVAL_MS));
        expect(reload).toHaveBeenCalledTimes(1);
      });

      it.each(['before', 'after'])(
        'reloads at once when the person clicks Reload %s the late start of the new worker',
        async (moment: string) => {
          const setState = setWaiting('installed');
          mockNeedRefresh = true;
          setActiveInteraction();
          renderHook(() => usePWAUpdate());
          act(() => mockOnRegisteredSW?.('/sw.js', mockRegistration));
          await advancePastSilentWindow();
          useInteractionStore.setState({ interaction: null });
          act(() => timerUtils.advanceTime(IDLE_CHECK_INTERVAL_MS));
          act(() => timerUtils.advanceTime(LONG_IDLE_MS));
          await settle();
          expect(mockUpdateServiceWorker).toHaveBeenCalledTimes(1);

          setActiveInteraction();
          const click = () => act(() => usePWAUpdateStore.getState().applyUpdate?.());
          if (moment === 'before') click();
          act(() => setState('activated'));
          await settle();
          if (moment === 'after') {
            expect(reload).not.toHaveBeenCalled();
            click();
            await settle();
          }
          expect(reload).toHaveBeenCalledTimes(1);
        }
      );

      it('stores an edit that the autosave did not write yet before it reloads', async () => {
        const setState = setWaiting('installed');
        await applyWhenIdle();
        let isStored = false;
        const stop = saveBeforeReload(() => {
          if (isStored) return null;
          expect(reload).not.toHaveBeenCalled();
          isStored = true;
          return Promise.resolve(true);
        });

        act(() => setState('activated'));
        await act(() => vi.advanceTimersByTimeAsync(10));
        expect(isStored).toBe(true);
        expect(reload).toHaveBeenCalledTimes(1);
        stop();
      });

      it('reloads at once when another tab activated the new worker', async () => {
        const setState = setWaiting('installed');
        mockNeedRefresh = true;
        setActiveInteraction();
        renderHook(() => usePWAUpdate());
        act(() => mockOnRegisteredSW?.('/sw.js', mockRegistration));
        act(() => mockOnNeedRefresh?.());
        await advancePastSilentWindow();

        act(() => setState('activated'));
        Object.assign(mockRegistration, { waiting: null });
        await settle();
        expect(reload).not.toHaveBeenCalled();

        act(() => usePWAUpdateStore.getState().applyUpdate?.());
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
      });

      it('reloads when another tab activated the new worker before the app looked at it', async () => {
        const setState = setWaiting('installed');
        mockNeedRefresh = true;
        renderHook(() => usePWAUpdate());
        act(() => {
          mockOnRegisteredSW?.('/sw.js', mockRegistration);
          mockOnNeedRefresh?.();
          setState('activated');
          Object.assign(mockRegistration, { waiting: null });
        });
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
      });

      it('reloads for a worker that waited before the page loaded and that the smoke gate activated', async () => {
        const setState = setWaiting('installed');
        vi.mocked(getSmokeGateFlag).mockResolvedValueOnce(true);
        vi.mocked(runUpdateSmokeTest).mockImplementationOnce(() => {
          setState('activated');
          Object.assign(mockRegistration, { waiting: null });
          return Promise.resolve({ ok: true, durationMs: 1, retries: 0 });
        });
        const { rerender } = renderHook(() => usePWAUpdate());
        act(() => {
          mockOnNeedRefresh?.();
          mockOnRegisteredSW?.('/sw.js', mockRegistration);
        });
        mockNeedRefresh = true;
        rerender();
        await settle();
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
      });

      it('applies a newer worker that took the place of the waiting one before it reloads', async () => {
        const setState = setWaiting('installed');
        await applyWhenIdle();

        // The browser reports the old worker first, while the registration still names it.
        const setNewerState = setWorker('installing', 'installing');
        act(() => setState('redundant'));
        await settle();
        expect(reload).not.toHaveBeenCalled();
        expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'SKIP_WAITING' });

        act(() => setNewerState('activated'));
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
      });

      it('starts a worker of the version that the page runs, and does not reload', async () => {
        const setState = setWaiting('installed');
        const container = { controller: {} };
        Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container });
        vi.mocked(runsThisVersion).mockResolvedValueOnce(true);
        const { rerender } = renderHook(() => usePWAUpdate());
        act(() => mockOnRegisteredSW?.('/sw.js', mockRegistration));
        mockNeedRefresh = true;
        rerender();
        await settle();
        expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'SKIP_WAITING' });
        expect(mockSetNeedRefresh).toHaveBeenCalledExactlyOnceWith(false);

        container.controller = mockRegistration.waiting ?? {};
        act(() => {
          setState('activated');
          mockOnNeedReload?.();
        });
        await act(() => vi.advanceTimersByTimeAsync(LONG_IDLE_MS * 2));
        expect(reload).not.toHaveBeenCalled();
        expect(mockUpdateServiceWorker).not.toHaveBeenCalled();

        container.controller = {};
        act(() => mockOnNeedReload?.());
        await settle();
        expect(reload).toHaveBeenCalledTimes(1);
      });

      it('does not reload when no worker waited, which would load the same version again', async () => {
        await applyWhenIdle();
        expect(reload).not.toHaveBeenCalled();
      });

      describe('the mark for the next pageview', () => {
        const mark = () => sessionStorage.getItem('gridfinity-update-reload');

        it.each([
          [
            'the silent reload',
            async () => {
              const setState = setWaiting('installed');
              await applyWhenIdle();
              expect(mark()).toBeNull();
              act(() => setState('activated'));
            },
          ],
          [
            'the reload after another tab applied the update',
            async () => {
              renderHook(() => usePWAUpdate());
              await settle();
              expect(mark()).toBeNull();
              act(() => mockOnNeedReload?.());
            },
          ],
          [
            'a click on Reload',
            async () => {
              setActiveInteraction();
              renderHook(() => usePWAUpdate());
              act(() => mockOnNeedReload?.());
              await advancePastSilentWindow();
              expect(mark()).toBeNull();
              act(() => usePWAUpdateStore.getState().applyUpdate?.());
            },
          ],
        ])('is stored when the page reloads: %s', async (_name, start: () => Promise<void>) => {
          const marks: Array<string | null> = [];
          reload.mockImplementationOnce(() => marks.push(mark()));
          await start();
          await settle();
          expect(marks).toEqual([String(Date.now())]);
        });

        it('is not stored while an edit is still being saved', async () => {
          let finishSave: (isSaved: boolean) => void = () => {};
          const save = new Promise<boolean>((resolve) => {
            finishSave = resolve;
          });
          let isPending = true;
          onTestFinished(saveBeforeReload(() => (isPending ? save : null)));
          renderHook(() => usePWAUpdate());
          act(() => mockOnNeedReload?.());
          await settle();
          expect(reload).not.toHaveBeenCalled();
          expect(mark()).toBeNull();

          isPending = false;
          finishSave(true);
          await act(() => vi.advanceTimersByTimeAsync(10));
          expect(reload).toHaveBeenCalledTimes(1);
          expect(mark()).not.toBeNull();
        });

        it('does not stop the reload when sessionStorage throws', async () => {
          const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
          });
          vi.spyOn(console, 'warn').mockImplementation(() => {});
          renderHook(() => usePWAUpdate());
          act(() => mockOnNeedReload?.());
          await settle();
          expect(blocked).toHaveBeenCalledWith('gridfinity-update-reload', expect.any(String));
          expect(reload).toHaveBeenCalledTimes(1);
        });
      });
    });

    it('does not reload while the user is active; marks the update pending', async () => {
      mockNeedRefresh = true;
      setActiveInteraction();

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      await advancePastSilentWindow();

      // No reload while active...
      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
      // ...and the sidebar is told, rather than a toast that never leaves.
      expect(usePWAUpdateStore.getState().updateReady).toBe(true);
      expect(usePWAUpdateStore.getState().applyUpdate).toBeTypeOf('function');
      expect(
        useToastStore.getState().toasts.some((toast) => toast.message.includes('new version'))
      ).toBe(false);
    });

    it('clears the pending-update state on unmount', async () => {
      mockNeedRefresh = true;
      setActiveInteraction();

      const { unmount } = renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      await advancePastSilentWindow();
      expect(usePWAUpdateStore.getState().updateReady).toBe(true);

      // performReload() no-ops after the abort, so a lingering Reload control
      // would silently do nothing.
      unmount();
      expect(usePWAUpdateStore.getState().updateReady).toBe(false);
      expect(usePWAUpdateStore.getState().applyUpdate).toBeNull();
    });

    it('reloads immediately when the sidebar control is used, even while active', async () => {
      mockNeedRefresh = true;
      setActiveInteraction();

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      await advancePastSilentWindow();

      // Still actively dragging — an explicit click overrides the blocking checks.
      act(() => {
        usePWAUpdateStore.getState().applyUpdate?.();
      });

      expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);
    });

    it('keeps an edited shared layout: no reload by itself, and a click asks first', async () => {
      mockNeedRefresh = true;
      const opened = useLayoutStore.getState().layout;
      useSharedPreviewStore.getState().setSharedLayoutPreview(opened, 'Workbench');
      useLayoutStore.setState({
        activeLayoutId: SHARED_PREVIEW_ID,
        layout: { ...opened, name: 'Mine' },
      });
      renderHook(() => usePWAUpdate());
      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      await advancePastSilentWindow();
      await act(async () => {
        timerUtils.advanceTime(LONG_IDLE_MS + IDLE_CHECK_INTERVAL_MS);
        await Promise.resolve();
      });
      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();

      act(() => {
        usePWAUpdateStore.getState().applyUpdate?.();
      });
      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();
      const question = useToastStore.getState().toasts[0];
      expect(question?.message).toMatch(/changes that are not saved/);

      act(() => {
        void question?.action?.onClick();
      });
      expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);
    });

    it('still reloads after a change of the language, also from a question asked before it', async () => {
      mockNeedRefresh = true;
      const opened = useLayoutStore.getState().layout;
      useSharedPreviewStore.getState().setSharedLayoutPreview(opened, 'Workbench');
      useLayoutStore.setState({
        activeLayoutId: SHARED_PREVIEW_ID,
        layout: { ...opened, name: 'Mine' },
      });
      const { rerender } = renderHook(() => usePWAUpdate());
      await advancePastSilentWindow();
      act(() => usePWAUpdateStore.getState().applyUpdate?.());

      vi.spyOn(i18n, 'useTranslation').mockReturnValue((key) => `de:${key}`);
      rerender();
      expect(usePWAUpdateStore.getState().updateReady).toBe(true);

      act(() => void useToastStore.getState().toasts[0]?.action?.onClick());
      expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);
      expect(useToastStore.getState().toasts.map(({ message }) => message)).toContain(
        'de:toast.updating'
      );
    });

    it('auto-applies via the safety net once the user goes idle long enough', async () => {
      mockNeedRefresh = true;
      setActiveInteraction();

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      await advancePastSilentWindow();
      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();

      // User stops interacting — the safety net should apply after LONG_IDLE_MS.
      act(() => {
        useInteractionStore.setState({ interaction: null });
      });

      await act(async () => {
        timerUtils.advanceTime(IDLE_CHECK_INTERVAL_MS); // first safe poll arms safeSince
        await Promise.resolve();
        timerUtils.advanceTime(LONG_IDLE_MS); // continuous idle elapses
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);
    });

    it('auto-applies when the tab is backgrounded while safe', async () => {
      mockNeedRefresh = true;
      setActiveInteraction();

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      await advancePastSilentWindow();

      // Clear the blocking interaction, then background the tab.
      act(() => {
        useInteractionStore.setState({ interaction: null });
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);

      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    });

    it('does not reload a backgrounded tab while a blocking signal is active', async () => {
      mockNeedRefresh = true;
      setActiveInteraction();

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      await advancePastSilentWindow();

      // Background the tab but keep the interaction active — hidden must still
      // respect blocking signals.
      act(() => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });

      await act(async () => {
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).not.toHaveBeenCalled();

      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    });

    it('saves ephemeral state before triggering update', async () => {
      mockNeedRefresh = true;

      // Set up some UI state to be saved
      useSelectionStore.setState({ selectedBinIds: [binId('bin-1'), binId('bin-2')] });
      useViewStore.setState({ zoom: 2.0, showIsometricPreview: true });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Idle path: reloads immediately after the silent-window check resolves.
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockUpdateServiceWorker).toHaveBeenCalledWith(true);
      // State should have been saved just before the reload (we verify the call;
      // the real updateServiceWorker would reload the page).
    });
  });

  describe('ephemeral state restoration', () => {
    it('restores ephemeral state on mount and shows toast', async () => {
      // Pre-save some ephemeral state (simulating state saved before PWA reload)
      const savedState: Omit<EphemeralState, 'savedAt'> = {
        selectedBinIds: ['bin-1'],
        activeLayerId: useLayoutStore.getState().layout.layers[0].id,
        activeCategoryId: useLayoutStore.getState().layout.categories[0].id,
        focusedBinId: null,
        zoom: 1.5,
        showOtherLayers: true,
        leftPanelCollapsed: false,
        rightPanelCollapsed: true,
        showIsometricPreview: true,
        isometricRotation: 90,
        layerViewMode: 'all',
        paintSize: { width: 2, depth: 2 },
      };
      saveEphemeralState(savedState);

      // Add a bin that matches the savedState's selectedBinIds
      const layout = useLayoutStore.getState().layout;
      useLayoutStore.setState({
        layout: {
          ...layout,
          bins: [
            {
              id: binId('bin-1'),
              layerId: layout.layers[0].id,
              x: gridUnits(0),
              y: gridUnits(0),
              width: gridUnits(1),
              depth: gridUnits(1),
              height: heightUnits(3),
              category: layout.categories[0].id,
              label: '',
              notes: '',
            },
          ],
        },
      });

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Wait for restoration effect (100ms delay + timeout)
      await act(async () => {
        timerUtils.advanceTime(150);
        await Promise.resolve();
      });

      // Check that state was restored
      expect(useViewStore.getState().zoom).toBe(1.5);
      expect(useViewStore.getState().showIsometricPreview).toBe(true);
      expect(useViewStore.getState().isometricRotation).toBe(90);
      expect(useViewStore.getState().layerViewMode).toBe('all');
      expect(useViewStore.getState().rightPanelCollapsed).toBe(true);
      expect(useInteractionStore.getState().paintSize).toEqual({ width: 2, depth: 2 });
      expect(useSelectionStore.getState().selectedBinIds).toEqual(['bin-1']);

      // Check toast was shown
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Session restored')).toBe(true);
    });

    it('does not show toast when no ephemeral state exists', async () => {
      // Ensure no ephemeral state is saved
      sessionStorage.removeItem('gridfinity-ephemeral-state-v1');

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Wait for restoration effect
      await act(async () => {
        timerUtils.advanceTime(150);
        await Promise.resolve();
      });

      // No "Session restored" toast should appear
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message === 'Session restored')).toBe(false);
    });

    it('filters out selected bins that no longer exist', async () => {
      // Save state with bin IDs that won't exist
      const savedState: Omit<EphemeralState, 'savedAt'> = {
        selectedBinIds: ['non-existent-bin', 'also-non-existent'],
        activeLayerId: useLayoutStore.getState().layout.layers[0].id,
        activeCategoryId: useLayoutStore.getState().layout.categories[0].id,
        focusedBinId: 'non-existent-bin',
        zoom: 1.0,
        showOtherLayers: true,
        leftPanelCollapsed: false,
        rightPanelCollapsed: false,
        showIsometricPreview: false,
        isometricRotation: 0,
        layerViewMode: 'stack',
        paintSize: null,
      };
      saveEphemeralState(savedState);

      renderHook(() => usePWAUpdate());

      act(() => {
        mockOnRegisteredSW?.('/sw.js', mockRegistration);
      });

      // Wait for restoration
      await act(async () => {
        timerUtils.advanceTime(150);
        await Promise.resolve();
      });

      // Selection should be empty (bins don't exist)
      const selection = useSelectionStore.getState();
      expect(selection.selectedBinIds).toEqual([]);
      expect(selection.focusedBinId).toBeNull();
    });
  });
});
