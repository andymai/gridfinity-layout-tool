// @vitest-environment jsdom
import { describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest';
import { runDeleteAccount, type DeleteAccountConfirmPrompt } from './deleteAccount';
import { UnansweredDeletionError, type SessionUser } from './session/sessionApi';
import { useSessionStore } from './session/useSession';
import {
  clearLastSignedInUserId,
  persistLastSignedInUserId,
  readLastSignedInUserId,
} from '@/core/sync/lastSignedInUser';
import { __resetForTests, getAll, noteProvisional } from '@/core/sync/outbox';
import { queueProvisionalDeletes } from '@/core/sync/provisionalDeletes';
import { breakDatabase, installIndexedDbFaults } from '@/test/indexedDbFaults';
import type * as Outbox from '@/core/sync/outbox';
import type * as SessionApi from './session/sessionApi';
import type {
  AdapterChange,
  SyncAdapter,
  SyncAdapters,
  SyncableItem,
  LayoutAdapter,
  DesignAdapter,
  BaseplateAdapter,
  DesignVersionAdapter,
  FolderAdapter,
} from './adapters/types';

const apiDeleteAccountMock = vi.fn();
const clearOutboxMock = vi.fn();
const stopEngineMock = vi.fn();

vi.mock('./engine', () => ({
  stop: () => stopEngineMock(),
}));

vi.mock('./session/sessionApi', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionApi>()),
  deleteAccount: (user: unknown) => apiDeleteAccountMock(user),
}));

vi.mock('./outbox', async (importOriginal) => ({
  ...(await importOriginal<typeof Outbox>()),
  clearAll: () => clearOutboxMock(),
}));

interface MockAdapter extends SyncAdapter {
  items: Map<string, SyncableItem>;
}

function makeAdapter(): MockAdapter {
  const items = new Map<string, SyncableItem>();
  return {
    items,
    list: vi.fn(async () => Array.from(items.values())),
    get: vi.fn(),
    applyRemote: vi.fn(),
    applyRemoteDelete: vi.fn(),
    subscribe: vi.fn(() => () => {}),
  };
}

let layouts: MockAdapter;
let designs: MockAdapter;
let baseplates: MockAdapter;
let adapters: SyncAdapters;
const onAnonymous = vi.fn();
const promptConfirm: DeleteAccountConfirmPrompt = vi.fn(async () => 'confirm' as const);
const promptCancel: DeleteAccountConfirmPrompt = vi.fn(async () => 'cancel' as const);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  layouts = makeAdapter();
  designs = makeAdapter();
  baseplates = makeAdapter();
  // MockAdapter's payload is deliberately untyped (`unknown`) — this flow
  // never inspects payload shape, only `id`/`modifiedAt`. SyncAdapter<Layout
  // |DesignSyncPayload|BaseplatePayload> is assignable to SyncAdapter<unknown>
  // (the concrete payload is assignable to `unknown`), so the reverse cast
  // here is sound, not a type-safety bypass.
  adapters = {
    layouts: layouts as LayoutAdapter,
    designs: designs as DesignAdapter,
    baseplates: baseplates as BaseplateAdapter,
    designVersions: baseplates as unknown as DesignVersionAdapter,
    folders: baseplates as unknown as FolderAdapter,
    cutoutItems: baseplates as unknown as SyncAdapters['cutoutItems'],
    cutoutFolders: baseplates as unknown as SyncAdapters['cutoutFolders'],
    settings: baseplates as unknown as SyncAdapters['settings'],
  };
  apiDeleteAccountMock.mockResolvedValue(undefined);
  signIn(null);
});

const ANN: SessionUser = { userId: 'ann', provider: 'google', email: 'ann@x', signedInAt: 1 };
const BEN: SessionUser = { userId: 'ben', provider: 'github', email: 'ben@x', signedInAt: 2 };

function signIn(user: SessionUser | null): void {
  useSessionStore.setState({ status: user ? 'authenticated' : 'anonymous', user });
}

