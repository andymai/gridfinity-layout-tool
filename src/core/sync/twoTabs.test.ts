// @vitest-environment jsdom
/**
 * Two open tabs of one browser against the real folder endpoint. Each tab has
 * its own engine, and they share one outbox. The Blob SDK, a CDN that holds a
 * body for 60 seconds, Redis and the session are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type * as VercelBlob from '@vercel/blob';
import { createSyncRedis } from '../../../api/_lib/testing/syncRedis';
import folderHandler from '../../../api/sync/folders/[id]';
import type { EngineEvent } from './engine';
import type {
  AdapterChangeListener,
  SyncableItem,
  SyncAdapter,
  SyncAdapters,
} from './adapters/types';

interface StoredBlob {
  readonly body: string;
  readonly etag: string;
  readonly uploadedAt: number;
}

const BLOB_ORIGIN = 'https://blob/';
const CDN_MS = 60_000;
const START = 1_800_000_000_000;
const ID = 'folder_1771464121030_abc';

const blobs = vi.hoisted(() => new Map<string, StoredBlob>());
const cdn = new Map<string, StoredBlob & { until: number }>();
const redis = createSyncRedis();
/** The status of each reply to an upload, in order. */
const replies: number[] = [];

vi.mock('@vercel/blob', async (importOriginal) => {
  const actual = await importOriginal<typeof VercelBlob>();
  let writes = 0;
  return {
    ...actual,
    put: async (path: string, body: string) => {
      writes += 1;
      blobs.set(path, { body, etag: `"${writes}"`, uploadedAt: Date.now() });
      return { url: `https://blob/${path}` };
    },
    head: async (path: string) => {
      const blob = blobs.get(path);
      if (!blob) throw new actual.BlobNotFoundError();
      return {
        url: `https://blob/${path}`,
        etag: blob.etag,
        uploadedAt: new Date(blob.uploadedAt),
      };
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

function readThroughCdn(path: string): Response {
  const held = cdn.get(path);
  if (held && held.until > Date.now()) {
    return new Response(held.body, { headers: { etag: held.etag } });
  }
  const blob = blobs.get(path);
  if (!blob) return new Response(null, { status: 404 });
  cdn.set(path, { ...blob, until: Date.now() + CDN_MS });
  return new Response(blob.body, { headers: { etag: blob.etag } });
}

async function upload(url: string, init: RequestInit): Promise<Response> {
  let status = 200;
  let sent: unknown = null;
  const headers = new Headers();
  const res = {
    status: (code: number) => ((status = code), res),
    json: (body: unknown) => ((sent = body), res),
    end: () => res,
    on: () => res,
    once: () => res,
    setHeader: (name: string, value: string) => (headers.set(name, value), res),
  };
  await folderHandler(
    {
      method: init.method,
      url,
      query: { id: url.split('/').pop() },
      body: JSON.parse(init.body as string),
      headers: Object.fromEntries(new Headers(init.headers)),
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  replies.push(status);
  return new Response(JSON.stringify(sent), { status, headers });
}

/** Local storage, which the tabs share. */
let saved: SyncableItem | null = null;

function adapterFor(listen: (listener: AdapterChangeListener) => void): SyncAdapter {
  return {
    list: async () => (saved ? [saved] : []),
    get: async () => saved,
    applyRemote: async (item) => {
      saved = item;
    },
    applyRemoteDelete: async () => undefined,
    subscribe: (listener) => {
      listen(listener);
      return () => undefined;
    },
  };
}

interface Tab {
  /** Reports the item in local storage as a change of this tab. */
  readonly report: () => void;
  /** What `useDebouncedPush` does in each tab, 3 seconds after a save. */
  readonly flush: () => Promise<void>;
  readonly states: string[];
  readonly events: EngineEvent[];
  readonly pending: () => Promise<number>;
  readonly close: () => Promise<void>;
}

async function openTab(): Promise<Tab> {
  vi.resetModules();
  const engine = await import('./engine');
  const { useSyncStatusStore } = await import('./status');
  const outbox = await import('./outbox');
  const listeners: AdapterChangeListener[] = [];
  const quiet = adapterFor(() => undefined);
  const folders = adapterFor((listener) => listeners.push(listener));
  engine.start({
    layouts: quiet,
    designs: quiet,
    baseplates: quiet,
    designVersions: quiet,
    cutoutItems: quiet,
    cutoutFolders: quiet,
    settings: quiet,
    folders,
  } as unknown as SyncAdapters);
  const states: string[] = [];
  const events: EngineEvent[] = [];
  const offStatus = useSyncStatusStore.subscribe(({ state }) => states.push(state));
  engine.onEngineEvent((event) => events.push(event));
  return {
    report: () => {
      if (saved === null) return;
      const change = { kind: 'put', id: saved.id, modifiedAt: saved.modifiedAt } as const;
      for (const listener of listeners) listener(change);
    },
    flush: () => engine.flushNow(),
    states,
    events,
    pending: async () => (await outbox.getAll()).length,
    close: async () => {
      offStatus();
      await engine.stop();
      await outbox.clearAll();
      outbox.__resetForTests();
    },
  };
}

/** Moves the clock, and gives IndexedDB the real turns that it needs. */
async function pass(ms: number): Promise<void> {
  const STEP_MS = 50;
  for (let at = 0; at < ms; at += STEP_MS) {
    await vi.advanceTimersByTimeAsync(STEP_MS);
    for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve));
  }
}

function save(name: string): void {
  saved = {
    id: ID,
    payload: { name, parentId: null, createdAt: 900 },
    modifiedAt: Date.now(),
  };
}

function nameOnServer(): string {
  const [blob] = blobs.values();
  return (JSON.parse(blob.body) as { folder: { name: string } }).folder.name;
}

let tabs: Tab[] = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: START });
  redis.reset();
  blobs.clear();
  cdn.clear();
  replies.length = 0;
  saved = null;
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) =>
    input.startsWith(BLOB_ORIGIN)
      ? readThroughCdn(input.slice(BLOB_ORIGIN.length))
      : upload(input, init)
  );
  tabs = [await openTab(), await openTab()];
});

afterEach(async () => {
  for (const tab of tabs) await tab.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('two tabs that upload the same save', () => {
  // The repeat of the first save puts that body in the CDN, and the CDN still
  // serves it when the second save is repeated.
  it.each([250, 600])(
    'takes the repeat of a second save within a minute as sent (%i ms behind)',
    async (behindMs) => {
      const [first, second] = tabs;
      for (const name of ['Garage', 'Garage shelf']) {
        save(name);
        first.report();
        await pass(behindMs);
        second.report();
        await pass(3_000);
        await Promise.all(tabs.map((tab) => tab.flush()));
        await pass(7_000);
      }
      await pass(90_000);

      expect(replies).toEqual([200, 200, 200, 200]);
      for (const tab of tabs) {
        expect(tab.events).toEqual([]);
        expect(tab.states).not.toContain('offline');
        expect(tab.states).not.toContain('error');
        expect(await tab.pending()).toBe(0);
      }
      expect(nameOnServer()).toBe('Garage shelf');
    }
  );
});
