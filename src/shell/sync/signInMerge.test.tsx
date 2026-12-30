// The real mount, session, merge, engine, outbox, adapters and storage. Only the server is faked.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({
  trackDesignCreated: vi.fn(),
  clearEmailContact: vi.fn(),
  pruneAnalyticsData: vi.fn(),
}));
vi.mock('@/core/storage/dataCleared', async (importOriginal) => ({
  ...(await importOriginal<typeof DataCleared>()),
  restartApp: vi.fn(),
}));

import { clearAllAppData, getLayoutStorageKey, initializeLayoutLibrary } from '@/core/storage';
import { clearAllData as clearStoredData, saveLayout } from '@/core/storage/backends/indexedDB';
import { _resetAppDataCleared, restartApp } from '@/core/storage/dataCleared';
import type * as DataCleared from '@/core/storage/dataCleared';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { setStoredLibrary } from '@/core/store/library';
import { cancelClaims } from '@/core/sync/claimRuns';
import { finishPendingWipe } from '@/core/sync/wipeLocal';
import { flushNow, stop } from '@/core/sync/engine';
import { clearAll, discard, enqueue, getAll, getDue } from '@/core/sync/outbox';
import { pullNow } from '@/core/sync/poller';
import { pullState, resetPullState } from '@/core/sync/pullState';
import { useSessionStore } from '@/core/sync/session/useSession';
import { runSignOut } from '@/core/sync/signOut';
import { runDeleteAccount } from '@/core/sync/deleteAccount';
import { clearLastSignedInUserId } from '@/core/sync/lastSignedInUser';
import { useSyncStatusStore } from '@/core/sync/status';
import { designId } from '@/core/types';
import { deleteDesign, saveDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { uploadMeshFiles } from '@/shared/generation/meshCloud';
import { putMeshFile } from '@/shared/generation/meshStore';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import type { Cutout } from '@/shared/types/bin';
import { createTestLayout, createTestLibrary, expectOk, resetAllStores } from '@/test/testUtils';
import { SyncSessionMount } from './SyncSessionMount';

type Kind = 'designs' | 'layouts';
type Account = Record<Kind, Map<string, number>>;

const TRAY = designId('design_tray');
const LAST_USER = 'gflt-last-signed-in-user';
const BOX = {
  name: 'Box',
  params: DEFAULT_BIN_PARAMS,
  thumbnail: null,
  exportFileNameConfig: null,
};

let accounts: Record<'ann' | 'ben', Account>;
/** Whom the cookie names. */
let cookie: 'ann' | 'ben';
let session: 'open' | 'ended' | 'offline';
/** What the server got, as `ann DELETE designs/design_tray`. */
let received: string[];
/** Holds a request, or answers it in place of the account. */
let onRequest: (path: string) => Promise<Response | undefined> | undefined;

const has = (user: 'ann' | 'ben', kind: Kind = 'designs', id: string = TRAY): boolean =>
  accounts[user][kind].has(id);
const deletes = (): string[] => received.filter((line) => line.includes('DELETE'));
const waiting = async (): Promise<string[]> =>
  (await getAll()).map(({ op, kind, id }) => `${op} ${kind}/${id}`);

async function serve(url: string, init: RequestInit = {}): Promise<Response> {
  const user = cookie;
  if (session === 'offline') throw new TypeError('Failed to fetch');
  if (url === '/api/auth/me') {
    if (session === 'ended') return Response.json({ authenticated: false, user: null });
    const who = { userId: user, provider: 'google', email: `${user}@example.com`, signedInAt: 1 };
    return Response.json({ authenticated: true, user: who });
  }
  const path = url.replace('/api/sync/', '');
  const early = await onRequest(path);
  if (early) return early;
  if ((new Headers(init.headers).get('X-Sync-Account') ?? user) !== user) {
    return Response.json({ code: 'ACCOUNT_MISMATCH' }, { status: 409 });
  }
  if (path === 'manifest') {
    const list = (kind: Kind): object =>
      Object.fromEntries([...accounts[user][kind]].map(([id, modifiedAt]) => [id, { modifiedAt }]));
    return Response.json({
      designs: list('designs'),
      layouts: list('layouts'),
      indexUpdatedAt: Date.now(),
    });
  }
  const [kind, id] = path.split('/') as [Kind, string];
  const method = init.method ?? 'GET';
  const items = accounts[user][kind] as Map<string, number> | undefined;
  received.push(`${user} ${method} ${path}`);
  if (method === 'DELETE') items?.delete(id);
  if (method === 'PUT') items?.set(id, JSON.parse(init.body as string).modifiedAt as number);
  if (method !== 'GET') return new Response(null, { status: 204 });
  const modifiedAt = items?.get(id);
  if (modifiedAt === undefined) return new Response(null, { status: 404 });
  const payload =
    kind === 'designs'
      ? { design: { name: 'Tray', params: DEFAULT_BIN_PARAMS } }
      : { layout: createTestLayout() };
  return Response.json({ envelope: { ...payload, modifiedAt, schemaVersion: 1 } });
}

/** Holds what `path` asks for until the function that it gives is called. */
function hold(path: string): { asked: () => Promise<void>; answer: (early?: Response) => void } {
  let answer: (early?: Response) => void = () => undefined;
  let isAsked = false;
  const held = new Promise<Response | undefined>((resolve) => {
    answer = resolve;
  });
  onRequest = async (asked) => {
    if (asked !== path) return undefined;
    isAsked = true;
    return held;
  };
  return { asked: () => vi.waitFor(() => expect(isAsked).toBe(true)), answer };
}

function openPage(user: 'ann' | 'ben'): void {
  cookie = user;
  useSessionStore.setState({ status: 'unknown', user: null });
  render(<SyncSessionMount />);
}
/** The mount ends here. A page that closes ends what it runs too, and keeps its storage. */
function closePage(): void {
  cleanup();
  onRequest = () => undefined;
}
async function signInHere(user: 'ann' | 'ben', answer: typeof onRequest = () => undefined) {
  cookie = user;
  onRequest = answer;
  await act(() => useSessionStore.getState().refresh());
}
const synced = async (): Promise<void> => {
  await vi.waitFor(() => expect(pullState.onQueued).not.toBeNull());
  await flushNow();
};
const choose = async (name: RegExp): Promise<void> =>
  void fireEvent.click(await screen.findByRole('button', { name }));
const ADD = /^add to/i;
const DISCARD = /discard/i;

beforeEach(async () => {
  _resetAppDataCleared();
  localStorage.clear();
  await clearAll();
  accounts = {
    ann: { designs: new Map(), layouts: new Map() },
    ben: { designs: new Map(), layouts: new Map() },
  };
  received = [];
  session = 'open';
  onRequest = () => undefined;
  vi.stubGlobal('fetch', serve);
  vi.mocked(restartApp).mockClear();
  // The device and both accounts have the tray, and the device is of ann.
  const { updatedAt } = expectOk(await saveDesign({ ...BOX, id: TRAY, name: 'Tray' }));
  for (const { designs } of Object.values(accounts)) designs.set(TRAY, Date.parse(updatedAt));
  localStorage.setItem(LAST_USER, 'ann');
});

afterEach(async () => {
  closePage();
  await stop();
  resetPullState();
  await deleteDesign(TRAY);
  useSessionStore.setState({ status: 'anonymous', user: null });
  vi.unstubAllGlobals();
});

it.each(['with the database', 'without it'])(
  'an account keeps its items after "Clear all data" %s, and the device gets them again',
  async (kind) => {
    onTestFinished(() => syncAdapters.layouts.applyRemoteDelete('layout_a'));
    accounts.ann.layouts.set('layout_a', 1);
    const isHere = async (): Promise<boolean> =>
      (await syncAdapters.layouts.get('layout_a')) !== null;
    openPage('ann');
    await synced();
    expect(await isHere()).toBe(true);
    closePage();
    await stop();

    if (kind === 'without it') vi.stubGlobal('indexedDB', undefined);
    await clearAllAppData();
    vi.unstubAllGlobals();
    vi.stubGlobal('fetch', serve);
    _resetAppDataCleared();
    await finishPendingWipe(syncAdapters, vi.fn());
    _resetAppDataCleared();
    expect(await isHere()).toBe(false);

    openPage('ann');
    await synced();
    expect(await isHere()).toBe(true);
    expect(await syncAdapters.designs.get(TRAY)).not.toBeNull();
    expect([deletes(), has('ann'), has('ann', 'layouts', 'layout_a')]).toEqual([[], true, true]);
    expect(localStorage.getItem(LAST_USER)).toBe('ann');
  }
);

describe('a delete while the sign-in merge runs', () => {
  it('waits in the outbox, and goes to the account only once the merge is over', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    expectOk(await deleteDesign(TRAY));
    await vi.waitFor(async () => expect(await waiting()).toEqual([`delete designs/${TRAY}`]));
    await flushNow();
    expect(deletes()).toEqual([]);

    manifest.answer();
    await synced();
    expect(deletes()).toEqual([`ann DELETE designs/${TRAY}`]);
  });

  it('goes to the account on the next page, when this one closes first', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    expectOk(await deleteDesign(TRAY));
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(1));
    closePage();
    expect(has('ann')).toBe(true);

    openPage('ann');
    await synced();
    expect(has('ann')).toBe(false);
  });

  it('goes to the account after a merge that ends with an error', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    expectOk(await deleteDesign(TRAY));
    manifest.answer(new Response(null, { status: 500 }));

    await synced();
    expect(has('ann')).toBe(false);
  });

  it('goes to no other account after a session that ended', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    expectOk(await deleteDesign(TRAY));
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(1));
    manifest.answer(new Response(null, { status: 401 }));
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));

    expect(await waiting()).toEqual([`delete designs/${TRAY}`]);
    await signInHere('ben');
    await synced();
    expect(deletes()).toEqual([]);
  });

  it('is not undone by a newer copy that downloads meanwhile', async () => {
    accounts.ann.designs.set(TRAY, Date.now() + 1000);
    const download = hold(`designs/${TRAY}`);
    openPage('ann');
    await download.asked();
    expectOk(await deleteDesign(TRAY));
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(1));
    download.answer();

    await synced();
    expect(await syncAdapters.designs.get(TRAY)).toBeNull();
    expect(has('ann')).toBe(false);
  });

  it('does not take away a layout that another tab restored', async () => {
    const library = createTestLibrary();
    const [{ id, modifiedAt }] = library.entries;
    setStoredLibrary(library);
    accounts.ann.layouts.set(id, modifiedAt);
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    setStoredLibrary({ ...library, entries: [] });
    await vi.waitFor(async () => expect(await waiting()).toEqual([`delete layouts/${id}`]));
    await enqueue({ kind: 'layouts', id, op: 'put', modifiedAt: modifiedAt + 1 });
    setStoredLibrary(library);
    manifest.answer();

    await synced();
    expect(has('ann', 'layouts', id)).toBe(true);
  });

  it('does not take away a design that another tab saved again and sent', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    expectOk(await deleteDesign(TRAY));
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(1));
    const modifiedAt = Date.now() + 1000;
    await enqueue({ kind: 'designs', id: TRAY, op: 'put', modifiedAt });
    accounts.ann.designs.set(TRAY, modifiedAt);
    await discard('designs', TRAY);
    manifest.answer();

    await synced();
    expect(has('ann')).toBe(true);
  });
});

