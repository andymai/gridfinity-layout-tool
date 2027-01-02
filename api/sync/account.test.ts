/**
 * Tests for /api/sync/account DELETE — the cascading account-deletion
 * endpoint. The most important property to verify is idempotency: the
 * same request repeated after partial failure must produce the same
 * end-state without throwing.
 */

import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import type * as VercelBlob from '@vercel/blob';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type * as BlobStore from '../_lib/blobStore';
import type * as Session from '../_lib/session';
import { communityDesignBlobPath } from '../_lib/communityStore';
import type { CommunityDesignRecord } from '../_lib/communityStore';
import { getQuotaCaps } from '../_lib/quota';
import { coverScripts } from '../_lib/testing/coverScripts';
import { getSessionCookieName } from '../_lib/cookies';
import {
  accountDeletionKey,
  sessionKey,
  SYNC_ITEM_KINDS,
  syncItemBlobPath,
  userIndexKey,
} from '../_lib/redisKeys';

let redisStore: Map<string, string>;
let redisHashes: Map<string, Map<string, string>>;
let redisSets: Map<string, Set<string>>;
let redisZsets: Map<string, Map<string, number>>;
let blobStore: Map<string, unknown>;

const mockRedis = {
  get: vi.fn(async (k: string) => redisStore.get(k) ?? null),
  set: vi.fn(async (k: string, v: string) => {
    redisStore.set(k, v);
    return 'OK';
  }),
  del: vi.fn(async (...keys: string[]) => {
    let count = 0;
    for (const k of keys) {
      if (redisStore.delete(k)) count++;
      if (redisHashes.delete(k)) count++;
      if (redisSets.delete(k)) count++;
      if (redisZsets.delete(k)) count++;
    }
    return count;
  }),
  smembers: vi.fn(async (k: string) => Array.from(redisSets.get(k) ?? [])),
  sadd: vi.fn(async (k: string, m: string) => {
    const s = redisSets.get(k) ?? new Set<string>();
    s.add(m);
    redisSets.set(k, s);
    return 1;
  }),
  srem: vi.fn(async (k: string, ...members: string[]) => {
    const s = redisSets.get(k);
    if (!s) return 0;
    let count = 0;
    for (const m of members) {
      if (s.delete(m)) count++;
    }
    if (s.size === 0) redisSets.delete(k);
    return count;
  }),
  zrem: vi.fn(async (k: string, ...members: string[]) => {
    const z = redisZsets.get(k);
    if (!z) return 0;
    let count = 0;
    for (const m of members) {
      if (z.delete(m)) count++;
    }
    if (z.size === 0) redisZsets.delete(k);
    return count;
  }),
  hexists: vi.fn(async (k: string, f: string) => (redisHashes.get(k)?.has(f) ? 1 : 0)),
  hincrby: vi.fn(async (k: string, f: string, by: number) => {
    const h = redisHashes.get(k) ?? new Map<string, string>();
    const next = Number(h.get(f) ?? '0') + by;
    h.set(f, String(next));
    redisHashes.set(k, h);
    return next;
  }),
  hkeys: vi.fn(async (k: string) => Array.from(redisHashes.get(k)?.keys() ?? [])),
  hscan: vi.fn(async (k: string) => ['0', Array.from(redisHashes.get(k) ?? new Map()).flat()]),
  defineCommand: vi.fn(),
  // Emulates the print count script; communityPrintStore.integration.test.ts runs the real one.
  communityPrintCountSync: vi.fn(
    async (printsKey: string, designKey: string, indexKey: string, designId: string) => {
      const count = redisZsets.get(printsKey)?.size ?? 0;
      if (redisHashes.has(designKey)) {
        redisHashes.get(designKey)?.set('prints', String(count));
        if (redisZsets.get(indexKey)?.has(designId)) {
          redisZsets.get(indexKey)?.set(designId, count);
        }
      }
      return count;
    }
  ),
  // Emulates the removal script; communityRemoval.integration.test.ts runs the real one.
  communityDesignRemove: vi.fn(async (numberOfKeys: number, ...rest: string[]) => {
    const [card, likes, reports, reasons, children, remixIndex, ...references] = rest.slice(
      0,
      numberOfKeys
    );
    const [id, likedPrefix, reportedPrefix, cardPrefix, ...credited] = rest.slice(numberOfKeys);
    const existed = redisHashes.has(card);
    for (const user of redisSets.get(likes) ?? []) await mockRedis.srem(likedPrefix + user, id);
    for (const user of redisSets.get(reports) ?? []) {
      await mockRedis.srem(reportedPrefix + user, id);
    }
    await mockRedis.del(card, likes, reports, reasons, children);
    for (const key of references) {
      await mockRedis.zrem(key, id);
      await mockRedis.srem(key, id);
    }
    for (const creditedId of existed ? credited : []) {
      const creditedCard = redisHashes.get(cardPrefix + creditedId);
      if (!creditedCard) continue;
      const remixes = Math.max(0, Number(creditedCard.get('remixes') ?? '0') - 1);
      creditedCard.set('remixes', String(remixes));
      if (creditedCard.get('status') === 'live') {
        await mockRedis.zadd(remixIndex, remixes, creditedId);
      }
    }
    return existed ? 1 : 0;
  }),
  // Emulate the scripts that end the public view; the two integration suites run the real ones.
  communityDesignWithdraw: vi.fn(async (numberOfKeys: number, ...rest: string[]) => {
    const [card, ...indexes] = rest.slice(0, numberOfKeys);
    redisHashes.get(card)?.set('status', 'removed');
    for (const index of indexes) await mockRedis.zrem(index, rest[numberOfKeys]);
  }),
  communityPrintWithdraw: vi.fn(async (print: string, prints: string, author: string) => {
    redisHashes.get(print)?.set('status', 'removed');
    await mockRedis.zrem(prints, author);
  }),
  communityCoverClear: (card: string, path: string, ...photos: string[]) =>
    coverScripts(mockRedis).communityCoverClear(card, path, ...photos),
  oauthConsume: vi.fn(),
  oauthRevokeAll: vi.fn(async (indexKey: string, prefix: string) => {
    for (const id of redisZsets.get(indexKey)?.keys() ?? []) redisStore.delete(`${prefix}${id}`);
    return redisZsets.delete(indexKey) ? 1 : 0;
  }),
  // Emulates the mesh release script; meshIndex.integration.test.ts runs the real one.
  meshRelease: vi.fn(
    async (meshes: string, _usage: string, holders: string, hash: string, holder: string) => {
      redisHashes.get(meshes)?.delete(hash);
      if (redisHashes.get(meshes)?.size === 0) redisHashes.delete(meshes);
      await mockRedis.srem(holders, holder);
      return redisSets.get(holders)?.size ?? 0;
    }
  ),
  hget: vi.fn(async (k: string, f: string) => redisHashes.get(k)?.get(f) ?? null),
  hdel: vi.fn(async (k: string, ...fields: string[]) => {
    const h = redisHashes.get(k);
    return h ? fields.filter((f) => h.delete(f)).length : 0;
  }),
  hset: vi.fn(async (k: string, f: string | Record<string, string>, v?: string) => {
    const h = redisHashes.get(k) ?? new Map<string, string>();
    if (typeof f === 'object') {
      for (const [field, value] of Object.entries(f)) h.set(field, value);
    } else {
      h.set(f, String(v));
    }
    redisHashes.set(k, h);
    return 1;
  }),
  exists: vi.fn(async (...keys: string[]) => {
    let count = 0;
    for (const k of keys) {
      if (redisHashes.has(k) || redisSets.has(k) || redisZsets.has(k) || redisStore.has(k)) {
        count++;
      }
    }
    return count;
  }),
  zadd: vi.fn(async (k: string, score: number, m: string) => {
    const z = redisZsets.get(k) ?? new Map<string, number>();
    z.set(m, score);
    redisZsets.set(k, z);
    return 1;
  }),
  hgetall: vi.fn(async (k: string) => Object.fromEntries(redisHashes.get(k) ?? new Map())),
  zcard: vi.fn(async (k: string) => redisZsets.get(k)?.size ?? 0),
  zrange: vi.fn(async (k: string) => [...(redisZsets.get(k)?.keys() ?? [])]),
  // The print purge routes its writes through the store helpers, which
  // pipeline. Applying each queued command against the same maps keeps the
  // fake's end-state honest instead of silently no-oping.
  pipeline: vi.fn(() => {
    const queued: (() => Promise<unknown>)[] = [];
    const chain = {
      del: (...keys: string[]) => {
        queued.push(() => mockRedis.del(...keys));
        return chain;
      },
      zrem: (k: string, ...members: string[]) => {
        queued.push(() => mockRedis.zrem(k, ...members));
        return chain;
      },
      srem: (k: string, ...members: string[]) => {
        queued.push(() => mockRedis.srem(k, ...members));
        return chain;
      },
      hset: (k: string, fields: Record<string, string>) => {
        queued.push(() => mockRedis.hset(k, fields));
        return chain;
      },
      // zadd XX: update an existing member's score, never add one.
      zadd: (k: string, ...args: unknown[]) => {
        queued.push(async () => {
          const [flag, score, member] = args as [string, number, string];
          if (flag === 'XX' && !redisZsets.get(k)?.has(member)) return 0;
          return mockRedis.zadd(k, score, member);
        });
        return chain;
      },
      exec: async () => {
        const results: [null, unknown][] = [];
        for (const run of queued) results.push([null, await run()]);
        return results;
      },
    };
    return chain;
  }),
};

