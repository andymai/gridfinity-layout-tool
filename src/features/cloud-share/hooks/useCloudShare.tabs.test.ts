import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createLayoutEntry, loadLibraryAsync } from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { useLibraryStore } from '@/core/store/library';
import { layoutId } from '@/core/types';
import type { CloudShareInfo, LayoutId, LayoutLibrary, SharePermission } from '@/core/types';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

interface ServerShare {
  token: string;
  permission: SharePermission;
}

function stubServer() {
  const shares = new Map<string, ServerShare>();
  const deletes: string[] = [];
  const failing = new Set<string>();
  let made = 0;
  const waiting: Promise<void>[] = [];
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const body = init.body ? (JSON.parse(init.body as string) as Record<string, string>) : {};
      if (init.method === 'POST') {
        if (shares.has(body.layoutId)) return reply(409, { error: 'taken', code: 'CONFLICT' });
        const token = `token-${++made}`;
        shares.set(body.layoutId, { token, permission: body.permission as SharePermission });
        await waiting.shift();
        return reply(200, {
          id: body.layoutId,
          url: `https://example.com/l/${body.layoutId}`,
          deleteToken: token,
          permission: body.permission,
        });
      }
      const id = url.split('/').at(-1) ?? '';
      if (init.method === 'DELETE') deletes.push(id);
      if (failing.has(id)) return reply(500, { error: 'down', code: 'INTERNAL_ERROR' });
      const share = shares.get(id);
      if (!share) return reply(404, { error: 'gone', code: 'NOT_FOUND' });
      const token = body.deleteToken ?? new Headers(init.headers).get('X-Delete-Token');
      if (token !== share.token) return reply(401, { error: 'no', code: 'UNAUTHORIZED' });
      if (init.method === 'DELETE') {
        shares.delete(id);
        return reply(200, { success: true, message: '' });
      }
      share.permission = body.permission as SharePermission;
      return reply(200, { id, url: `https://example.com/l/${id}`, permission: share.permission });
    })
  );
  return { shares, deletes, failing, holdNextShare: (until: Promise<void>) => waiting.push(until) };
}

