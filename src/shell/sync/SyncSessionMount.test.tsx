import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

vi.mock('@/core/sync/adapters/layoutAdapter', () => ({ layoutAdapter: {} }));
vi.mock('@/core/sync/adapters/folderAdapter', () => ({ folderAdapter: {} }));
vi.mock('@/features/bin-designer/sync/designAdapter', () => ({ designAdapter: {} }));
vi.mock('@/features/bin-designer/sync/designVersionAdapter', () => ({ designVersionAdapter: {} }));
vi.mock('@/features/bin-designer/sync/cutoutLibraryAdapters', () => ({
  cutoutItemAdapter: {},
  cutoutFolderAdapter: {},
}));
vi.mock('@/features/baseplate/sync/baseplateAdapter', () => ({ baseplateAdapter: {} }));
vi.mock('@/core/storage/dataCleared', async (importOriginal) => ({
  ...(await importOriginal<typeof DataCleared>()),
  restartApp: vi.fn(),
}));
vi.mock('@/core/sync/claim', () => ({ runClaim: vi.fn(), cancelClaims: vi.fn() }));
vi.mock('@/core/sync/engine', () => ({ start: vi.fn(), stop: vi.fn() }));
vi.mock('@/core/sync/poller', () => ({ endPulls: vi.fn(() => Promise.resolve()) }));
vi.mock('@/core/sync/triggers/useDebouncedPush', () => ({ useDebouncedPush: () => undefined }));
vi.mock('@/core/sync/triggers/useVisibilityFlush', () => ({ useVisibilityFlush: () => undefined }));
vi.mock('@/core/sync/triggers/useBeaconFlush', () => ({ useBeaconFlush: () => undefined }));
vi.mock('@/core/sync/triggers/usePeriodicPoll', () => ({ usePeriodicPoll: () => undefined }));
vi.mock('@/core/sync/useSyncToasts', () => ({ useSyncToasts: () => undefined }));
vi.mock('@/core/sync/session/useSession', async (importOriginal) => ({
  ...(await importOriginal<typeof UseSession>()),
  useSessionLifecycle: () => undefined,
}));
vi.mock('@/shared/generation/meshCloud', () => ({
  beginMeshCloudSession: vi.fn(),
  endMeshCloudSession: vi.fn(),
}));

import { restartApp } from '@/core/storage/dataCleared';
import type * as DataCleared from '@/core/storage/dataCleared';
import { cancelClaims, runClaim, type ClaimResult } from '@/core/sync/claim';
import { start, stop } from '@/core/sync/engine';
import { endPulls } from '@/core/sync/poller';
import { useSessionStore } from '@/core/sync/session/useSession';
import type * as UseSession from '@/core/sync/session/useSession';
import { beginMeshCloudSession, endMeshCloudSession } from '@/shared/generation/meshCloud';
import { INITIAL_TOAST_STATE, useToastStore } from '@/core/store/toast';
import { SyncSessionMount } from './SyncSessionMount';
import { resetUnfinishedDeletion, noteFailedDeletion } from './unfinishedDeletion';

const USER = { userId: 'u1', provider: 'google' as const, email: 'a@x', displayName: 'A' };

function claimSettlingLater(): (result: ClaimResult) => void {
  let settle: (result: ClaimResult) => void = () => undefined;
  vi.mocked(runClaim).mockReturnValue(
    new Promise((resolve) => {
      settle = resolve;
    })
  );
  return settle;
}

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({ status: 'authenticated', user: USER });
});

afterEach(() => {
  cleanup();
  useSessionStore.setState({ status: 'unknown', user: null });
  resetUnfinishedDeletion();
});

describe('SyncSessionMount', () => {
  it('opens the mesh cloud session before the claim pulls anything', () => {
    claimSettlingLater();

    render(<SyncSessionMount />);

    const [opened] = vi.mocked(beginMeshCloudSession).mock.invocationCallOrder;
    const [claimed] = vi.mocked(runClaim).mock.invocationCallOrder;
    expect(opened).toBeLessThan(claimed);
  });

  it('restarts the session for an account switch that never leaves signed-in', () => {
    claimSettlingLater();
    render(<SyncSessionMount />);

    act(() => useSessionStore.setState({ user: { ...USER, userId: 'u2', email: 'b@x' } }));

    expect(endPulls).toHaveBeenCalledTimes(1);
    expect(cancelClaims).toHaveBeenCalledWith(expect.any(Function));
    expect(endMeshCloudSession).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runClaim).mock.calls.map(([ctx]) => ctx.userId)).toEqual(['u1', 'u2']);
  });

  it('ends the mesh cloud session when sign-out cancels the claim', async () => {
    const settleClaim = claimSettlingLater();
    render(<SyncSessionMount />);
    expect(endMeshCloudSession).not.toHaveBeenCalled();

    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    await act(async () => settleClaim({ status: 'merged', pulled: 1, pushed: 0 }));

    expect(endMeshCloudSession).toHaveBeenCalledTimes(1);
    expect(cancelClaims).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
  });

  it.each(['discarded', 'discard-failed'] as const)(
    'starts again without a sync when the claim ends as %s',
    async (status) => {
      const settleClaim = claimSettlingLater();
      render(<SyncSessionMount />);
      await act(async () => settleClaim({ status }));

      expect(restartApp).toHaveBeenCalledTimes(1);
      expect(start).not.toHaveBeenCalled();
    }
  );

  it.each(['unauthorized', 'cancelled'] as const)(
    'sends nothing of what waits when the claim ends as %s',
    async (status) => {
      const settleClaim = claimSettlingLater();
      render(<SyncSessionMount />);
      await act(async () => settleClaim({ status }));

      expect(start).not.toHaveBeenCalled();
    }
  );

  it('leaves the page after a discard that a sign-out cancelled', async () => {
    const settleClaim = claimSettlingLater();
    render(<SyncSessionMount />);
    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    await act(async () => settleClaim({ status: 'discarded' }));
    expect(restartApp).toHaveBeenCalledTimes(1);
  });

  it('ends the mesh cloud session with the engine once the claim has finished', async () => {
    const settleClaim = claimSettlingLater();
    render(<SyncSessionMount />);
    await act(async () => settleClaim({ status: 'merged', pulled: 0, pushed: 0 }));
    expect(start).toHaveBeenCalledTimes(1);

    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));

    expect(stop).toHaveBeenCalled();
    expect(endMeshCloudSession).toHaveBeenCalledTimes(1);
  });

  it('merges and starts sync again when the server kept the account after a deletion', async () => {
    claimSettlingLater()({ status: 'merged', pulled: 0, pushed: 0 });
    await act(async () => void render(<SyncSessionMount />));
    expect(start).toHaveBeenCalledTimes(1);

    act(() => noteFailedDeletion(USER));
    expect(runClaim).toHaveBeenCalledTimes(1);
    await act(async () => useSessionStore.setState({ user: { ...USER } }));

    expect(vi.mocked(runClaim).mock.calls.map(([ctx]) => ctx.userId)).toEqual(['u1', 'u1']);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('says that a deletion is unfinished once the session ends, with no settings open', async () => {
    claimSettlingLater();
    render(<SyncSessionMount />);
    onTestFinished(() => useToastStore.setState(INITIAL_TOAST_STATE));
    act(() => noteFailedDeletion(USER));
    expect(useToastStore.getState().toasts).toEqual([]);

    act(() => useSessionStore.setState({ status: 'anonymous', user: null }));
    expect(useToastStore.getState().toasts).toMatchObject([{ type: 'error', duration: 0 }]);
  });
});