describe('another account signs in', () => {
  it('keeps a delete from before the answer out of both accounts', async () => {
    openPage('ben');
    await screen.findByRole('button', { name: ADD });
    expectOk(await deleteDesign(TRAY));
    await signInHere('ann');

    await synced();
    expect(deletes()).toEqual([]);
  });

  it.each([ADD, DISCARD])(
    'gets no delete from the unfinished merge before it: %s',
    async (label) => {
      localStorage.removeItem(LAST_USER);
      const manifest = hold('manifest');
      openPage('ann');
      await manifest.asked();
      expectOk(await deleteDesign(TRAY));
      expectOk(await saveDesign(BOX));
      await vi.waitFor(async () => expect(await waiting()).toContain(`delete designs/${TRAY}`));
      await signInHere('ben');
      await choose(label);

      if (label === DISCARD) {
        await vi.waitFor(() => expect(restartApp).toHaveBeenCalled());
        closePage();
        _resetAppDataCleared();
        openPage('ben');
      }
      await synced();
      expect(deletes()).toEqual([]);
      const puts = received.filter((line) => line.startsWith('ben PUT designs'));
      expect(puts).toHaveLength(label === ADD ? 1 : 0);
    }
  );

  it('gets a delete that is made after the answer, while its merge runs', async () => {
    const manifest = hold('manifest');
    openPage('ben');
    await choose(ADD);
    await manifest.asked();
    expectOk(await deleteDesign(TRAY));
    manifest.answer();

    await synced();
    expect(deletes()).toEqual([`ben DELETE designs/${TRAY}`]);
    expect(has('ann')).toBe(true);
  });

  it('uploads mesh files, also when the merge before it ends late', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    await signInHere('ben');
    await choose(ADD);
    await synced();
    manifest.answer();
    await new Promise((resolve) => setTimeout(resolve, 20));

    await expect(uploadMeshFiles([])).resolves.toEqual({ status: 'held' });
  });
});

