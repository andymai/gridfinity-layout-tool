// @vitest-environment jsdom
import { noteServedKinds, resetServedKinds } from '../servedKinds';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useBeaconFlush } from './useBeaconFlush';
import type {
  SyncAdapter,
  SyncAdapters,
  LayoutAdapter,
  DesignAdapter,
  BaseplateAdapter,
  DesignVersionAdapter,
  FolderAdapter,
} from '../adapters/types';

const getPendingEntriesMock = vi.fn();

vi.mock('../engine', () => ({
  getPendingEntries: () => getPendingEntriesMock(),
}));

const sendBeaconMock = vi.fn((_url: string, _data?: BodyInit) => true);

beforeEach(() => {
  getPendingEntriesMock.mockReset();
  sendBeaconMock.mockReset();
  sendBeaconMock.mockReturnValue(true);
  Object.defineProperty(navigator, 'sendBeacon', {
    configurable: true,
    value: sendBeaconMock,
  });
});

// Payloads below are deliberately untyped, opaque test fixtures — useBeaconFlush
// only ever serializes `.payload` into a Blob, never inspects its shape.
// SyncAdapter<Layout|DesignSyncPayload|BaseplatePayload> is assignable to
// SyncAdapter<unknown> (the concrete payload is assignable to `unknown`), so
// the reverse per-adapter cast below is sound, not a type-safety bypass.
function makeAdapters(layoutPayload: Record<string, unknown> | null = { v: 1 }): SyncAdapters {
  const layouts: SyncAdapter = {
    list: vi.fn(),
    get: vi.fn(async (id: string) =>
      layoutPayload ? { id, payload: layoutPayload, modifiedAt: 1000 } : null
    ),
    applyRemote: vi.fn(),
    applyRemoteDelete: vi.fn(),
    subscribe: vi.fn(() => () => {}),
  };
  const designs: SyncAdapter = {
    list: vi.fn(),
    get: vi.fn(async (id: string) => ({ id, payload: { d: 1 }, modifiedAt: 2000 })),
    applyRemote: vi.fn(),
    applyRemoteDelete: vi.fn(),
    subscribe: vi.fn(() => () => {}),
  };
  const baseplates: SyncAdapter = {
    list: vi.fn(),
    get: vi.fn(async (id: string) => ({ id, payload: { b: 1 }, modifiedAt: 3000 })),
    applyRemote: vi.fn(),
    applyRemoteDelete: vi.fn(),
    subscribe: vi.fn(() => () => {}),
  };
  const designVersions: SyncAdapter = {
    list: vi.fn(),
    get: vi.fn(async (id: string) => ({ id, payload: { v: 'ver' }, modifiedAt: 4000 })),
    applyRemote: vi.fn(),
    applyRemoteDelete: vi.fn(),
    subscribe: vi.fn(() => () => {}),
  };
  return {
    layouts: layouts as LayoutAdapter,
    designs: designs as DesignAdapter,
    baseplates: baseplates as BaseplateAdapter,
    designVersions: designVersions as unknown as DesignVersionAdapter,
    folders: designVersions as unknown as FolderAdapter,
    cutoutItems: designVersions as unknown as SyncAdapters['cutoutItems'],
    cutoutFolders: designVersions as unknown as SyncAdapters['cutoutFolders'],
    settings: designVersions as unknown as SyncAdapters['settings'],
  };
}

