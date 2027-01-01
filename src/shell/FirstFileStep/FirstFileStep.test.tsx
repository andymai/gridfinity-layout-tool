// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useViewStore } from '@/core/store/view';
import { gridUnits } from '@/core/types';
import { trackEvent } from '@/shared/analytics/posthog';
import { recordExport } from '@/shared/components/ExportDialog/exportSupportGate';
import { createTestBin, resetAllStores } from '@/test/testUtils';
import { FirstFileStep } from './FirstFileStep';
import { getFirstFileStepVariant } from './firstFileStepFlag';
import {
  FIRST_FILE_MIN_BINS,
  FIRST_FILE_PAUSE_MS,
  syncFirstFileStepFlags,
} from './useFirstFileStep';

vi.mock('@/shared/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  trackEvent: vi.fn(),
}));
vi.mock('./firstFileStepFlag', () => ({ getFirstFileStepVariant: vi.fn() }));

const TITLE = 'This app also makes the print files';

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

describe('FirstFileStep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetAllStores();
    useViewStore.getState().setLayoutExportOpen(false);
    syncFirstFileStepFlags();
    vi.mocked(trackEvent).mockClear();
    vi.mocked(getFirstFileStepVariant).mockReset().mockResolvedValue('card');
    setBins(FIRST_FILE_MIN_BINS);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens the export window of the layout', async () => {
    render(<FirstFileStep />);
    await wait(FIRST_FILE_PAUSE_MS);
    expect(screen.getByRole('region', { name: TITLE })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Get the print files' }));
    expect(useViewStore.getState().layoutExportOpen).toBe(true);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
      ['first_file_step', { action: 'shown' }],
      ['first_file_step', { action: 'opened' }],
    ]);
  });

  it('starts the wait again at each edit', async () => {
    render(<FirstFileStep />);
    await wait(FIRST_FILE_PAUSE_MS - 1);
    setBins(FIRST_FILE_MIN_BINS + 1);
    await wait(FIRST_FILE_PAUSE_MS - 1);
    expect(screen.queryByText(TITLE)).toBeNull();
    await wait(1);
    expect(screen.getByText(TITLE)).toBeInTheDocument();
  });

  it('shows one time in each browser', async () => {
    const { unmount } = render(<FirstFileStep />);
    await wait(FIRST_FILE_PAUSE_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(TITLE)).toBeNull();
    unmount();

    render(<FirstFileStep />);
    await wait(FIRST_FILE_PAUSE_MS);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(getFirstFileStepVariant).toHaveBeenCalledTimes(1);
  });

  it('shows nothing in the control group', async () => {
    vi.mocked(getFirstFileStepVariant).mockResolvedValue('control');
    render(<FirstFileStep />);
    await wait(FIRST_FILE_PAUSE_MS);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['has too few bins', () => setBins(FIRST_FILE_MIN_BINS - 1)],
    ['downloaded a file before', () => recordExport()],
    ['has the export window open', () => useViewStore.getState().setLayoutExportOpen(true)],
    ['is placing a design', () => useInteractionStore.setState({ placement: {} as never })],
  ])('does not count a person in the test who %s', async (_, arrange) => {
    arrange();
    render(<FirstFileStep />);
    await wait(FIRST_FILE_PAUSE_MS * 2);
    expect(getFirstFileStepVariant).not.toHaveBeenCalled();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('leaves when the person opens the export window from the header', async () => {
    render(<FirstFileStep />);
    await wait(FIRST_FILE_PAUSE_MS);
    act(() => useViewStore.getState().setLayoutExportOpen(true));
    act(() => useViewStore.getState().setLayoutExportOpen(false));
    expect(screen.queryByText(TITLE)).toBeNull();
  });
});