describe('runDeleteAccount', () => {
  it('returns "cancelled" and skips the server call when the user cancels', async () => {
    const result = await runDeleteAccount({
      adapters,
      promptConfirm: promptCancel,
      onAnonymous,
    });
    expect(result.status).toBe('cancelled');
    expect(apiDeleteAccountMock).not.toHaveBeenCalled();
    expect(stopEngineMock).not.toHaveBeenCalled();
    expect(clearOutboxMock).not.toHaveBeenCalled();
    expect(onAnonymous).not.toHaveBeenCalled();
  });

  it('on confirm: stops engine, clears outbox, calls API, clears last-user, flips anonymous', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'user-1');
    const result = await runDeleteAccount({
      adapters,
      promptConfirm,
      onAnonymous,
    });
    expect(result.status).toBe('deleted');
    expect(stopEngineMock).toHaveBeenCalled();
    expect(clearOutboxMock).toHaveBeenCalled();
    expect(apiDeleteAccountMock).toHaveBeenCalled();
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe(null);
    expect(onAnonymous).toHaveBeenCalled();
  });

  it('does NOT wipe local items — the user keeps their on-device library', async () => {
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    designs.items.set('d', { id: 'd', payload: {}, modifiedAt: 2000 });
    await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(layouts.applyRemoteDelete).not.toHaveBeenCalled();
    expect(designs.applyRemoteDelete).not.toHaveBeenCalled();
  });

  it('passes the local item count to the prompt for the confirmation message', async () => {
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    layouts.items.set('b', { id: 'b', payload: {}, modifiedAt: 2000 });
    designs.items.set('d', { id: 'd', payload: {}, modifiedAt: 3000 });
    const spy = vi.fn(async () => 'confirm' as const);
    await runDeleteAccount({ adapters, promptConfirm: spy, onAnonymous });
    expect(spy).toHaveBeenCalledWith({ localCount: 3 });
  });

  it('gives no number when some items cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    layouts.items.set('a', { id: 'a', payload: {}, modifiedAt: 1000 });
    vi.mocked(designs.list).mockRejectedValue(new Error('read failed'));
    const spy = vi.fn(async () => 'cancel' as const);
    await runDeleteAccount({ adapters, promptConfirm: spy, onAnonymous });
    expect(spy).toHaveBeenCalledWith({ localCount: null });
  });

  it('returns "error" if the server call throws and does NOT flip anonymous', async () => {
    apiDeleteAccountMock.mockRejectedValueOnce(new Error('boom'));
    const result = await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(result).toEqual({ status: 'error', message: 'boom' });
    expect(onAnonymous).not.toHaveBeenCalled();
  });

  it('says how long a deletion can still run that got no answer', async () => {
    apiDeleteAccountMock.mockRejectedValueOnce(
      new UnansweredDeletionError(new TypeError('Failed to fetch'), 90_000)
    );
    expect(await runDeleteAccount({ adapters, promptConfirm, onAnonymous })).toEqual({
      status: 'error',
      message: 'Failed to fetch',
      mayRunUntil: 90_000,
    });
  });

  it('stops the engine before the server call, and clears the outbox after it', async () => {
    const order: string[] = [];
    stopEngineMock.mockImplementationOnce(() => {
      order.push('stop');
    });
    clearOutboxMock.mockImplementationOnce(async () => {
      order.push('outbox');
    });
    apiDeleteAccountMock.mockImplementationOnce(async () => {
      order.push('api');
    });
    await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(order).toEqual(['stop', 'api', 'outbox']);
  });

  it('waits for a conflict write the engine had under way before the server call', async () => {
    const order: string[] = [];
    let landWrite = (): void => {};
    stopEngineMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          landWrite = () => {
            order.push('write landed');
            resolve();
          };
        })
    );
    clearOutboxMock.mockImplementationOnce(async () => {
      order.push('outbox');
    });
    apiDeleteAccountMock.mockImplementationOnce(async () => {
      order.push('api');
    });
    const run = runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    await vi.waitFor(() => expect(stopEngineMock).toHaveBeenCalled());
    expect(order).toEqual([]);
    landWrite();
    await run;
    expect(order).toEqual(['write landed', 'api', 'outbox']);
  });

  it('keeps what waits to sync when the server does not delete the account', async () => {
    apiDeleteAccountMock.mockRejectedValueOnce(new Error('failed (429)'));
    await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(clearOutboxMock).not.toHaveBeenCalled();
  });

  it('says that the account is deleted also when the outbox cannot be cleared', async () => {
    clearOutboxMock.mockRejectedValueOnce(new Error('InvalidStateError'));
    const result = await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(result).toEqual({ status: 'deleted' });
    expect(onAnonymous).toHaveBeenCalledOnce();
  });

  it.each([
    ['forgets the last user with the queued edits', false, null],
    ['keeps the last user noted while their edits stay queued', true, 'user-1'],
  ])('%s', async (_, fails, noted) => {
    persistLastSignedInUserId('user-1');
    if (fails) clearOutboxMock.mockRejectedValueOnce(new Error('InvalidStateError'));
    await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(readLastSignedInUserId()).toBe(noted);
  });

  describe('with a layout that is deleted while the outbox is cleared', () => {
    const waiting = async (): Promise<string[]> => {
      persistLastSignedInUserId('ann');
      return (await getAll()).map(({ op, id }) => `${op} ${id}`);
    };

    let hear: (change: AdapterChange) => void;
    let afterClear: () => Promise<void>;

    beforeEach(async () => {
      const { clearAll } = await vi.importActual<typeof Outbox>('@/core/sync/outbox');
      await clearAll();
      signIn(ANN);
      persistLastSignedInUserId('ann');
      afterClear = async () => undefined;
      vi.mocked(layouts.subscribe).mockImplementation((listener) => {
        hear = listener;
        return () => undefined;
      });
      queueProvisionalDeletes({ layouts } as unknown as SyncAdapters, 'comparison');
      clearOutboxMock.mockImplementationOnce(async () => {
        const cleared = clearAll();
        await new Promise((resolve) => setTimeout(resolve));
        hear({ kind: 'delete', id: 'study', modifiedAt: 2000 });
        await cleared;
        await afterClear();
      });
      return () => {
        __resetForTests();
        clearLastSignedInUserId();
      };
    });

    it('leaves the outbox empty', async () => {
      await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
      expect(readLastSignedInUserId()).toBeNull();
      expect(await waiting()).toEqual([]);
    });

    it.each([
      ['keeps the account noted', null, 'ann'],
      ['leaves the note of a later account', 'ben', 'ben'],
    ])('%s when that delete cannot be dropped', async (_, later, noted) => {
      onTestFinished(installIndexedDbFaults());
      const removeItem = vi.spyOn(Storage.prototype, 'removeItem');
      onTestFinished(() => removeItem.mockRestore());
      removeItem.mockImplementationOnce(() => {
        localStorage.clear();
        breakDatabase('gridfinity-sync-outbox-db');
        if (later !== null) queueMicrotask(() => persistLastSignedInUserId(later));
      });
      const result = await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
      expect(result).toEqual({ status: 'deleted' });
      expect(readLastSignedInUserId()).toBe(noted);
    });

    describe('and another tab signs in before this one hears of it', () => {
      const noteBen = (): void => localStorage.setItem('gflt-last-signed-in-user', 'ben');

      it.each(['request', 'clear'])(
        'drops only the changes of Ann, from the %s',
        async (during) => {
          if (during === 'request') {
            clearLastSignedInUserId();
            apiDeleteAccountMock.mockImplementationOnce(async () => noteBen());
          }
          afterClear = async () => {
            noteBen();
            const change = { kind: 'layouts', id: 'desk', op: 'delete', modifiedAt: 3000 } as const;
            await noteProvisional([change], 'ben', 'comparison');
          };
          await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
          expect(readLastSignedInUserId()).toBe('ben');
          expect((await getAll()).map(({ id }) => id)).toEqual(['desk']);
          expect(await waiting()).toEqual([]);
        }
      );

      it('keeps the note of that account when the delete cannot be dropped', async () => {
        onTestFinished(installIndexedDbFaults());
        afterClear = async () => {
          noteBen();
          breakDatabase('gridfinity-sync-outbox-db');
        };
        const result = await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
        expect(result).toEqual({ status: 'deleted' });
        expect(readLastSignedInUserId()).toBe('ben');
      });

      it('queues no later delete for the deleted account', async () => {
        afterClear = async () => noteBen();
        await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
        hear({ kind: 'delete', id: 'shelf', modifiedAt: 4000 });
        await Promise.resolve();
        expect(await waiting()).toEqual([]);
      });
    });
  });
});

