// @vitest-environment jsdom
// The real engine, outbox, adapters and storage. Only the server is faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { runClaim } from '@/core/sync/claim';
import * as engine from '@/core/sync/engine';
import { clearAll as clearOutbox, getAll as outboxGetAll } from '@/core/sync/outbox';
import { PAYLOAD_KEY } from '@/core/sync/payloadKey';
import { endPulls, pullNow } from '@/core/sync/poller';
import { useSessionStore } from '@/core/sync/session/useSession';
import { baseplateDesignId, designId } from '@/core/types';
import * as baseplates from '@/features/baseplate/storage/BaseplateStorage';
import * as designs from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '@/features/bin-designer/utils/fileNaming';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { useSyncStatusStore } from '@/core/sync/status';
import { clearAllData as clearStoredData } from '@/core/storage/backends/indexedDB';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { syncAdapters } from './syncAdapters';

const [FIRST, BETWEEN, LAST] = [1_000_000, 2_000_000, 3_000_000];
const PULLED = 'pulled';
const PICTURE = 'data:image/webp;base64,AAAA';

interface Copy {
  name: string;
  modifiedAt: number;
}

afterEach(async () => {
  await engine.stop();
  await endPulls();
  await clearOutbox();
  useSessionStore.setState({ status: 'anonymous', user: null });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([
  {
    kind: 'designs' as const,
    params: DEFAULT_BIN_PARAMS,
    create: async (name: string) =>
      expectOk(
        await designs.saveDesign({
          name,
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      ).id,
    rename: async (id: string, name: string) =>
      expectOk(await designs.updateDesignName(designId(id), name)),
    writeUnsynced: async (id: string) => {
      const exportName = { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format: '3mf' as const };
      expectOk(await designs.updateDesignThumbnail(designId(id), PICTURE));
      expectOk(
        await designs.updateDesignParams(designId(id), DEFAULT_BIN_PARAMS, PICTURE, exportName)
      );
    },
  },
  {
    kind: 'baseplates' as const,
    params: DEFAULT_BASEPLATE_PARAMS,
    create: async (name: string) =>
      expectOk(
        await baseplates.saveDesign({ name, params: DEFAULT_BASEPLATE_PARAMS, thumbnail: null })
      ).id,
    rename: async (id: string, name: string) =>
      expectOk(await baseplates.updateDesignName(baseplateDesignId(id), name)),
    // The app saves a plate's own settings back when a layout first opens it.
    writeUnsynced: async (id: string) => {
      expectOk(await baseplates.updateDesignThumbnail(baseplateDesignId(id), PICTURE));
      expectOk(
        await baseplates.updateDesignParams(baseplateDesignId(id), DEFAULT_BASEPLATE_PARAMS)
      );
    },
  },
])(
  'a remote copy that meets a local write in $kind',
  ({ kind, params, create, rename, writeUnsynced }) => {
    let server: Copy;
    let uploads: Copy[];
    let downloads: number;
    let answer: () => void;

    const held = async (id: string): Promise<Copy | null> => {
      const item = await syncAdapters[kind].get(id);
      return item && { name: item.payload.name, modifiedAt: item.modifiedAt };
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: FIRST });
      server = { name: 'other device', modifiedAt: BETWEEN };
      uploads = [];
      downloads = 0;
      const answered = new Promise<void>((resolve) => {
        answer = resolve;
      });
      const envelope = (): Record<string, unknown> => ({
        [PAYLOAD_KEY[kind]]: { name: server.name, params },
        modifiedAt: server.modifiedAt,
        schemaVersion: 99,
      });
      vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        if (url === '/api/sync/manifest') {
          const { modifiedAt } = server;
          return Response.json({
            [kind]: { [PULLED]: { modifiedAt } },
            indexUpdatedAt: modifiedAt,
          });
        }
        if (init.method !== 'PUT') {
          downloads++;
          await answered;
          return Response.json({ envelope: envelope() });
        }
        const body = JSON.parse(init.body as string);
        const sent = { name: body[PAYLOAD_KEY[kind]].name, modifiedAt: body.modifiedAt };
        uploads.push(sent);
        await answered;
        if (sent.modifiedAt < server.modifiedAt) {
          return Response.json({ stored: envelope() }, { status: 409 });
        }
        server = sent;
        return new Response(null, { status: 200 });
      });
      engine.start(syncAdapters);
    });

    it('keeps a save made during the upload, and uploads it next', async () => {
      const replaced = vi.fn();
      engine.onEngineEvent(replaced);
      const id = await create('local-1');
      await vi.waitFor(() => expect(uploads).toHaveLength(1));

      vi.setSystemTime(LAST);
      await rename(id, 'local-2');
      answer();

      await vi.waitFor(() => expect(server).toEqual({ name: 'local-2', modifiedAt: LAST }));
      expect(await held(id)).toEqual(server);
      await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
      expect(replaced).not.toHaveBeenCalled();
    });

    it('still takes a copy newer than every save here, and says so', async () => {
      const replaced = vi.fn();
      engine.onEngineEvent(replaced);
      const id = await create('local-1');
      answer();

      await vi.waitFor(() =>
        expect(replaced).toHaveBeenCalledWith({ type: 'remote-replaced-local', kind, id })
      );
      expect(await held(id)).toEqual(server);
      await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
      expect(uploads).toHaveLength(1);
    });

    // The app makes some of these writes by itself, and none changes what syncs.
    // They must not make the older copy here count as the last edit.
    it('takes a newer copy that refuses an upload during a write that is no edit', async () => {
      const id = await create('local-1');
      await vi.waitFor(() => expect(uploads).toHaveLength(1));

      vi.setSystemTime(LAST);
      await writeUnsynced(id);
      answer();

      await vi.waitFor(async () => expect(await outboxGetAll()).toEqual([]));
      expect(server).toEqual({ name: 'other device', modifiedAt: BETWEEN });
      expect(await held(id)).toEqual(server);
      expect(uploads).toHaveLength(1);
    });

    it('takes a newer copy that downloads during a write that is no edit', async () => {
      useSessionStore.setState({
        status: 'authenticated',
        user: { userId: 'u1', email: 'u1@example.com', provider: 'google' },
      });
      await syncAdapters[kind].applyRemote({
        id: PULLED,
        payload: { name: 'local-1', params },
        modifiedAt: FIRST,
      });
      const pull = pullNow(syncAdapters);
      await vi.waitFor(() => expect(downloads).toBe(1));

      vi.setSystemTime(LAST);
      await writeUnsynced(PULLED);
      answer();
      await pull;
      await engine.flushNow();

      expect(server).toEqual({ name: 'other device', modifiedAt: BETWEEN });
      expect(await held(PULLED)).toEqual(server);
      expect(await outboxGetAll()).toEqual([]);
      expect(uploads).toEqual([]);
    });
  }
);

