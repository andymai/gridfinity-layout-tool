// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { err, storageQuotaExceeded } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import {
  _resetDesignSaveGate,
  settleDesignSaves,
} from '@/features/bin-designer/hooks/designSaveGate';
import { useAutoSave } from '@/features/bin-designer/hooks/useAutoSave';
import { useDesignerInit } from '@/features/bin-designer/hooks/useDesignerInit';
import { useDesignerUrlSync } from '@/features/bin-designer/hooks/useDesignerUrlSync';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { useShareLoading } from './useShareLoading';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const SHARED = { ...DEFAULT_BIN_PARAMS, width: 5, depth: 1, height: 3 };
const fetchSpy = vi.fn<typeof fetch>();
const share = () =>
  new Response(JSON.stringify({ layout: { type: 'designer', params: SHARED } }), { status: 200 });

/** Holds the answer of the server until the returned function runs. */
function holdAnswer(): () => void {
  let send = (_response: Response): void => {};
  fetchSpy.mockReturnValue(new Promise((resolve) => (send = resolve)));
  return () => send(share());
}

const toasts = () => useToastStore.getState().toasts.map((toast) => toast.message);
const open = () => useDesignerStore.getState();
const stored = async () =>
  expectOk(await DesignerStorage.listDesigns())
    .map(({ name, params }) => `${name} ${params?.width}x${params?.depth}x${params?.height}`)
    .sort();

/** The hooks of the designer page that load, save and name the open design. */
const openDesigner = () =>
  renderHook(() => {
    useDesignerInit();
    useAutoSave();
    useDesignerUrlSync();
    return useShareLoading();
  });

function resetDesigner(): void {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  useToastStore.setState({ toasts: [] });
}

async function rememberDesign(): Promise<string> {
  const params = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 6 };
  const mine = { name: 'Mine', params, thumbnail: null, exportFileNameConfig: null };
  const { id } = expectOk(await DesignerStorage.saveDesign(mine));
  DesignerStorage.setActiveDesignId(id);
  return id;
}

describe('a shared design', () => {
  beforeEach(async () => {
    resetDesigner();
    _resetDesignSaveGate();
    localStorage.clear();
    await DesignerStorage.clearDesigns();
    fetchSpy.mockReset().mockImplementation(() => Promise.resolve(share()));
    vi.stubGlobal('fetch', fetchSpy);
    window.history.replaceState({}, '', '/designer?share=abc123');
  });

  afterEach(async () => {
    cleanup();
    await settleDesignSaves();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('opens as its own design beside the remembered one, also after a new start', async () => {
    const mine = await rememberDesign();
    const answer = holdAnswer();
    const page = openDesigner();
    await waitFor(() => expect(open().currentDesignId).toBe(mine));
    answer();
    await waitFor(() => expect(page.result.current).toBe(false));
    await act(settleDesignSaves);

    expect(await stored()).toEqual(['Mine 2x2x6', 'Untitled Bin 5x1x3']);
    const shared = open().currentDesignId;
    expect(shared).not.toBe(mine);
    expect(open().params.width).toBe(5);
    expect(window.location.search).toBe(`?id=${shared}`);
    expect(toasts()).toEqual(['binDesigner.toast.sharedDesignLoaded']);

    page.unmount();
    resetDesigner();
    window.history.replaceState({}, '', '/designer');
    openDesigner();
    await waitFor(() => expect(open().currentDesignId).toBe(shared));
    expect(await stored()).toEqual(['Mine 2x2x6', 'Untitled Bin 5x1x3']);
  });

  it('leaves an edit that is not stored yet in the open design, after a slow answer', async () => {
    const mine = await rememberDesign();
    const answer = holdAnswer();
    const page = openDesigner();
    await waitFor(() => expect(open().currentDesignId).toBe(mine));
    act(() => open().setParams({ height: 7 }));
    expect(await stored()).toEqual(['Mine 2x2x6']);

    answer();
    await waitFor(() => expect(page.result.current).toBe(false));
    expect(await stored()).toEqual(['Mine 2x2x7', 'Untitled Bin 5x1x3']);
    expect(open().currentDesignId).not.toBe(mine);
  });

  it('waits for the startup load when the answer comes first', async () => {
    await rememberDesign();
    const load = DesignerStorage.initializeDesigner;
    let start = (): void => {};
    const gate = new Promise<void>((resolve) => (start = resolve));
    vi.spyOn(DesignerStorage, 'initializeDesigner').mockImplementation(() => gate.then(load));
    const page = openDesigner();
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await stored()).toEqual(['Mine 2x2x6']);

    start();
    await waitFor(() => expect(page.result.current).toBe(false));
    await act(settleDesignSaves);
    expect(await stored()).toEqual(['Mine 2x2x6', 'Untitled Bin 5x1x3']);
    expect(open().params.width).toBe(5);
  });

  it('opens as its own design when no design is stored', async () => {
    const page = openDesigner();
    await waitFor(() => expect(page.result.current).toBe(false));
    await act(settleDesignSaves);
    const { width, depth, height } = DEFAULT_BIN_PARAMS;
    const first = `Untitled Bin ${width}x${depth}x${height}`;
    expect(await stored()).toEqual([first, 'Untitled Bin 5x1x3'].sort());
    expect(open().params.width).toBe(5);
  });

  it('does not open when the storage is full, and the open design keeps its edit', async () => {
    const mine = await rememberDesign();
    const page = openDesigner();
    const full = err(storageQuotaExceeded());
    vi.spyOn(DesignerStorage, 'saveDesign').mockResolvedValue(full);
    vi.spyOn(DesignerStorage, 'updateDesignParams').mockResolvedValue(full);
    await waitFor(() => expect(open().currentDesignId).toBe(mine));
    act(() => open().setParams({ height: 7 }));
    await waitFor(() => expect(page.result.current).toBe(false));

    expect(open()).toMatchObject({ currentDesignId: mine, params: { width: 2, height: 7 } });
    expect(await stored()).toEqual(['Mine 2x2x6']);
    expect(toasts()).toEqual(['header.saveFailed']);
  });

  it('keeps an edit that comes while the shared design is written', async () => {
    const mine = await rememberDesign();
    const answer = holdAnswer();
    const page = openDesigner();
    await waitFor(() => expect(open().currentDesignId).toBe(mine));
    const save = DesignerStorage.saveDesign;
    vi.spyOn(DesignerStorage, 'saveDesign').mockImplementation(async (design) => {
      const saved = await save(design);
      act(() => open().setParams({ height: 9 }));
      return saved;
    });
    answer();
    await waitFor(() => expect(page.result.current).toBe(false));
    await act(settleDesignSaves);
    expect(await stored()).toEqual(['Mine 2x2x9', 'Untitled Bin 5x1x3']);
  });
});