it('sends nothing to an account that the page did not hear of, and asks the person', async () => {
  openPage('ann');
  await synced();
  const box = expectOk(await saveDesign(BOX)).id;
  await vi.waitFor(() => expect(has('ann', 'designs', box)).toBe(true));
  received = [];
  cookie = 'ben';
  expectOk(await saveDesign({ ...BOX, id: TRAY }));
  expectOk(await deleteDesign(box));
  await screen.findByRole('button', { name: ADD });
  expect(received).toEqual([]);

  await choose(ADD);
  await synced();
  expect(received).toEqual([`ben PUT designs/${TRAY}`]);
  await signInHere('ann');
  await choose(ADD);
  // The refused delete is due some time after the refusal.
  await vi.waitFor(() => expect(deletes()).toEqual([`ann DELETE designs/${box}`]));
});

it.each(['manifest', 'item'])(
  'stores no copy of an account that the page did not hear of: a refused %s',
  async (refused) => {
    const own = (await syncAdapters.designs.get(TRAY))?.modifiedAt ?? 0;
    openPage('ann');
    await synced();
    accounts.ben.designs.set(TRAY, own + 60_000);
    if (refused === 'item') {
      accounts.ann.designs.set(TRAY, own + 1);
      onRequest = async (path) => {
        if (path === 'manifest') cookie = 'ben';
        return undefined;
      };
    } else cookie = 'ben';
    received = [];
    await act(() => pullNow(syncAdapters));

    await screen.findByRole('button', { name: ADD });
    expect((await syncAdapters.designs.get(TRAY))?.modifiedAt).toBe(own);
    expect(received).toEqual([]);

    accounts.ann.designs.set(TRAY, own);
    await signInHere('ann');
    await synced();
    expect(received).toEqual([]);
    expect(accounts.ann.designs.get(TRAY)).toBe(own);
  }
);

