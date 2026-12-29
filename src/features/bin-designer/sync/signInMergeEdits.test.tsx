import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import type { SyncKind } from '@/core/sync/adapters/types';
import { runClaim } from '@/core/sync/claim';
import type { ClaimResult } from '@/core/sync/claim';
import { flushNow, start, stop } from '@/core/sync/engine';
import { clearLastSignedInUserId } from '@/core/sync/lastSignedInUser';
import { clearAll } from '@/core/sync/outbox';
import { syncPutBody } from '@/core/sync/payloadKey';
import { resetPullState } from '@/core/sync/pullState';
import {
  clearLibrary,
  createFolder,
  createItem,
  updateFolder,
  updateItem,
} from '@/features/bin-designer/library/CutoutLibraryService';
import { useLayoutFolders } from '@/shared/hooks/useLayoutFolders';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { expectOk, resetAllStores } from '@/test/testUtils';

const CUTOUT = {
  id: 'a',
  shape: 'rectangle' as const,
  x: 0,
  y: 0,
  width: 20,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
};

type Envelope = Record<string, unknown> & { modifiedAt: number };

interface Case {
  kind: SyncKind;
  create: (name: string) => Promise<string>;
  rename: (id: string, name: string) => Promise<unknown>;
}

function layoutFolders(): ReturnType<typeof useLayoutFolders> {
  const { result, unmount } = renderHook(() => useLayoutFolders());
  unmount();
  return result.current;
}

const CASES: Case[] = [
  {
    kind: 'folders',
    create: async (name) => {
      const { createFolder: createLayoutFolder } = layoutFolders();
      const folder = await act(() => createLayoutFolder(name));
      if (!folder) throw new Error('The folder was not created');
      return folder.id;
    },
    rename: async (id, name) => {
      const { renameFolder } = layoutFolders();
      await act(() => renameFolder(id, name));
    },
  },
  {
    kind: 'cutoutItems',
    create: async (name) =>
      expectOk(
        await createItem({ name, folderId: null, content: { params: { cutouts: [CUTOUT] } } })
      ).id,
    rename: async (id, name) => expectOk(await updateItem(id, { name })),
  },
  {
    kind: 'cutoutFolders',
    create: async (name) => expectOk(await createFolder(name, null)).id,
    rename: async (id, name) => expectOk(await updateFolder(id, { name })),
  },
];

let account: Map<string, Envelope>;
let isAsked: boolean;
let letGo: () => void;
let held: Promise<void>;

async function serve(url: string, init: RequestInit = {}): Promise<Response> {
  const path = url.replace('/api/sync/', '');
  if (path === 'manifest') {
    const listed = (kind: SyncKind): object =>
      Object.fromEntries(
        [...account]
          .filter(([key]) => key.startsWith(`${kind}/`))
          .map(([key, { modifiedAt }]) => [key.split('/')[1], { modifiedAt, sizeBytes: 1 }])
      );
    return Response.json({
      folders: listed('folders'),
      cutoutItems: listed('cutoutItems'),
      cutoutFolders: listed('cutoutFolders'),
      indexUpdatedAt: 1,
    });
  }
  if (init.method === 'PUT') {
    account.set(path, JSON.parse(init.body as string) as Envelope);
    return new Response(null, { status: 204 });
  }
  const envelope = account.get(path);
  isAsked = true;
  await held;
  return envelope ? Response.json({ envelope }) : new Response(null, { status: 404 });
}

const nameIn = (item: { payload: unknown } | null): unknown =>
  (item?.payload as { name?: unknown } | undefined)?.name;

async function nameHere(kind: SyncKind, id: string): Promise<unknown> {
  return nameIn(await syncAdapters[kind].get(id));
}

async function putInAccount(
  kind: SyncKind,
  id: string,
  name: string,
  laterBy: number
): Promise<void> {
  const item = await syncAdapters[kind].get(id);
  if (!item) throw new Error('The item is not on the device');
  const payload = { ...(item.payload as object), name };
  account.set(`${kind}/${id}`, syncPutBody(kind, payload, item.modifiedAt + laterBy) as Envelope);
}

async function claimUntilDownload(): Promise<{ merge: Promise<ClaimResult> }> {
  const merge = runClaim({
    adapters: syncAdapters,
    userId: 'ann',
    newAccountLabel: 'ann@example.com',
    promptAccountMismatch: async () => 'merge',
  });
  await vi.waitFor(() => expect(isAsked).toBe(true));
  return { merge };
}

beforeEach(async () => {
  resetAllStores();
  localStorage.clear();
  clearLastSignedInUserId();
  await clearAll();
  await clearAllData();
  await clearLibrary();
  account = new Map();
  isAsked = false;
  held = new Promise((resolve) => {
    letGo = resolve;
  });
  vi.stubGlobal('fetch', serve);
});

afterEach(async () => {
  letGo();
  await stop();
  resetPullState();
  vi.unstubAllGlobals();
});

describe.each(CASES)('a rename in $kind while the sign-in merge downloads', (item) => {
  const { kind, create, rename } = item;

  it('stays, and goes to the account, when it is later than the copy that arrives', async () => {
    const id = await create('First');
    await putInAccount(kind, id, 'Other device', 1);
    const { merge } = await claimUntilDownload();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await rename(id, 'This device');
    letGo();

    expect((await merge).status).toBe('merged');
    start(syncAdapters);
    await flushNow();
    expect(await nameHere(kind, id)).toBe('This device');
    await vi.waitFor(() => {
      const sent = JSON.stringify(account.get(`${kind}/${id}`));
      expect(sent).toContain('"name":"This device"');
    });
  });

  it('is replaced by a copy that is later', async () => {
    const id = await create('First');
    await putInAccount(kind, id, 'Other device', 60_000);
    const { merge } = await claimUntilDownload();
    await rename(id, 'This device');
    letGo();

    expect((await merge).status).toBe('merged');
    start(syncAdapters);
    await flushNow();
    expect(await nameHere(kind, id)).toBe('Other device');
    expect(JSON.stringify(account.get(`${kind}/${id}`))).toContain('"name":"Other device"');
    expect([...account.keys()]).toEqual([`${kind}/${id}`]);
  });
});