describe('with another account signed in from another tab', () => {
  beforeEach(() => signIn(ANN));

  it('deletes nothing when that happens while the question is open', async () => {
    const promptWhileSwitching: DeleteAccountConfirmPrompt = async () => {
      signIn(BEN);
      return 'confirm';
    };
    const result = await runDeleteAccount({
      adapters,
      promptConfirm: promptWhileSwitching,
      onAnonymous,
    });
    expect(result.status).toBe('cancelled');
    expect(stopEngineMock).not.toHaveBeenCalled();
    expect(clearOutboxMock).not.toHaveBeenCalled();
    expect(apiDeleteAccountMock).not.toHaveBeenCalled();
  });

  it('leaves the queue of that account alone when it signs in while the engine stops', async () => {
    stopEngineMock.mockImplementationOnce(async () => signIn(BEN));
    const result = await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(result.status).toBe('error');
    expect(clearOutboxMock).not.toHaveBeenCalled();
    expect(apiDeleteAccountMock).not.toHaveBeenCalled();
  });

  it('forgets the account also when another tab has seen its session end first', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'ann');
    apiDeleteAccountMock.mockImplementationOnce(async () => signIn(null));
    const result = await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(result.status).toBe('deleted');
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBeNull();
  });

  it('names the account of the question to the server', async () => {
    const promptWhileRefreshing: DeleteAccountConfirmPrompt = async () => {
      signIn({ ...ANN });
      return 'confirm';
    };
    await runDeleteAccount({ adapters, promptConfirm: promptWhileRefreshing, onAnonymous });
    expect(apiDeleteAccountMock).toHaveBeenCalledWith(ANN);
  });

  it('leaves a session alone that starts while the outbox is being cleared', async () => {
    const order: string[] = [];
    onAnonymous.mockImplementationOnce(() => void order.push('anonymous'));
    clearOutboxMock.mockImplementationOnce(async () => {
      order.push('outbox');
      signIn(BEN);
    });
    await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(order).toEqual(['anonymous', 'outbox']);
  });

  it('leaves that session alone when the deletion ends', async () => {
    localStorage.setItem('gflt-last-signed-in-user', 'ben');
    apiDeleteAccountMock.mockImplementationOnce(async () => signIn(BEN));
    const result = await runDeleteAccount({ adapters, promptConfirm, onAnonymous });
    expect(result.status).toBe('deleted');
    expect(onAnonymous).not.toHaveBeenCalled();
    expect(clearOutboxMock).not.toHaveBeenCalled();
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('ben');
  });
});
