import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useDesignerInit } from './useDesignerInit';
import { useDesignerStore } from '../store/designer';
import {
  closeDesignerDb,
  getActiveDesignId,
  listDesigns,
  saveDesign,
  setActiveDesignId,
} from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { breakDatabase, failNextTransaction, installIndexedDbFaults } from '@/test/indexedDbFaults';
import { expectOk } from '@/test/testUtils';
import { designId } from '@/core/types';

const routing = vi.hoisted(() => ({ designIdFromUrl: null as string | null }));

vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));
vi.mock('@/shared/hooks/useDesignerRouting', () => ({
  useDesignerRouting: () => ({
    designIdFromUrl: routing.designIdFromUrl,
    syncUrlToDesign: vi.fn(),
  }),
}));

const DB_NAME = 'gridfinity-designer-v1';
const REMEMBERED = designId('remembered-design');

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error('could not delete the designer database'));
  });
}

/** The read and the accessor's one retry on a new connection both fail; later reads work. */
function failNextRead(): void {
  failNextTransaction(DB_NAME);
  failNextTransaction(DB_NAME);
}

describe('useDesignerInit when the remembered design does not open', () => {
  let uninstallFaults: () => void = () => undefined;

  beforeEach(async () => {
    routing.designIdFromUrl = null;
    closeDesignerDb();
    await deleteDatabase();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      currentDesignId: null,
      designName: 'Untitled Bin',
      saveStatus: 'idle',
      pendingBinLink: null,
      history: { past: [], future: [] },
    });
    expectOk(
      await saveDesign({
        id: REMEMBERED,
        name: 'Remembered',
        params: { ...DEFAULT_BIN_PARAMS, width: 3 },
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    setActiveDesignId(REMEMBERED);
    uninstallFaults = installIndexedDbFaults();
  });

  afterEach(() => {
    uninstallFaults();
    closeDesignerDb();
    setActiveDesignId(null);
  });

  it('keeps the remembered design and reports the failure when storage is unavailable', async () => {
    failNextRead();

    const { result } = renderHook(() => useDesignerInit());

    await waitFor(() => expect(result.current.restoreFailed).toBe(true));
    expect(getActiveDesignId()).toBe(REMEMBERED);
    expect(useDesignerStore.getState().currentDesignId).toBeNull();
    expect(expectOk(await listDesigns()).map((d) => d.id)).toEqual([REMEMBERED]);
  });

  it('starts a new design when the remembered design is not found', async () => {
    setActiveDesignId(designId('deleted-design'));

    const { result } = renderHook(() => useDesignerInit());

    await waitFor(() => expect(useDesignerStore.getState().currentDesignId).not.toBeNull());
    const opened = useDesignerStore.getState().currentDesignId;
    expect(opened).not.toBe('deleted-design');
    expect(opened).not.toBe(REMEMBERED);
    expect(useDesignerStore.getState().designName).toBe('Untitled Bin');
    expect(getActiveDesignId()).toBe(opened);
    expect(result.current.restoreFailed).toBe(false);
  });

  it('saves a new design that the user starts while the restore message shows', async () => {
    failNextRead();
    const { result } = renderHook(() => useDesignerInit());
    await waitFor(() => expect(result.current.restoreFailed).toBe(true));

    act(() => useDesignerStore.getState().newDesign());

    await waitFor(() => expect(useDesignerStore.getState().currentDesignId).not.toBeNull());
    const started = useDesignerStore.getState().currentDesignId;
    expect(started).not.toBe(REMEMBERED);
    expect(getActiveDesignId()).toBe(started);
    expect(result.current.restoreFailed).toBe(false);
    expect(
      expectOk(await listDesigns())
        .map((d) => d.id)
        .sort()
    ).toEqual([REMEMBERED, started].sort());
  });

  it('shows the message again when a new design cannot save either', async () => {
    failNextRead();
    const { result } = renderHook(() => useDesignerInit());
    await waitFor(() => expect(result.current.restoreFailed).toBe(true));
    breakDatabase(DB_NAME);

    act(() => useDesignerStore.getState().newDesign());

    await waitFor(() => expect(result.current.restoreFailed).toBe(true));
    expect(useDesignerStore.getState().currentDesignId).toBeNull();
    expect(getActiveDesignId()).toBe(REMEMBERED);
  });

  it('keeps the remembered design when the URL leaves a design that did not open', async () => {
    failNextRead();
    const { result, rerender } = renderHook(() => useDesignerInit());
    await waitFor(() => expect(result.current.restoreFailed).toBe(true));

    routing.designIdFromUrl = 'other-design';
    rerender();
    routing.designIdFromUrl = null;
    rerender();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(useDesignerStore.getState().currentDesignId).toBeNull();
    expect(getActiveDesignId()).toBe(REMEMBERED);
    expect(result.current.restoreFailed).toBe(true);
    expect(expectOk(await listDesigns()).map((d) => d.id)).toEqual([REMEMBERED]);
  });

  it('opens the remembered design when Retry works', async () => {
    failNextRead();
    const { result } = renderHook(() => useDesignerInit());
    await waitFor(() => expect(result.current.restoreFailed).toBe(true));

    failNextRead();
    act(() => result.current.retry());
    expect(result.current.retrying).toBe(true);
    await waitFor(() => expect(result.current.retrying).toBe(false));
    expect(result.current.restoreFailed).toBe(true);
    expect(getActiveDesignId()).toBe(REMEMBERED);

    act(() => result.current.retry());

    await waitFor(() => expect(useDesignerStore.getState().currentDesignId).toBe(REMEMBERED));
    expect(useDesignerStore.getState().designName).toBe('Remembered');
    expect(useDesignerStore.getState().params.width).toBe(3);
    expect(getActiveDesignId()).toBe(REMEMBERED);
    expect(result.current.restoreFailed).toBe(false);
    expect(result.current.retrying).toBe(false);
  });
});