it('sends no mesh file to an account that the page did not hear of', async () => {
  const hash = (await putMeshFile(new Uint8Array([1, 2, 3, 4]))) ?? '';
  const part = { name: 'part', hash, triangleCount: 4, sizeMm: { x: 9, y: 9, z: 9 }, bytes: 4 };
  const cutout: Cutout = {
    id: 'cut',
    shape: 'mesh',
    meshId: 'part',
    x: 5,
    y: 5,
    width: 9,
    depth: 9,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
  };
  const params = { ...DEFAULT_BIN_PARAMS, cutouts: [cutout], meshAssets: { part } };
  openPage('ann');
  await synced();
  received = [];
  cookie = 'ben';
  expectOk(await saveDesign({ ...BOX, id: TRAY, params }));
  await screen.findByRole('button', { name: ADD });
  expect(received).toEqual([]);
  expect(await getAll()).toMatchObject([{ id: TRAY, op: 'put', attempts: 0 }]);

  await choose(ADD);
  await synced();
  expect(received).toEqual([`ben HEAD /api/meshes/${hash}`, `ben PUT designs/${TRAY}`]);
});

describe('a delete after the session ended', () => {
  let layout: string;

  beforeEach(() => {
    resetAllStores();
  });

  async function deleteBothAfterTheEnd(): Promise<void> {
    const library = createTestLibrary();
    const [{ id, modifiedAt }] = library.entries;
    layout = id;
    setStoredLibrary(library);
    accounts.ann.layouts.set(id, modifiedAt);
    openPage('ann');
    await synced();
    // The first 401 ends the engine, and it must have heard of both deletes by then.
    let answer = (): void => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    onRequest = async () => {
      await held;
      return new Response(null, { status: 401 });
    };
    setStoredLibrary({ ...library, entries: [] });
    expectOk(await deleteDesign(TRAY));
    const both = [`delete designs/${TRAY}`, `delete layouts/${id}`];
    await vi.waitFor(async () => expect((await waiting()).sort()).toEqual(both));
    answer();
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));
    await cancelClaims();
    expect((await waiting()).sort()).toEqual(both);
  }
  const deletesOfAnn = (): string[] =>
    [`ann DELETE designs/${TRAY}`, `ann DELETE layouts/${layout}`].sort();

  it('goes to the account at its next sign-in', async () => {
    await deleteBothAfterTheEnd();
    expect(deletes()).toEqual([]);

    await signInHere('ann');
    await synced();
    expect(deletes().sort()).toEqual(deletesOfAnn());
    expect(has('ann')).toBe(false);
    expect(has('ann', 'layouts', layout)).toBe(false);
  });

  it('goes to no other account, and to the first one when it signs in again', async () => {
    accounts.ben.designs.clear();
    await deleteBothAfterTheEnd();
    await signInHere('ben');
    await synced();
    expect(deletes()).toEqual([]);
    expect(useSyncStatusStore.getState().pendingCount).toBe(0);

    await signInHere('ann');
    await synced();
    expect(deletes().sort()).toEqual(deletesOfAnn());
  });

  it('does not take away an edit that another device made since', async () => {
    await deleteBothAfterTheEnd();
    const at = Object.fromEntries((await getAll()).map((entry) => [entry.kind, entry.modifiedAt]));
    accounts.ann.designs.set(TRAY, at.designs + 1);
    accounts.ann.layouts.set(layout, at.layouts);

    await signInHere('ann');
    await synced();
    expect(deletes()).toEqual([`ann DELETE layouts/${layout}`]);
    expect((await syncAdapters.designs.get(TRAY))?.modifiedAt).toBe(at.designs + 1);
  });

  it('takes away no later edit when the merge gets no manifest', async () => {
    await deleteBothAfterTheEnd();
    accounts.ann.designs.set(TRAY, Date.now() + 1);
    let failures = 1;
    await signInHere('ann', async (path) =>
      path === 'manifest' && failures-- > 0 ? new Response(null, { status: 500 }) : undefined
    );

    await synced();
    await pullNow(syncAdapters);
    await pullNow(syncAdapters);
    expect(await waiting()).toEqual([`delete layouts/${layout}`]);
    expect(deletes()).toEqual([]);
    expect(await syncAdapters.designs.get(TRAY)).not.toBeNull();
  });

  it('goes to no other account when localStorage does not take the new one', async () => {
    await deleteBothAfterTheEnd();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    onTestFinished(() => {
      setItem.mockRestore();
      clearLastSignedInUserId();
    });

    await signInHere('ben');
    await synced();
    expect(deletes()).toEqual([]);
    expect(has('ben')).toBe(true);
  });

  it.each(['discard', 'delete account'])('is gone after a %s', async (action) => {
    accounts.ben.designs.clear();
    await deleteBothAfterTheEnd();
    await signInHere('ben');
    await synced();
    const onAnonymous = (): void => act(() => useSessionStore.getState().setAnonymous());
    if (action === 'discard') {
      const result = await runSignOut({
        adapters: syncAdapters,
        promptKeepLocal: async () => 'wipe',
        onAnonymous,
      });
      expect(result).toEqual({ status: 'wiped' });
      _resetAppDataCleared();
    } else {
      const result = await runDeleteAccount({
        adapters: syncAdapters,
        promptConfirm: async () => 'confirm',
        onAnonymous,
      });
      expect(result).toEqual({ status: 'deleted' });
    }

    localStorage.setItem(LAST_USER, 'ann');
    expect(await waiting()).toEqual([]);
  });
});

