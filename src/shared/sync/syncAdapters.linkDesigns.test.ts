// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

import { SHARED_PREVIEW_ID } from '@/core/constants';
import { createLayoutEntry, loadLayoutAsync, restoreSharedDesigns } from '@/core/storage';
import { registerDesignStorePort } from '@/core/storage/designStorePort';
import { useLayoutStore, useLibraryStore, useSharedPreviewStore } from '@/core/store';
import { runClaim } from '@/core/sync/claim';
import type { ClaimResult } from '@/core/sync/claim';
import * as engine from '@/core/sync/engine';
import { clearAll as clearOutbox, getAll as outboxGetAll } from '@/core/sync/outbox';
import { PAYLOAD_KEY } from '@/core/sync/payloadKey';
import { endPulls, pullNow } from '@/core/sync/poller';
import { useSessionStore } from '@/core/sync/session/useSession';
import type { SyncKind } from '@/core/sync/adapters/types';
import { designId } from '@/core/types';
import type { DesignId, Layout, LayoutId } from '@/core/types';
import * as designs from '@/features/bin-designer/storage/DesignerStorage';
import {
  createDesignVersion,
  listDesignVersions,
} from '@/features/bin-designer/storage/DesignVersionService';
import { designStoreAdapter } from '@/features/bin-designer/storage/designStoreAdapter';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { syncAdapters } from '@/shared/sync/syncAdapters';

interface Held {
  payload: Record<string, unknown>;
  modifiedAt: number;
  deletedAt?: number;
}

const DAY = 86_400_000;
const USER = { userId: 'u1', email: 'u1@example.com', provider: 'google' } as const;
const SHARE = 'AbCdEf123456';
const EDITED = 'Edited on the laptop';
const base = createTestLayout();
const shared = {
  ...base,
  bins: [createTestBin({ layerId: base.layers[0].id, linkedDesignId: designId('cup') })],
};
const sent = [{ id: 'cup', name: 'Cup', params: DEFAULT_BIN_PARAMS }];

let account: Partial<Record<SyncKind, Record<string, Held>>>;
let downloadsFail: boolean;

const designOf = (layout: Layout | null): DesignId => {
  const id = layout?.bins[0].linkedDesignId;
  if (!id) throw new Error('no design');
  return id;
};
const openLink = async (): Promise<Layout> =>
  (await restoreSharedDesigns(SHARE, shared, sent)).layout;

const keepLayout = async (layout: Layout): Promise<LayoutId> => {
  const { library } = useLibraryStore.getState();
  const created = expectOk(await createLayoutEntry(layout, library));
  useLibraryStore.getState().setLibrary(created.library);
  return created.entry.id;
};

const signIn = (): Promise<ClaimResult> => {
  useSessionStore.setState({ status: 'authenticated', user: USER });
  return runClaim({
    adapters: syncAdapters,
    userId: USER.userId,
    newAccountLabel: USER.email,
    promptAccountMismatch: vi.fn(),
  });
};

const sendAll = async (): Promise<void> => {
  engine.start(syncAdapters);
  await vi.waitFor(async () => {
    await engine.flushNow();
    expect(await outboxGetAll()).toEqual([]);
  });
};

const hold = (id: string, name: string, modifiedAt: number, more = {}): void => {
  account.designs = {
    ...account.designs,
    [id]: { payload: { name, params: DEFAULT_BIN_PARAMS, ...more }, modifiedAt },
  };
};
const accountNames = (): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(account.designs ?? {}).map(([id, item]) => [id, item.payload.name])
  );
const deviceNames = async (): Promise<Record<string, string>> =>
  Object.fromEntries(expectOk(await designs.listDesigns()).map(({ id, name }) => [id, name]));

