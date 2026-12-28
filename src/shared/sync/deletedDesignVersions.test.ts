// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type * as VercelBlob from '@vercel/blob';
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { expectOk } from '@/test/testUtils';
import { createSyncRedis } from '../../../api/_lib/testing/syncRedis';
import designHandler from '../../../api/sync/designs/[id]';
import versionHandler from '../../../api/sync/designVersions/[id]';
import manifestHandler from '../../../api/sync/manifest';

const BLOB_ORIGIN = 'https://blob/';
const USER = 'user-1';
const blobs = vi.hoisted(() => new Map<string, string>());
const redis = createSyncRedis();

const tagOf = (body: string): string => `"${createHash('md5').update(body).digest('hex')}"`;

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));
vi.mock('@vercel/blob', async (importOriginal) => {
  const actual = await importOriginal<typeof VercelBlob>();
  return {
    ...actual,
    put: async (path: string, body: string) => {
      blobs.set(path, body);
      return { url: `https://blob/${path}` };
    },
    head: async (path: string) => {
      const body = blobs.get(path);
      if (body === undefined) throw new actual.BlobNotFoundError();
      return { url: `https://blob/${path}`, etag: tagOf(body), uploadedAt: new Date() };
    },
    del: async (path: string) => {
      blobs.delete(path);
    },
  };
});
vi.mock('../../../api/_lib/rateLimit', () => ({
  getRedis: () => redis,
  getClientIP: () => '127.0.0.1',
  checkRateLimit: async () => ({ allowed: true, remaining: 100, resetAt: 0 }),
}));
vi.mock('../../../api/_lib/session', () => ({
  requireSession: async () => ({ userId: 'user-1' }),
}));