describe('a delete before the app knows who is signed in', () => {
  const library = createTestLibrary();
  const [{ id: STUDY, modifiedAt }] = library.entries;
  const both = [`delete designs/${TRAY}`, `delete layouts/${STUDY}`];
  const layoutsHere = (): string[] =>
    useLibraryStore.getState().library.entries.map((entry) => entry.id);

  beforeEach(() => {
    resetAllStores();
    clearLastSignedInUserId();
    localStorage.setItem(LAST_USER, 'ann');
    setStoredLibrary(library);
    for (const { layouts } of Object.values(accounts)) layouts.set(STUDY, modifiedAt);
  });

  async function deleteBothOffline(): Promise<void> {
    session = 'offline';
    openPage('ann');
    useLibraryStore.getState().setLibrary({ ...library, entries: [] });
    expectOk(await deleteDesign(TRAY));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useSessionStore.getState().status).toBe('unknown');
  }
  async function goOnline(as: 'open' | 'ended', user: 'ann' | 'ben' = 'ann'): Promise<void> {
    session = as;
    await signInHere(user);
  }

  it.each(['this', 'the next'])(
    'goes to the account once from %s page, and stays',
    async (page) => {
      await deleteBothOffline();
      if (page === 'the next') closePage();
      session = 'open';
      if (page === 'the next') openPage('ann');
      else await signInHere('ann');
      await synced();
      await pullNow(syncAdapters);

      expect(deletes().sort()).toEqual(
        both.map((change) => change.replace('delete', 'ann DELETE'))
      );
      expect(layoutsHere()).toEqual([]);
      expect(await syncAdapters.designs.get(TRAY)).toBeNull();
    }
  );

  it('goes to no other account, and does not wait for the first one', async () => {
    await deleteBothOffline();
    expectOk(await saveDesign(BOX));
    await goOnline('open', 'ben');
    await choose(ADD);
    await synced();
    expect(deletes()).toEqual([]);

    await signInHere('ann');
    await choose(ADD);
    await synced();
    expect(deletes()).toEqual([]);
  });

  it('is only for a layout that this page deleted, not for one that another tab took out', async () => {
    session = 'offline';
    openPage('ann');
    setStoredLibrary({ ...library, entries: [] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await waiting()).toEqual([]);
    await goOnline('open');
    await synced();

    expect(deletes()).toEqual([]);
    expect(has('ann', 'layouts', STUDY)).toBe(true);
  });

  it('waits for the next sign-in when nobody is signed in', async () => {
    await deleteBothOffline();
    await goOnline('ended');
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await waiting()).sort()).toEqual(both);

    await goOnline('open');
    await synced();
    expect(deletes()).toHaveLength(2);
  });

  it('does not wait on a device where nobody signed in', async () => {
    clearLastSignedInUserId();
    await deleteBothOffline();
    expect(await waiting()).toEqual([]);
    await goOnline('ended');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await waiting()).toEqual([]);
  });

  it('is not sent when the item came back before the answer', async () => {
    await deleteBothOffline();
    expect(await waiting()).toHaveLength(2);
    useLibraryStore.getState().setLibrary(library);
    expectOk(await saveDesign({ ...BOX, id: TRAY }));
    await goOnline('open');
    await synced();

    expect(deletes()).toEqual([]);
    expect(has('ann', 'layouts', STUDY)).toBe(true);
    expect(has('ann')).toBe(true);
  });

  it.each([200, 500])('is for no other tab before a merge that gets %i', async (status) => {
    const sendable = async (): Promise<string[]> =>
      (await getDue(Infinity)).filter(({ op }) => op === 'delete').map(({ id }) => id);
    await deleteBothOffline();
    accounts.ann.designs.set(TRAY, Date.now() + 60_000);
    const manifest = hold('manifest');
    session = 'open';
    await signInHere('ann', onRequest);
    await manifest.asked();
    expect(await sendable()).toEqual([]);

    manifest.answer(status === 500 ? new Response(null, { status }) : undefined);
    await synced();
    expect(await sendable()).toEqual([]);
    onRequest = () => undefined;
    await pullNow(syncAdapters);
    const [sent, due] = status === 200 ? [[`ann DELETE layouts/${STUDY}`], []] : [[], [STUDY]];
    expect([deletes(), await sendable()]).toEqual([sent, due]);
    expect(has('ann')).toBe(true);
  });

  it('stays for the account when its session ends right after the answer', async () => {
    await deleteBothOffline();
    session = 'open';
    await signInHere('ann', async () => new Response(null, { status: 401 }));
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));
    await cancelClaims();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect((await waiting()).sort()).toEqual(both);
  });
});

