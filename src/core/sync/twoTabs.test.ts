// @vitest-environment jsdom
/**
 * Open tabs against the real folder and manifest endpoints. Each tab has its
 * own engine and poller, and the tabs of one device share one outbox. The Blob
 * SDK, its CDN, Redis and the session are stand-ins. The CDN keeps a body that
 * was read until 60 seconds after the next overwrite, as the Vercel docs say.
 */
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type * as VercelBlob from '@vercel/blob';
import { fakeLocks } from '@/test/mocks/locks';
import { createSyncRedis } from '../../../api/_lib/testing/syncRedis';
import folderHandler from '../../../api/sync/folders/[id]';
import manifestHandler from '../../../api/sync/manifest';
import type { EngineEvent } from './engine';
import type { SyncStatus } from './status';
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
const tags = vi.hoisted(() => ({ next: (_body: string): string => '' }));
const cdn = new Map<string, StoredBlob & { until: number }>();
const redis = createSyncRedis();
/** The method and the status of each reply for the folder, in order. */
const replies: string[] = [];
const net = {
  /** How long an upload takes to reach the server. */
  uplinkMs: 0,
  /** How long the blob store takes to answer the server after it has stored a body. */
  storeReplyMs: 0,
  cdnSendsTag: true,
  /** The client before `X-Sync-Stale` differs from this one only in that it does not read the mark. */
  clientReadsMark: true,
  /** What stops each upload: no network, or the status that the server answers. */
  uploadsFail: null as 'offline' | number | null,
  /** No request gets an answer, a pull included. */
  isGone: false,
  /** How long an upload prepares after it read the item, as with a large mesh file. */
  prepareMs: 0,
  /** The uploads that the tabs started, with the ones that failed. */
  uploads: 0,
};

/** The tag that the blob store gives to a body from one upload. */
const digestTag = (body: string): string => `"${createHash('md5').update(body).digest('hex')}"`;
/** A tag that tells nothing about the body, since nothing documents the digest. */
function countingTag(): () => string {
  let writes = 0;
  return () => `"${(writes += 1)}"`;
}