async function serve(url: string, init: RequestInit = {}): Promise<Response> {
  if (url.startsWith(BLOB_ORIGIN)) {
    const body = blobs.get(url.slice(BLOB_ORIGIN.length));
    return body === undefined
      ? new Response(null, { status: 404 })
      : new Response(body, { headers: { etag: tagOf(body) } });
  }
  let status = 200;
  let sent: unknown = null;
  const res = {
    status: (code: number) => ((status = code), res),
    json: (body: unknown) => ((sent = body), res),
    end: () => res,
    on: () => res,
    once: () => res,
    setHeader: () => res,
  };
  const handler = url.endsWith('/manifest')
    ? manifestHandler
    : url.includes('/designVersions/')
      ? versionHandler
      : designHandler;
  await handler(
    {
      method: init.method ?? 'GET',
      url,
      query: { id: url.split('/').pop() },
      body: init.body === undefined ? undefined : JSON.parse(init.body as string),
      headers: Object.fromEntries(new Headers(init.headers)),
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return new Response(sent === null ? null : JSON.stringify(sent), { status });
}

async function openApp(storage: IDBFactory) {
  vi.resetModules();
  vi.stubGlobal('indexedDB', storage);
  const engine = await import('@/core/sync/engine');
  const poller = await import('@/core/sync/poller');
  const outbox = await import('@/core/sync/outbox');
  const { runClaim } = await import('@/core/sync/claim');
  const { useSessionStore } = await import('@/core/sync/session/useSession');
  const { syncAdapters } = await import('@/shared/sync/syncAdapters');
  const designs = await import('@/features/bin-designer/storage/DesignerStorage');
  const history = await import('@/features/bin-designer/storage/DesignVersionService');
  const deleted = await import('@/features/bin-designer/storage/deletedDesign');
  await outbox.getAll();
  await syncAdapters.designVersions.list();
  useSessionStore.setState({ status: 'authenticated' });
  const adapters = {
    ...syncAdapters,
    layouts: { ...syncAdapters.layouts, list: async () => [] },
  };
  const send = async (): Promise<void> => {
    await vi.waitFor(async () => {
      await engine.flushNow();
      expect(await outbox.getAll()).toEqual([]);
    });
  };
  const claimed = await runClaim({
    adapters,
    userId: USER,
    newAccountLabel: USER,
    promptAccountMismatch: async () => 'merge',
  });
  expect(claimed.status).toBe('merged');
  engine.start(adapters);
  await send();

  const app = {
    send,
    pull: () => poller.pullNow(adapters),
    saveDesign: async (name: string): Promise<DesignId> =>
      expectOk(
        await designs.saveDesign({
          name,
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      ).id,
    saveVersion: async (id: DesignId, name: string): Promise<string> =>
      expectOk(
        await history.createDesignVersion(id, name, { name, params: DEFAULT_BIN_PARAMS }, null)
      ).version.id,
    deleteDesign: async (id: DesignId) => {
      const copy = expectOk(await deleted.deleteDesignToRestore(id, () => true));
      if (copy === null) throw new Error('The design was not deleted');
      return async () => expectOk(await deleted.restoreDesign(copy));
    },
    designs: async () => (await syncAdapters.designs.list()).map(({ id }) => id),
    versions: async () => (await syncAdapters.designVersions.list()).map(({ id }) => id).sort(),
    close: async () => {
      await engine.stop();
      await poller.endPulls();
    },
  };
  opened.push(app);
  return app;
}

const opened: { close: () => Promise<void> }[] = [];

async function liveInAccount(kind: 'designs' | 'designVersions'): Promise<string[]> {
  const manifest = (await (await serve('/api/sync/manifest')).json()) as Record<
    typeof kind,
    Record<string, { deletedAt?: number }>
  >;
  return Object.entries(manifest[kind])
    .filter(([, entry]) => entry.deletedAt === undefined)
    .map(([id]) => id)
    .sort();
}

describe('versions of a deleted design', () => {
  beforeEach(() => {
    redis.reset();
    blobs.clear();
    localStorage.clear();
    vi.stubGlobal('fetch', serve);
    vi.stubGlobal('BroadcastChannel', undefined);
  });

  afterEach(async () => {
    for (const app of opened.splice(0)) await app.close();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('leave the account when the device that deletes never got them', async () => {
    const storage = new IDBFactory();
    const first = await openApp(new IDBFactory());
    const design = await first.saveDesign('Tray');
    await first.send();
    const third = await openApp(storage);
    expect(await third.designs()).toEqual([design]);
    const version = await third.saveVersion(design, 'v1');
    await third.send();
    await third.close();
    expect(await liveInAccount('designVersions')).toEqual([version]);

    await first.deleteDesign(design);
    await first.send();
    const reopened = await openApp(storage);
    await reopened.pull();
    await first.pull();

    expect(await liveInAccount('designs')).toEqual([]);
    expect(await liveInAccount('designVersions')).toEqual([]);
    for (const app of [first, reopened]) {
      expect(await app.designs()).toEqual([]);
      expect(await app.versions()).toEqual([]);
    }
  });

  it('come back with an undo after a second device got the delete', async () => {
    const first = await openApp(new IDBFactory());
    const design = await first.saveDesign('Tray');
    const versions = [
      await first.saveVersion(design, 'v1'),
      await first.saveVersion(design, 'v2'),
    ].sort();
    await first.send();
    const second = await openApp(new IDBFactory());
    expect(await second.versions()).toEqual(versions);

    const undo = await first.deleteDesign(design);
    await first.send();
    await second.pull();
    await second.send();
    expect(await second.versions()).toEqual([]);
    expect(await liveInAccount('designVersions')).toEqual([]);

    await undo();
    await first.send();
    expect(await liveInAccount('designVersions')).toEqual(versions);
    await second.pull();
    expect(await second.designs()).toEqual([design]);
    expect(await second.versions()).toEqual(versions);
  });

  it('come back with an undo when only the account had them', async () => {
    const first = await openApp(new IDBFactory());
    const design = await first.saveDesign('Tray');
    await first.send();
    const second = await openApp(new IDBFactory());
    const version = await second.saveVersion(design, 'v1');
    await second.send();

    const undo = await first.deleteDesign(design);
    await first.send();
    await second.pull();
    expect(await liveInAccount('designVersions')).toEqual([]);
    expect(await second.versions()).toEqual([]);

    await undo();
    await first.send();
    await first.pull();
    await second.pull();
    expect(await liveInAccount('designVersions')).toEqual([version]);
    expect(await first.versions()).toEqual([version]);
    expect(await second.versions()).toEqual([version]);
  });
});