describe('a delete while signed out', () => {
  const library = createTestLibrary();
  const [{ id: STUDY, modifiedAt }] = library.entries;
  const both = [`delete designs/${TRAY}`, `delete layouts/${STUDY}`];
  const deletesOfAnn = both.map((change) => change.replace('delete', 'ann DELETE'));

  beforeEach(() => {
    resetAllStores();
    clearLastSignedInUserId();
    setStoredLibrary(library);
    for (const { layouts } of Object.values(accounts)) layouts.set(STUDY, modifiedAt);
  });

  async function deleteBoth(): Promise<void> {
    useLibraryStore.getState().setLibrary({ ...library, entries: [] });
    expectOk(await deleteDesign(TRAY));
  }
  async function endSessionOfAnn(how: 'a 401' | 'a sign-out' = 'a 401'): Promise<void> {
    openPage('ann');
    await synced();
    if (how === 'a 401') {
      session = 'ended';
      onRequest = async () => new Response(null, { status: 401 });
      await act(() => pullNow(syncAdapters));
    } else {
      const onAnonymous = (): void => act(() => useSessionStore.getState().setAnonymous());
      const promptKeepLocal = async (): Promise<'keep'> => 'keep';
      await runSignOut({ adapters: syncAdapters, promptKeepLocal, onAnonymous });
    }
    expect(useSessionStore.getState().status).toBe('anonymous');
    await cancelClaims();
  }
  async function signInAgain(user: 'ann' | 'ben'): Promise<void> {
    session = 'open';
    await signInHere(user);
    await synced();
    await pullNow(syncAdapters);
  }

  it.each(['a 401', 'a sign-out'] as const)(
    'goes to the account once at its next sign-in, after %s',
    async (how) => {
      await endSessionOfAnn(how);
      await deleteBoth();
      await vi.waitFor(async () => expect((await waiting()).sort()).toEqual(both));
      expect(deletes()).toEqual([]);

      await signInAgain('ann');
      expect(deletes().sort()).toEqual(deletesOfAnn);
      expect(useLibraryStore.getState().library.entries).toEqual([]);
      expect(await syncAdapters.designs.get(TRAY)).toBeNull();
    }
  );

  it('goes to the account also when the person clears all data before the sign-in', async () => {
    await endSessionOfAnn();
    await deleteBoth();
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(2));
    await clearAllAppData();
    closePage();
    _resetAppDataCleared();
    openPage('ann');
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));

    await signInAgain('ann');
    expect(deletes().sort()).toEqual(deletesOfAnn);
  });

  it('goes to the account also when the page starts again before the sign-in', async () => {
    await endSessionOfAnn();
    await deleteBoth();
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(2));
    closePage();
    openPage('ann');
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));

    await signInAgain('ann');
    expect(deletes().sort()).toEqual(deletesOfAnn);
  });

  it('goes to no other account, and to the first one when it signs in again', async () => {
    accounts.ben.designs.clear();
    accounts.ben.layouts.clear();
    await endSessionOfAnn();
    await deleteBoth();
    expectOk(await saveDesign(BOX));
    session = 'open';
    await signInHere('ben');
    await choose(ADD);
    await synced();
    expect(deletes()).toEqual([]);

    await signInHere('ann');
    await choose(ADD);
    await synced();
    expect(deletes().sort()).toEqual(deletesOfAnn);
  });

  it('does not take away an edit that another device made since', async () => {
    await endSessionOfAnn();
    await deleteBoth();
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(2));
    const later = Date.now() + 1000;
    accounts.ann.designs.set(TRAY, later);
    accounts.ann.layouts.set(STUDY, later);

    await signInAgain('ann');
    expect(deletes()).toEqual([]);
    expect((await syncAdapters.designs.get(TRAY))?.modifiedAt).toBe(later);
    expect((await syncAdapters.layouts.get(STUDY))?.modifiedAt).toBe(later);
  });

  it('is not sent when the item came back before the sign-in', async () => {
    await endSessionOfAnn();
    await deleteBoth();
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(2));
    useLibraryStore.getState().setLibrary(library);
    expectOk(await saveDesign({ ...BOX, id: TRAY }));

    await signInAgain('ann');
    expect(deletes()).toEqual([]);
    expect(has('ann')).toBe(true);
  });

  it('does not wait on a device where nobody signed in', async () => {
    localStorage.removeItem(LAST_USER);
    session = 'ended';
    openPage('ann');
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe('anonymous'));
    await deleteBoth();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(await waiting()).toEqual([]);
  });
});

