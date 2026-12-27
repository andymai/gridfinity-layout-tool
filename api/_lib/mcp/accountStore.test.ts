import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  redis: true,
  allowed: true,
  full: false,
  blobs: [] as { path: string; value: unknown; options: unknown }[],
  entries: [] as { userId: string; kind: string; id: string; entry: unknown }[],
  quota: [] as unknown[],
  limited: [] as string[],
  /** The index entry of the item, one for each read in turn. The last one stays. */
  index: [] as ({ modifiedAt: number; sizeBytes: number; deletedAt?: number } | null)[],
  stored: null as unknown,
  unheld: [] as string[],
  steps: [] as string[],
  etag: '"e1"',
  /** The body is from an older blob. */
  stale: false,
  /** Another writer replaced the blob after the read. */
  raced: false,
  /** The step that fails: the put of the blob, or the write of the index entry. */
  down: null as 'blob' | 'index' | null,
  deleted: [] as string[],
  /** A blob is at the path of a deleted item. */
  present: false,
  /** A device puts a blob at the path after the look and before the put. */
  putRaced: false,
  /** The live items of the account, for the rule that keeps one. */
  live: 2,
  account: true,
  /** Runs right after the put of a blob. */
  afterPut: null as (() => void) | null,
  /** The Redis records that a deletion of the account ends or leaves. */
  keys: new Set<string>(),
  unlisted: [] as string[],
  /** How long the blob is in the store, in ms. */
  blobAge: 0,
  /** The modifiedAt of a blob at the path of a deleted item. */
  presentAt: 9_000_000_000_000,
}));

vi.mock('../rateLimit.js', () => ({
  getRedis: () =>
    mocks.redis
      ? {
          exists: (key: string) =>
            Promise.resolve(
              (key.endsWith(':profile') ? mocks.account : mocks.keys.has(key)) ? 1 : 0
            ),
          hdel: (key: string, id: string) => {
            mocks.unlisted.push(`${key} ${id}`);
            return Promise.resolve(1);
          },
          del: (key: string) => {
            mocks.unlisted.push(key);
            return Promise.resolve(1);
          },
        }
      : null,
  checkRateLimit: (scope: string, action: string) => {
    mocks.limited.push(`${scope} ${action}`);
    return Promise.resolve({ allowed: mocks.allowed, retryAfterSeconds: 30 });
  },
}));
vi.mock('../userIndex.js', () => ({
  upsertEntry: (_redis: unknown, userId: string, kind: string, id: string, entry: unknown) => {
    if (mocks.down === 'index') return Promise.reject(new Error('redis down'));
    mocks.entries.push({ userId, kind, id, entry });
    mocks.steps.push('index');
    return Promise.resolve();
  },
  // The compare of the real script, on the entry that the next read gives.
  upsertEntryIf: (
    _redis: unknown,
    userId: string,
    kind: string,
    id: string,
    expected: { modifiedAt: number; deletedAt?: number } | null,
    entry: { modifiedAt: number; sizeBytes: number; deletedAt?: number }
  ) => {
    if (mocks.down === 'index') return Promise.reject(new Error('redis down'));
    const latest = mocks.index.length > 1 ? mocks.index.shift() : (mocks.index[0] ?? null);
    const same =
      (latest === null || latest === undefined) === (expected === null) &&
      latest?.modifiedAt === expected?.modifiedAt &&
      latest?.deletedAt === expected?.deletedAt;
    if (!same) return Promise.resolve(false);
    mocks.entries.push({
      userId,
      kind,
      id,
      entry: entry.deletedAt === undefined ? entry : { deletedAt: entry.deletedAt },
    });
    mocks.steps.push('index');
    return Promise.resolve(true);
  },
  getEntry: () =>
    Promise.resolve(mocks.index.length > 1 ? mocks.index.shift() : (mocks.index[0] ?? null)),
  getIndex: () =>
    Promise.resolve({
      ...Object.fromEntries(
        Array.from({ length: mocks.live }, (_, at) => [
          `live-${at}`,
          { modifiedAt: 1, sizeBytes: 1 },
        ])
      ),
      gone: { modifiedAt: 2, sizeBytes: 0, deletedAt: 2 },
    }),
}));
vi.mock('../blobStore.js', () => ({
  putJson: (path: string, value: unknown, options: unknown) => {
    if (mocks.putRaced) {
      mocks.present = true;
      return Promise.reject(new Error('This blob already exists'));
    }
    if (mocks.down === 'blob') return Promise.reject(new Error('blob down'));
    mocks.blobs.push({ path, value, options });
    mocks.steps.push('blob');
    mocks.afterPut?.();
    return Promise.resolve({});
  },
  deleteBlob: (path: string) => {
    mocks.deleted.push(path);
    return Promise.resolve();
  },
  deleteBlobIfMatch: (path: string, etag: string) => {
    if (mocks.down === 'blob') return Promise.reject(new Error('blob down'));
    if (mocks.raced || etag !== mocks.etag) return Promise.resolve(false);
    mocks.deleted.push(path);
    mocks.steps.push('delete');
    return Promise.resolve(true);
  },
  headBlob: () => Promise.resolve(mocks.present ? {} : null),
  getJsonVersion: () => {
    const value = mocks.stored ?? (mocks.present ? { modifiedAt: mocks.presentAt } : null);
    if (value === null) return Promise.resolve(null);
    return Promise.resolve(
      mocks.stale
        ? 'stale'
        : { value, etag: mocks.etag, uploadedAt: Date.now() - mocks.blobAge, sizeBytes: 77 }
    );
  },
  putJsonIfMatch: (path: string, value: unknown, etag: string) => {
    if (mocks.down === 'blob') return Promise.reject(new Error('blob down'));
    if (mocks.raced || etag !== mocks.etag) return Promise.resolve(false);
    mocks.blobs.push({ path, value, options: { ifMatch: etag } });
    mocks.steps.push('blob');
    return Promise.resolve(true);
  },
}));
vi.mock('../meshIndex.js', () => ({ unheldMeshes: () => Promise.resolve(mocks.unheld) }));
vi.mock('../quota.js', () => ({
  checkQuota: (_redis: unknown, userId: string, kind: string, intent: unknown) => {
    mocks.quota.push([userId, kind, intent]);
    return Promise.resolve(
      mocks.full
        ? {
            ok: false,
            error: { type: 'QUOTA_EXCEEDED', reason: 'count', current: 201, limit: 200 },
          }
        : { ok: true }
    );
  },
}));
vi.mock('../serverEvents.js', () => ({
  recordSyncCommit: () => undefined,
  withRequestMetrics: (_route: string, handler: unknown) => handler,
}));

