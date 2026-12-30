import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCopyBinList } from '@/features/print-export/hooks/useCopyBinList';
import { useToastStore } from '@/core/store';
import { binId, categoryId, heightUnits, mm } from '@/core/types';
import type { EnhancedPrintRow } from '@/core/types';
import { trackEvent } from '@/shared/analytics/posthog';
import type * as Posthog from '@/shared/analytics/posthog';
import { createTestLayout, resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog', async (orig) => ({
  ...(await orig<typeof Posthog>()),
  trackEvent: vi.fn(),
}));

const layout = createTestLayout({
  gridUnitMmY: mm(21),
  categories: [{ id: categoryId('tools'), name: 'Tools', color: '#FF6B6B' }],
});

const row: EnhancedPrintRow = {
  size: '2×3',
  height: heightUnits(3),
  binCount: 2,
  binIds: [binId('a'), binId('b')],
  labels: ['Screws'],
  notes: 'M3',
  needsSplit: false,
  pieces: [],
  totalPieces: 2,
  filament: 1.5,
  categoryIds: [categoryId('tools')],
  area: 6,
  costEstimate: 0.11,
  spoolPercentage: 0.5,
};

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  resetAllStores();
  vi.clearAllMocks();
  vi.useFakeTimers();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useCopyBinList', () => {
  it('copies the list as a table with the true sizes of a grid that is not square', async () => {
    const { result } = renderHook(() => useCopyBinList());

    await act(() => result.current.copyBinList([row], layout));

    expect(writeText.mock.calls).toEqual([
      [
        'Qty\tSize\tSize(mm)\tHeight\tCategory\tLabel\tNotes\n' +
          '2\t2×3\t84×63\t3u\tTools\tScrews\tM3',
      ],
    ]);
  });

  it('sends one event for a copy', async () => {
    const { result } = renderHook(() => useCopyBinList());

    await act(() => result.current.copyBinList([row], layout));

    expect(vi.mocked(trackEvent).mock.calls).toEqual([['ui.layoutExported', { format: 'tsv' }]]);
  });

  it('says that the list is copied for two seconds', async () => {
    const { result } = renderHook(() => useCopyBinList());
    expect(result.current.copied).toBe(false);

    await act(() => result.current.copyBinList([row], layout));
    act(() => vi.advanceTimersByTime(1999));
    expect(result.current.copied).toBe(true);

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.copied).toBe(false);
  });

  it('keeps the end of the first copy when the list is copied again in the feedback time', async () => {
    const { result } = renderHook(() => useCopyBinList());

    await act(() => result.current.copyBinList([row], layout));
    act(() => vi.advanceTimersByTime(1500));
    await act(() => result.current.copyBinList([row], layout));
    act(() => vi.advanceTimersByTime(499));
    expect(result.current.copied).toBe(true);

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.copied).toBe(false);
  });

  it('gives a copy after the feedback time its own two seconds, also after a double copy', async () => {
    const { result } = renderHook(() => useCopyBinList());

    await act(() => result.current.copyBinList([row], layout));
    act(() => vi.advanceTimersByTime(1500));
    await act(() => result.current.copyBinList([row], layout));
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.copied).toBe(false);

    await act(() => result.current.copyBinList([row], layout));
    act(() => vi.advanceTimersByTime(1999));
    expect(result.current.copied).toBe(true);
  });

  it('leaves no timer behind when it unmounts in the feedback time', async () => {
    const { result, unmount } = renderHook(() => useCopyBinList());
    await act(() => result.current.copyBinList([row], layout));
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts no timer when it unmounts before the clipboard answers', async () => {
    let answer = (): void => undefined;
    writeText.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { result, unmount } = renderHook(() => useCopyBinList());
    const copy = result.current.copyBinList([row], layout);

    unmount();
    answer();
    await copy;

    expect(vi.getTimerCount()).toBe(0);
  });

  it('says so, and sends no event, when the clipboard refuses the list', async () => {
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    const { result } = renderHook(() => useCopyBinList());

    await act(() => result.current.copyBinList([row], layout));

    expect(result.current.copied).toBe(false);
    expect(trackEvent).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      "Couldn't copy the list.",
    ]);
  });
});