describe('a sign-in after the browser lost the list of layouts and the note of the account', () => {
  beforeEach(async () => {
    resetAllStores();
    await clearStoredData();
    clearLastSignedInUserId();
    for (const name of ['desk', 'shelf']) {
      await saveLayout(getLayoutStorageKey(name), createTestLayout({ name }));
    }
  });
  afterEach(async () => {
    clearLastSignedInUserId();
    await clearStoredData();
  });

  async function startApp(): Promise<void> {
    const { library, activeLayout } = expectOk(await initializeLayoutLibrary());
    expect(library.entries.map(({ name }) => name).sort()).toEqual(['desk', 'shelf']);
    setStoredLibrary(library);
    useLayoutStore.getState().importLayout(activeLayout, library.activeLayoutId, 'init');
  }

  it.each(['is empty', 'throws a SecurityError'])(
    'keeps the newer copy of the account, and sends what it lacks, when localStorage %s',
    async (storage) => {
      if (storage === 'throws a SecurityError') {
        const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
          throw new DOMException('The operation is insecure', 'SecurityError');
        });
        onTestFinished(() => getItem.mockRestore());
      }
      const editedAt = Date.now() - 60_000;
      accounts.ann.layouts.set('desk', editedAt);
      await startApp();

      openPage('ann');
      await synced();

      expect(received).not.toContain('ann PUT layouts/desk');
      expect(accounts.ann.layouts.get('desk')).toBe(editedAt);
      expect(await syncAdapters.layouts.get('desk')).toMatchObject({
        modifiedAt: editedAt,
        payload: { name: createTestLayout().name },
      });
      expect(received).toContain('ann PUT layouts/shelf');
      expect(has('ann', 'layouts', 'shelf')).toBe(true);
    }
  );

  it.each(['a sign-in', 'a poll'])(
    'takes the copy that another device found and sent first, at %s',
    async (moment) => {
      await startApp();
      openPage('ann');
      await synced();
      const sent = new Map(accounts.ann.layouts);
      expect([...sent.keys()].sort()).toEqual(['desk', 'shelf']);

      closePage();
      await stop();
      resetPullState();
      resetAllStores();
      await clearStoredData();
      clearLastSignedInUserId();
      await saveLayout(getLayoutStorageKey('desk'), createTestLayout({ name: 'desk' }));
      await saveLayout(getLayoutStorageKey('shelf'), createTestLayout({ name: 'shelf' }));
      await startApp();
      received = [];

      if (moment === 'a sign-in') {
        openPage('ann');
        await synced();
      } else {
        useSessionStore.setState({
          status: 'authenticated',
          user: { userId: 'ann', email: 'ann@example.com', provider: 'google' },
        });
        await pullNow(syncAdapters);
      }

      expect((await syncAdapters.layouts.get('desk'))?.payload.name).toBe(createTestLayout().name);
      expect(received.filter((line) => line.includes('PUT layouts'))).toEqual([]);
      expect(accounts.ann.layouts).toEqual(sent);
    }
  );
});