import {
  cutoutsForLibrary,
  err,
  ok,
  planForSave,
  readStoredDesign,
  readStoredLayout,
  runDesignBin,
} from '../agent/index.js';
import type { StoredLayout } from '../agent/index.js';
import type { AccountStore } from './accountStore.js';
import { accountStore as storeFor } from './accountStore.js';
import { redisVersions } from './versionStore.js';
import type { KeptCopy, KeptVersion, VersionDraft, VersionStore } from './versionStore.js';

const GRANT = 'oauth:grant:g1';
const accountStore = (versions: VersionStore): AccountStore => storeFor(versions, GRANT);
const syncStore = accountStore(redisVersions);

/** The account goes between the put of the blob and the write of its index entry. */
function deleteAccountAfterPut(): void {
  mocks.afterPut = () => {
    mocks.keys = new Set(['users:u1:deleting']);
    mocks.account = false;
  };
}

const planned = planForSave(
  {
    title: 'Bench drawer',
    grid: { width: 4, depth: 3 },
    categories: ['Screws'],
    bins: [
      { label: 'M3', width: 1, depth: 1, height: 3, category: 'Screws', count: 2 },
      { label: 'Too wide', width: 9, depth: 1, height: 3 },
    ],
  },
  { origin: 'https://example.test' }
).layout;

async function validParams(): Promise<Record<string, unknown>> {
  const run = await runDesignBin(
    { name: 'Screw bin', set: [{ path: 'width', value: 2 }] },
    { origin: 'https://example.test' }
  );
  if (run.design === undefined) throw new Error(run.content);
  return run.design.params;
}

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

beforeEach(() => {
  mocks.redis = true;
  mocks.allowed = true;
  mocks.full = false;
  mocks.blobs = [];
  mocks.entries = [];
  mocks.quota = [];
  mocks.limited = [];
  mocks.index = [];
  mocks.stored = null;
  mocks.unheld = [];
  mocks.steps = [];
  mocks.stale = false;
  mocks.raced = false;
  mocks.down = null;
  mocks.deleted = [];
  mocks.present = false;
  mocks.putRaced = false;
  mocks.live = 2;
  mocks.account = true;
  mocks.afterPut = null;
  mocks.keys = new Set([GRANT]);
  mocks.unlisted = [];
  mocks.blobAge = 0;
});

describe('syncStore.addLayout', () => {
  it('writes nothing for an account that is gone', async () => {
    mocks.account = false;
    expect(await syncStore.addLayout('u1', planned)).toEqual({
      ok: false,
      error: { reason: 'unavailable', message: 'The account is not there.' },
    });
    expect(mocks.blobs).toEqual([]);
    expect(mocks.entries).toEqual([]);
  });

  it('writes a planned layout as a new item of the account, with the server clock', async () => {
    const before = Date.now();
    const saved = await syncStore.addLayout('u1', planned);
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.value.id).toMatch(UUID);
    expect(saved.value.modifiedAt).toBeGreaterThanOrEqual(before);
    expect(mocks.limited).toEqual(['u1 sync.write']);
    expect(mocks.blobs).toHaveLength(1);
    const [blob] = mocks.blobs;
    expect(blob.path).toBe(`users/u1/layouts/${saved.value.id}.json`);
    expect(blob.options).toBeUndefined();
    expect(blob.value).toMatchObject({ modifiedAt: saved.value.modifiedAt, schemaVersion: 5 });
    const sizeBytes = Buffer.byteLength(
      JSON.stringify({ layout: (blob.value as { layout: unknown }).layout }),
      'utf8'
    );
    expect(mocks.quota).toEqual([['u1', 'layouts', { op: 'put', sizeBytes }]]);
    expect(mocks.entries).toEqual([
      {
        userId: 'u1',
        kind: 'layouts',
        id: saved.value.id,
        entry: { modifiedAt: saved.value.modifiedAt, sizeBytes },
      },
    ]);
  });

  it('stores a layout that the account reads give back whole', async () => {
    const saved = await syncStore.addLayout('u1', planned);
    if (!saved.ok) throw new Error(saved.error.message);
    const stored = (mocks.blobs[0].value as { layout: unknown }).layout;
    const read = readStoredLayout({
      id: saved.value.id,
      modifiedAt: saved.value.modifiedAt,
      layout: stored,
    });
    expect(read.data?.layout).toMatchObject({
      name: 'Bench drawer',
      bins: [{ label: 'M3', category: 'Screws' }, { label: 'M3' }],
      stashed: [{ label: 'Too wide' }],
    });
  });

  it('takes a new item back when the account is deleted during the save', async () => {
    deleteAccountAfterPut();
    expect(await syncStore.addLayout('u1', planned)).toEqual({
      ok: false,
      error: { reason: 'unavailable', message: 'The account is not there.' },
    });
    const [{ path }] = mocks.blobs;
    const [{ id }] = mocks.entries;
    expect(mocks.deleted).toEqual([path]);
    expect(mocks.unlisted).toEqual([`users:u1:index:layouts ${id}`, 'users:u1:indexUpdatedAt']);
  });

  it('keeps a new item when the maker only disconnects the assistant during the save', async () => {
    mocks.afterPut = () => mocks.keys.clear();
    expect((await syncStore.addLayout('u1', planned)).ok).toBe(true);
    expect(mocks.deleted).toEqual([]);
  });

  it('gives each save its own id', async () => {
    const a = await syncStore.addLayout('u1', planned);
    const b = await syncStore.addLayout('u1', planned);
    expect(a.ok && b.ok && a.value.id !== b.value.id).toBe(true);
  });

  it.each([
    ['Redis is not there', { redis: false }, 'unavailable', planned],
    ['the account is over its write limit', { allowed: false }, 'rate', planned],
    ['the value is no layout', {}, 'invalid', { name: 'x' }],
    ['the account is full', { full: true }, 'quota', planned],
  ] as const)('writes nothing when %s', async (_name, arrange, reason, layout) => {
    Object.assign(mocks, arrange);
    const saved = await syncStore.addLayout('u1', layout);
    expect(saved).toMatchObject({ ok: false, error: { reason } });
    expect(mocks.blobs).toEqual([]);
    expect(mocks.entries).toEqual([]);
  });
});