beforeEach(async () => {
  resetAllStores();
  localStorage.clear();
  useLibraryStore.setState((state) => ({ library: { ...state.library, entries: [] } }));
  await designs.clearDesigns();
  await clearOutbox();
  registerDesignStorePort(designStoreAdapter);
  account = {};
  downloadsFail = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url === '/api/sync/manifest') {
      const kinds = Object.entries(account).map(([kind, items]) => [
        kind,
        Object.fromEntries(
          Object.entries(items).map(([id, { modifiedAt, deletedAt }]) => [
            id,
            { modifiedAt, ...(deletedAt === undefined ? {} : { deletedAt }) },
          ])
        ),
      ]);
      return Response.json({
        ...(Object.fromEntries(kinds) as Record<string, unknown>),
        indexUpdatedAt: Date.now(),
      });
    }
    const [, , , kind, id] = url.split('/') as ['', '', '', SyncKind, string];
    const items = (account[kind] ??= {});
    if (init.method === 'PUT') {
      const body = JSON.parse(init.body as string);
      items[id] = { payload: body[PAYLOAD_KEY[kind]], modifiedAt: body.modifiedAt };
      return Response.json({});
    }
    if (downloadsFail) return new Response(null, { status: 503 });
    const { payload, modifiedAt } = items[id];
    return Response.json({
      envelope: { [PAYLOAD_KEY[kind]]: payload, modifiedAt, schemaVersion: 99 },
    });
  });
});

afterEach(async () => {
  await engine.stop();
  await endPulls();
  await clearOutbox();
  useSessionStore.setState({ status: 'anonymous', user: null });
  vi.unstubAllGlobals();
});

it('keeps the changed design of the account beside the design of the link', async () => {
  const opened = await openLink();
  const id = designOf(opened);
  const closed = await keepLayout(opened);
  const open = await keepLayout(opened);
  useLayoutStore.getState().importLayout(opened, open);
  hold(id, EDITED, Date.now() - DAY);

  expect((await signIn()).status).toBe('merged');

  const copy = designOf(await loadLayoutAsync(closed));
  expect(copy).not.toBe(id);
  expect(designOf(await loadLayoutAsync(open))).toBe(copy);
  expect(designOf(useLayoutStore.getState().layout)).toBe(copy);
  expect(await deviceNames()).toEqual({ [id]: EDITED, [copy]: 'Cup' });

  await sendAll();
  expect(accountNames()).toEqual({ [id]: EDITED, [copy]: 'Cup' });
  expect(designOf(account.layouts?.[closed].payload as unknown as Layout)).toBe(copy);

  expect(designOf(await openLink())).toBe(copy);
  expect(await deviceNames()).toEqual({ [id]: EDITED, [copy]: 'Cup' });
});

it.each([
  ['before', -DAY],
  ['after', DAY],
])(
  'keeps a design that the person changed here, with a change of the account %s it',
  async (_name, offset) => {
    const opened = await openLink();
    const id = designOf(opened);
    const kept = await keepLayout(opened);
    expectOk(await designs.updateDesignName(id, 'Edited here'));
    expectOk(await createDesignVersion(id, 'v1', { name: 'v1', params: DEFAULT_BIN_PARAMS }, null));
    hold(id, EDITED, Date.now() + offset);

    await signIn();
    await sendAll();

    const copy = designOf(await loadLayoutAsync(kept));
    expect(copy).not.toBe(id);
    expect(await deviceNames()).toEqual({ [id]: EDITED, [copy]: 'Edited here' });
    expect(accountNames()).toEqual({ [id]: EDITED, [copy]: 'Edited here' });
    expect(expectOk(await listDesignVersions(copy)).map(({ name }) => name)).toEqual(['v1']);
  }
);

it('keeps a design that the person changed here when the account deleted its own', async () => {
  const opened = await openLink();
  const id = designOf(opened);
  const kept = await keepLayout(opened);
  expectOk(await designs.updateDesignName(id, 'Edited here'));
  account.designs = { [id]: { payload: {}, modifiedAt: 1, deletedAt: Date.now() + DAY } };

  await signIn();

  const copy = designOf(await loadLayoutAsync(kept));
  expect(await deviceNames()).toEqual({ [copy]: 'Edited here' });
  expect(copy).not.toBe(id);
});