describe('a sign-out while the sign-in merge runs', () => {
  const signOut = (choice: 'keep' | 'wipe') =>
    runSignOut({
      adapters: syncAdapters,
      promptKeepLocal: async () => choice,
      onAnonymous: () => act(() => useSessionStore.getState().setAnonymous()),
    });

  it('keeps a delete for the next sign-in to the account', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    expectOk(await deleteDesign(TRAY));
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(1));
    expect(await signOut('keep')).toEqual({ status: 'kept' });
    expect(deletes()).toEqual([]);

    await signInHere('ann');
    await synced();
    expect(has('ann')).toBe(false);
  });

  it('keeps a delete that comes after it, and sends nothing before the next sign-in', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    expect(await signOut('keep')).toEqual({ status: 'kept' });
    expectOk(await deleteDesign(TRAY));

    await vi.waitFor(async () => expect(await waiting()).toEqual([`delete designs/${TRAY}`]));
    expect(deletes()).toEqual([]);
  });

  it('leaves nothing to send when it removes the data', async () => {
    const manifest = hold('manifest');
    openPage('ann');
    await manifest.asked();
    expectOk(await saveDesign(BOX));
    expectOk(await deleteDesign(TRAY));
    await vi.waitFor(async () => expect(await waiting()).toHaveLength(2));
    expect(await signOut('wipe')).toEqual({ status: 'wiped' });

    _resetAppDataCleared();
    expect(await syncAdapters.designs.list()).toEqual([]);
    expect(await waiting()).toEqual([]);
    expect(deletes()).toEqual([]);
  });
});