describe('syncStore.addDesign', () => {
  const designed = async (input: Parameters<typeof runDesignBin>[0]) => {
    const run = await runDesignBin(input, { origin: 'https://example.test' });
    if (run.design === undefined) throw new Error(run.content);
    return run.design;
  };

  it('writes a design as a new item of the account that the reads give back', async () => {
    const design = await designed({ name: 'Screw bin', set: [{ path: 'width', value: 3 }] });
    const saved = await syncStore.addDesign('u1', design);
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.value.id).toMatch(UUID);
    const [blob] = mocks.blobs;
    expect(blob.path).toBe(`users/u1/designs/${saved.value.id}.json`);
    expect(blob.value).toMatchObject({
      modifiedAt: saved.value.modifiedAt,
      schemaVersion: 2,
      design: { name: 'Screw bin', tags: [] },
    });
    expect(mocks.quota[0]).toMatchObject(['u1', 'designs', { op: 'put' }]);
    expect(mocks.entries[0]).toMatchObject({ userId: 'u1', kind: 'designs', id: saved.value.id });
    const read = readStoredDesign({
      id: saved.value.id,
      modifiedAt: saved.value.modifiedAt,
      design: (blob.value as { design: unknown }).design,
    });
    expect(read.data?.design).toMatchObject({ name: 'Screw bin', settings: { width: 3 } });
  });

  it('keeps the pockets of a tool set through the validation of sync', async () => {
    const design = await designed({
      name: 'Hex keys',
      set: [],
      toolSet: { family: 'hexKey', units: 'metric', sizes: ['2', '3', '4'] },
    });
    const saved = await syncStore.addDesign('u1', design);
    expect(saved.ok).toBe(true);
    const stored = (mocks.blobs[0].value as { design: { params: { cutouts: unknown[] } } }).design;
    expect(stored.params.cutouts).toHaveLength((design.params.cutouts as unknown[]).length);
  });

  it('writes nothing for settings that the validation of sync refuses', async () => {
    const saved = await syncStore.addDesign('u1', { name: 'x', params: { width: 'wide' } });
    expect(saved).toMatchObject({ ok: false, error: { reason: 'invalid' } });
    expect(mocks.blobs).toEqual([]);
    expect(mocks.entries).toEqual([]);
  });
});

describe('syncStore.addCutoutItem', () => {
  const content = async () => {
    const run = await runDesignBin(
      {
        name: 'Pliers',
        set: [{ path: 'width', value: 3 }],
        pockets: [
          { path: 'new.1', value: { shape: 'rectangle', x: 10, y: 10, width: 40, depth: 20 } },
        ],
      },
      { origin: 'https://example.test' }
    );
    if (run.data === undefined) throw new Error(run.content);
    const ids = (run.data.floor?.pockets ?? []).map((pocket) => pocket.id);
    const picked = await cutoutsForLibrary({ base: run.data.link, pockets: ids, name: 'Pliers' });
    if (!picked.ok) throw new Error(picked.error);
    return picked.value.content;
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('writes an item of the cutout library, with the id form of the library', async () => {
    vi.stubEnv('CUTOUT_LIBRARY_SYNC_ENABLED', 'true');
    const saved = await syncStore.addCutoutItem('u1', { name: 'Pliers', content: await content() });
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.value.id).toMatch(/^clib_[0-9a-f-]{36}$/);
    const [blob] = mocks.blobs;
    expect(blob.path).toBe(`users/u1/cutoutItems/${saved.value.id}.json`);
    expect(blob.value).toMatchObject({
      modifiedAt: saved.value.modifiedAt,
      schemaVersion: 1,
      cutoutItem: {
        name: 'Pliers',
        folderId: null,
        content: { params: { cutouts: [expect.objectContaining({ shape: 'rectangle' })] } },
      },
    });
    expect(mocks.quota[0]).toMatchObject(['u1', 'cutoutItems', { op: 'put' }]);
    expect(mocks.entries[0]).toMatchObject({
      userId: 'u1',
      kind: 'cutoutItems',
      id: saved.value.id,
    });
  });

  it('writes nothing while the library does not sync', async () => {
    vi.stubEnv('CUTOUT_LIBRARY_SYNC_ENABLED', 'false');
    const saved = await syncStore.addCutoutItem('u1', { name: 'Pliers', content: await content() });
    expect(saved).toMatchObject({ ok: false, error: { reason: 'unavailable' } });
    expect(mocks.blobs).toEqual([]);
    expect(mocks.entries).toEqual([]);
  });

  it('writes nothing for content that the validation of sync refuses', async () => {
    vi.stubEnv('CUTOUT_LIBRARY_SYNC_ENABLED', 'true');
    const saved = await syncStore.addCutoutItem('u1', {
      name: 'Pliers',
      content: { params: { cutouts: [] } },
    });
    expect(saved).toMatchObject({ ok: false, error: { reason: 'invalid' } });
    expect(mocks.blobs).toEqual([]);
  });
});

