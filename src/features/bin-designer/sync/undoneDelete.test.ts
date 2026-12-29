// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { map } from '@/core/result';
import {
  createLayoutEntry,
  deleteLayoutToRestore,
  loadLayoutAsync,
  restoreLayout,
} from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { useLibraryStore, writeLibrary } from '@/core/store';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { flushNow, start, stop } from '@/core/sync/engine';
import { clearAll, getAll } from '@/core/sync/outbox';
import { PAYLOAD_KEY, SYNC_DELETED_AT_HEADER, syncPutBody } from '@/core/sync/payloadKey';
import { pullNow } from '@/core/sync/poller';
import { resetPullState } from '@/core/sync/pullState';
import { useSessionStore } from '@/core/sync/session/useSession';
import type { DesignId } from '@/core/types';
import {
  deleteDesignToRestore,
  restoreDesign,
} from '@/features/bin-designer/storage/deletedDesign';
import {
  clearDesigns,
  loadDesign,
  saveDesign,
} from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { syncAdapters } from '@/shared/sync/syncAdapters';
import { stampAfter } from '@/shared/utils/editStamp';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

type Kind = 'layouts' | 'designs';
type Envelope = Record<string, unknown> & { modifiedAt: number };
interface Item {
  modifiedAt: number;
  deletedAt?: number;
  stored?: Envelope;
}

const USER = { userId: 'ann', email: 'ann@example.com', provider: 'google' } as const;

let account: Map<string, Item>;

const refusal = (stored?: Envelope): Response => Response.json({ stored }, { status: 409 });

function put(path: string, envelope: Envelope): Response {
  const { modifiedAt } = envelope;
  const item = account.get(path);
  if (item?.deletedAt !== undefined && item.deletedAt >= modifiedAt) {
    return new Response(null, { status: 410 });
  }
  if (item && item.deletedAt === undefined && item.modifiedAt > modifiedAt) {
    return refusal(item.stored);
  }
  account.set(path, { modifiedAt, stored: envelope });
  return Response.json({ envelope });
}

function remove(path: string, requestedAt: number): Response {
  const item = account.get(path);
  const deletedAt = Math.min(requestedAt, Math.max(Date.now(), (item?.modifiedAt ?? 0) + 1));
  if (item && item.deletedAt === undefined && item.modifiedAt > deletedAt) {
    return refusal(item.stored);
  }
  if (item?.deletedAt === undefined || item.deletedAt < deletedAt) {
    account.set(path, { modifiedAt: deletedAt, deletedAt });
  }
  return new Response(null, { status: 204 });
}

async function serve(url: string, init: RequestInit = {}): Promise<Response> {
  const path = url.replace('/api/sync/', '');
  if (path === 'manifest') {
    const list = (kind: Kind): object =>
      Object.fromEntries(
        [...account]
          .filter(([key]) => key.startsWith(`${kind}/`))
          .map(([key, { modifiedAt, deletedAt }]) => [
            key.slice(kind.length + 1),
            { modifiedAt, deletedAt, sizeBytes: 1 },
          ])
      );
    return Response.json({
      layouts: list('layouts'),
      designs: list('designs'),
      indexUpdatedAt: Date.now(),
    });
  }
  if (init.method === 'PUT') return put(path, JSON.parse(init.body as string) as Envelope);
  if (init.method === 'DELETE') {
    return remove(path, Number(new Headers(init.headers).get(SYNC_DELETED_AT_HEADER)));
  }
  const envelope = account.get(path)?.stored;
  return envelope ? Response.json({ envelope }) : new Response(null, { status: 404 });
}

async function makeLayout(): Promise<string> {
  const { library } = useLibraryStore.getState();
  const empty = { ...library, entries: [] };
  const open = expectOk(await createLayoutEntry(createTestLayout(), empty, { activate: true }));
  const named = { ...createTestLayout(), name: 'Old' };
  const made = expectOk(await createLayoutEntry(named, open.library));
  useLibraryStore.getState().initLibrary(made.library);
  return made.layoutId;
}

