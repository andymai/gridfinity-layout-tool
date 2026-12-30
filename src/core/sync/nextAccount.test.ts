// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncAdapter, SyncAdapters } from '@/core/sync/adapters/types';

const EMPTY: SyncAdapter = {
  list: () => Promise.resolve([]),
  get: () => Promise.resolve(null),
  applyRemote: () => Promise.resolve(),
  applyRemoteDelete: () => Promise.resolve(),
  subscribe: () => () => undefined,
};
const box = { id: 'box', payload: {}, modifiedAt: 1000 };
const adapters = {
  layouts: EMPTY,
  designs: { ...EMPTY, list: () => Promise.resolve([box]) },
  baseplates: EMPTY,
  designVersions: EMPTY,
  folders: EMPTY,
  cutoutItems: EMPTY,
  cutoutFolders: EMPTY,
  settings: EMPTY,
} as unknown as SyncAdapters;

/** A sign-in goes through the page of the provider, so the next account gets a new page. */
async function signIn(userId: string): Promise<{ questions: number; queued: string[] }> {
  vi.resetModules();
  const { runClaim } = await import('@/core/sync/claim');
  const { getAll } = await import('@/core/sync/outbox');
  const queued: string[] = [];
  const promptAccountMismatch = vi.fn(async () => {
    queued.push(...(await getAll()).map(({ key }) => key));
    return 'merge' as const;
  });
  await runClaim({ adapters, userId, newAccountLabel: `${userId}@x`, promptAccountMismatch });
  return { questions: promptAccountMismatch.mock.calls.length, queued };
}

async function deleteAccount(): Promise<void> {
  const { runDeleteAccount } = await import('@/core/sync/deleteAccount');
  const promptConfirm = () => Promise.resolve('confirm' as const);
  const result = await runDeleteAccount({ adapters, promptConfirm, onAnonymous: vi.fn() });
  expect(result).toEqual({ status: 'deleted' });
}

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
  await signIn('ann');
  await deleteAccount();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('after an account deletion', () => {
  it('asks the next account about the local data, one time', async () => {
    expect(await signIn('ben')).toEqual({ questions: 1, queued: [] });
    expect(localStorage.getItem('gflt-last-signed-in-user')).toBe('ben');
    expect(await signIn('ben')).toEqual({ questions: 0, queued: [] });
  });

  it('still asks after "Clear all data", which keeps the designs', async () => {
    const { clearAllAppData } = await import('@/core/storage');
    await clearAllAppData();
    expect((await signIn('ben')).questions).toBe(1);
  });

  it('asks one time also in a full storage', async () => {
    const used = (): number => Object.entries(localStorage).flat().join('').length;
    const limit = used();
    const { setItem } = Storage.prototype;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (used() + key.length + value.length > limit) throw new DOMException('full');
      setItem.call(this, key, value);
    });
    expect((await signIn('ben')).questions).toBe(1);
    expect((await signIn('ben')).questions).toBe(0);
  });

  it('does not ask the same account when it signs in again', async () => {
    expect((await signIn('ann')).questions).toBe(0);
  });

  it('names no account while nobody is signed in', async () => {
    const { accountOfPage, isForgottenUser } = await import('@/core/sync/lastSignedInUser');
    expect(accountOfPage()).toBeNull();
    expect(isForgottenUser('ann')).toBe(true);
  });
});
