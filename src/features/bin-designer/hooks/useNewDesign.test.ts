import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { err, ok, storageUnavailable } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import * as DesignerStorage from '../storage/DesignerStorage';
import { useDesignerStore } from '../store/designer';
import type { SavedDesign } from '../types';
import {
  _resetDesignSaveGate,
  registerOpenDesignFlush,
  settleDesignSaves,
  trackDesignWrite,
} from './designSaveGate';
import { useDesignerInit } from './useDesignerInit';
import { useNewDesign } from './useNewDesign';

vi.mock('@/features/bin-designer/storage/DesignerStorage');

const design = (id: string, name = 'Untitled Bin'): SavedDesign => ({
  id: designId(id),
  name,
  params: { ...DEFAULT_BIN_PARAMS },
  thumbnail: null,
  exportFileNameConfig: null,
  createdAt: '2026-01-27T00:00:00.000Z',
  updatedAt: '2026-01-27T00:00:00.000Z',
});

const store = () => useDesignerStore.getState();
const messages = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);

describe('useNewDesign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    _resetDesignSaveGate();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    window.history.replaceState(null, '', '/designer');
    vi.mocked(DesignerStorage.createNewDesign).mockResolvedValue(ok(design('fresh')));
  });

  it('stores the last edit of the open design, then starts a new one without a question', async () => {
    store().loadDesign(design('open', 'Pens'));
    store().setParam('width', 5);
    const stored: number[] = [];
    const unregister = registerOpenDesignFlush(() => {
      if (stored.length === 0) {
        stored.push(store().params.width);
        trackDesignWrite(Promise.resolve(true));
      }
    });
    const { result } = renderHook(() => useNewDesign());

    let started = false;
    await act(async () => {
      started = await result.current();
    });

    expect(started).toBe(true);
    expect(stored).toEqual([5]);
    expect(store()).toMatchObject({ currentDesignId: null, designName: 'Untitled Bin' });
    expect(store().params.width).toBe(DEFAULT_BIN_PARAMS.width);
    expect(messages()).toEqual(['New design created']);
    unregister();
  });

  it('gives the new design a record after a design was opened through its address', async () => {
    window.history.replaceState(null, '', '/designer?id=open');
    store().loadDesign(design('open'));
    renderHook(() => useDesignerInit());
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      await result.current();
    });

    await waitFor(() => expect(store().currentDesignId).toBe('fresh'));
    expect(DesignerStorage.createNewDesign).toHaveBeenCalledOnce();
  });

  it('takes the old design out of the address for every reader of it', async () => {
    window.history.replaceState(null, '', '/designer?id=open');
    store().loadDesign(design('open'));
    const other = renderHook(() => useDesignerRouting());
    const { result } = renderHook(() => useNewDesign());
    await act(async () => {
      await result.current();
    });
    expect(other.result.current.designIdFromUrl).toBeNull();
  });

  it('keeps the open design when its edits cannot be stored', async () => {
    store().loadDesign(design('open', 'Pens'));
    store().setParam('width', 5);
    const unregister = registerOpenDesignFlush(() => trackDesignWrite(Promise.resolve(false)));
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      expect(await result.current()).toBe(false);
    });

    expect(store().currentDesignId).toBe('open');
    expect(store().params.width).toBe(5);
    expect(messages()).toEqual(['Save failed']);
    unregister();
  });

  it('saves an edited bin that has no record yet before it leaves the editor', async () => {
    vi.mocked(DesignerStorage.saveDesign).mockResolvedValue(ok(design('first')));
    store().setParam('width', 5);
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      expect(await result.current()).toBe(true);
    });

    expect(vi.mocked(DesignerStorage.saveDesign).mock.calls[0][0].params?.width).toBe(5);
    expect(store().params.width).toBe(DEFAULT_BIN_PARAMS.width);
  });

  it('keeps an edited bin without a record when that save fails', async () => {
    vi.mocked(DesignerStorage.saveDesign).mockResolvedValue(err(storageUnavailable('indexedDB')));
    store().setParam('width', 5);
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      expect(await result.current()).toBe(false);
    });

    expect(store().params.width).toBe(5);
    expect(messages()).toEqual(['Save failed']);
  });

  it('starts one design for two clicks made while the edits are stored', async () => {
    store().loadDesign(design('open'));
    trackDesignWrite(new Promise((resolve) => setTimeout(() => resolve(true), 5)));
    const { result } = renderHook(() => useNewDesign());

    let started: boolean[] = [];
    await act(async () => {
      started = await Promise.all([result.current(), result.current()]);
    });

    expect(started).toEqual([true, false]);
    await settleDesignSaves();
  });

  it('gives way when it is no longer asked for', async () => {
    store().loadDesign(design('open'));
    const { result } = renderHook(() => useNewDesign());
    await act(async () => {
      expect(await result.current('bin', () => false)).toBe(false);
    });
    expect(store().currentDesignId).toBe('open');
  });
});