async function deleteLayoutHere(id: string): Promise<() => Promise<void>> {
  const { copy } = expectOk(
    await writeLibrary(async (library) =>
      map(await deleteLayoutToRestore(id, library, () => true), (gone) => {
        if (!gone) throw new Error('the layout is not stored');
        return gone;
      })
    )
  );
  return async () => {
    expectOk(
      await writeLibrary(async (library) =>
        map(await restoreLayout(copy, library), (back) => ({ library: back }))
      )
    );
  };
}

async function deleteDesignHere(id: DesignId): Promise<() => Promise<void>> {
  const copy = expectOk(await deleteDesignToRestore(id, () => true));
  if (!copy) throw new Error('the design is not stored');
  return async () => {
    expectOk(await restoreDesign(copy));
  };
}

interface Made {
  readonly id: string;
  readonly deleteHere: () => Promise<() => Promise<void>>;
  readonly nameHere: () => Promise<string | undefined>;
}

async function layoutHere(): Promise<Made> {
  const id = await makeLayout();
  return {
    id,
    deleteHere: () => deleteLayoutHere(id),
    nameHere: async () => (await loadLayoutAsync(id))?.name,
  };
}

async function designHere(): Promise<Made> {
  const content = { params: DEFAULT_BIN_PARAMS, thumbnail: null, exportFileNameConfig: null };
  const { id } = expectOk(await saveDesign({ ...content, name: 'Old' }));
  return {
    id,
    deleteHere: () => deleteDesignHere(id),
    nameHere: async () => expectOk(await loadDesign(id)).name,
  };
}

const kinds = [
  { kind: 'layouts', make: layoutHere },
  { kind: 'designs', make: designHere },
] as const;

async function sent(): Promise<void> {
  await vi.waitFor(async () => {
    await flushNow();
    expect(await getAll()).toEqual([]);
  });
}

async function copyHere(kind: Kind, id: string): Promise<{ payload: object; modifiedAt: number }> {
  const item = await syncAdapters[kind].get(id);
  if (!item) throw new Error('the item is not here');
  return { payload: item.payload, modifiedAt: item.modifiedAt };
}

describe.each(kinds)('an undone delete in $kind', ({ kind, make }) => {
  let made: Made;
  let path: string;
  let before: { payload: object; modifiedAt: number };
  let changes: AdapterChange[];
  let unsubscribe: () => void;

  beforeEach(async () => {
    resetAllStores();
    localStorage.clear();
    await clearAll();
    await clearAllData();
    await clearDesigns();
    account = new Map();
    vi.stubGlobal('fetch', serve);
    useSessionStore.setState({ status: 'authenticated', user: USER });
    made = await make();
    path = `${kind}/${made.id}`;
    before = await copyHere(kind, made.id);
    put(path, syncPutBody(kind, before.payload, before.modifiedAt) as Envelope);
    changes = [];
    unsubscribe = syncAdapters[kind].subscribe((change) => changes.push(change));
    start(syncAdapters);
  });

  afterEach(async () => {
    unsubscribe();
    await stop();
    resetPullState();
    useSessionStore.setState({ status: 'anonymous', user: null });
    vi.unstubAllGlobals();
  });

  it('gives way to an edit that another device made 20 seconds later', async () => {
    const undo = await made.deleteHere();
    await vi.waitFor(async () => {
      await flushNow();
      expect(account.get(path)?.deletedAt).toBeDefined();
    });
    await undo();
    await sent();
    expect(account.get(path)?.deletedAt).toBeUndefined();

    const editedAt = stampAfter(before.modifiedAt, Date.now() + 20_000);
    const renamed = syncPutBody(kind, { ...before.payload, name: 'New' }, editedAt) as Envelope;
    expect(put(path, renamed).status).toBe(200);
    await pullNow(syncAdapters);
    await sent();

    expect(account.get(path)?.stored?.[PAYLOAD_KEY[kind]]).toMatchObject({ name: 'New' });
    expect(await made.nameHere()).toBe('New');
  });

  it('stays when its PUT arrives before the DELETE', async () => {
    const undo = await made.deleteHere();
    await undo();
    await sent();
    const deletedAt = changes.find((change) => change.kind === 'delete')?.modifiedAt;
    expect(deletedAt).toBeDefined();

    expect(remove(path, deletedAt ?? Infinity).status).toBe(409);
    await pullNow(syncAdapters);

    expect(account.get(path)?.deletedAt).toBeUndefined();
    expect(await made.nameHere()).toBe('Old');
  });
});