describe('an item that the browser refuses to store', () => {
  const USER = { userId: 'u1', email: 'u1@example.com', provider: 'google' } as const;
  const plate = { name: 'plate', params: DEFAULT_BASEPLATE_PARAMS };
  const version = {
    designId: 'des-1',
    name: 'v1',
    content: { name: 'v1', params: DEFAULT_BIN_PARAMS },
    createdAt: new Date(FIRST).toISOString(),
    origin: 'manual',
  };
  const account: Record<string, Record<string, unknown>> = {
    baseplates: { 'plate-bad': plate, 'plate-good': plate },
    layouts: {
      'on-bad': createTestLayout({ activeBaseplateId: baseplateDesignId('plate-bad') }),
      'on-good': createTestLayout({ activeBaseplateId: baseplateDesignId('plate-good') }),
    },
    designVersions: { 'ver-bad': version, 'ver-good': version },
  };
  const ids = async (kind: 'baseplates' | 'layouts' | 'designVersions'): Promise<string[]> =>
    (await syncAdapters[kind].list()).map((item) => item.id).filter((id) => id in account[kind]);

  let refused: string[];

  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    resetAllStores();
    await clearStoredData();
    localStorage.clear();
    refused = ['plate-bad', 'ver-bad'];
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey
    ) {
      if (refused.includes((value as { id: string }).id)) throw new TypeError('refused');
      return key === undefined ? put.call(this, value) : put.call(this, value, key);
    });
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === '/api/sync/manifest') {
        const kinds = Object.entries(account).map(([kind, items]) => [
          kind,
          Object.fromEntries(Object.keys(items).map((id) => [id, { modifiedAt: FIRST }])),
        ]);
        return Response.json({
          ...(Object.fromEntries(kinds) as Record<string, unknown>),
          indexUpdatedAt: FIRST,
        });
      }
      const [, , , kind, id] = url.split('/');
      return Response.json({
        envelope: {
          [PAYLOAD_KEY[kind as keyof typeof PAYLOAD_KEY]]: account[kind][id],
          modifiedAt: FIRST,
          schemaVersion: 99,
        },
      });
    });
    useSessionStore.setState({ status: 'authenticated', user: USER });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const kind of ['baseplates', 'layouts', 'designVersions'] as const) {
      for (const id of await ids(kind)) await syncAdapters[kind].applyRemoteDelete(id);
    }
  });

  it.each([
    ['pull', () => pullNow(syncAdapters)],
    [
      'sign-in',
      () =>
        runClaim({
          adapters: syncAdapters,
          userId: USER.userId,
          newAccountLabel: USER.email,
          promptAccountMismatch: vi.fn(),
        }),
    ],
  ])('a %s brings the rest, and the layout only after its baseplate', async (_name, bring) => {
    expect((await bring()).status).toBe('error');
    expect(await ids('baseplates')).toEqual(['plate-good']);
    expect(await ids('layouts')).toEqual(['on-good']);
    expect(await ids('designVersions')).toEqual(['ver-good']);
    expect(useSyncStatusStore.getState().lastError).toEqual({
      kind: 'baseplates',
      isDeviceFull: false,
    });

    refused = [];
    expect((await pullNow(syncAdapters)).status).toBe('applied');
    expect((await ids('layouts')).sort()).toEqual(['on-bad', 'on-good']);
    expect((await syncAdapters.layouts.get('on-bad'))?.payload.activeBaseplateId).toBe('plate-bad');
    expect((await ids('designVersions')).sort()).toEqual(['ver-bad', 'ver-good']);
  });
});