vi.mock('../_lib/rateLimit', () => ({
  getRedis: () => mockRedis,
  getClientIP: () => '127.0.0.1',
  checkRateLimit: vi.fn(async () => ({
    allowed: true,
    remaining: 100,
    resetAt: Date.now() + 60_000,
  })),
}));

const SIGNED_IN_AT = Date.now();

vi.mock('../_lib/session', async (importOriginal) => ({
  ...(await importOriginal<typeof Session>()),
  requireSession: vi.fn(async () => ({
    userId: 'user-1',
    provider: 'google',
    createdAt: SIGNED_IN_AT,
    expiresAt: Date.now() + 60_000,
  })),
}));

const deleteBlobMock = vi.fn(async (path: string) => {
  blobStore.delete(path);
});

// Like the store, which can delete the other files of a list when it refuses one.
async function deleteAll(targets: string | string[]): Promise<void> {
  const results = await Promise.allSettled([targets].flat().map((path) => deleteBlobMock(path)));
  const refused = results.find((result) => result.status === 'rejected');
  if (refused) throw refused.reason;
}
const delMock = vi.fn(deleteAll);

const LIST_PAGE = 2;
async function listStored({ prefix, cursor }: { prefix: string; cursor?: string }) {
  const paths = [...blobStore.keys()].filter((path) => path.startsWith(prefix));
  const end = Number(cursor ?? 0) + LIST_PAGE;
  return {
    blobs: paths.slice(end - LIST_PAGE, end).map((pathname) => ({ pathname })),
    hasMore: end < paths.length,
    cursor: String(end),
  };
}
const listMock = vi.fn(listStored);

const forgetLedger = vi.hoisted(() => vi.fn());
vi.mock('../_lib/credits/ledger', () => ({ forgetLedger }));

vi.mock('@vercel/blob', async (importOriginal) => ({
  ...(await importOriginal<typeof VercelBlob>()),
  del: (targets: string | string[]) => delMock(targets),
  list: (options: { prefix: string; cursor?: string }) => listMock(options),
}));

// The pause before a second try.
vi.mock('node:timers/promises', () => ({ setTimeout: async () => undefined }));

const getJsonMock = vi.fn(async (path: string) => blobStore.get(path) ?? null);

vi.mock('../_lib/blobStore', async (importOriginal) => ({
  ...(await importOriginal<typeof BlobStore>()),
  getJson: (path: string) => getJsonMock(path),
}));

interface MockRes {
  _status: number;
  _body: unknown;
  _headers: Record<string, string | string[] | number>;
  _ended: boolean;
  status(code: number): MockRes;
  json(body: unknown): MockRes;
  end(): MockRes;
  setHeader(k: string, v: string | string[] | number): MockRes;
  getHeader(k: string): string | string[] | number | undefined;
}

function makeRes(): MockRes {
  return {
    _status: 0,
    _body: null,
    _headers: {},
    _ended: false,
    status(code) {
      this._status = code;
      return this;
    },
    json(body) {
      this._body = body;
      return this;
    },
    end() {
      this._ended = true;
      return this;
    },
    setHeader(k, v) {
      this._headers[k] = v;
      return this;
    },
    getHeader(k) {
      return this._headers[k];
    },
  };
}

function makeReq(opts: { method?: string; body?: unknown; token?: string } = {}): VercelRequest {
  return {
    method: opts.method ?? 'DELETE',
    query: {},
    body: opts.body,
    headers: {
      'sec-fetch-site': 'same-origin',
      'x-requested-with': 'gflt',
      ...(opts.token === undefined ? {} : { cookie: `${getSessionCookieName()}=${opts.token}` }),
    },
  } as unknown as VercelRequest;
}

function setHash(key: string, fields: Record<string, string>) {
  redisHashes.set(key, new Map(Object.entries(fields)));
}

function setSet(key: string, members: string[]) {
  redisSets.set(key, new Set(members));
}

function setZset(key: string, members: Record<string, number>) {
  redisZsets.set(key, new Map(Object.entries(members)));
}

function seedCommunityDesign(
  id: string,
  authorPublicId: string,
  opts: {
    likes?: string[];
    children?: string[];
    reports?: string[];
    parentId?: string;
  } = {}
) {
  blobStore.set(communityDesignBlobPath(id), {
    id,
    authorPublicId,
    thumbnails: [`https://blob.example/community/thumbs/${id}-1-0.webp`],
    meshUrl: `https://blob.example/community/meshes/${id}-1.glb`,
    lineage:
      opts.parentId === undefined
        ? null
        : {
            parentId: opts.parentId,
            rootId: opts.parentId,
            parentName: 'Parent',
            parentAuthorName: 'Ada',
            rootAuthorName: 'Ada',
          },
  });
  setHash(`community:design:${id}`, { id, likes: String(opts.likes?.length ?? 0), status: 'live' });
  if (opts.likes) setSet(`community:likes:${id}`, opts.likes);
  if (opts.children) setSet(`community:children:${id}`, opts.children);
  if (opts.reports) {
    setSet(`community:reports:${id}`, opts.reports);
    setHash(`community:reportReasons:${id}`, { spam: String(opts.reports.length) });
  }
}

