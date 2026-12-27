// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { _resetSaversForTests, saveEdits } from '@/shared/pwa/saveBeforeReload';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '../utils/fileNaming';
import { _resetDesignSaveGate, holdUnsavedEdit, settleDesignSaves } from './designSaveGate';
import { useDebouncedDesignWrite } from './useDebouncedDesignWrite';

const write = (saved = true) => vi.fn(async () => saved);

async function reloads(): Promise<boolean> {
  const saved = saveEdits();
  await vi.advanceTimersByTimeAsync(20);
  return saved;
}

describe('useDebouncedDesignWrite', () => {
  beforeEach(() => {
    _resetDesignSaveGate();
    _resetSaversForTests();
    vi.useFakeTimers();
  });

  afterEach(() => vi.useRealTimers());

  it('writes only the last edit, once the delay passes', async () => {
    const { result } = renderHook(() => useDebouncedDesignWrite(1000));
    const first = write();
    const second = write();
    result.current.schedule('design:1', first);
    result.current.schedule('design:1', second);
    await vi.advanceTimersByTimeAsync(999);
    expect(second).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('lets the save gate start the waiting write of each kind, and reports a failure', async () => {
    const bin = renderHook(() => useDebouncedDesignWrite(1000));
    const mesh = renderHook(() => useDebouncedDesignWrite(1000));
    const binWrite = write();
    const meshWrite = write(false);
    bin.result.current.schedule('design:1', binWrite);
    mesh.result.current.schedule('design:2', meshWrite);

    expect(await settleDesignSaves()).toBe(false);
    expect(binWrite).toHaveBeenCalledOnce();
    expect(meshWrite).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);
    expect(binWrite).toHaveBeenCalledOnce();
  });

  it('has written a waiting edit when the app reloads itself', async () => {
    const { result } = renderHook(() => useDebouncedDesignWrite(1000));
    const waiting = write();
    result.current.schedule('design:1', waiting);
    await reloads();
    expect(waiting).toHaveBeenCalledOnce();
  });

  it('tells a reload about an edit that failed to save as the designer closed', async () => {
    renderHook(() => useDebouncedDesignWrite(1000));
    expect(await reloads()).toBe(true);
    holdUnsavedEdit({
      designId: 'design-1',
      params: DEFAULT_BIN_PARAMS,
      config: DEFAULT_EXPORT_FILE_NAME_CONFIG,
    });
    expect(await reloads()).toBe(false);
  });

  it('tells a reload about a failed write until a later one of that design is stored', async () => {
    const { result, unmount } = renderHook(() => useDebouncedDesignWrite(1000));
    result.current.schedule('design:1', write(false));
    unmount();
    await vi.advanceTimersByTimeAsync(0);
    expect(await reloads()).toBe(false);

    const reopened = renderHook(() => useDebouncedDesignWrite(1000));
    reopened.result.current.schedule('design:1', write());
    expect(await reloads()).toBe(true);
  });

  it('starts a write only when the one before it for that design has ended', async () => {
    const { result } = renderHook(() => useDebouncedDesignWrite(1000));
    let endFirst: (saved: boolean) => void = () => {};
    const newer = write();
    const other = write();
    result.current.schedule('design:1', () => new Promise((resolve) => (endFirst = resolve)));
    for (const [item, next] of [
      ['design:1', newer],
      ['design:2', other],
    ] as const) {
      result.current.flush();
      result.current.schedule(item, next);
    }
    result.current.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(other).toHaveBeenCalledOnce();
    expect(newer).not.toHaveBeenCalled();

    endFirst(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(newer).toHaveBeenCalledOnce();
  });

  it('waits for the last write of a designer that closed', async () => {
    let endFirst: (saved: boolean) => void = () => {};
    const closed = renderHook(() => useDebouncedDesignWrite(1000));
    closed.result.current.schedule('design:1', () => new Promise((end) => (endFirst = end)));
    closed.unmount();

    const reopened = renderHook(() => useDebouncedDesignWrite(1000));
    const newer = write();
    reopened.result.current.schedule('design:1', newer);
    await vi.advanceTimersByTimeAsync(1000);
    expect(newer).not.toHaveBeenCalled();

    endFirst(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(newer).toHaveBeenCalledOnce();
  });

  it('says when an edit got its place, also while an earlier write still runs', async () => {
    let endFirst: (saved: boolean) => void = () => {};
    const { result } = renderHook(() => useDebouncedDesignWrite(1000));
    result.current.schedule('design:1', () => new Promise((end) => (endFirst = end)));
    result.current.flush();
    const next = write();
    const onQueued = vi.fn();
    result.current.schedule('design:1', next, { onQueued });
    expect(onQueued).not.toHaveBeenCalled();
    result.current.flush();
    expect(onQueued).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
    endFirst(true);
  });

  it('counts a write that throws as one that failed', async () => {
    const { result } = renderHook(() => useDebouncedDesignWrite(1000));
    result.current.schedule('design:1', () => {
      throw new Error('quota');
    });
    expect(await settleDesignSaves()).toBe(false);
  });

  it('drops a cancelled write, and writes a waiting one when it unmounts', async () => {
    const { result, unmount } = renderHook(() => useDebouncedDesignWrite(1000));
    const dropped = write();
    result.current.schedule('design:1', dropped);
    result.current.cancel();
    expect(await settleDesignSaves()).toBe(true);
    expect(dropped).not.toHaveBeenCalled();

    const kept = write();
    result.current.schedule('design:1', kept);
    unmount();
    await vi.advanceTimersByTimeAsync(0);
    expect(kept).toHaveBeenCalledOnce();
  });
});