describe('replaceLayout', () => {
  const ID = 'aaaaaaaaaaaa';
  const VERSION_ID = '11111111-2222-3333-4444-555555555555';
  const next = { ...planned, name: 'Bench drawer, sorted' };
  const edit = () => ok({ payload: next, name: 'Bench drawer', report: 'the report' });

  function versions(
    fails = false,
    copy: KeptCopy | null | 'unavailable' = null
  ): {
    store: VersionStore;
    kept: [string, VersionDraft, unknown][];
    dropped: [string, string][];
    confirmed: [string, string][];
    back: [string, string][];
    /** The moment until which each call of itemIsBack counts a delete. */
    bounds: number[];
  } {
    const kept: [string, VersionDraft, unknown][] = [];
    const dropped: [string, string][] = [];
    const confirmed: [string, string][] = [];
    const back: [string, string][] = [];
    const bounds: number[] = [];
    return {
      kept,
      dropped,
      confirmed,
      back,
      bounds,
      store: {
        keep: (userId, draft, envelope) => {
          kept.push([userId, draft, envelope]);
          mocks.steps.push('copy');
          if (fails) {
            return Promise.resolve({
              ok: false,
              error: { reason: 'invalid', message: 'The item is too large.' },
            });
          }
          const version: KeptVersion = {
            ...draft,
            id: VERSION_ID,
            createdAt: 9,
            bytes: 1,
            pending: true,
          };
          return Promise.resolve({ ok: true, value: version });
        },
        confirm: (userId, version) => {
          confirmed.push([userId, version.id]);
          mocks.steps.push('confirm');
          return Promise.resolve();
        },
        drop: (userId, id) => {
          dropped.push([userId, id]);
          return Promise.resolve();
        },
        itemIsBack: (userId, itemId, before) => {
          back.push([userId, itemId]);
          bounds.push(before);
          return Promise.resolve();
        },
        list: () => Promise.resolve([]),
        read: () => Promise.resolve(copy),
      },
    };
  }

  beforeEach(() => {
    mocks.index = [{ modifiedAt: 5000, sizeBytes: 10 }];
    mocks.stored = { layout: planned, modifiedAt: 5000, schemaVersion: 3 };
  });

  it('gives the caller the stored layout, and gives back what the caller reports', async () => {
    const seen: StoredLayout[] = [];
    const replaced = await accountStore(versions().store).replaceLayout(
      'u1',
      ID,
      'Desk Helper',
      (stored) => {
        seen.push(stored);
        return edit();
      }
    );
    expect(seen).toEqual([{ id: ID, modifiedAt: 5000, layout: planned }]);
    expect(replaced).toMatchObject({ ok: true, value: { report: 'the report' } });
  });

  it('gives the caller of replaceDesign the stored design, and writes its answer as a design', async () => {
    const design = { name: 'Screw bin', params: await validParams(), tags: [] };
    mocks.stored = { design, modifiedAt: 5000, schemaVersion: 2 };
    const seen: unknown[] = [];
    const made = versions();
    const replaced = await accountStore(made.store).replaceDesign(
      'u1',
      ID,
      'Desk Helper',
      (stored) => {
        seen.push(stored);
        return ok({
          payload: { ...(stored.design as object), name: 'M3 screw bin' },
          name: 'Screw bin',
          report: 'done',
        });
      }
    );
    expect(seen).toEqual([{ id: ID, modifiedAt: 5000, design }]);
    expect(replaced).toMatchObject({ ok: true, value: { report: 'done' } });
    expect(mocks.blobs[0].path).toBe(`users/u1/designs/${ID}.json`);
    expect(mocks.blobs[0].value).toMatchObject({
      design: { name: 'M3 screw bin', tags: [] },
      schemaVersion: 2,
    });
    expect(made.kept[0][1]).toMatchObject({ kind: 'design', name: 'Screw bin', cause: 'change' });
    expect(mocks.entries[0]).toMatchObject({ kind: 'designs', id: ID });
  });

  it('keeps a copy of the stored layout, then writes the new one only over the blob that it read', async () => {
    const made = versions();
    const before = Date.now();
    const replaced = await accountStore(made.store).replaceLayout('u1', ID, 'Desk Helper', edit);
    if (!replaced.ok) throw new Error(replaced.error.message);

    expect(replaced.value).toMatchObject({ id: ID, versionId: VERSION_ID });
    expect(replaced.value.modifiedAt).toBeGreaterThanOrEqual(before);
    expect(mocks.steps).toEqual(['copy', 'blob', 'index', 'confirm']);
    expect(made.confirmed).toEqual([['u1', VERSION_ID]]);
    expect(made.kept).toEqual([
      [
        'u1',
        { kind: 'layout', itemId: ID, name: 'Bench drawer', cause: 'change', by: 'Desk Helper' },
        mocks.stored,
      ],
    ]);
    expect(made.dropped).toEqual([]);
    const [blob] = mocks.blobs;
    expect(blob.path).toBe(`users/u1/layouts/${ID}.json`);
    expect(blob.options).toEqual({ ifMatch: '"e1"' });
    expect(blob.value).toMatchObject({
      layout: { name: 'Bench drawer, sorted' },
      modifiedAt: replaced.value.modifiedAt,
    });
    const sizeBytes = Buffer.byteLength(
      JSON.stringify({ layout: (blob.value as { layout: unknown }).layout }),
      'utf8'
    );
    expect(mocks.quota).toEqual([['u1', 'layouts', { op: 'put', sizeBytes, replacingId: ID }]]);
    expect(mocks.entries).toEqual([
      {
        userId: 'u1',
        kind: 'layouts',
        id: ID,
        entry: { modifiedAt: replaced.value.modifiedAt, sizeBytes },
      },
    ]);
  });

  it('keeps the schema version of the stored copy, so a device clears no field that the copy lacks', async () => {
    await accountStore(versions().store).replaceLayout('u1', ID, 'Desk Helper', edit);
    expect(mocks.blobs[0].value).toMatchObject({ schemaVersion: 3 });
  });

  it('sorts after a stored copy from a device clock that runs ahead', async () => {
    const ahead = Date.now() + 60 * 60 * 1000;
    mocks.index = [{ modifiedAt: ahead, sizeBytes: 10 }];
    mocks.stored = { layout: planned, modifiedAt: ahead, schemaVersion: 5 };
    const replaced = await accountStore(versions().store).replaceLayout(
      'u1',
      ID,
      'Desk Helper',
      edit
    );
    expect(replaced.ok && replaced.value.modifiedAt).toBe(ahead + 1);
  });

  it.each([
    ['the account has no such layout', () => (mocks.index = [null]), 'gone'],
    [
      'the layout is deleted',
      () => (mocks.index = [{ modifiedAt: 5000, sizeBytes: 1, deletedAt: 6000 }]),
      'gone',
    ],
    ['the stored copy is missing', () => (mocks.stored = null), 'gone'],
    ['the body is from an older blob', () => (mocks.stale = true), 'changed'],
    [
      'a device wrote the blob and not yet the index',
      () => (mocks.stored = { layout: planned, modifiedAt: 5001, schemaVersion: 5 }),
      'changed',
    ],
    ['the account is over its write limit', () => (mocks.allowed = false), 'rate'],
    ['Redis is not there', () => (mocks.redis = false), 'unavailable'],
    ['the account is full', () => (mocks.full = true), 'quota'],
    [
      'the layout names a model that the account does not hold',
      () => (mocks.unheld = ['h']),
      'invalid',
    ],
  ])('refuses when %s, and keeps no copy and writes nothing', async (_name, arrange, reason) => {
    arrange();
    const made = versions();
    const replaced = await accountStore(made.store).replaceLayout('u1', ID, 'Desk Helper', edit);
    expect(replaced).toMatchObject({ ok: false, error: { reason } });
    expect(made.kept).toEqual([]);
    expect(mocks.blobs).toEqual([]);
    expect(mocks.entries).toEqual([]);
  });

  it('says to wait when the store still serves the body from before the last write', async () => {
    mocks.stale = true;
    const replaced = await accountStore(versions().store).replaceLayout(
      'u1',
      ID,
      'Desk Helper',
      edit
    );
    expect(replaced).toEqual({
      ok: false,
      error: {
        reason: 'changed',
        message:
          'The store still serves the layout from before its last change. Wait one minute, then call the tool again.',
      },
    });
  });

  it('lets the index take up a blob that is ahead of it with no writer left, then writes', async () => {
    mocks.stored = { layout: planned, modifiedAt: 5001, schemaVersion: 5 };
    mocks.blobAge = 61_000;
    mocks.index = [
      { modifiedAt: 5000, sizeBytes: 10 },
      { modifiedAt: 5000, sizeBytes: 10 },
      { modifiedAt: 5001, sizeBytes: 77 },
    ];
    const made = versions();
    const replaced = await accountStore(made.store).replaceLayout('u1', ID, 'Desk Helper', edit);
    expect(replaced.ok).toBe(true);
    expect(mocks.steps).toEqual(['index', 'copy', 'blob', 'index', 'confirm']);
    expect(mocks.entries[0].entry).toEqual({ modifiedAt: 5001, sizeBytes: 77 });
  });

  it('refuses an id that is not a layout id before any read', async () => {
    const replaced = await accountStore(versions().store).replaceLayout(
      'u1',
      '../x',
      'Desk Helper',
      edit
    );
    expect(replaced).toMatchObject({ ok: false, error: { reason: 'gone' } });
  });

  it('gives the refusal of the caller in its own words, and keeps no copy', async () => {
    const made = versions();
    const replaced = await accountStore(made.store).replaceLayout('u1', ID, 'Desk Helper', () =>
      err('The app refuses change 1.')
    );
    expect(replaced).toEqual({
      ok: false,
      error: { reason: 'refused', message: 'The app refuses change 1.' },
    });
    expect(made.kept).toEqual([]);
    expect(mocks.blobs).toEqual([]);
  });

  it('refuses a layout that the sync store would refuse', async () => {
    const made = versions();
    const replaced = await accountStore(made.store).replaceLayout('u1', ID, 'Desk Helper', () =>
      ok({ payload: { name: 'x' }, name: 'x', report: null })
    );
    expect(replaced).toMatchObject({ ok: false, error: { reason: 'invalid' } });
    expect(made.kept).toEqual([]);
    expect(mocks.blobs).toEqual([]);
  });

  it('writes nothing when the server cannot keep the copy first', async () => {
    const replaced = await accountStore(versions(true).store).replaceLayout(
      'u1',
      ID,
      'Desk Helper',
      edit
    );
    expect(replaced).toMatchObject({ ok: false, error: { reason: 'invalid' } });
    expect(mocks.blobs).toEqual([]);
    expect(mocks.entries).toEqual([]);
  });

  it('writes nothing over a blob that another writer replaced after the read, and drops its copy', async () => {
    mocks.raced = true;
    const made = versions();
    const replaced = await accountStore(made.store).replaceLayout('u1', ID, 'Desk Helper', edit);
    expect(replaced).toMatchObject({ ok: false, error: { reason: 'changed' } });
    expect(mocks.blobs).toEqual([]);
    expect(mocks.entries).toEqual([]);
    expect(made.dropped).toEqual([['u1', VERSION_ID]]);
    expect(made.confirmed).toEqual([]);
  });

  it('confirms the copy of a write that happened, also when the index write fails', async () => {
    mocks.down = 'index';
    const made = versions();
    await expect(
      accountStore(made.store).replaceLayout('u1', ID, 'Desk Helper', edit)
    ).rejects.toThrow('redis down');
    expect(mocks.blobs).toHaveLength(1);
    expect(made.confirmed).toEqual([['u1', VERSION_ID]]);
    expect(made.dropped).toEqual([]);
  });

  it('leaves the copy as pending when the put fails with no answer', async () => {
    mocks.down = 'blob';
    const made = versions();
    await expect(
      accountStore(made.store).replaceLayout('u1', ID, 'Desk Helper', edit)
    ).rejects.toThrow('blob down');
    expect(made.kept).toHaveLength(1);
    expect(made.confirmed).toEqual([]);
    expect(made.dropped).toEqual([]);
  });

  it.each([
    ['wrote', { modifiedAt: 9_999_999_999_999, sizeBytes: 10 }],
    ['deleted', { modifiedAt: 5000, sizeBytes: 10, deletedAt: 9_999_999_999_999 }],
  ])('leaves the index entry of a device that %s the layout after the write', async (_n, now) => {
    mocks.index = [{ modifiedAt: 5000, sizeBytes: 10 }, now];
    const replaced = await accountStore(versions().store).replaceLayout(
      'u1',
      ID,
      'Desk Helper',
      edit
    );
    expect(replaced.ok).toBe(true);
    expect(mocks.blobs).toHaveLength(1);
    expect(mocks.entries).toEqual([]);
  });

  describe('deleteLayout', () => {
    const remove = (made: ReturnType<typeof versions>, id = ID) =>
      accountStore(made.store).deleteLayout('u1', id, 'Desk Helper');

    it('keeps a copy of the layout, deletes the blob that it read, and leaves a tombstone', async () => {
      const made = versions();
      const before = Date.now();
      const deleted = await remove(made);
      if (!deleted.ok) throw new Error(deleted.error.message);
      expect(mocks.steps).toEqual(['copy', 'delete', 'index', 'confirm']);
      expect(made.kept).toEqual([
        [
          'u1',
          { kind: 'layout', itemId: ID, name: 'Bench drawer', cause: 'delete', by: 'Desk Helper' },
          mocks.stored,
        ],
      ]);
      expect(mocks.deleted).toEqual([`users/u1/layouts/${ID}.json`]);
      expect(mocks.entries).toEqual([
        { userId: 'u1', kind: 'layouts', id: ID, entry: { deletedAt: deleted.value.modifiedAt } },
      ]);
      expect(deleted.value.modifiedAt).toBeGreaterThanOrEqual(before);
      expect(deleted.value).toMatchObject({
        id: ID,
        versionId: VERSION_ID,
        report: { name: 'Bench drawer' },
      });
      expect(mocks.limited).toEqual(['u1 sync.write']);
    });

    it('sorts the deletion after a stored copy from a device clock that runs ahead', async () => {
      const ahead = Date.now() + 86_400_000;
      mocks.index = [{ modifiedAt: ahead, sizeBytes: 10 }];
      mocks.stored = { layout: planned, modifiedAt: ahead, schemaVersion: 3 };
      const deleted = await remove(versions());
      if (!deleted.ok) throw new Error(deleted.error.message);
      expect(deleted.value.modifiedAt).toBe(ahead + 1);
    });

    it.each([
      ['a layout that is deleted', [{ modifiedAt: 6000, sizeBytes: 0, deletedAt: 6000 }], ID],
      ['a layout that the account does not have', [null], ID],
      ['an id that is no layout id', [{ modifiedAt: 5000, sizeBytes: 10 }], '../u2/layouts/x'],
    ])('deletes nothing for %s, and keeps no copy', async (_name, index, id) => {
      mocks.index = index;
      const made = versions();
      expect(await remove(made, id)).toMatchObject({ ok: false, error: { reason: 'gone' } });
      expect(made.kept).toEqual([]);
      expect(mocks.deleted).toEqual([]);
      expect(mocks.entries).toEqual([]);
    });

    it('deletes nothing while the index entry of a device write is not there yet', async () => {
      mocks.stored = { layout: planned, modifiedAt: 5500, schemaVersion: 3 };
      const made = versions();
      expect(await remove(made)).toMatchObject({ ok: false, error: { reason: 'changed' } });
      expect(made.kept).toEqual([]);
      expect(mocks.deleted).toEqual([]);
    });

    it('deletes no blob that a device replaced after the read, and drops its copy', async () => {
      mocks.raced = true;
      const made = versions();
      expect(await remove(made)).toMatchObject({ ok: false, error: { reason: 'changed' } });
      expect(made.dropped).toEqual([['u1', VERSION_ID]]);
      expect(made.confirmed).toEqual([]);
      expect(mocks.deleted).toEqual([]);
      expect(mocks.entries).toEqual([]);
    });

    it('leaves the index entry of a device that wrote after the delete, and keeps the copy', async () => {
      mocks.index = [
        { modifiedAt: 5000, sizeBytes: 10 },
        { modifiedAt: 7000, sizeBytes: 12 },
      ];
      const made = versions();
      expect((await remove(made)).ok).toBe(true);
      expect(mocks.entries).toEqual([]);
      expect(made.confirmed).toEqual([['u1', VERSION_ID]]);
      expect(made.back).toEqual([['u1', ID]]);
      expect(made.bounds).toEqual([9]);
    });

    it('keeps the room of the copy when a device deleted the layout after the delete', async () => {
      mocks.index = [
        { modifiedAt: 5000, sizeBytes: 10 },
        { modifiedAt: 7000, sizeBytes: 0, deletedAt: 7000 },
      ];
      const made = versions();
      expect((await remove(made)).ok).toBe(true);
      expect(mocks.entries).toEqual([]);
      expect(made.confirmed).toEqual([['u1', VERSION_ID]]);
      expect(made.back).toEqual([]);
    });

    it('refuses the only layout of the account, and keeps no copy', async () => {
      mocks.live = 1;
      const made = versions();
      expect(await remove(made)).toEqual({
        ok: false,
        error: {
          reason: 'refused',
          message: 'This is the only layout in the account, and the app keeps one at least.',
        },
      });
      expect(made.kept).toEqual([]);
      expect(mocks.deleted).toEqual([]);
      expect(mocks.entries).toEqual([]);
    });

    it('deletes nothing when the server cannot keep the copy first', async () => {
      const made = versions(true);
      expect(await remove(made)).toMatchObject({ ok: false, error: { reason: 'invalid' } });
      expect(mocks.deleted).toEqual([]);
      expect(mocks.entries).toEqual([]);
    });

    it('confirms the copy of a delete that happened, also when the index write fails', async () => {
      mocks.down = 'index';
      const made = versions();
      await expect(remove(made)).rejects.toThrow('redis down');
      expect(mocks.deleted).toHaveLength(1);
      expect(made.confirmed).toEqual([['u1', VERSION_ID]]);
      expect(made.dropped).toEqual([]);
    });

    it('leaves the copy as pending when the delete fails with no answer', async () => {
      mocks.down = 'blob';
      const made = versions();
      await expect(remove(made)).rejects.toThrow('blob down');
      expect(made.confirmed).toEqual([]);
      expect(made.dropped).toEqual([]);
    });
  });

  describe('restoreVersion', () => {
    const FROM = 'ffffffff-2222-3333-4444-555555555555';
    const older = { ...planned, name: 'Bench drawer, before' };
    const copy = (over: Partial<KeptVersion> = {}, envelope?: unknown): KeptCopy => ({
      version: {
        id: FROM,
        kind: 'layout',
        itemId: ID,
        name: 'Bench drawer, before',
        cause: 'change',
        by: 'Desk Helper',
        createdAt: 4000,
        bytes: 1,
        ...over,
      },
      envelope: envelope ?? { layout: older, modifiedAt: 4000, schemaVersion: 2 },
    });
    const restore = (made: ReturnType<typeof versions>) =>
      accountStore(made.store).restoreVersion('u1', FROM, 'Other Helper');

    it('writes the layout of the version, with its schema version, over the blob that it read', async () => {
      const made = versions(false, copy());
      const before = Date.now();
      const restored = await restore(made);
      if (!restored.ok) throw new Error(restored.error.message);

      expect(mocks.blobs).toHaveLength(1);
      const { path, value, options } = mocks.blobs[0];
      expect(path).toBe(`users/u1/layouts/${ID}.json`);
      expect(options).toEqual({ ifMatch: '"e1"' });
      expect(value).toMatchObject({ layout: { name: 'Bench drawer, before' }, schemaVersion: 2 });
      expect((value as { modifiedAt: number }).modifiedAt).toBeGreaterThan(5000);
      expect(restored.value).toMatchObject({
        id: ID,
        versionId: VERSION_ID,
        report: { kind: 'layout', name: 'Bench drawer, before', from: { id: FROM } },
      });
      expect(made.back).toEqual([['u1', ID]]);
      expect(made.bounds[0]).toBeGreaterThanOrEqual(before);
      expect(made.bounds[0]).toBeLessThanOrEqual(restored.value.modifiedAt);
    });

    it('keeps the layout from before the restore as a version, under its own name', async () => {
      const made = versions(false, copy());
      await restore(made);
      expect(made.kept).toEqual([
        [
          'u1',
          {
            kind: 'layout',
            itemId: ID,
            name: 'Bench drawer',
            cause: 'restore',
            by: 'Other Helper',
          },
          mocks.stored,
        ],
      ]);
      expect(made.confirmed).toEqual([['u1', VERSION_ID]]);
    });

    it('writes nothing when the layout is as the version has it', async () => {
      const made = versions(
        false,
        copy({}, { layout: planned, modifiedAt: 4000, schemaVersion: 3 })
      );
      expect(await restore(made)).toEqual({
        ok: false,
        error: {
          reason: 'refused',
          message: 'The layout is as this version has it already.',
          detail: 'same',
        },
      });
      expect(made.kept).toEqual([]);
      expect(mocks.blobs).toEqual([]);
    });

    it.each([
      [null, 'gone', 'The account keeps no version with this id. list_versions gives the ids.'],
      ['unavailable' as const, 'unavailable', 'The account is not available at this time.'],
      [copy({ kind: 'design' }), 'invalid', 'The server cannot read this version.'],
      [
        copy({}, { design: { name: 'Screw bin' }, modifiedAt: 4000, schemaVersion: 2 }),
        'invalid',
        'The server cannot read this version.',
      ],
      [copy({}, 'not an envelope'), 'invalid', 'The server cannot read this version.'],
    ])('refuses a version that it cannot restore (%#)', async (read, reason, message) => {
      const made = versions(false, read);
      expect(await restore(made)).toEqual({ ok: false, error: { reason, message } });
      expect(made.kept).toEqual([]);
      expect(mocks.blobs).toEqual([]);
    });

    describe('of a deleted item', () => {
      const AHEAD = Date.now() + 86_400_000;
      const tombstoned = { modifiedAt: AHEAD, sizeBytes: 0, deletedAt: AHEAD };

      beforeEach(() => {
        mocks.stored = null;
      });

      it.each([
        ['a deleted layout', tombstoned],
        ['a layout with no index entry', null],
      ])('brings %s back as a new blob, and keeps no copy', async (_name, entry) => {
        mocks.index = [entry];
        const made = versions(false, copy({ cause: 'delete' }));
        const restored = await restore(made);
        if (!restored.ok) throw new Error(restored.error.message);
        expect(restored.value.versionId).toBeUndefined();
        expect(restored.value.report).toMatchObject({ kind: 'layout', name: older.name });
        expect(made.kept).toEqual([]);
        expect(made.back).toEqual([['u1', ID]]);
        expect(mocks.steps).toEqual(['blob', 'index']);
        expect(mocks.blobs).toHaveLength(1);
        expect(mocks.blobs[0].path).toBe(`users/u1/layouts/${ID}.json`);
        expect(mocks.blobs[0].options).toBeUndefined();
        expect(mocks.blobs[0].value).toMatchObject({
          layout: { name: older.name },
          schemaVersion: 2,
          modifiedAt: restored.value.modifiedAt,
        });
        expect(mocks.entries).toEqual([
          {
            userId: 'u1',
            kind: 'layouts',
            id: ID,
            entry: { modifiedAt: restored.value.modifiedAt, sizeBytes: expect.any(Number) },
          },
        ]);
        expect(mocks.quota[0]).toEqual([
          'u1',
          'layouts',
          { op: 'put', sizeBytes: expect.any(Number), replacingId: ID },
        ]);
      });

      it('sorts after a deletion from a clock that runs ahead', async () => {
        mocks.index = [tombstoned];
        const restored = await restore(versions(false, copy()));
        if (!restored.ok) throw new Error(restored.error.message);
        expect(restored.value.modifiedAt).toBe(AHEAD + 1);
      });

      it('writes nothing over a blob that a device put in the place of the item', async () => {
        mocks.index = [tombstoned];
        mocks.present = true;
        expect(await restore(versions(false, copy()))).toMatchObject({
          ok: false,
          error: { reason: 'changed' },
        });
        expect(mocks.blobs).toEqual([]);
        expect(mocks.entries).toEqual([]);
      });

      it('asks for one more call when a device puts its blob there before this put', async () => {
        mocks.index = [tombstoned];
        mocks.putRaced = true;
        const made = versions(false, copy({ cause: 'delete' }));
        expect(await restore(made)).toMatchObject({ ok: false, error: { reason: 'changed' } });
        expect(mocks.entries).toEqual([]);
        expect(made.back).toEqual([]);
      });

      it('fails as the store failed when the put fails and no blob is there', async () => {
        mocks.index = [tombstoned];
        mocks.down = 'blob';
        await expect(restore(versions(false, copy({ cause: 'delete' })))).rejects.toThrow(
          'blob down'
        );
        expect(mocks.entries).toEqual([]);
      });

      it('lets the index take up a blob with no writer left, and asks for one more call', async () => {
        mocks.index = [tombstoned];
        mocks.present = true;
        mocks.presentAt = AHEAD + 7;
        mocks.blobAge = 61_000;
        const made = versions(false, copy());
        expect(await restore(made)).toMatchObject({
          ok: false,
          error: { reason: 'changed' },
        });
        expect(made.back).toEqual([['u1', ID]]);
        expect(mocks.blobs).toEqual([]);
        expect(mocks.entries).toEqual([
          {
            userId: 'u1',
            kind: 'layouts',
            id: ID,
            entry: { modifiedAt: AHEAD + 7, sizeBytes: 77 },
          },
        ]);
      });

      it('brings nothing back for an account that is gone', async () => {
        mocks.index = [tombstoned];
        mocks.account = false;
        expect(await restore(versions(false, copy()))).toMatchObject({
          ok: false,
          error: { reason: 'unavailable' },
        });
        expect(mocks.blobs).toEqual([]);
      });

      it('takes the item back when the account is deleted during the restore', async () => {
        mocks.index = [null];
        deleteAccountAfterPut();
        expect(await restore(versions(false, copy()))).toEqual({
          ok: false,
          error: { reason: 'unavailable', message: 'The account is not there.' },
        });
        expect(mocks.blobs).toHaveLength(1);
        expect(mocks.deleted).toEqual([`users/u1/layouts/${ID}.json`]);
        expect(mocks.unlisted).toEqual([`users:u1:index:layouts ${ID}`, 'users:u1:indexUpdatedAt']);
      });

      it('leaves the index entry of a device that wrote during the call', async () => {
        mocks.index = [tombstoned, { modifiedAt: AHEAD + 5, sizeBytes: 10 }];
        const restored = await restore(versions(false, copy()));
        expect(restored.ok).toBe(true);
        expect(mocks.entries).toEqual([]);
      });

      it.each([
        ['a full account', () => (mocks.full = true), 'quota'],
        ['a limited account', () => (mocks.allowed = false), 'rate'],
        [
          'a model that the account does not hold',
          () => (mocks.unheld = ['a'.repeat(64)]),
          'invalid',
        ],
      ])('writes nothing for %s', async (_name, arrange, reason) => {
        mocks.index = [tombstoned];
        arrange();
        expect(await restore(versions(false, copy()))).toMatchObject({
          ok: false,
          error: { reason },
        });
        expect(mocks.blobs).toEqual([]);
      });

      it('brings a deleted bin design back with its settings', async () => {
        mocks.index = [tombstoned];
        const params = await validParams();
        const kept = { name: 'Screw bin', params, tags: ['M3'] };
        const made = versions(
          false,
          copy(
            { kind: 'design', itemId: 'design_1765000000000_abc123', name: 'Screw bin' },
            { design: kept, modifiedAt: 4000, schemaVersion: 2 }
          )
        );
        const restored = await restore(made);
        if (!restored.ok) throw new Error(restored.error.message);
        expect(mocks.blobs[0].path).toBe('users/u1/designs/design_1765000000000_abc123.json');
        expect(mocks.blobs[0].value).toMatchObject({ design: { name: 'Screw bin', tags: ['M3'] } });
        expect(restored.value.report).toMatchObject({ kind: 'design', name: 'Screw bin' });
      });
    });

    it.each([
      [
        'that a device deleted during the restore',
        [
          { modifiedAt: 5000, sizeBytes: 10 },
          { modifiedAt: 6000, sizeBytes: 0, deletedAt: 6000 },
        ],
      ],
      ['whose blob is gone under a live entry', [{ modifiedAt: 5000, sizeBytes: 10 }]],
    ])('brings back a layout %s, as a new blob', async (_name, index) => {
      mocks.index = index;
      mocks.stored = null;
      const made = versions(false, copy());
      const restored = await restore(made);
      if (!restored.ok) throw new Error(restored.error.message);
      expect(restored.value.versionId).toBeUndefined();
      expect(made.kept).toEqual([]);
      expect(mocks.steps).toEqual(['blob', 'index']);
      expect(mocks.blobs[0].value).toMatchObject({ layout: { name: older.name } });
      expect(restored.value.modifiedAt).toBeGreaterThan(index.at(-1)?.modifiedAt ?? 0);
    });

    it('refuses a layout of a version that the sync store refuses now', async () => {
      const made = versions(false, copy({}, { layout: { name: 'No drawer' }, modifiedAt: 4000 }));
      expect(await restore(made)).toMatchObject({ ok: false, error: { reason: 'invalid' } });
      expect(made.kept).toEqual([]);
      expect(mocks.blobs).toEqual([]);
    });

    describe('of a bin design', () => {
      let params: Record<string, unknown>;
      const design = (over: object = {}) =>
        copy(
          { kind: 'design', name: 'Screw bin' },
          {
            design: { name: 'Screw bin', params, tags: ['M3'], ...over },
            modifiedAt: 4000,
            schemaVersion: 1,
          }
        );

      beforeEach(async () => {
        params = await validParams();
        mocks.stored = {
          design: { name: 'M3 screw bin', params, tags: [] },
          modifiedAt: 5000,
          schemaVersion: 2,
        };
      });

      it('puts back the name and the tags, with the schema version of the version', async () => {
        const made = versions(false, design());
        const restored = await restore(made);
        if (!restored.ok) throw new Error(restored.error.message);
        expect(mocks.blobs).toHaveLength(1);
        expect(mocks.blobs[0].path).toBe(`users/u1/designs/${ID}.json`);
        expect(mocks.blobs[0].value).toMatchObject({
          design: { name: 'Screw bin', tags: ['M3'] },
          schemaVersion: 1,
        });
        expect(made.kept[0][1]).toEqual({
          kind: 'design',
          itemId: ID,
          name: 'M3 screw bin',
          cause: 'restore',
          by: 'Other Helper',
        });
        expect(restored.value.report).toMatchObject({ kind: 'design', name: 'Screw bin' });
      });

      it('refuses when the settings of the design changed after the version', async () => {
        const made = versions(false, design({ params: { ...params, width: 3 } }));
        const restored = await restore(made);
        expect(restored).toMatchObject({
          ok: false,
          error: { reason: 'refused', detail: 'settings' },
        });
        if (!restored.ok) expect(restored.error.message).toContain('rename_item or tag_design');
        expect(made.kept).toEqual([]);
        expect(mocks.blobs).toEqual([]);
      });

      it('refuses when a field beside the name and the tags changed after the version', async () => {
        const made = versions(false, design({ publishedId: 'bbbbbbbbbbbb' }));
        expect(await restore(made)).toMatchObject({ ok: false, error: { reason: 'refused' } });
        expect(mocks.blobs).toEqual([]);
      });
    });

    it('drops its copy when a device wrote during the restore', async () => {
      mocks.raced = true;
      const made = versions(false, copy());
      expect(await restore(made)).toMatchObject({ ok: false, error: { reason: 'changed' } });
      expect(made.dropped).toEqual([['u1', VERSION_ID]]);
    });
  });
});