vi.mock('@vercel/blob', async (importOriginal) => {
  const actual = await importOriginal<typeof VercelBlob>();
  return {
    ...actual,
    put: async (path: string, body: string) => {
      const held = cdn.get(path);
      if (held) held.until = Math.min(held.until, Date.now() + CDN_MS);
      blobs.set(path, { body, etag: tags.next(body), uploadedAt: Date.now() });
      if (net.storeReplyMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, net.storeReplyMs));
      }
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
  const reply = ({ body, etag }: StoredBlob): Response =>
    new Response(body, { headers: net.cdnSendsTag ? { etag } : {} });
  const held = cdn.get(path);
  if (held && held.until > Date.now()) return reply(held);
  const blob = blobs.get(path);
  if (!blob) return new Response(null, { status: 404 });
  cdn.set(path, { ...blob, until: Infinity });
  return reply(blob);
}

async function request(url: string, init: RequestInit): Promise<Response> {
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
  const method = init.method ?? 'GET';
  if (net.isGone) throw new TypeError('Failed to fetch');
  if (method === 'PUT') net.uploads += 1;
  if (method === 'PUT' && net.uplinkMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, net.uplinkMs));
  }
  if (method === 'PUT' && net.uploadsFail !== null) {
    if (net.uploadsFail === 'offline') throw new TypeError('Failed to fetch');
    return new Response(null, { status: net.uploadsFail });
  }
  const isManifest = url.endsWith('/manifest');
  await (isManifest ? manifestHandler : folderHandler)(
    {
      method,
      url,
      query: { id: url.split('/').pop() },
      body: init.body === undefined ? undefined : JSON.parse(init.body as string),
      headers: Object.fromEntries(new Headers(init.headers)),
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  if (!isManifest) replies.push(`${method} ${status}`);
  if (!net.clientReadsMark) headers.delete('X-Sync-Stale');
  return new Response(sent === null ? null : JSON.stringify(sent), { status, headers });
}

interface Folder {
  readonly name: string;
  readonly parentId: null;
  readonly createdAt: number;
  readonly color?: string;
}

/** The storage of one browser, which its tabs share. */
interface Device {
  readonly storage: IDBFactory;
  /** Carries the messages between the tabs of this device only. */
  readonly channel: typeof BroadcastChannel | undefined;
  /** Shows the tabs of this device who still sends. */
  readonly locks: Pick<ReturnType<typeof fakeLocks>, 'request' | 'query'> | undefined;
  /** What the layout, design and baseplate adapters do. The folder adapter takes every copy. */
  readonly keepsNewer: boolean;
  saved: SyncableItem<Folder> | null;
}

function adapterFor(
  device: Device,
  listen: (listener: AdapterChangeListener) => void
): SyncAdapter<Folder> {
  return {
    list: async () => (device.saved ? [device.saved] : []),
    get: async () => device.saved,
    preparePush: async () => {
      const item = device.saved;
      if (net.prepareMs > 0) await new Promise((resolve) => setTimeout(resolve, net.prepareMs));
      return item ? { status: 'send', item } : { status: 'skip' };
    },
    applyRemote: async (item, onKeptLocal) => {
      if (device.keepsNewer && device.saved && device.saved.modifiedAt > item.modifiedAt) {
        onKeptLocal?.();
        return;
      }
      device.saved = item;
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
  /** What `usePeriodicPoll` does when the tab comes to the front, and every 45 seconds. */
  readonly pull: () => Promise<unknown>;
  readonly states: string[];
  readonly status: () => Pick<SyncStatus, 'state' | 'pendingCount' | 'lastError'>;
  readonly events: EngineEvent[];
  readonly pending: () => Promise<number>;
  /** Ends the tab as the browser does. What it queued stays in the outbox. */
  readonly leave: () => Promise<void>;
  readonly close: () => Promise<void>;
}

/** The browser gives up the locks of a tab with the tab. */
function withdrawable(locks: Device['locks']): {
  readonly locks: Device['locks'];
  readonly giveUp: () => void;
} {
  let giveUp = (): void => undefined;
  const left = new Promise<void>((resolve) => (giveUp = resolve));
  const request = (name: string, options: LockOptions, run: () => Promise<unknown>) =>
    locks?.request(name, options, () => Promise.race([run(), left]));
  return { locks: locks && { ...locks, request: request as typeof locks.request }, giveUp };
}

async function openTab(device: Device): Promise<Tab> {
  vi.resetModules();
  vi.stubGlobal('indexedDB', device.storage);
  vi.stubGlobal('BroadcastChannel', device.channel);
  const closed = withdrawable(device.locks);
  // Each engine takes it at its start.
  if (closed.locks)
    Object.defineProperty(navigator, 'locks', { value: closed.locks, configurable: true });
  else Reflect.deleteProperty(navigator, 'locks');
  const engine = await import('./engine');
  const poller = await import('./poller');
  const { useSyncStatusStore } = await import('./status');
  const { useSessionStore } = await import('./session/useSession');
  const outbox = await import('./outbox');
  // Opens the outbox while the global is the storage of this device.
  await outbox.getAll();
  useSessionStore.setState({ status: 'authenticated' });
  const listeners: AdapterChangeListener[] = [];
  const quiet = adapterFor({ ...device, saved: null }, () => undefined);
  const folders = adapterFor(device, (listener) => listeners.push(listener));
  const adapters = {
    layouts: quiet,
    designs: quiet,
    baseplates: quiet,
    designVersions: quiet,
    cutoutItems: quiet,
    cutoutFolders: quiet,
    settings: quiet,
    folders,
  } as unknown as SyncAdapters;
  engine.start(adapters);
  const states: string[] = [];
  const events: EngineEvent[] = [];
  const offStatus = useSyncStatusStore.subscribe(({ state }) => states.push(state));
  engine.onEngineEvent((event) => events.push(event));
  return {
    report: () => {
      if (device.saved === null) return;
      const { id, modifiedAt } = device.saved;
      const change = { kind: 'put', id, modifiedAt } as const;
      for (const listener of listeners) listener(change);
    },
    flush: () => engine.flushNow(),
    pull: () => poller.pullNow(adapters),
    states,
    status: () => {
      const { state, pendingCount, lastError } = useSyncStatusStore.getState();
      return { state, pendingCount, lastError };
    },
    events,
    pending: async () => (await outbox.getAll()).length,
    leave: () => {
      closed.giveUp();
      return engine.stop();
    },
    close: async () => {
      offStatus();
      closed.giveUp();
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

let devices = 0;

function newDevice(keepsNewer = false): Device {
  const device = ++devices;
  const channel = class extends BroadcastChannel {
    constructor(name: string) {
      super(`${name} of device ${device}`);
    }
  };
  return { storage: new IDBFactory(), channel, locks: fakeLocks(), keepsNewer, saved: null };
}

function edit(device: Device, change: Partial<Folder>): void {
  const before = device.saved?.payload ?? { name: 'Garage', parentId: null, createdAt: 900 };
  device.saved = { id: ID, payload: { ...before, ...change }, modifiedAt: Date.now() };
}

function onServer(): Folder {
  const [blob] = blobs.values();
  return (JSON.parse(blob.body) as { folder: Folder }).folder;
}

const opened: Tab[] = [];
async function openTabs(device: Device, count: number): Promise<Tab[]> {
  const tabs: Tab[] = [];
  for (let at = 0; at < count; at++) tabs.push(await openTab(device));
  opened.push(...tabs);
  return tabs;
}

/** A save in the first tab, which each other tab repeats `behindMs` later. */
async function save(device: Device, tabs: Tab[], name: string, behindMs: number): Promise<void> {
  const [first, ...others] = tabs;
  edit(device, { name });
  first.report();
  await pass(behindMs);
  for (const tab of others) tab.report();
  await pass(3_000);
  await Promise.all(tabs.map((tab) => tab.flush()));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: START });
  redis.reset();
  blobs.clear();
  cdn.clear();
  replies.length = 0;
  tags.next = digestTag;
  Object.assign(net, {
    uplinkMs: 0,
    storeReplyMs: 0,
    cdnSendsTag: true,
    clientReadsMark: true,
    uploadsFail: null,
    isGone: false,
    prepareMs: 0,
    uploads: 0,
  });
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) =>
    input.startsWith(BLOB_ORIGIN)
      ? readThroughCdn(input.slice(BLOB_ORIGIN.length))
      : request(input, init)
  );
});

afterEach(async () => {
  for (const tab of opened.splice(0)) await tab.close();
  Reflect.deleteProperty(navigator, 'locks');
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('two tabs that upload the same save', () => {
  // With a tag that tells nothing about the body, the repeat of the first save
  // puts that body in the CDN, which still has it when the second is repeated.
  it.each([
    ['a digest', 250, digestTag],
    ['a digest', 600, digestTag],
    ['a count', 250, countingTag()],
    ['a count', 600, countingTag()],
  ])(
    'takes the repeat of a second save within a minute as sent (tag is %s, %i ms behind)',
    async (_name, behindMs, tag) => {
      tags.next = tag;
      const device = newDevice();
      const tabs = await openTabs(device, 2);
      for (const name of ['Garage', 'Garage shelf']) {
        await save(device, tabs, name, behindMs);
        await pass(7_000);
      }
      await pass(90_000);

      expect(new Set(replies)).toEqual(new Set(['PUT 200']));
      for (const tab of tabs) {
        expect(tab.events).toEqual([]);
        expect(tab.states).not.toContain('offline');
        expect(tab.states).not.toContain('error');
        expect(await tab.pending()).toBe(0);
      }
      expect(onServer().name).toBe('Garage shelf');
    }
  );
});

const SYNCED = { state: 'idle', pendingCount: 0, lastError: undefined };
const WAITS = { state: 'syncing', pendingCount: 1 };

async function editInOneOfTwo(device = newDevice()): Promise<[Tab, Tab]> {
  const [saving, idle] = await openTabs(device, 2);
  // Each engine looks for waiting uploads at its start. Here there are none.
  await pass(100);
  edit(device, { name: 'Garage' });
  saving.report();
  await pass(300);
  return [saving, idle];
}

describe('the status of a tab while another one uploads', () => {
  it('is synced again after the upload, which stays the only one', async () => {
    net.uplinkMs = 1_000;
    const [saving, idle] = await editInOneOfTwo();
    expect(saving.status()).toMatchObject(WAITS);
    expect(idle.status()).toMatchObject(WAITS);

    await pass(1_500);
    expect(saving.status()).toEqual(SYNCED);
    expect(idle.status()).toEqual(SYNCED);
    expect(replies).toEqual(['PUT 200']);
  });

  it('says that a change waits, after a failed upload and after a pull that works', async () => {
    net.uploadsFail = 'offline';
    const [saving, idle] = await editInOneOfTwo();
    const failed = { state: 'offline', pendingCount: 1, lastError: 'Failed to fetch' };
    expect(saving.status()).toEqual(failed);
    expect(idle.status()).toEqual(failed);

    net.uploadsFail = null;
    await idle.pull();
    expect(idle.status()).toMatchObject(WAITS);

    // The saving tab tries again a second after the failure.
    await pass(1_500);
    expect(idle.status()).toEqual(SYNCED);
    expect(replies).toEqual(['PUT 200']);
  });

  it('says so with no message between the tabs too', async () => {
    net.uploadsFail = 'offline';
    const [, idle] = await editInOneOfTwo({ ...newDevice(), channel: undefined });

    await idle.pull();
    expect(idle.status()).toMatchObject(WAITS);
  });

  it('shows that the cloud is full', async () => {
    net.uploadsFail = 413;
    const [saving, idle] = await editInOneOfTwo();

    const full = { state: 'error', pendingCount: 0, lastError: 'Quota exceeded' };
    expect(saving.status()).toEqual(full);
    expect(idle.status()).toEqual(full);
    expect(idle.events).toEqual([]);
  });
});

describe('an upload that a closed tab left in the outbox', () => {
  async function expectSentBy(idle: Tab): Promise<void> {
    expect(idle.status()).toEqual(SYNCED);
    expect(await idle.pending()).toBe(0);
    expect(onServer().name).toBe('Garage');
    expect(idle.events).toEqual([]);
  }

  it('is sent by the other tab when the first closed during the upload', async () => {
    net.uplinkMs = 1_000;
    const [saving, idle] = await editInOneOfTwo();
    await saving.leave();
    expect(idle.status()).toMatchObject(WAITS);

    await pass(8_000);
    await expectSentBy(idle);
  });

  it('is sent by the other tab when the first closed while the server was down', async () => {
    net.uploadsFail = 503;
    const [saving, idle] = await editInOneOfTwo();
    await pass(1_700);
    await saving.leave();
    net.uploadsFail = null;
    expect(replies).toEqual([]);

    await pass(10_000);
    await expectSentBy(idle);
    expect(replies).toEqual(['PUT 200']);
  });

  it('is tried again by the other tab when the server is still down at first', async () => {
    net.uploadsFail = 503;
    const [saving, idle] = await editInOneOfTwo();
    await saving.leave();
    await pass(8_000);
    expect(net.uploads).toBeGreaterThan(1);

    net.uploadsFail = null;
    await pass(8_000);
    await expectSentBy(idle);
  });

  it.each([
    ['with no message between the tabs', undefined],
    ['after the network was gone', newDevice().channel],
  ])('is sent after a pull that works, %s', async (_name, channel) => {
    net.uploadsFail = 'offline';
    const [saving, idle] = await editInOneOfTwo({ ...newDevice(), channel });
    await saving.leave();
    await pass(10_000);
    expect(replies).toEqual([]);

    net.uploadsFail = null;
    await idle.pull();
    await pass(6_000);
    await expectSentBy(idle);
    expect(replies).toEqual(['PUT 200']);
  });
});

describe('an upload that takes long', () => {
  async function expectSentOnce(tabs: Tab[]): Promise<void> {
    expect(net.uploads).toBe(1);
    expect(replies).toEqual(['PUT 200']);
    for (const tab of tabs) {
      expect(tab.events).toEqual([]);
      expect(tab.status()).toEqual(SYNCED);
    }
  }

  it('stays the only one while both tabs are open', async () => {
    net.uplinkMs = 20_000;
    const tabs = await editInOneOfTwo();
    await pass(17_000);
    expect(tabs[1].status()).toMatchObject(WAITS);

    await pass(10_000);
    await expectSentOnce(tabs);
  });

  it('stays the only one when the other tab comes to the front', async () => {
    net.uplinkMs = 20_000;
    const tabs = await editInOneOfTwo();
    await tabs[1].pull();
    await pass(27_000);
    await expectSentOnce(tabs);
  });

  it('is not sent as an old copy by the other tab after a new edit', async () => {
    net.prepareMs = 8_000;
    const device = newDevice(true);
    const [saving, idle] = await editInOneOfTwo(device);
    await pass(10_000);
    net.prepareMs = 0;
    edit(device, { name: 'Garage shelf' });
    saving.report();
    await pass(20_000);

    expect(replies).toEqual(['PUT 200', 'PUT 200']);
    expect(idle.events).toEqual([]);
    expect(onServer().name).toBe('Garage shelf');
  });

  it('is taken over from a tab that closed after the other one saw it send', async () => {
    net.uplinkMs = 20_000;
    const [saving, idle] = await editInOneOfTwo();
    await pass(8_000);
    await saving.leave();
    net.uplinkMs = 0;
    await pass(8_000);

    expect(idle.status()).toEqual(SYNCED);
    expect(replies).toEqual(['PUT 200']);
  });

  it.each([
    ['without locks', undefined],
    [
      'when the locks cannot be read',
      { ...fakeLocks(), query: () => Promise.reject(new Error('no locks')) },
    ],
  ])('is taken over by the time alone %s', async (_name, locks) => {
    net.uploadsFail = 503;
    const [saving, idle] = await editInOneOfTwo({ ...newDevice(), locks });
    await saving.leave();
    net.uploadsFail = null;
    await pass(10_000);

    expect(idle.status()).toEqual(SYNCED);
    expect(replies).toEqual(['PUT 200']);
  });
});

describe('an upload that fails while both tabs stay open', () => {
  it('leaves the status offline in the tab that pulled in vain', async () => {
    const device = newDevice();
    const [saving, idle] = await openTabs(device, 2);
    await pass(100);
    net.isGone = true;
    edit(device, { name: 'Garage' });
    saving.report();
    await pass(4_000);
    await idle.pull();
    expect(idle.status().state).toBe('offline');
    const before = idle.states.length;
    await pass(60_000);

    expect(idle.states.slice(before)).not.toContain('error');
    expect(idle.status().state).toBe('offline');
  });

  it('is tried again by the tab that saved only', async () => {
    net.uploadsFail = 503;
    const [saving, idle] = await editInOneOfTwo();
    // After 1, 2, 4, 8 and 16 seconds.
    await pass(35_000);
    expect(net.uploads).toBe(6);

    net.uploadsFail = null;
    await pass(35_000);
    expect(net.uploads).toBe(7);
    expect(replies).toEqual(['PUT 200']);
    expect(saving.status()).toEqual(SYNCED);
    expect(idle.status()).toEqual(SYNCED);
  });

  it('is tried again by that tab only without a network too', async () => {
    net.uploadsFail = 'offline';
    await editInOneOfTwo();
    // After 1, 2, 4, 8 and 16 seconds.
    await pass(35_000);
    expect(net.uploads).toBe(6);
  });
});

// The server stores the body of a save first, and its index entry a moment later.
describe('a repeated upload that arrives between the body and the entry of a newer save', () => {
  /** The last tab repeats the save of its device while the other device uploads a newer one. */
  async function repeatInBetween(tabCount: number, name: string, otherPulledIt: boolean) {
    const device = newDevice();
    const tabs = await openTabs(device, tabCount);
    const other = newDevice();
    const [otherTab] = await openTabs(other, 1);
    edit(device, { name });
    for (const tab of tabs.slice(0, -1)) {
      tab.report();
      await pass(300);
    }
    if (otherPulledIt) await otherTab.pull();
    else other.saved = device.saved;
    expect(other.saved?.payload.name).toBe(name);

    net.storeReplyMs = 2_000;
    edit(other, { name: 'Shelf' });
    otherTab.report();
    await pass(300);
    net.storeReplyMs = 0;
    expect(onServer().name).toBe('Shelf');
    replies.length = 0;
    tabs[tabCount - 1].report();
    await pass(300);
    const [reply] = replies;
    await pass(3_000);
    expect(replies).toEqual([reply, 'PUT 200']);
    // The CDN can still have the older save at the first poll.
    for (let poll = 0; poll < 2; poll++) {
      await pass(45_000);
      await tabs[0].pull();
    }
    return { reply, saved: device.saved?.payload.name };
  }

  // The hash of 'Garage' is higher than the hash of 'Shelf', and that of 'Desk' is lower.
  it.each(['Garage', 'Desk'])(
    'leaves the newer save when the other device pulled %s first',
    async (name) => {
      const { reply, saved } = await repeatInBetween(2, name, true);
      expect(reply).toBe('PUT 200');
      expect(onServer().name).toBe('Shelf');
      expect(saved).toBe('Shelf');
    }
  );

  // No upload reads the body, so the CDN has none and serves the newer one.
  it.each(['Garage', 'Desk'])('leaves the newer save when it is the third of %s', async (name) => {
    const { reply, saved } = await repeatInBetween(3, name, false);
    expect(reply).toBe('PUT 409');
    expect(onServer().name).toBe('Shelf');
    expect(saved).toBe('Shelf');
  });
});

describe('a device that is opened soon after another one saved', () => {
  const COLOR = '#336699';
  const NAMES = ['Shelf 1', 'Shelf 2', 'Shelf 3'];

  async function behind(): Promise<{ device: Device; tab: Tab }> {
    const device = newDevice();
    device.saved = {
      id: ID,
      payload: { name: 'Garage', parentId: null, createdAt: 900 },
      modifiedAt: START - 86_400_000,
    };
    const [tab] = await openTabs(device, 1);
    return { device, tab };
  }

  it('gets the last save when two tabs uploaded each one, and an edit there goes on top', async () => {
    const { device: other, tab: otherTab } = await behind();
    const device = newDevice();
    const tabs = await openTabs(device, 2);
    for (const name of NAMES) {
      await save(device, tabs, name, 300);
      await pass(10_000);
    }

    await otherTab.pull();
    expect(other.saved?.payload.name).toBe('Shelf 3');

    await pass(25_000);
    edit(other, { color: COLOR });
    otherTab.report();
    await pass(3_000);
    expect(onServer()).toMatchObject({ name: 'Shelf 3', color: COLOR });
  });

  describe('while the CDN holds an older save that a third device read', () => {
    /** The other device pulls 10 seconds after the last of three saves. */
    async function pullTooSoon(): Promise<{ device: Device; tab: Tab }> {
      const late = await behind();
      const reader = await openTabs(newDevice(), 1);
      const device = newDevice();
      const tabs = await openTabs(device, 1);
      for (const name of NAMES) {
        await save(device, tabs, name, 0);
        if (name === 'Shelf 1') await reader[0].pull();
        await pass(10_000);
      }
      replies.length = 0;
      await late.tab.pull();
      expect(replies).toEqual(['GET 200']);
      expect(late.device.saved?.payload.name).toBe('Shelf 1');
      return late;
    }

    it('gets the last save with its next pull', async () => {
      const { device, tab } = await pullTooSoon();
      await pass(45_000);
      await tab.pull();
      expect(device.saved?.payload.name).toBe('Shelf 3');
    });

    it('puts an edit before that pull on top of that save, and not of its own old copy', async () => {
      const { device, tab } = await pullTooSoon();
      await pass(25_000);
      edit(device, { color: COLOR });
      tab.report();
      await pass(3_000);
      expect(onServer()).toMatchObject({ name: 'Shelf 1', color: COLOR });
    });
  });

  // The reader polls first each time, so the CDN always holds a body that is
  // already replaced when this device polls.
  it('stays about a minute behind at most while another device keeps saving', async () => {
    const { device: other, tab: otherTab } = await behind();
    const [reader] = await openTabs(newDevice(), 1);
    const device = newDevice();
    const tabs = await openTabs(device, 1);
    const SAVE_MS = 7_000;
    const lags: number[] = [];
    for (let second = 0; second < 240; second++) {
      if (second % 7 === 0) {
        edit(device, { name: `Save ${second / 7}` });
        tabs[0].report();
      }
      if (second % 7 === 3) await tabs[0].flush();
      if (second % 45 === 10) await reader.pull();
      if (second % 45 === 22) {
        await otherTab.pull();
        lags.push(Date.now() - (other.saved?.modifiedAt ?? 0));
      }
      await pass(1_000);
    }
    expect(lags.length).toBeGreaterThan(4);
    expect(Math.max(...lags)).toBeLessThanOrEqual(CDN_MS + 2 * SAVE_MS);
  });
});

describe('an upload that arrives after a newer save, while the CDN is behind', () => {
  const COLOR = '#336699';
  const until = (second: number): Promise<void> => pass(START + second * 1_000 - Date.now());

  /** The late device has 'Garage', which is not in the CDN yet. It changes the color only. */
  async function setUp(keepsNewer: boolean) {
    const late = newDevice(keepsNewer);
    const [lateTab] = await openTabs(late, 1);
    const [reader] = await openTabs(newDevice(), 1);
    const other = newDevice();
    const [otherTab] = await openTabs(other, 1);
    const saveAt = async (second: number, name: string) => {
      await until(second);
      edit(other, { name });
      otherTab.report();
      await pass(100);
    };
    await saveAt(0, 'Garage');
    late.saved = other.saved;
    const editLate = async (color: string) => {
      edit(late, { color });
      lateTab.report();
      await pass(500);
    };
    /** Starts an upload that takes `uplinkMs`. The other uploads take no time. */
    const editOnSlowLink = async (uplinkMs: number) => {
      net.uplinkMs = uplinkMs;
      await editLate('#111111');
      net.uplinkMs = 0;
    };
    return { late, lateTab, reader, saveAt, editLate, editOnSlowLink };
  }

  /** The CDN holds 'Garage' until second 70, and the upload is refused at second 65. */
  async function refusedBeforeTheCdnCatchesUp() {
    const devices = await setUp(true);
    await until(2);
    await devices.reader.pull();
    await devices.saveAt(10, 'Shelf 1');
    await until(47);
    await devices.lateTab.pull();
    await until(60);
    await devices.editOnSlowLink(5_000);
    await devices.saveAt(62, 'Shelf 2');
    await until(66);
    expect(replies.at(-1)).toBe('PUT 409');
    return devices;
  }

  it('tries again until it gets the current save, and the next edit goes on top', async () => {
    const { lateTab, editLate } = await refusedBeforeTheCdnCatchesUp();
    await until(80);
    await editLate(COLOR);
    expect(onServer()).toMatchObject({ name: 'Shelf 2', color: COLOR });
    expect(await lateTab.pending()).toBe(0);
  });

  it('does the same in a tab that still runs the client before the mark', async () => {
    net.clientReadsMark = false;
    const { lateTab, editLate } = await refusedBeforeTheCdnCatchesUp();
    for (const second of [67, 112, 157]) {
      await until(second);
      await lateTab.pull();
    }
    await editLate(COLOR);
    expect(onServer()).toMatchObject({ name: 'Shelf 2', color: COLOR });
  });

  it.each([
    ['keeps a newer copy of its own', true],
    ['takes every copy', false],
  ])('brings back the save that the CDN has, for an adapter that %s', async (_name, keepsNewer) => {
    const { late, reader, saveAt, editLate, editOnSlowLink } = await setUp(keepsNewer);
    await until(5);
    await editOnSlowLink(32_000);
    await saveAt(10, 'Shelf 1');
    await until(20);
    await reader.pull();
    await saveAt(30, 'Shelf 2');
    await until(38);
    expect(late.saved?.payload.name).toBe('Shelf 1');
    await editLate(COLOR);
    expect(onServer()).toMatchObject({ name: 'Shelf 1', color: COLOR });
  });

  it('brings back the current save when the CDN sends it without a tag', async () => {
    net.cdnSendsTag = false;
    const { saveAt, editLate, editOnSlowLink } = await setUp(false);
    await until(5);
    await editOnSlowLink(5_000);
    await saveAt(7, 'Shelf 1');
    await until(20);
    await editLate(COLOR);
    expect(onServer()).toMatchObject({ name: 'Shelf 1', color: COLOR });
  });
});