function fireVisibilityHidden(): void {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

function firePageHide(): void {
  window.dispatchEvent(new Event('pagehide'));
}

// Let visibility-hidden's IDB read + adapter.get settle before pagehide.
async function settlePrep(): Promise<void> {
  await new Promise((r) => setTimeout(r, 10));
}

describe('useBeaconFlush', () => {
  it('sends a beacon for each pending PUT after the visibility-hidden prep completes', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'lay-1', op: 'put', modifiedAt: 1000 },
      { kind: 'designs', id: 'des-1', op: 'put', modifiedAt: 2000 },
    ]);
    renderHook(() => useBeaconFlush(makeAdapters()));
    fireVisibilityHidden();
    await settlePrep();
    firePageHide();

    expect(sendBeaconMock).toHaveBeenCalledTimes(2);
    expect(sendBeaconMock).toHaveBeenCalledWith('/api/sync/layouts/lay-1', expect.any(Blob));
    expect(sendBeaconMock).toHaveBeenCalledWith('/api/sync/designs/des-1', expect.any(Blob));
  });

  it('wraps a baseplate payload in { baseplate } (not { design })', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'baseplates', id: 'bp-1', op: 'put', modifiedAt: 3000 },
    ]);
    renderHook(() => useBeaconFlush(makeAdapters()));
    fireVisibilityHidden();
    await settlePrep();
    firePageHide();

    expect(sendBeaconMock).toHaveBeenCalledTimes(1);
    const [url, blob] = sendBeaconMock.mock.calls[0] as [string, Blob];
    expect(url).toBe('/api/sync/baseplates/bp-1');
    const body = JSON.parse(await blob.text()) as Record<string, unknown>;
    expect(body).toEqual({ baseplate: { b: 1 }, modifiedAt: 3000 });
  });

  // The old `bodyForKind` fell through to `{ design }` for anything that was
  // not layouts or baseplates, so this kind would have been beaconed under a
  // key its endpoint does not read.
  it('wraps a design version in { designVersion } (not { design })', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'designVersions', id: 'ver-1', op: 'put', modifiedAt: 4000 },
    ]);
    renderHook(() => useBeaconFlush(makeAdapters()));
    fireVisibilityHidden();
    await settlePrep();
    firePageHide();

    expect(sendBeaconMock).toHaveBeenCalledTimes(1);
    const [url, blob] = sendBeaconMock.mock.calls[0] as [string, Blob];
    expect(url).toBe('/api/sync/designVersions/ver-1');
    const body = JSON.parse(await blob.text()) as Record<string, unknown>;
    expect(body).toEqual({ designVersion: { v: 'ver' }, modifiedAt: 4000 });
  });

  it('fires sendBeacon synchronously on pagehide — no awaits between the event and the call', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'lay-1', op: 'put', modifiedAt: 1000 },
    ]);
    renderHook(() => useBeaconFlush(makeAdapters()));
    fireVisibilityHidden();
    await settlePrep();

    firePageHide();
    // No await between firePageHide and this assertion — sendBeacon must have already fired.
    expect(sendBeaconMock).toHaveBeenCalledTimes(1);
  });

  it('skips a gated kind the manifest leaves out, and one switched off before the unload', async () => {
    getPendingEntriesMock.mockResolvedValue([
      { kind: 'cutoutItems', id: 'clib_1', op: 'put', modifiedAt: 5000 },
    ]);
    renderHook(() => useBeaconFlush(makeAdapters()));
    fireVisibilityHidden();
    await settlePrep();
    firePageHide();
    expect(sendBeaconMock).not.toHaveBeenCalled();

    noteServedKinds({ cutoutItems: {}, cutoutFolders: {} });
    fireVisibilityHidden();
    await settlePrep();
    noteServedKinds({});
    firePageHide();
    expect(sendBeaconMock).not.toHaveBeenCalled();
    resetServedKinds();
    getPendingEntriesMock.mockReset();
  });

  it('skips DELETE entries (sendBeacon is POST-shaped)', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'lay-1', op: 'delete', modifiedAt: 1000 },
    ]);
    renderHook(() => useBeaconFlush(makeAdapters()));
    fireVisibilityHidden();
    await settlePrep();
    firePageHide();
    expect(sendBeaconMock).not.toHaveBeenCalled();
  });

  it('skips entries whose payload exceeds the beacon size budget', async () => {
    const huge = { large: 'x'.repeat(100_000) };
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'too-big', op: 'put', modifiedAt: 1000 },
    ]);
    renderHook(() => useBeaconFlush(makeAdapters(huge)));
    fireVisibilityHidden();
    await settlePrep();
    firePageHide();
    expect(sendBeaconMock).not.toHaveBeenCalled();
  });

  it('skips entries whose adapter.get returns null (item was deleted between enqueue and pagehide)', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'gone', op: 'put', modifiedAt: 1000 },
    ]);
    renderHook(() => useBeaconFlush(makeAdapters(null)));
    fireVisibilityHidden();
    await settlePrep();
    firePageHide();
    expect(sendBeaconMock).not.toHaveBeenCalled();
  });

  it('removes the pagehide listener on unmount', async () => {
    getPendingEntriesMock.mockResolvedValueOnce([
      { kind: 'layouts', id: 'lay-1', op: 'put', modifiedAt: 1000 },
    ]);
    const { unmount } = renderHook(() => useBeaconFlush(makeAdapters()));
    fireVisibilityHidden();
    await settlePrep();
    unmount();
    firePageHide();
    expect(sendBeaconMock).not.toHaveBeenCalled();
  });
});