describe('a layout that two tabs share', () => {
  let id: LayoutId;
  let read: LayoutLibrary;
  let server: ReturnType<typeof stubServer>;
  let now: number;

  async function openTab(from: LayoutLibrary = read) {
    vi.resetModules();
    const store = await import('@/core/store/library');
    const layouts = await import('@/core/store/layout');
    const db = await import('@/core/storage/backends/indexedDB');
    const { eventBus } = await import('@/core/cqrs');
    const { connectLibraryPersistence } =
      await import('@/core/cqrs/subscribers/libraryPersistence');
    const { queueCatchUp } = await import('@/shared/hooks/openLayoutCatchUp');
    const { useCloudShare } = await import('@/features/cloud-share/hooks/useCloudShare');
    connectLibraryPersistence(eventBus);
    store.useLibraryStore.setState({ library: from, isLoaded: true });
    layouts.useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: id });
    const { result } = renderHook(() => useCloudShare(id));
    return {
      hook: result,
      catchUp: () => act(() => queueCatchUp()),
      refuseWrites: () =>
        vi.spyOn(db, 'updateLibraryIndex').mockRejectedValue(new Error('storage is closed')),
    };
  }

  type Tab = Awaited<ReturnType<typeof openTab>>;

  const stored = async (): Promise<CloudShareInfo | undefined> =>
    (await loadLibraryAsync())?.entries.find((entry) => entry.id === id)?.cloudShare;

  const share = (tab: Tab, permission: SharePermission = 'view') =>
    act(() => tab.hook.current.share(permission));

  async function shareInBoth(
    permission?: SharePermission
  ): Promise<{ a: Tab; b: Tab; first: string; second: string }> {
    const [a, b] = [await openTab(), await openTab()];
    const refused = a.refuseWrites();
    await share(a, permission);
    refused.mockRestore();
    now += 1000;
    await share(b);
    await vi.waitFor(async () => expect(await stored()).toBeDefined());
    const second = (await stored())?.id ?? '';
    await a.catchUp();
    await b.catchUp();
    const first = [...server.shares.keys()].find((shareId) => shareId !== second) ?? '';
    return { a, b, first, second };
  }

  beforeEach(async () => {
    resetAllStores();
    await indexedDb.clearAllData();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    server = stubServer();
    const { library } = useLibraryStore.getState();
    const created = expectOk(
      await createLayoutEntry(createTestLayout({ name: 'Drawer' }), { ...library, entries: [] })
    );
    id = layoutId(created.layoutId);
    read = { ...created.library, activeLayoutId: id };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetAllStores();
  });

  it('keeps both links, and removes both with one click', async () => {
    const { b, first, second } = await shareInBoth();

    expect([...server.shares.keys()].sort()).toEqual([first, second].sort());
    expect(server.deletes).toEqual([]);
    expect(await stored()).toMatchObject({ id: second, others: [{ id: first }] });
    expect(b.hook.current.existingShare?.id).toBe(second);

    expect(await act(() => b.hook.current.remove())).toBe(true);

    expect(server.deletes.toSorted()).toEqual([first, second].sort());
    expect(server.shares.size).toBe(0);
    expect(b.hook.current.existingShare).toBeNull();
    await vi.waitFor(async () => expect(await stored()).toBeUndefined());
  });

  it.each(['shown', 'other'] as const)(
    'keeps the token of the %s link when its request fails',
    async (which) => {
      const { b, first, second } = await shareInBoth();
      const kept = which === 'shown' ? second : first;
      server.failing.add(kept);

      expect(await act(() => b.hook.current.remove())).toBe(false);

      expect(b.hook.current.status).toBe('error');
      expect([...server.shares.keys()]).toEqual([kept]);
      expect(b.hook.current.existingShare?.id).toBe(kept);
      expect(b.hook.current.existingShare?.others).toBeUndefined();

      server.failing.clear();
      expect(await act(() => b.hook.current.remove())).toBe(true);
      expect(server.shares.size).toBe(0);
    }
  );

  it('changes the permission of both links', async () => {
    const { b, second } = await shareInBoth();

    expect(await act(() => b.hook.current.updatePermission('edit'))).toBe(true);

    expect([...server.shares.values()].map((one) => one.permission)).toEqual(['edit', 'edit']);
    expect(b.hook.current.existingShare).toMatchObject({
      id: second,
      permission: 'edit',
      others: [{ permission: 'edit' }],
    });
    expect(server.deletes).toEqual([]);
  });

  it.each(['shown', 'other'] as const)(
    'takes back the edit access that a failure of the %s link left',
    async (which) => {
      const { b, first, second } = await shareInBoth();
      const [refuses, changes] = which === 'shown' ? [second, first] : [first, second];
      server.failing.add(refuses);

      expect(await act(() => b.hook.current.updatePermission('edit'))).toBe(false);
      expect(b.hook.current.status).toBe('error');
      expect(server.shares.get(changes)?.permission).toBe('edit');
      expect(b.hook.current.existingShare).toMatchObject({ id: second, permission: 'edit' });

      server.failing.clear();
      expect(await act(() => b.hook.current.updatePermission('view'))).toBe(true);
      expect([...server.shares.values()].map((one) => one.permission)).toEqual(['view', 'view']);
      expect(b.hook.current.existingShare?.permission).toBe('view');
    }
  );

  it.each(['updatePermission', 'share'] as const)(
    'shows edit access while any link has it, and %s takes it from all',
    async (action) => {
      const { b, second } = await shareInBoth('edit');
      expect(server.shares.get(second)?.permission).toBe('view');
      expect(b.hook.current.existingShare).toMatchObject({ id: second, permission: 'edit' });

      await act(() => b.hook.current[action]('view'));

      expect([...server.shares.values()].map((one) => one.permission)).toEqual(['view', 'view']);
      expect(b.hook.current.existingShare?.permission).toBe('view');
    }
  );

  it.each(['shown', 'other'] as const)(
    'drops the %s link when the server no longer has it, and changes the one that is left',
    async (which) => {
      const { b, first, second } = await shareInBoth();
      const [lost, left] = which === 'shown' ? [second, first] : [first, second];
      server.shares.delete(lost);

      expect(await act(() => b.hook.current.updatePermission('edit'))).toBe(true);

      expect(b.hook.current.result?.id).toBe(left);
      expect(b.hook.current.existingShare).toMatchObject({ id: left, permission: 'edit' });
      expect(b.hook.current.existingShare?.others).toBeUndefined();
    }
  );

  it('keeps a link that arrives from the other tab during an upload', async () => {
    const [a, b] = [await openTab(), await openTab()];
    const answer = Promise.withResolvers<undefined>();
    server.holdNextShare(answer.promise);
    let uploaded: Promise<boolean> = Promise.resolve(false);
    act(() => {
      uploaded = a.hook.current.share('view');
    });
    await vi.waitFor(() => expect(server.shares.size).toBe(1));
    await share(b);
    await vi.waitFor(async () => expect(await stored()).toBeDefined());
    await a.catchUp();

    now += 1000;
    await act(async () => {
      answer.resolve(undefined);
      await uploaded;
    });

    expect(a.hook.current.existingShare).toMatchObject({
      deleteToken: 'token-1',
      others: [{ deleteToken: 'token-2' }],
    });
    await vi.waitFor(async () => expect((await stored())?.others).toHaveLength(1));
  });

  it('reads and removes the link of an entry that an older version wrote', async () => {
    server.shares.set('old', { token: 'old-token', permission: 'view' });
    const old = { id: 'old', deleteToken: 'old-token', permission: 'view' as const, sharedAt: 1 };
    const tab = await openTab({
      ...read,
      entries: read.entries.map((entry) => ({ ...entry, cloudShare: old })),
    });
    expect(tab.hook.current.existingShare).toEqual(old);

    expect(await act(() => tab.hook.current.updatePermission('edit'))).toBe(true);
    expect(server.shares.get('old')?.permission).toBe('edit');

    expect(await act(() => tab.hook.current.remove())).toBe(true);
    expect(server.deletes).toEqual(['old']);
    expect(tab.hook.current.existingShare).toBeNull();
  });
});