it('points the preview of the link to the copy', async () => {
  const { layout: opened, designIds } = await restoreSharedDesigns(SHARE, shared, sent);
  const id = designOf(opened);
  useLayoutStore.getState().importLayout(opened, SHARED_PREVIEW_ID);
  useSharedPreviewStore
    .getState()
    .setSharedLayoutPreview(opened, 'Shared', undefined, SHARE, 'view', undefined, designIds);
  hold(id, EDITED, Date.now() - DAY);

  await signIn();

  const copy = designOf(useLayoutStore.getState().layout);
  const preview = useSharedPreviewStore.getState().sharedPreview;
  expect(copy).not.toBe(id);
  expect(designOf(preview?.layout ?? null)).toBe(copy);
  expect(preview?.designIds).toEqual({ cup: copy });
});

it('moves the open designer to the copy', async () => {
  const id = designOf(await openLink());
  const editor = useDesignerStore.getState();
  designs.setActiveDesignId(id);
  editor.setCurrentDesignId(id);
  hold(id, EDITED, Date.now() - DAY);

  await signIn();

  const copy = useDesignerStore.getState().currentDesignId;
  editor.setCurrentDesignId(null);
  expect(copy).not.toBe(id);
  expect(designs.getActiveDesignId()).toBe(copy);
  expect(await deviceNames()).toEqual({ [id]: EDITED, [String(copy)]: 'Cup' });
});

it('leaves a layout of the account on the design of the account', async () => {
  const opened = await openLink();
  const id = designOf(opened);
  const ofAccount = await keepLayout(opened);
  const { modifiedAt } = useLibraryStore.getState().library.entries[0];
  account.layouts = { [ofAccount]: { payload: { ...opened }, modifiedAt } };
  hold(id, EDITED, Date.now() - DAY);

  await signIn();

  expect(designOf(await loadLayoutAsync(ofAccount))).toBe(id);
});

it('makes no copy when the account holds the same design', async () => {
  const id = designOf(await openLink());
  hold(id, 'Cup', Date.now() - DAY);

  await signIn();

  expect(await deviceNames()).toEqual({ [id]: 'Cup' });
});

it('keeps the tags that the account has on the same design', async () => {
  const id = designOf(await openLink());
  hold(id, 'Cup', Date.now() - DAY, { tags: ['kitchen'] });

  await signIn();
  await sendAll();

  expect(account.designs?.[id].payload.tags).toEqual(['kitchen']);
});

it('waits for the design of the account when it does not download', async () => {
  const opened = await openLink();
  const id = designOf(opened);
  const kept = await keepLayout(opened);
  hold(id, EDITED, Date.now() - DAY);
  downloadsFail = true;

  await signIn();
  await sendAll();
  expect(accountNames()).toEqual({ [id]: EDITED });
  expect(await deviceNames()).toEqual({ [id]: 'Cup' });
  await pullNow(syncAdapters);
  await sendAll();
  expect(accountNames()).toEqual({ [id]: EDITED });

  downloadsFail = false;
  await pullNow(syncAdapters);
  await sendAll();

  const copy = designOf(await loadLayoutAsync(kept));
  expect(copy).not.toBe(id);
  expect(accountNames()).toEqual({ [id]: EDITED, [copy]: 'Cup' });
  expect(await deviceNames()).toEqual({ [id]: EDITED, [copy]: 'Cup' });
});

it('sends a later change of a design that the account already has from here', async () => {
  const id = designOf(await openLink());
  await signIn();
  await sendAll();
  await engine.stop();
  expectOk(await designs.updateDesignName(id, 'Edited here'));

  await signIn();
  await sendAll();

  expect(accountNames()).toEqual({ [id]: 'Edited here' });
  expect(await deviceNames()).toEqual({ [id]: 'Edited here' });
});