beforeEach(() => {
  redisStore = new Map();
  redisHashes = new Map();
  redisSets = new Map();
  redisZsets = new Map();
  blobStore = new Map();
  vi.clearAllMocks();
  vi.stubEnv('TOKEN_SALT', 'test-salt');
  deleteBlobMock.mockImplementation(async (path: string) => {
    blobStore.delete(path);
  });
  delMock.mockReset().mockImplementation(deleteAll);
  listMock.mockReset().mockImplementation(listStored);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const printPhotoUrl = (designId: string, author: string, kind = ''): string =>
  `https://blob.example/community/prints/${designId}-${author}-secret-2-0${kind}.webp`;

describe('DELETE /api/sync/account', () => {
  it.each([
    ['another account', { userId: 'user-2', signedInAt: SIGNED_IN_AT }],
    ['an earlier session of the account', { userId: 'user-1', signedInAt: SIGNED_IN_AT - 1 }],
  ])('deletes nothing for a request that names %s', async (_, body) => {
    redisStore.set('users:user-1:profile', 'profile');
    setSet('users:user-1:sessions', ['tok-A']);
    redisStore.set('session:tok-A', 'session');
    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq({ body }), res as unknown as VercelResponse);
    expect(res._status).toBe(409);
    expect([...redisStore.keys()].sort()).toEqual(['session:tok-A', 'users:user-1:profile']);
    expect(res._headers).toEqual({});
  });

  it.each([
    ['names the session', { userId: 'user-1', signedInAt: SIGNED_IN_AT }],
    ['names the account alone', { userId: 'user-1' }],
    ['comes from an older version of the app, without a name', undefined],
  ])('deletes the account for a request that %s', async (_, body) => {
    redisStore.set('users:user-1:profile', 'profile');
    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq({ body }), res as unknown as VercelResponse);
    expect(res._status).toBe(204);
    // The mark for the requests that still run ends by itself.
    expect([...redisStore.keys()]).toEqual(['users:user-1:deleting']);
    // A newer sign-in can have its cookie there by the time a named answer arrives.
    expect('Set-Cookie' in res._headers).toBe(body === undefined);
  });

  it('ends each connected assistant of the account', async () => {
    setZset('users:user-1:oauth-grants', { 'grant-a': 1, 'grant-b': 2 });
    redisStore.set('oauth:grant:grant-a', '{}');
    redisStore.set('oauth:grant:grant-b', '{}');
    redisStore.set('oauth:grant:grant-of-another', '{}');

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(204);
    expect(redisStore.has('oauth:grant:grant-a')).toBe(false);
    expect(redisStore.has('oauth:grant:grant-b')).toBe(false);
    expect(redisZsets.has('users:user-1:oauth-grants')).toBe(false);
    expect(redisStore.has('oauth:grant:grant-of-another')).toBe(true);
    expect(mockRedis.oauthRevokeAll).toHaveBeenCalledTimes(2);
  });

  it('cascades to sessions, blobs, and KV keys', async () => {
    setSet('users:user-1:sessions', ['tok-a', 'tok-b']);
    redisStore.set('session:tok-a', 'a');
    redisStore.set('session:tok-b', 'b');
    redisStore.set('users:user-1:profile', '{}');
    redisStore.set('users:user-1:indexUpdatedAt', '12345');
    redisStore.set('users:user-1:tombstoneSweptAt', '12345');
    redisStore.set('users:user-1:tombstoneSweep:folders', '1');
    setHash('users:user-1:index:layouts', { 'lay-1': '{}', 'lay-2': '{}' });
    setHash('users:user-1:index:designs', { 'des-1': '{}' });
    blobStore.set('users/user-1/layouts/lay-1.json', {});
    blobStore.set('users/user-1/layouts/lay-2.json', {});
    blobStore.set('users/user-1/designs/des-1.json', {});

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(204);

    // Sessions deleted.
    expect(redisStore.has('session:tok-a')).toBe(false);
    expect(redisStore.has('session:tok-b')).toBe(false);

    // KV state gone.
    expect(redisStore.has('users:user-1:profile')).toBe(false);
    expect(redisStore.has('users:user-1:indexUpdatedAt')).toBe(false);
    expect([...redisStore.keys()].filter((key) => key.includes('tombstone'))).toEqual([]);
    expect(redisHashes.has('users:user-1:index:layouts')).toBe(false);
    expect(redisHashes.has('users:user-1:index:designs')).toBe(false);
    expect(redisSets.has('users:user-1:sessions')).toBe(false);

    // Blobs gone.
    expect(blobStore.size).toBe(0);

    // Cookie cleared.
    const cookieHeader = res._headers['Set-Cookie'];
    const cookies = Array.isArray(cookieHeader) ? cookieHeader.map(String) : [String(cookieHeader)];
    expect(cookies.some((c) => c.includes('Max-Age=0'))).toBe(true);
  });

  it('ends the session that asks for it, also when the list of sessions does not hold it', async () => {
    setSet('users:user-1:sessions', ['tok-a']);
    redisStore.set(sessionKey('tok-a'), 'a');
    redisStore.set(sessionKey('tok-own'), 'own');
    redisStore.set(sessionKey('tok-of-another'), 'another');

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq({ token: 'tok-own' }), res as unknown as VercelResponse);

    expect(res._status).toBe(204);
    expect([...redisStore.keys()].filter((key) => key.startsWith('session:'))).toEqual([
      sessionKey('tok-of-another'),
    ]);
  });

  it('ends a session that starts while the files go', async () => {
    setSet('users:user-1:sessions', ['tok-a']);
    redisStore.set(sessionKey('tok-a'), 'a');
    listMock.mockImplementationOnce(async (options) => {
      redisStore.set('users:user-1:profile', '{}');
      redisStore.set(sessionKey('tok-new'), 'new');
      await mockRedis.sadd('users:user-1:sessions', 'tok-new');
      return listStored(options);
    });

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(204);
    expect(redisStore.has(sessionKey('tok-new'))).toBe(false);
    expect(redisStore.has('users:user-1:profile')).toBe(false);
    expect(redisSets.has('users:user-1:sessions')).toBe(false);
  });

  it('is marked before the first session ends, for a short time', async () => {
    setSet('users:user-1:sessions', ['tok-a']);
    redisStore.set(sessionKey('tok-a'), 'a');
    const markedWhenGone: boolean[] = [];
    mockRedis.del.mockImplementationOnce(async (...keys: string[]) => {
      markedWhenGone.push(redisStore.has(accountDeletionKey('user-1')));
      for (const key of keys) redisStore.delete(key);
      return keys.length;
    });

    const { default: handler } = await import('./account');
    await handler(makeReq(), makeRes() as unknown as VercelResponse);

    expect(markedWhenGone).toEqual([true]);
    expect(redisStore.has(sessionKey('tok-a'))).toBe(false);
    expect(mockRedis.set).toHaveBeenCalledWith(
      accountDeletionKey('user-1'),
      '1',
      'EX',
      expect.any(Number)
    );
  });

  it('removes the Ask AI credits after the profile, so that no payment can add new ones', async () => {
    redisStore.set('users:user-1:profile', '{}');
    let profileLeft: boolean | null = null;
    forgetLedger.mockImplementationOnce(() => {
      profileLeft = redisStore.has('users:user-1:profile');
    });

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(204);
    expect(forgetLedger).toHaveBeenCalledExactlyOnceWith(mockRedis, 'user-1');
    expect(profileLeft).toBe(false);
  });

  it('releases the Ko-fi link also when the step after the profile fails, and the repeat goes through', async () => {
    vi.stubEnv('TOKEN_SALT', 'test-salt');
    onTestFinished(() => void vi.unstubAllEnvs());
    const { deriveAuthorPublicId } = await import('../_lib/communityIds');
    const donor = 'a'.repeat(32);
    const author = deriveAuthorPublicId('user-1') ?? '';
    const signIn = (): unknown => redisStore.set('users:user-1:profile', '{}');
    signIn();
    redisStore.set('supporters:user:user-1', JSON.stringify({ d: donor }));
    redisStore.set(`supporters:link:${donor}`, 'user-1');
    setSet('supporters:authors', [author, 'another-author']);
    const paysFrom = 'b'.repeat(32);
    redisStore.set(`supporters:payer:${paysFrom}`, 'user-1');
    setSet('users:user-1:kofiPayers', [paysFrom]);
    setHash('supporters:donors', { [donor]: '{"n":"Jo"}' });
    forgetLedger.mockRejectedValueOnce(new Error('redis down'));

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(500);
    expect(redisStore.has('users:user-1:profile')).toBe(false);
    expect(redisStore.has('supporters:user:user-1')).toBe(false);
    expect(redisStore.has(`supporters:link:${donor}`)).toBe(false);
    expect(redisStore.has(`supporters:payer:${paysFrom}`)).toBe(false);
    expect(redisSets.has('users:user-1:kofiPayers')).toBe(false);
    expect([...(redisSets.get('supporters:authors') ?? [])]).toEqual(['another-author']);
    expect(redisHashes.get('supporters:donors')?.get(donor)).toBe('{"n":"Jo"}');

    signIn();
    const repeat = makeRes();
    await handler(makeReq(), repeat as unknown as VercelResponse);
    expect(repeat._status).toBe(204);
    expect(forgetLedger).toHaveBeenCalledTimes(2);
  });

  it('ends a Ko-fi link by hand also when the step before it fails', async () => {
    vi.stubEnv('TOKEN_SALT', 'test-salt');
    onTestFinished(() => void vi.unstubAllEnvs());
    const paysFrom = 'b'.repeat(32);
    redisStore.set('users:user-1:profile', '{}');
    redisStore.set(`supporters:payer:${paysFrom}`, 'user-1');
    setSet('users:user-1:kofiPayers', [paysFrom]);
    // Only the step that takes the name off the wall removes a field there.
    mockRedis.hdel.mockRejectedValueOnce(new Error('redis down'));

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(500);
    expect(redisStore.has(`supporters:payer:${paysFrom}`)).toBe(false);
  });

  it('takes a name that the account put on the wall off after the profile, bound or not', async () => {
    vi.stubEnv('TOKEN_SALT', 'test-salt');
    const { accountDonorId } = await import('../_lib/supporterLink');
    const own = accountDonorId('user-1') ?? '';
    redisStore.set('users:user-1:profile', '{}');
    setHash('supporters:donors', { [own]: '{"n":"Robin"}', other: '{"n":"Jo"}' });
    const profileLeft: boolean[] = [];
    const hdel = mockRedis.hdel.getMockImplementation();
    mockRedis.hdel.mockImplementation(async (k: string, ...fields: string[]) => {
      if (k === 'supporters:donors') profileLeft.push(redisStore.has('users:user-1:profile'));
      return hdel ? hdel(k, ...fields) : 0;
    });

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    mockRedis.hdel.mockImplementation(hdel ?? (async () => 0));
    vi.unstubAllEnvs();

    expect(res._status).toBe(204);
    expect([...(redisHashes.get('supporters:donors')?.keys() ?? [])]).toEqual(['other']);
    expect(profileLeft.at(-1)).toBe(false);
  });

  it('releases a Ko-fi link that a request made after the first release, when the profile is gone', async () => {
    redisStore.set('users:user-1:profile', '{}');
    const del = mockRedis.del.getMockImplementation();
    mockRedis.del.mockImplementation(async (...keys: string[]) => {
      // A request that still saw the profile links the account now.
      if (keys.includes('users:user-1:profile')) {
        redisStore.set('supporters:user:user-1', '{"d":"0123456789abcdef0123456789abcdef"}');
        redisStore.set('supporters:link:0123456789abcdef0123456789abcdef', 'user-1');
      }
      return del ? del(...keys) : 0;
    });

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    mockRedis.del.mockImplementation(del ?? (async () => 0));

    expect(res._status).toBe(204);
    expect(redisStore.has('supporters:user:user-1')).toBe(false);
    expect(redisStore.has('supporters:link:0123456789abcdef0123456789abcdef')).toBe(false);
  });

  it('removes the Ask AI credits also when a later step fails', async () => {
    mockRedis.oauthRevokeAll.mockResolvedValueOnce(0).mockRejectedValueOnce(new Error('down'));

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(500);
    expect(forgetLedger).toHaveBeenCalledExactlyOnceWith(mockRedis, 'user-1');
  });

  it('removes the proposals that assistants sent', async () => {
    setHash('users:user-1:proposals', { p1: '{}' });
    setHash('users:user-2:proposals', { p2: '{}' });
    setSet('users:user-1:sessions', ['tok-a']);
    redisStore.set('session:tok-a', 'a');

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(204);
    expect(redisHashes.has('users:user-1:proposals')).toBe(false);
    expect(redisHashes.has('users:user-2:proposals')).toBe(true);
  });

  it('removes the copies that the server kept before the writes of assistants', async () => {
    setHash('users:user-1:assistant-versions', { v1: '{}', v2: '{}' });
    setHash('users:user-2:assistant-versions', { v3: '{}' });
    redisStore.set('users:user-1:assistant-version:v1', 'copy');
    redisStore.set('users:user-1:assistant-version:v2', 'copy');
    redisStore.set('users:user-2:assistant-version:v3', 'copy');

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(204);
    expect(redisHashes.has('users:user-1:assistant-versions')).toBe(false);
    expect([...redisStore.keys()].filter((key) => key.includes('assistant-version'))).toEqual([
      'users:user-2:assistant-version:v3',
    ]);
    expect(redisHashes.has('users:user-2:assistant-versions')).toBe(true);
  });

  it('leaves every mesh holder set but keeps the shared files', async () => {
    const mine = 'a'.repeat(64);
    const shared = 'b'.repeat(64);
    setHash('users:user-1:meshes', {
      [mine]: JSON.stringify({ sizeBytes: 10, url: 'https://blob.example/meshes/a' }),
      [shared]: JSON.stringify({ sizeBytes: 20, url: 'https://blob.example/meshes/b' }),
    });
    setHash('users:user-1:meshUsage', { bytes: '30', count: '2' });
    setSet(`mesh:holders:${mine}`, ['user:user-1']);
    setSet(`mesh:holders:${shared}`, ['user:user-1', 'user:user-2']);
    setSet('users:user-1:sessions', ['tok-a']);
    redisStore.set('session:tok-a', 'a');
    blobStore.set(`meshes/${mine}`, {});
    blobStore.set(`meshes/${shared}`, {});

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);

    expect(res._status).toBe(204);
    // An upload records its hold only while its session exists, so the
    // release must come after the sessions are gone.
    const sessionDel = mockRedis.del.mock.calls.findIndex((keys) => keys.includes('session:tok-a'));
    expect(mockRedis.del.mock.invocationCallOrder[sessionDel]).toBeLessThan(
      Math.min(...mockRedis.meshRelease.mock.invocationCallOrder)
    );
    expect(redisHashes.has('users:user-1:meshes')).toBe(false);
    expect(redisHashes.has('users:user-1:meshUsage')).toBe(false);
    expect(redisSets.has(`mesh:holders:${mine}`)).toBe(false);
    expect(redisSets.get(`mesh:holders:${shared}`)).toEqual(new Set(['user:user-2']));
    expect(blobStore.has(`meshes/${mine}`)).toBe(true);
    expect(blobStore.has(`meshes/${shared}`)).toBe(true);
  });

  it('is idempotent — replaying after partial failure is safe', async () => {
    // Run the cascade once.
    setSet('users:user-1:sessions', ['tok-a']);
    redisStore.set('session:tok-a', 'a');
    setHash('users:user-1:index:layouts', { 'lay-1': '{}' });
    blobStore.set('users/user-1/layouts/lay-1.json', {});

    const { default: handler } = await import('./account');
    const firstRes = makeRes();
    await handler(makeReq(), firstRes as unknown as VercelResponse);
    expect(firstRes._status).toBe(204);

    // Replay with everything already gone — should still 204.
    const replayRes = makeRes();
    await handler(makeReq(), replayRes as unknown as VercelResponse);
    expect(replayRes._status).toBe(204);
  });

  describe('files that the store refuses to delete', () => {
    async function deleteAccount(): Promise<MockRes> {
      const { default: handler } = await import('./account');
      const res = makeRes();
      await handler(makeReq(), res as unknown as VercelResponse);
      return res;
    }

    function refuse(...refused: string[]): void {
      deleteBlobMock.mockImplementation(async (path: string) => {
        if (refused.includes(path)) throw new Error('refused');
        blobStore.delete(path);
      });
    }

    function acceptAll(): void {
      refuse();
    }

    it('answers an error for a file that stays, and a repeat finds it by its prefix', async () => {
      redisStore.set('users:user-1:profile', '{}');
      setSet('users:user-1:sessions', ['tok-a']);
      redisStore.set('session:tok-a', 'a');
      setHash('users:user-1:index:layouts', { 'lay-1': '{}', 'lay-2': '{}' });
      blobStore.set('users/user-1/layouts/lay-1.json', {});
      blobStore.set('users/user-1/layouts/lay-2.json', {});
      blobStore.set('users/user-10/layouts/lay-9.json', {});
      refuse('users/user-1/layouts/lay-2.json');

      const res = await deleteAccount();

      expect(res._status).toBe(500);
      expect(blobStore.has('users/user-1/layouts/lay-2.json')).toBe(true);
      // The rest is finished, and a new sign-in must not list a deleted layout.
      expect(redisStore.has('session:tok-a')).toBe(false);
      expect(redisStore.has('users:user-1:profile')).toBe(false);
      expect(redisHashes.has('users:user-1:index:layouts')).toBe(false);
      expect(String(res._headers['Set-Cookie'])).toContain('Max-Age=0');

      acceptAll();
      expect((await deleteAccount())._status).toBe(204);
      expect([...blobStore.keys()]).toEqual(['users/user-10/layouts/lay-9.json']);
    });

    it('reports success when a later try deletes the file', async () => {
      setHash('users:user-1:index:layouts', { 'lay-1': '{}' });
      blobStore.set('users/user-1/layouts/lay-1.json', {});
      delMock.mockRejectedValueOnce(new Error('busy')).mockRejectedValueOnce(new Error('busy'));

      expect((await deleteAccount())._status).toBe(204);
      expect(blobStore.size).toBe(0);
    });

    it('deletes files that no index names, over all pages of the list', async () => {
      for (const id of ['a', 'b', 'c', 'd', 'e']) {
        blobStore.set(`users/user-1/designs/${id}.json`, {});
      }
      expect((await deleteAccount())._status).toBe(204);
      expect(blobStore.size).toBe(0);
    });

    it('answers an error when it cannot list what is left', async () => {
      setHash('users:user-1:index:layouts', { 'lay-1': '{}' });
      listMock.mockRejectedValueOnce(new Error('refused'));

      expect((await deleteAccount())._status).toBe(500);
      expect(redisHashes.has('users:user-1:index:layouts')).toBe(false);
    });

    it('deletes a full account in batches of 100, a few at a time', async () => {
      for (const kind of SYNC_ITEM_KINDS) {
        const ids = Array.from({ length: getQuotaCaps(kind).maxCount }, (_, i) => `id-${i}`);
        setHash(userIndexKey('user-1', kind), Object.fromEntries(ids.map((id) => [id, '{}'])));
        for (const id of ids) blobStore.set(syncItemBlobPath('user-1', kind, id), {});
      }
      expect(blobStore.size).toBe(2210);
      let running = 0;
      let mostRunning = 0;
      delMock.mockImplementation(async (targets) => {
        running += 1;
        mostRunning = Math.max(mostRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 1));
        for (const target of [targets].flat()) blobStore.delete(target);
        running -= 1;
      });

      expect((await deleteAccount())._status).toBe(204);

      expect(blobStore.size).toBe(0);
      expect(delMock).toHaveBeenCalledTimes(23);
      expect(Math.max(...delMock.mock.calls.map(([targets]) => targets.length))).toBe(100);
      expect(mostRunning).toBe(4);
    });

    it('keeps a published design until its files are gone, and removes the others', async () => {
      const { deriveAuthorPublicId } = await import('../_lib/communityIds');
      const author = String(deriveAuthorPublicId('user-1'));
      const thumb = 'https://blob.example/community/thumbs/cd-1-1-0.webp';
      for (const id of ['cd-1', 'cd-2']) seedCommunityDesign(id, author);
      setSet('community:published:user-1', ['cd-1', 'cd-2']);
      setSet(`community:author:${author}`, ['cd-1', 'cd-2']);
      setZset('community:index:newest', { 'cd-1': 1, 'cd-2': 2 });
      refuse(thumb);

      expect((await deleteAccount())._status).toBe(500);

      // The record goes last: a repeat reads the credit for a remix there.
      expect(blobStore.has(communityDesignBlobPath('cd-1'))).toBe(true);
      expect(redisHashes.has('community:design:cd-1')).toBe(true);
      expect(redisSets.get('community:published:user-1')).toEqual(new Set(['cd-1']));
      expect(redisSets.get(`community:author:${author}`)).toEqual(new Set(['cd-1']));
      expect(blobStore.has(communityDesignBlobPath('cd-2'))).toBe(false);
      expect(redisHashes.has('community:design:cd-2')).toBe(false);

      acceptAll();
      expect((await deleteAccount())._status).toBe(204);
      expect(deleteBlobMock).toHaveBeenLastCalledWith(communityDesignBlobPath('cd-1'));
      expect(blobStore.size).toBe(0);
      expect(redisHashes.has('community:design:cd-1')).toBe(false);
      expect(redisSets.has('community:published:user-1')).toBe(false);
      expect(redisSets.has(`community:author:${author}`)).toBe(false);
    });

    it('takes a design out of public view before it asks the store for anything', async () => {
      seedCommunityDesign('cd-1', 'author-1');
      setSet('community:published:user-1', ['cd-1']);
      setZset('community:index:newest', { 'cd-1': 1, other: 2 });
      blobStore.set('users/user-1/layouts/lay-1.json', {});
      const seen: unknown[] = [];
      listMock.mockImplementation(async () => {
        seen.push(redisHashes.get('community:design:cd-1')?.get('status'));
        throw new Error('refused');
      });

      expect((await deleteAccount())._status).toBe(500);

      expect(seen[0]).toBe('removed');
      expect(redisHashes.get('community:design:cd-1')?.get('status')).toBe('removed');
      expect([...(redisZsets.get('community:index:newest') ?? [])]).toEqual([['other', 2]]);
      expect(redisSets.get('community:published:user-1')).toEqual(new Set(['cd-1']));
    });

    it('keeps the list of designs when one was published during the deletion', async () => {
      seedCommunityDesign('cd-1', 'author-1');
      setSet('community:published:user-1', ['cd-1']);
      listMock.mockImplementationOnce(async (options) => {
        seedCommunityDesign('cd-2', 'author-1');
        await mockRedis.sadd('community:published:user-1', 'cd-2');
        return listStored(options);
      });

      expect((await deleteAccount())._status).toBe(500);
      expect(redisHashes.has('community:design:cd-1')).toBe(false);
      expect(redisHashes.get('community:design:cd-2')?.get('status')).toBe('removed');
      expect(redisSets.get('community:published:user-1')).toEqual(new Set(['cd-2']));

      expect((await deleteAccount())._status).toBe(204);
      expect(blobStore.size).toBe(0);
      expect(redisHashes.has('community:design:cd-2')).toBe(false);
    });

    it('names each file of a design once, and deletes the files of four designs at a time', async () => {
      const ids = Array.from({ length: 9 }, (_, i) => `cd-${i + 1}`);
      for (const id of ids) {
        seedCommunityDesign(id, 'author-1');
        blobStore.set(`community/thumbs/${id}-1-0.webp`, {});
        blobStore.set(`community/meshes/${id}-1.glb`, {});
      }
      setSet('community:published:user-1', ids);
      let running = 0;
      let mostRunning = 0;
      delMock.mockImplementation(async (targets) => {
        running += 1;
        mostRunning = Math.max(mostRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 1));
        for (const target of [targets].flat()) blobStore.delete(target);
        running -= 1;
      });

      expect((await deleteAccount())._status).toBe(204);

      expect(blobStore.size).toBe(0);
      expect(delMock.mock.calls.flatMap(([targets]) => targets)).toHaveLength(3 * ids.length);
      expect(mostRunning).toBe(4);
    });

    describe('the files that the record of a published design does not name', () => {
      const FILES = ['community/thumbs/cd-1-secret-1-0.webp', 'community/meshes/cd-1-secret-1.glb'];
      const OTHER = 'community/thumbs/cd-10-secret-1-0.webp';

      beforeEach(() => {
        seedCommunityDesign('cd-1', 'author-1');
        setSet('community:published:user-1', ['cd-1']);
        for (const path of [...FILES, OTHER]) blobStore.set(path, {});
      });

      it.each([
        [
          'left by an update that could not delete them',
          () => Promise.resolve(blobStore.get(communityDesignBlobPath('cd-1')) ?? null),
        ],
        ['with a broken record', () => Promise.reject(new Error('not JSON'))],
        ['with a record under the path of an older TOKEN_SALT', () => Promise.resolve(null)],
      ])('go too: %s', async (_case, read) => {
        getJsonMock.mockImplementationOnce(read);

        expect((await deleteAccount())._status).toBe(204);
        expect([...blobStore.keys()]).toEqual([OTHER]);
        expect(redisHashes.has('community:design:cd-1')).toBe(false);
        expect(redisSets.has('community:published:user-1')).toBe(false);
      });

      it('leave alone a file of another design that the record names', async () => {
        const url = `https://blob.example/${OTHER}`;
        blobStore.set(url, {});
        getJsonMock.mockImplementationOnce(async () => ({
          ...(blobStore.get(communityDesignBlobPath('cd-1')) as CommunityDesignRecord),
          meshUrl: url,
        }));

        expect((await deleteAccount())._status).toBe(204);
        expect([...blobStore.keys()]).toEqual([OTHER, url]);
      });

      it('keep the design when they cannot be listed', async () => {
        listMock.mockImplementation(async (options) => {
          if (options.prefix.startsWith('community/')) throw new Error('refused');
          return listStored(options);
        });

        expect((await deleteAccount())._status).toBe(500);
        expect(blobStore.has(communityDesignBlobPath('cd-1'))).toBe(true);
        expect(redisSets.get('community:published:user-1')).toEqual(new Set(['cd-1']));
      });
    });

    it.each([
      ['an empty object', {}],
      ['a picture that is no text', { thumbnails: [null], meshUrl: '' }],
      ['no 3D file field', { thumbnails: [], authorPublicId: 'author-1' }],
      ['no lineage', { thumbnails: [], meshUrl: '', authorPublicId: 'author-1' }],
      [
        'a picture and a 3D file with half an address',
        {
          thumbnails: ['https://'],
          meshUrl: 'https://',
          authorPublicId: 'author-1',
          lineage: null,
        },
      ],
    ])('deletes a design whose record is damaged: %s', async (_, record) => {
      seedCommunityDesign('cd-1', 'author-1');
      setSet('community:published:user-1', ['cd-1']);
      setSet('community:author:author-1', ['cd-1']);
      redisHashes.get('community:design:cd-1')?.set('authorPublicId', 'author-1');
      blobStore.set(communityDesignBlobPath('cd-1'), record);
      blobStore.set('community/thumbs/cd-1-1-0.webp', {});
      setHash('users:user-1:index:layouts', { 'lay-1': '{}' });

      expect((await deleteAccount())._status).toBe(204);
      expect([...blobStore.keys()]).toEqual([]);
      expect(redisHashes.has('community:design:cd-1')).toBe(false);
      expect(redisSets.has('community:author:author-1')).toBe(false);
      expect(redisHashes.has('users:user-1:index:layouts')).toBe(false);
    });

    it('trusts no record that names another design, or its author and parent', async () => {
      seedCommunityDesign('cd-1', 'author-1');
      setSet('community:published:user-1', ['cd-1']);
      setSet('community:author:author-1', ['cd-1']);
      setSet('community:author:author-2', ['cd-1']);
      redisHashes.get('community:design:cd-1')?.set('authorPublicId', 'author-1');
      seedCommunityDesign('cd-2', 'author-2');
      setHash('community:design:parent', { id: 'parent', status: 'live', remixes: '3' });
      setSet('community:children:parent', ['cd-1']);
      Object.assign(blobStore.get(communityDesignBlobPath('cd-1')) as object, {
        id: 'cd-2',
        authorPublicId: 'author-2',
        lineage: { parentId: 'parent', rootId: 'parent' },
      });

      expect((await deleteAccount())._status).toBe(204);
      expect(blobStore.has(communityDesignBlobPath('cd-1'))).toBe(false);
      expect(redisSets.has('community:author:author-1')).toBe(false);
      expect(redisSets.get('community:author:author-2')).toEqual(new Set(['cd-1']));
      expect(redisHashes.get('community:design:parent')?.get('remixes')).toBe('3');
      expect(redisHashes.has('community:design:cd-2')).toBe(true);
    });

    it('deletes a design that has no 3D file', async () => {
      seedCommunityDesign('cd-1', 'author-1');
      Object.assign(blobStore.get(communityDesignBlobPath('cd-1')) as object, { meshUrl: '' });
      setSet('community:published:user-1', ['cd-1']);

      expect((await deleteAccount())._status).toBe(204);
      expect(deleteBlobMock).not.toHaveBeenCalledWith('');
    });

    describe('a print report', () => {
      const DESIGN_KEY = 'community:design:design-a';
      let printKey: string;
      let photo: string;
      let thumb: string;

      beforeEach(async () => {
        const { deriveAuthorPublicId } = await import('../_lib/communityIds');
        const author = String(deriveAuthorPublicId('user-1'));
        printKey = `community:print:design-a:${author}`;
        photo = printPhotoUrl('design-a', author);
        thumb = printPhotoUrl('design-a', author, '-t');
        setHash(printKey, {
          designId: 'design-a',
          authorPublicId: author,
          photos: JSON.stringify([photo]),
          photoThumbs: JSON.stringify([thumb]),
          fitVerdict: 'as-designed',
          status: 'live',
        });
        setZset('community:prints:design-a', { [author]: 1000 });
        setSet('community:printed:user-1', ['design-a']);
        setHash(DESIGN_KEY, {
          id: 'design-a',
          status: 'live',
          coverPhotoUrl: photo,
          coverPhotoThumbUrl: thumb,
        });
        blobStore.set(photo, {});
        blobStore.set(thumb, {});
      });

      it('goes with photos that an edit left behind, and keeps those of other people', async () => {
        const [, , , author] = printKey.split(':');
        const stale = `community/prints/design-a-${author}-secret-1-0.webp`;
        const other = 'community/prints/design-a-someone-secret-1-0.webp';
        blobStore.set(stale, {});
        blobStore.set(other, {});
        listMock.mockImplementation(async (options) => {
          if (options.prefix.startsWith('community/prints/')) throw new Error('refused');
          return listStored(options);
        });

        expect((await deleteAccount())._status).toBe(500);
        expect(redisHashes.has(printKey)).toBe(true);
        expect([...blobStore.keys()]).toEqual([stale, other]);

        listMock.mockImplementation(listStored);
        expect((await deleteAccount())._status).toBe(204);
        expect([...blobStore.keys()]).toEqual([other]);
        expect(redisHashes.has(printKey)).toBe(false);
      });

      async function expectRepeatToFinish(): Promise<void> {
        expect((await deleteAccount())._status).toBe(204);
        expect(blobStore.size).toBe(0);
        expect(redisHashes.has(printKey)).toBe(false);
        expect(redisZsets.has('community:prints:design-a')).toBe(false);
        expect(redisSets.has('community:printed:user-1')).toBe(false);
      }

      it('stays until its photos are gone, but gives up the cover of the design at once', async () => {
        refuse(thumb);

        expect((await deleteAccount())._status).toBe(500);
        expect(redisHashes.has(printKey)).toBe(true);
        expect(redisSets.get('community:printed:user-1')).toEqual(new Set(['design-a']));
        // The store deleted the photo before it refused the other file of the batch.
        expect(blobStore.has(photo)).toBe(false);
        expect(redisHashes.get(DESIGN_KEY)?.get('coverPhotoUrl')).toBe('');
        expect(redisHashes.get(DESIGN_KEY)?.get('coverPhotoThumbUrl')).toBe('');

        acceptAll();
        await expectRepeatToFinish();
      });

      it('gives up a cover that an edit of the report no longer names', async () => {
        const [, , , author] = printKey.split(':');
        const replaced = `community/prints/design-a-${author}-secret-1-0.webp`;
        blobStore.set(replaced, {});
        redisHashes.get(DESIGN_KEY)?.set('coverPhotoUrl', `https://blob.example/${replaced}`);

        expect((await deleteAccount())._status).toBe(204);
        expect(blobStore.has(replaced)).toBe(false);
        expect(redisHashes.get(DESIGN_KEY)?.get('coverPhotoUrl')).toBe('');
        expect(redisHashes.get(DESIGN_KEY)?.get('coverPhotoThumbUrl')).toBe('');
      });

      it('leaves the cover of the design when another person posted that photo', async () => {
        const other = 'https://blob.example/community/prints/design-a-someone-secret-1-0.webp';
        redisHashes.get(DESIGN_KEY)?.set('coverPhotoUrl', other);

        expect((await deleteAccount())._status).toBe(204);
        expect(redisHashes.get(DESIGN_KEY)?.get('coverPhotoUrl')).toBe(other);
      });

      it('is out of public view before the store is asked for anything', async () => {
        setHash('users:user-1:index:layouts', { 'lay-1': '{}' });
        const seen: unknown[] = [];
        delMock.mockImplementationOnce(async (targets) => {
          seen.push(targets, redisHashes.get(printKey)?.get('status'));
          seen.push(redisHashes.get(DESIGN_KEY)?.get('coverPhotoUrl'));
          await deleteAll(targets);
        });

        expect((await deleteAccount())._status).toBe(204);
        expect(seen).toEqual([['users/user-1/layouts/lay-1.json'], 'removed', '']);
      });

      it('leaves the public list at once, and the count of the design with it', async () => {
        refuse(thumb);

        expect((await deleteAccount())._status).toBe(500);
        expect(redisHashes.get(printKey)?.get('status')).toBe('removed');
        expect(redisZsets.has('community:prints:design-a')).toBe(false);
        expect(redisHashes.get(DESIGN_KEY)?.get('prints')).toBe('0');
      });

      it('goes with its files when its record is damaged', async () => {
        const [, , , author] = printKey.split(':');
        const file = `community/prints/design-a-${author}-secret-1-0.webp`;
        blobStore = new Map([[file, {}]]);
        redisHashes.get(printKey)?.set('material', 'no such material');
        listMock.mockImplementation(async (options) => {
          if (options.prefix.startsWith('community/prints/')) throw new Error('refused');
          return listStored(options);
        });

        expect((await deleteAccount())._status).toBe(500);
        expect(redisHashes.has(printKey)).toBe(true);
        expect(redisSets.get('community:printed:user-1')).toEqual(new Set(['design-a']));

        listMock.mockImplementation(listStored);
        await expectRepeatToFinish();
      });

      it('deletes no file of another report that its record names', async () => {
        const other = printPhotoUrl('design-a', 'someone');
        blobStore.set(other, {});
        redisHashes.get(printKey)?.set('photos', JSON.stringify([photo, other]));

        expect((await deleteAccount())._status).toBe(204);
        expect([...blobStore.keys()]).toEqual([other]);
      });

      it('answers an error while no TOKEN_SALT gives its address', async () => {
        vi.stubEnv('TOKEN_SALT', '');

        expect((await deleteAccount())._status).toBe(500);
        expect(redisSets.get('community:printed:user-1')).toEqual(new Set(['design-a']));
      });

      it('answers an error when the report cannot be read, and a repeat deletes it', async () => {
        redisStore.set('users:user-1:profile', '{}');
        mockRedis.hgetall.mockRejectedValueOnce(new Error('Command timed out'));

        expect((await deleteAccount())._status).toBe(500);
        expect(blobStore.has(photo)).toBe(true);
        expect(redisHashes.has(printKey)).toBe(true);
        expect(redisSets.get('community:printed:user-1')).toEqual(new Set(['design-a']));
        expect(redisStore.has('users:user-1:profile')).toBe(false);

        await expectRepeatToFinish();
      });
    });

    it('stops waiting for the store at the deadline, and finishes the rest', async () => {
      const deadline = new AbortController();
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
      onTestFinished(() => timeout.mockRestore());
      redisStore.set('users:user-1:profile', '{}');
      setHash('users:user-1:index:layouts', { 'lay-1': '{}' });
      blobStore.set('users/user-1/layouts/lay-1.json', {});
      seedCommunityDesign('cd-1', 'author-1');
      setSet('community:published:user-1', ['cd-1']);
      delMock.mockImplementation(() => new Promise<void>(() => undefined));

      const answer = deleteAccount();
      await vi.waitFor(() => expect(delMock).toHaveBeenCalled());
      deadline.abort();

      expect((await answer)._status).toBe(500);
      expect(delMock).toHaveBeenCalledTimes(1);
      expect(redisStore.has('users:user-1:profile')).toBe(false);
      expect(redisSets.get('community:published:user-1')).toEqual(new Set(['cd-1']));
    });
  });

  it('removes every community key for a user with published designs and likes', async () => {
    const { deriveAuthorPublicId } = await import('../_lib/communityIds');
    const authorPublicId = deriveAuthorPublicId('user-1');
    expect(authorPublicId).not.toBeNull();
    const authorKey = `community:author:${String(authorPublicId)}`;

    seedCommunityDesign('cd-1', String(authorPublicId), {
      likes: ['user-2', 'user-3'],
      children: ['remix-1'],
    });
    seedCommunityDesign('cd-2', String(authorPublicId), { reports: ['user-4'] });
    setSet('community:published:user-1', ['cd-1', 'cd-2']);
    setSet(authorKey, ['cd-1', 'cd-2']);
    setZset('community:index:newest', { 'cd-1': 1, 'cd-2': 2, 'other-cd': 3 });
    setZset('community:index:remixes', { 'cd-1': 1, 'other-cd': 0 });
    setZset('community:index:likes', { 'cd-1': 2, 'cd-2': 0, 'other-cd': 5 });

    setSet('community:liked:user-1', ['oth-1', 'oth-2', 'oth-3']);
    for (const id of ['oth-1', 'oth-2', 'oth-3']) {
      setHash(`community:design:${id}`, { id, likes: '5', status: 'live' });
      setSet(`community:likes:${id}`, ['user-1', 'user-9']);
    }
    setSet('community:denylist', ['user-1', 'user-5']);

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    // Published-design blobs gone: record via path, assets via stored URLs.
    expect(blobStore.has(communityDesignBlobPath('cd-1'))).toBe(false);
    expect(blobStore.has(communityDesignBlobPath('cd-2'))).toBe(false);
    expect(deleteBlobMock).toHaveBeenCalledWith(
      'https://blob.example/community/thumbs/cd-1-1-0.webp'
    );
    expect(deleteBlobMock).toHaveBeenCalledWith('https://blob.example/community/meshes/cd-1-1.glb');
    expect(deleteBlobMock).toHaveBeenCalledWith(
      'https://blob.example/community/thumbs/cd-2-1-0.webp'
    );
    expect(deleteBlobMock).toHaveBeenCalledWith('https://blob.example/community/meshes/cd-2-1.glb');

    // Per-design keys gone.
    for (const id of ['cd-1', 'cd-2']) {
      expect(redisHashes.has(`community:design:${id}`)).toBe(false);
      expect(redisSets.has(`community:likes:${id}`)).toBe(false);
      expect(redisSets.has(`community:children:${id}`)).toBe(false);
      expect(redisSets.has(`community:reports:${id}`)).toBe(false);
      expect(redisHashes.has(`community:reportReasons:${id}`)).toBe(false);
    }

    // Sort-index memberships removed, other designs untouched.
    for (const sort of ['newest', 'remixes', 'likes']) {
      const zset = redisZsets.get(`community:index:${sort}`);
      expect(zset?.has('cd-1')).toBe(false);
      expect(zset?.has('cd-2')).toBe(false);
      expect(zset?.has('other-cd')).toBe(true);
    }

    // Liked designs: membership removed, counts decremented, other likers kept.
    for (const id of ['oth-1', 'oth-2', 'oth-3']) {
      expect(redisSets.get(`community:likes:${id}`)).toEqual(new Set(['user-9']));
      expect(redisHashes.get(`community:design:${id}`)?.get('likes')).toBe('4');
    }

    // User-scoped keys gone. Deny-list membership survives deletion: the
    // userId is deterministic, so dropping it would let a banned publisher
    // reset the ban by deleting and recreating the account.
    expect(redisSets.has('community:liked:user-1')).toBe(false);
    expect(redisSets.has('community:published:user-1')).toBe(false);
    expect(redisSets.has(authorKey)).toBe(false);
    expect(redisSets.get('community:denylist')).toEqual(new Set(['user-1', 'user-5']));
  });

  it('removes the deleted designs from every liker reverse liked set', async () => {
    const { deriveAuthorPublicId } = await import('../_lib/communityIds');
    const authorPublicId = String(deriveAuthorPublicId('user-1'));
    seedCommunityDesign('cd-1', authorPublicId, { likes: ['user-2', 'user-3'] });
    setSet('community:published:user-1', ['cd-1']);
    setSet('community:liked:user-2', ['cd-1', 'other-cd']);
    setSet('community:liked:user-3', ['cd-1']);

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    expect(redisSets.get('community:liked:user-2')).toEqual(new Set(['other-cd']));
    expect(redisSets.has('community:liked:user-3')).toBe(false);
  });

  it('removes a deleted remix from its parent design children set', async () => {
    const { deriveAuthorPublicId } = await import('../_lib/communityIds');
    const authorPublicId = String(deriveAuthorPublicId('user-1'));
    seedCommunityDesign('remix-1', authorPublicId, { parentId: 'parent-1' });
    setSet('community:published:user-1', ['remix-1']);
    seedCommunityDesign('parent-1', 'other-author', { children: ['remix-1', 'other-remix'] });
    setSet('community:published:user-2', ['parent-1']);

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    expect(redisSets.get('community:children:parent-1')).toEqual(new Set(['other-remix']));
    expect(blobStore.has(communityDesignBlobPath('parent-1'))).toBe(true);
  });

  it('drops its designs from the reverse reported set of everyone who reported them', async () => {
    seedCommunityDesign('cd-1', 'author-1', { reports: ['user-2', 'user-3'] });
    setSet('community:published:user-1', ['cd-1']);
    setSet('community:reported:user-2', ['cd-1', 'other-cd']);
    setSet('community:reported:user-3', ['cd-1']);

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    expect(redisSets.get('community:reported:user-2')).toEqual(new Set(['other-cd']));
    expect(redisSets.has('community:reported:user-3')).toBe(false);
  });

  it.each<[string, (path: string) => void]>([
    ['is gone since an earlier try', (path) => blobStore.delete(path)],
    [
      'lost its lineage',
      (path) => delete (blobStore.get(path) as Partial<CommunityDesignRecord>).lineage,
    ],
    [
      'has half a lineage',
      (path) => Object.assign(blobStore.get(path) as object, { lineage: { parentId: 'parent-1' } }),
    ],
  ])('gives a remix back to its parent when the record %s', async (_, damage) => {
    seedCommunityDesign('remix-1', 'author-1', { parentId: 'parent-1' });
    damage(communityDesignBlobPath('remix-1'));
    redisHashes.get('community:design:remix-1')?.set('parentId', 'parent-1');
    setSet('community:published:user-1', ['remix-1']);
    seedCommunityDesign('parent-1', 'other-author', { children: ['remix-1'] });
    redisHashes.get('community:design:parent-1')?.set('remixes', '1');

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    expect(redisSets.has('community:children:parent-1')).toBe(false);
    expect(redisHashes.get('community:design:parent-1')?.get('remixes')).toBe('0');
  });

  it('brings back no card when a design and the remix of it go together', async () => {
    seedCommunityDesign('cd-1', 'author-1', { children: ['cd-2'] });
    seedCommunityDesign('cd-2', 'author-1', { parentId: 'cd-1' });
    setSet('community:published:user-1', ['cd-1', 'cd-2']);

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    expect(redisHashes.has('community:design:cd-1')).toBe(false);
    expect(redisHashes.has('community:design:cd-2')).toBe(false);
  });

  it('removes the deleted user from every design they reported', async () => {
    seedCommunityDesign('reported-cd', 'other-author', { reports: ['user-1', 'user-9'] });
    setSet('community:published:user-2', ['reported-cd']);
    setSet('community:reported:user-1', ['reported-cd']);

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    expect(redisSets.get('community:reports:reported-cd')).toEqual(new Set(['user-9']));
    expect(redisSets.has('community:reported:user-1')).toBe(false);
  });

  it('leaves other users community data untouched when the user has none', async () => {
    setHash('users:user-1:index:layouts', { 'lay-1': '{}' });
    blobStore.set('users/user-1/layouts/lay-1.json', {});

    seedCommunityDesign('other-cd', 'other-author', { likes: ['user-2'] });
    setSet('community:published:user-2', ['other-cd']);
    setSet('community:author:other-author', ['other-cd']);
    setSet('community:liked:user-2', ['other-cd']);
    setSet('community:denylist', ['user-5']);
    setZset('community:index:newest', { 'other-cd': 1 });

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    expect(blobStore.has(communityDesignBlobPath('other-cd'))).toBe(true);
    expect(redisHashes.get('community:design:other-cd')?.get('likes')).toBe('1');
    expect(redisSets.get('community:likes:other-cd')).toEqual(new Set(['user-2']));
    expect(redisSets.get('community:published:user-2')).toEqual(new Set(['other-cd']));
    expect(redisSets.get('community:author:other-author')).toEqual(new Set(['other-cd']));
    expect(redisSets.get('community:liked:user-2')).toEqual(new Set(['other-cd']));
    expect(redisSets.get('community:denylist')).toEqual(new Set(['user-5']));
    expect(redisZsets.get('community:index:newest')?.has('other-cd')).toBe(true);
    expect(redisHashes.has('users:user-1:index:layouts')).toBe(false);
  });

  it('does not decrement a liked design twice on cascade replay', async () => {
    setSet('community:liked:user-1', ['oth-1']);
    setHash('community:design:oth-1', { id: 'oth-1', likes: '3', status: 'live' });
    setSet('community:likes:oth-1', ['user-1', 'user-9']);
    // Simulate a partial failure: the liked set survived the first run.
    const { default: handler } = await import('./account');

    const firstRes = makeRes();
    await handler(makeReq(), firstRes as unknown as VercelResponse);
    expect(firstRes._status).toBe(204);
    expect(redisHashes.get('community:design:oth-1')?.get('likes')).toBe('2');

    setSet('community:liked:user-1', ['oth-1']);
    const replayRes = makeRes();
    await handler(makeReq(), replayRes as unknown as VercelResponse);
    expect(replayRes._status).toBe(204);
    expect(redisHashes.get('community:design:oth-1')?.get('likes')).toBe('2');
  });

  it('rescores the likes index and clamps at zero on the like decrement (A13)', async () => {
    setSet('community:liked:user-1', ['live-1', 'drift-1']);
    setHash('community:design:live-1', { id: 'live-1', likes: '3', status: 'live' });
    setSet('community:likes:live-1', ['user-1']);
    setZset('community:index:likes', { 'live-1': 3 });
    // Counter already behind the set (drift): the decrement must clamp at 0.
    setHash('community:design:drift-1', { id: 'drift-1', likes: '0', status: 'live' });
    setSet('community:likes:drift-1', ['user-1']);
    setZset('community:index:likes', { 'live-1': 3, 'drift-1': 0 });

    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);

    expect(redisHashes.get('community:design:live-1')?.get('likes')).toBe('2');
    expect(redisZsets.get('community:index:likes')?.get('live-1')).toBe(2);
    // Clamped, never negative, in both the hash and the index.
    expect(redisHashes.get('community:design:drift-1')?.get('likes')).toBe('0');
    expect(redisZsets.get('community:index:likes')?.get('drift-1')).toBe(0);
  });

  it('does not rescore a hidden design into the likes index on account deletion (A13)', async () => {
    setSet('community:liked:user-1', ['hidden-1']);
    setHash('community:design:hidden-1', { id: 'hidden-1', likes: '2', status: 'hidden' });
    setSet('community:likes:hidden-1', ['user-1']);
    // A hidden design is de-indexed; a plain ZADD would resurrect it.
    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(204);
    expect(redisHashes.get('community:design:hidden-1')?.get('likes')).toBe('1');
    expect(redisZsets.get('community:index:likes')?.has('hidden-1')).not.toBe(true);
  });

  // A print report carries the user's display name and their uploaded photos
  // and is served publicly for any still-live design, so the cascade skipping
  // it left the most personally-identifiable content of all in place forever.
  describe('community prints', () => {
    function seedOwnPrint(designId: string, authorPublicId: string): void {
      setHash(`community:print:${designId}:${authorPublicId}`, {
        designId,
        authorPublicId,
        authorName: 'Printer Pat',
        photos: JSON.stringify([printPhotoUrl(designId, authorPublicId)]),
        photoThumbs: JSON.stringify([printPhotoUrl(designId, authorPublicId, '-t')]),
        material: 'pla',
        nozzleMm: '0.4',
        layerHeightMm: '0.2',
        printMinutes: '120',
        filamentGrams: '30',
        printer: 'other',
        printerOther: 'Homebrew',
        fitVerdict: 'as-designed',
        note: '',
        rev: '1',
        createdAt: '1000',
        updatedAt: '1000',
        status: 'live',
      });
      setZset(`community:prints:${designId}`, { [authorPublicId]: 1000 });
      setSet('community:printed:user-1', [designId]);
      setHash(`community:design:${designId}`, { id: designId, status: 'live', prints: '1' });
    }

    async function runCascade(): Promise<void> {
      const { default: handler } = await import('./account');
      const res = makeRes();
      await handler(makeReq(), res as unknown as VercelResponse);
      expect(res._status).toBe(204);
    }

    it('purges the print record, its list membership, and its photo blobs', async () => {
      const { deriveAuthorPublicId } = await import('../_lib/communityIds');
      const author = deriveAuthorPublicId('user-1');
      expect(author).not.toBeNull();
      seedOwnPrint('design-a', String(author));
      const photo = printPhotoUrl('design-a', String(author));
      const thumb = printPhotoUrl('design-a', String(author), '-t');
      blobStore.set(photo, {});
      blobStore.set(thumb, {});

      await runCascade();

      expect(redisHashes.has(`community:print:design-a:${String(author)}`)).toBe(false);
      expect(redisZsets.get('community:prints:design-a')?.size ?? 0).toBe(0);
      expect(redisSets.has('community:printed:user-1')).toBe(false);
      expect(blobStore.has(photo)).toBe(false);
      expect(blobStore.has(thumb)).toBe(false);
    });

    it('resyncs the surviving design print count', async () => {
      const { deriveAuthorPublicId } = await import('../_lib/communityIds');
      seedOwnPrint('design-a', String(deriveAuthorPublicId('user-1')));

      await runCascade();

      expect(redisHashes.get('community:design:design-a')?.get('prints')).toBe('0');
    });

    it('clears a design cover promoted from a deleted print photo', async () => {
      const { deriveAuthorPublicId } = await import('../_lib/communityIds');
      const author = String(deriveAuthorPublicId('user-1'));
      seedOwnPrint('design-a', author);
      redisHashes
        .get('community:design:design-a')
        ?.set('coverPhotoUrl', printPhotoUrl('design-a', author));

      await runCascade();

      expect(redisHashes.get('community:design:design-a')?.get('coverPhotoUrl')).toBe('');
    });

    it('drops the user from every print they reported', async () => {
      setSet('community:printReported:user-1', ['design-b:authorxyz']);
      setSet('community:printReports:design-b:authorxyz', ['user-1', 'user-7']);

      await runCascade();

      expect(redisSets.get('community:printReports:design-b:authorxyz')).toEqual(
        new Set(['user-7'])
      );
      expect(redisSets.has('community:printReported:user-1')).toBe(false);
    });

    // The community cascade removes the card before the prints of the user go.
    it('does not resurrect the card of a design the user published and printed', async () => {
      const { deriveAuthorPublicId } = await import('../_lib/communityIds');
      const author = String(deriveAuthorPublicId('user-1'));
      seedCommunityDesign('own-design', author);
      setSet('community:published:user-1', ['own-design']);
      seedOwnPrint('own-design', author);

      await runCascade();

      expect(redisHashes.has('community:design:own-design')).toBe(false);
    });

    it('still resyncs the count on someone else design', async () => {
      const { deriveAuthorPublicId } = await import('../_lib/communityIds');
      seedOwnPrint('design-a', String(deriveAuthorPublicId('user-1')));
      setSet('community:published:user-2', ['design-a']);

      await runCascade();

      expect(redisHashes.get('community:design:design-a')?.get('prints')).toBe('0');
    });

    // A print is addressed by the SALTED author id. If TOKEN_SALT was rotated,
    // the derived id names keys that never existed, every delete no-ops, and
    // dropping the reverse index would orphan the photos with nothing left
    // pointing at them.
    it('keeps the reverse index when no print could be resolved', async () => {
      setSet('community:printed:user-1', ['design-unresolvable']);

      await runCascade();

      expect(redisSets.get('community:printed:user-1')).toEqual(new Set(['design-unresolvable']));
    });

    it('drops the reverse index once the prints are actually purged', async () => {
      const { deriveAuthorPublicId } = await import('../_lib/communityIds');
      seedOwnPrint('design-a', String(deriveAuthorPublicId('user-1')));

      await runCascade();

      expect(redisSets.has('community:printed:user-1')).toBe(false);
    });

    // Partial success still leaves unreadable records with photos on the CDN,
    // and dropping the reverse index removes the only handle on them.
    it('keeps the reverse index when only some prints resolve', async () => {
      const { deriveAuthorPublicId } = await import('../_lib/communityIds');
      const author = String(deriveAuthorPublicId('user-1'));
      seedOwnPrint('design-a', author);
      // A second indexed design with no readable record under this author id.
      redisSets.get('community:printed:user-1')?.add('design-ghost');

      await runCascade();

      expect(redisSets.get('community:printed:user-1')).toEqual(new Set(['design-ghost']));
    });

    it('leaves another user print untouched', async () => {
      setHash('community:print:design-c:otherauthor', {
        designId: 'design-c',
        authorPublicId: 'otherauthor',
        material: 'pla',
        fitVerdict: 'as-designed',
        status: 'live',
        photos: '[]',
      });
      setZset('community:prints:design-c', { otherauthor: 5 });

      await runCascade();

      expect(redisHashes.has('community:print:design-c:otherauthor')).toBe(true);
      expect(redisZsets.get('community:prints:design-c')?.has('otherauthor')).toBe(true);
    });
  });

  it('returns 405 for non-DELETE methods', async () => {
    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq({ method: 'POST' }), res as unknown as VercelResponse);
    expect(res._status).toBe(405);
  });

  it('returns 429 when rate-limited', async () => {
    const rateLimit = await import('../_lib/rateLimit');
    (rateLimit.checkRateLimit as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() + 60_000,
      retryAfterSeconds: 30,
    });
    const { default: handler } = await import('./account');
    const res = makeRes();
    await handler(makeReq(), res as unknown as VercelResponse);
    expect(res._status).toBe(429);
  });
});
