// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useViewStore } from '@/core/store/view';
import { gridUnits } from '@/core/types';
import { trackEvent } from '@/shared/analytics/posthog';
import { trackExportOpened, trackToolConverted } from '@/shared/analytics/posthog/conversionEvents';
import { pruneAnalyticsData } from '@/shared/analytics/posthog/identity';
import { recordExport } from '@/shared/components/ExportDialog/exportSupportGate';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { getFirstFileStepVariant } from './firstFileStepFlag';
import {
  FIRST_FILE_MIN_BINS,
  FIRST_FILE_PAUSE_MS,
  syncFirstFileStepFlags,
  useFirstFileStep,
} from './useFirstFileStep';

vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  trackEvent: vi.fn(),
}));
vi.mock('./firstFileStepFlag', () => ({ getFirstFileStepVariant: vi.fn() }));

const SEEN_KEY = 'gridfinity-first-file-step-seen';

function setBins(count: number): void {
  act(() => {
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        bins: Array.from({ length: count }, (_, x) =>
          createTestBin({ layerId: s.layout.layers[0].id, x: gridUnits(x), y: gridUnits(0) })
        ),
      },
    }));
  });
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('useFirstFileStep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    pruneAnalyticsData();
    resetAllStores();
    useViewStore.setState({ layoutExportOpen: false, printModalOpen: false });
    useSharedPreviewStore.setState({ sharedPreview: null });
    syncFirstFileStepFlags();
    vi.mocked(trackEvent).mockClear();
    vi.mocked(getFirstFileStepVariant).mockReset().mockResolvedValue('card');
    setBins(FIRST_FILE_MIN_BINS);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the export window of the layout', async () => {
    const { result } = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS);
    expect(result.current.visible).toBe(true);

    act(() => result.current.openExport());
    expect(useViewStore.getState().layoutExportOpen).toBe(true);
    expect(result.current.visible).toBe(false);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
      ['first_file_step', { action: 'shown' }],
      ['first_file_step', { action: 'opened' }],
    ]);
  });

  it('starts the wait again at each edit', async () => {
    const { result } = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS - 1);
    setBins(FIRST_FILE_MIN_BINS + 1);
    await wait(FIRST_FILE_PAUSE_MS - 1);
    expect(result.current.visible).toBe(false);
    await wait(1);
    expect(result.current.visible).toBe(true);
  });

  it('shows one time in each browser', async () => {
    const first = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS);
    act(() => first.result.current.dismiss());
    expect(first.result.current.visible).toBe(false);
    first.unmount();

    const { result } = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS);
    expect(result.current.visible).toBe(false);
    expect(getFirstFileStepVariant).toHaveBeenCalledTimes(1);
  });

  it('stays hidden when another tab showed the card during the wait', async () => {
    const { result } = renderHook(() => useFirstFileStep());
    localStorage.setItem(SEEN_KEY, 'true');
    await wait(FIRST_FILE_PAUSE_MS);
    expect(result.current.visible).toBe(false);
    expect(getFirstFileStepVariant).not.toHaveBeenCalled();
  });

  it('stays hidden when the person opens an export window during the wait', async () => {
    const { result } = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS - 1);
    trackExportOpened('designer');
    await wait(1);
    expect(result.current.visible).toBe(false);
    expect(getFirstFileStepVariant).not.toHaveBeenCalled();
  });

  it('shows nothing in the control group', async () => {
    vi.mocked(getFirstFileStepVariant).mockResolvedValue('control');
    const { result } = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS);
    expect(result.current.visible).toBe(false);
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['has too few bins', () => setBins(FIRST_FILE_MIN_BINS - 1)],
    ['exported before', () => recordExport()],
    ['quick-downloaded a bin', () => trackToolConverted('designer', { format: 'stl' })],
    ['opened the layout export before', () => trackExportOpened('layout')],
    ['opened the baseplate export before', () => trackExportOpened('baseplate')],
    ['has the export window open', () => useViewStore.setState({ layoutExportOpen: true })],
    ['has the paper plan open', () => useViewStore.setState({ printModalOpen: true })],
    ['drags a bin', () => useInteractionStore.setState({ interaction: {} as never })],
    ['places a design', () => useInteractionStore.setState({ placement: {} as never })],
    ['views a shared plan', () => useSharedPreviewStore.setState({ sharedPreview: {} as never })],
  ])('does not count a person in the test who %s', async (_, arrange) => {
    arrange();
    const { result } = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS * 2);
    expect(getFirstFileStepVariant).not.toHaveBeenCalled();
    expect(result.current.visible).toBe(false);
  });

  it('ends when the person opens the export window from the header', async () => {
    const { result } = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS);
    act(() => useViewStore.setState({ layoutExportOpen: true }));
    act(() => useViewStore.setState({ layoutExportOpen: false }));
    expect(result.current.visible).toBe(false);
  });

  it('comes back after the paper plan closes', async () => {
    const { result } = renderHook(() => useFirstFileStep());
    await wait(FIRST_FILE_PAUSE_MS);
    act(() => useViewStore.setState({ printModalOpen: true }));
    expect(result.current.visible).toBe(false);
    act(() => useViewStore.setState({ printModalOpen: false }));
    expect(result.current.visible).toBe(true);
  });
});
