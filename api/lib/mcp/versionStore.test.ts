import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  redis: true,
  hashes: new Map<string, Map<string, string>>(),
  strings: new Map<string, string>(),
  profiles: new Set<string>(),
  ttls: [] as [string, number][],
  /** The transaction with this number fails, counted from 1 in each test. */
  failedExec: 0,
  execs: 0,
}));

vi.mock('../rateLimit.js', () => ({
  getRedis: () =>
    mocks.redis
      ? {
          hgetall: (key: string) =>
            Promise.resolve(Object.fromEntries(mocks.hashes.get(key) ?? new Map<string, string>())),
          hget: (key: string, field: string) =>
            Promise.resolve(mocks.hashes.get(key)?.get(field) ?? null),
          hkeys: (key: string) => Promise.resolve([...(mocks.hashes.get(key)?.keys() ?? [])]),
          // The commands of a transaction run together at exec, or not at all.
          multi: () => {
            const queued: (() => void)[] = [];
            const chain = {
              del: (...keys: string[]) => {
                queued.push(() => keys.forEach((key) => mocks.strings.delete(key)));
                return chain;
              },
              hdel: (key: string, ...fields: string[]) => {
                queued.push(() => fields.forEach((field) => mocks.hashes.get(key)?.delete(field)));
                return chain;
              },
              exec: () => {
                if (++mocks.execs === mocks.failedExec)
                  return Promise.reject(new Error('redis down'));
                queued.forEach((run) => run());
                return Promise.resolve([]);
              },
            };
            return chain;
          },
          get: (key: string) => Promise.resolve(mocks.strings.get(key) ?? null),
          del: (...keys: string[]) => {
            for (const key of keys) {
              mocks.strings.delete(key);
              mocks.hashes.delete(key);
            }
            return Promise.resolve(keys.length);
          },
          defineCommand: () => undefined,
          // The script in JS. The integration test runs the script itself.
          versionKeep: (
            versions: string,
            profile: string,
            copyKey: string,
            id: string,
            record: string,
            copy: string,
            ttl: number,
            deletedMax: number,
            deletedBytesMax: number,
            bytes: number,
            oldestCounted: number
          ) => {
            if (!mocks.profiles.has(profile)) return Promise.resolve(0);
            const hash = mocks.hashes.get(versions) ?? new Map<string, string>();
            if (deletedMax > 0) {
              const deleted = [...hash.values()]
                .map(
                  (json) =>
                    JSON.parse(json) as {
                      cause: string;
                      restored?: boolean;
                      createdAt: number;
                      bytes: number;
                    }
                )
                .filter(
                  (one) => one.cause === 'delete' && !one.restored && one.createdAt >= oldestCounted
                );
              const held = deleted.reduce((sum, one) => sum + one.bytes, bytes);
              if (deleted.length >= deletedMax || held > deletedBytesMax) {
                return Promise.resolve(-1);
              }
            }
            mocks.strings.set(copyKey, copy);
            hash.set(id, record);
            mocks.hashes.set(versions, hash);
            mocks.ttls.push([copyKey, ttl], [versions, ttl]);
            return Promise.resolve(1);
          },
          versionConfirm: (versions: string, id: string, record: string) => {
            const hash = mocks.hashes.get(versions);
            if (!hash?.has(id)) return Promise.resolve(0);
            hash.set(id, record);
            return Promise.resolve(1);
          },
        }
      : null,
}));

import { getRedis } from '../rateLimit.js';
import { VERSION_LIMITS, dropAccountVersions, redisVersions } from './versionStore.js';
import type { VersionDraft } from './versionStore.js';

const DAY = 24 * 60 * 60 * 1000;
const VERSIONS = 'users:u1:assistant-versions';
const copyKey = (id: string): string => `users:u1:assistant-version:${id}`;

const draft = (name = 'Bench drawer'): VersionDraft => ({
  kind: 'layout',
  itemId: 'aaaaaaaaaaaa',
  name,
  cause: 'change',
  by: 'Desk Helper',
});

const envelope = (text = 'a layout') => ({
  layout: { name: text },
  modifiedAt: 5,
  schemaVersion: 5,
});

async function pending(name?: string, stored: unknown = envelope(name)) {
  const kept = await redisVersions.keep('u1', draft(name), stored);
  if (!kept.ok) throw new Error(kept.error.message);
  return kept.value;
}

/** A copy whose write happened. */
async function keep(name?: string, stored?: unknown) {
  const kept = await pending(name, stored);
  await redisVersions.confirm('u1', kept);
  const { pending: _pending, ...version } = kept;
  return version;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 6));
  mocks.redis = true;
  mocks.hashes.clear();
  mocks.strings.clear();
  mocks.profiles = new Set(['users:u1:profile', 'users:u2:profile']);
  mocks.ttls = [];
  mocks.failedExec = 0;
  mocks.execs = 0;
});
afterEach(() => vi.useRealTimers());

describe('redisVersions', () => {
  it('keeps the copy of an item under the account, and gives it back as it was', async () => {
    const version = await keep();
    expect(version).toMatchObject({ ...draft(), createdAt: Date.UTC(2026, 11, 6) });
    expect(version.bytes).toBeGreaterThan(0);
    expect(await redisVersions.read('u1', version.id)).toEqual({ version, envelope: envelope() });
    const seconds = VERSION_LIMITS.KEPT_DAYS * 86_400;
    expect(mocks.ttls).toEqual([
      [copyKey(version.id), seconds],
      [VERSIONS, seconds],
    ]);
  });

  it('lists the newest first, and only for the account that owns them', async () => {
    const first = await keep('First');
    vi.advanceTimersByTime(1000);
    const second = await keep('Second');
    expect(await redisVersions.list('u1')).toEqual([second, first]);
    expect(await redisVersions.list('u2')).toEqual([]);
    expect(await redisVersions.read('u2', first.id)).toBeNull();
  });

  it('drops a version after its days, with its copy', async () => {
    const old = await keep('Old');
    vi.advanceTimersByTime(VERSION_LIMITS.KEPT_DAYS * DAY + 1000);
    expect(await redisVersions.read('u1', old.id)).toBeNull();
    const fresh = await keep('Fresh');
    expect(await redisVersions.list('u1')).toEqual([fresh]);
    expect([...mocks.strings.keys()]).toEqual([copyKey(fresh.id)]);
  });

  it('keeps the newest versions up to the count limit, and drops the oldest with its copy', async () => {
    const first = await keep('0');
    for (let at = 1; at <= VERSION_LIMITS.KEPT; at++) {
      vi.advanceTimersByTime(1000);
      await keep(String(at));
    }
    const listed = await redisVersions.list('u1');
    expect(listed).toHaveLength(VERSION_LIMITS.KEPT);
    expect(listed?.at(-1)?.name).toBe('1');
    expect(mocks.strings.has(copyKey(first.id))).toBe(false);
    expect(mocks.strings.size).toBe(VERSION_LIMITS.KEPT);
  });

  it('keeps the copies of one account under the bytes limit', async () => {
    // Random text does not compress, so each copy is near its own limit.
    const large = () => envelope(randomBytes(150_000).toString('base64'));
    const most = Math.floor(VERSION_LIMITS.ACCOUNT_BYTES_MAX / VERSION_LIMITS.COPY_BYTES_MAX);
    for (let at = 0; at < most + 8; at++) {
      vi.advanceTimersByTime(1000);
      await keep(String(at), large());
    }
    const listed = (await redisVersions.list('u1')) ?? [];
    const total = listed.reduce((sum, version) => sum + version.bytes, 0);
    expect(total).toBeLessThanOrEqual(VERSION_LIMITS.ACCOUNT_BYTES_MAX);
    expect(listed.length).toBeGreaterThanOrEqual(most);
    expect(listed.length).toBeLessThan(most + 8);
    expect(listed[0].name).toBe(String(most + 7));
  });

  describe('the copy of a deleted item', () => {
    const deleted = (name: string): VersionDraft => ({ ...draft(name), cause: 'delete' });
    const keepDeleted = async (name: string, stored: unknown = envelope(name)) => {
      const kept = await redisVersions.keep('u1', deleted(name), stored);
      if (kept.ok) await redisVersions.confirm('u1', kept.value);
      return kept;
    };

    it('stays when the copies of changes pass the count limit', async () => {
      const gone = await keepDeleted('Deleted drawer');
      if (!gone.ok) throw new Error(gone.error.message);
      for (let at = 0; at < VERSION_LIMITS.KEPT + 2; at++) {
        vi.advanceTimersByTime(1000);
        await keep(String(at));
      }
      const listed = (await redisVersions.list('u1')) ?? [];
      expect(listed).toHaveLength(VERSION_LIMITS.KEPT);
      expect(listed.at(-1)?.id).toBe(gone.value.id);
      expect(listed.at(-2)?.name).toBe('3');
      expect(await redisVersions.read('u1', gone.value.id)).not.toBeNull();
      expect(mocks.strings.size).toBe(VERSION_LIMITS.KEPT);
    });

    it('stays when the copies of changes pass the bytes limit', async () => {
      const gone = await keepDeleted('Deleted drawer');
      if (!gone.ok) throw new Error(gone.error.message);
      const large = () => envelope(randomBytes(150_000).toString('base64'));
      const most = Math.floor(VERSION_LIMITS.ACCOUNT_BYTES_MAX / VERSION_LIMITS.COPY_BYTES_MAX);
      for (let at = 0; at < most + 8; at++) {
        vi.advanceTimersByTime(1000);
        await keep(String(at), large());
      }
      const listed = (await redisVersions.list('u1')) ?? [];
      expect(listed.at(-1)?.id).toBe(gone.value.id);
      expect(listed.reduce((sum, version) => sum + version.bytes, 0)).toBeLessThanOrEqual(
        VERSION_LIMITS.ACCOUNT_BYTES_MAX
      );
    });

    it('is refused past the count of deleted items, and has room again after the days', async () => {
      for (let at = 0; at < VERSION_LIMITS.DELETED_KEPT - 1; at++) {
        expect((await keepDeleted(String(at))).ok).toBe(true);
      }
      // A copy whose delete is in progress takes room also.
      expect((await redisVersions.keep('u1', deleted('Pending'), envelope())).ok).toBe(true);
      const records = mocks.hashes.get(VERSIONS)?.size;
      const refused = await keepDeleted('One more');
      expect(refused).toMatchObject({ ok: false, error: { reason: 'quota' } });
      if (!refused.ok) {
        expect(refused.error.message).toBe(
          'The server keeps the copies of 25 deleted items at most, each for 30 days, and it has no room for one more now. The maker can delete the item in the app.'
        );
      }
      expect(mocks.hashes.get(VERSIONS)?.size).toBe(records);
      expect((await redisVersions.keep('u1', draft('A change'), envelope())).ok).toBe(true);

      vi.advanceTimersByTime(VERSION_LIMITS.KEPT_DAYS * DAY + 1000);
      expect((await keepDeleted('After the days')).ok).toBe(true);
    });

    it('gives its room back when its item is there again', async () => {
      const first = await keepDeleted('Bench drawer');
      if (!first.ok) throw new Error(first.error.message);
      for (let at = 1; at < VERSION_LIMITS.DELETED_KEPT; at++) {
        expect((await keepDeleted(String(at))).ok).toBe(true);
      }
      expect((await keepDeleted('One more')).ok).toBe(false);

      await redisVersions.itemIsBack('u1', first.value.itemId, Date.now());
      const listed = (await redisVersions.list('u1')) ?? [];
      expect(listed.filter((version) => version.restored)).toHaveLength(
        VERSION_LIMITS.DELETED_KEPT
      );
      expect(listed.every((version) => version.cause === 'delete')).toBe(true);
      expect((await keepDeleted('One more')).ok).toBe(true);
    });

    it('keeps the room of a delete that came after the moment the item was back', async () => {
      const older = await keepDeleted('Bench drawer');
      if (!older.ok) throw new Error(older.error.message);
      const back = Date.now();
      vi.advanceTimersByTime(1000);
      const newer = await keepDeleted('Bench drawer');
      if (!newer.ok) throw new Error(newer.error.message);

      await redisVersions.itemIsBack('u1', older.value.itemId, back);
      const restored = ((await redisVersions.list('u1')) ?? [])
        .filter((version) => version.restored)
        .map((version) => version.id);
      expect(restored).toEqual([older.value.id]);
    });

    it('goes before the copy of a deleted item when its own item is there again', async () => {
      const back = await redisVersions.keep(
        'u1',
        { ...deleted('Back'), itemId: 'cccccccccccc' },
        envelope()
      );
      if (!back.ok) throw new Error(back.error.message);
      await redisVersions.confirm('u1', back.value);
      vi.advanceTimersByTime(1000);
      const gone = await keepDeleted('Deleted drawer');
      if (!gone.ok) throw new Error(gone.error.message);
      await redisVersions.itemIsBack('u1', 'cccccccccccc', Date.now());
      for (let at = 0; at < VERSION_LIMITS.KEPT; at++) {
        vi.advanceTimersByTime(1000);
        await keep(String(at));
      }
      const ids = ((await redisVersions.list('u1')) ?? []).map((version) => version.id);
      expect(ids).toContain(gone.value.id);
      expect(ids).not.toContain(back.value.id);
    });

    it('is refused past the bytes of deleted items', async () => {
      const large = () => envelope(randomBytes(150_000).toString('base64'));
      const kept: boolean[] = [];
      for (let at = 0; at < 14; at++) kept.push((await keepDeleted(String(at), large())).ok);
      const held = ((await redisVersions.list('u1')) ?? []).reduce(
        (sum, version) => sum + version.bytes,
        0
      );
      expect(held).toBeLessThanOrEqual(VERSION_LIMITS.DELETED_BYTES_MAX);
      expect(kept.filter(Boolean).length).toBeGreaterThan(5);
      expect(kept.at(-1)).toBe(false);
      expect((await keepDeleted('Small')).ok).toBe(true);
    });
  });

  it.each([1, 2])(
    'removes a record and its copy together or not at all when transaction %i fails, and still keeps the new copy',
    async (failed) => {
      const old = await keep('Old');
      vi.advanceTimersByTime(VERSION_LIMITS.KEPT_DAYS * DAY + 1000);
      mocks.failedExec = failed;
      const fresh = await keep('Fresh');
      // A copy with no record is out of reach of the account deletion.
      expect(mocks.strings.has(copyKey(old.id))).toBe(
        mocks.hashes.get(VERSIONS)?.has(old.id) ?? false
      );
      expect(mocks.strings.has(copyKey(old.id))).toBe(failed === 1);
      expect(await redisVersions.read('u1', fresh.id)).toMatchObject({ version: fresh });

      expect(await redisVersions.list('u1')).toEqual([fresh]);
      expect(mocks.hashes.get(VERSIONS)?.has(old.id)).toBe(false);
      expect(mocks.strings.has(copyKey(old.id))).toBe(false);
    }
  );

  it('keeps the copy for a name that takes more code units than the record holds', async () => {
    // 80 graphemes, the most that a client name has, each with four combining marks.
    const by = 'e\u0301\u0302\u0303\u0304'.repeat(80);
    const kept = await redisVersions.keep('u1', { ...draft('😀'.repeat(150)), by }, envelope());
    if (!kept.ok) throw new Error(kept.error.message);
    expect(kept.value.by).toBe(by.slice(0, 200));
    expect(kept.value.name).toBe('😀'.repeat(100));
    expect(await redisVersions.read('u1', kept.value.id)).toEqual({
      version: kept.value,
      envelope: envelope(),
    });
  });

  it('keeps what the assistant said about its change, cut to what the record holds', async () => {
    const said = await redisVersions.keep('u1', { ...draft(), note: '😀'.repeat(150) }, envelope());
    if (!said.ok) throw new Error(said.error.message);
    expect(said.value.note).toBe('😀'.repeat(100));
    const silent = await redisVersions.keep('u1', draft(), envelope());
    if (!silent.ok) throw new Error(silent.error.message);
    expect(silent.value).not.toHaveProperty('note');
  });

  it('refuses a draft that cannot be a record, and writes nothing', async () => {
    const kept = await redisVersions.keep('u1', { ...draft(), itemId: 'a'.repeat(65) }, envelope());
    expect(kept).toMatchObject({ ok: false, error: { reason: 'invalid' } });
    expect(mocks.strings.size).toBe(0);
    expect(mocks.hashes.size).toBe(0);
  });

  it('refuses an item that is too large to keep, and writes nothing', async () => {
    const kept = await redisVersions.keep(
      'u1',
      draft(),
      envelope(randomBytes(VERSION_LIMITS.COPY_BYTES_MAX).toString('base64'))
    );
    expect(kept).toMatchObject({ ok: false, error: { reason: 'invalid' } });
    expect(mocks.strings.size).toBe(0);
    expect(mocks.hashes.size).toBe(0);
  });

  it('keeps nothing for an account that is gone', async () => {
    mocks.profiles.clear();
    const kept = await redisVersions.keep('u1', draft(), envelope());
    expect(kept).toMatchObject({ ok: false, error: { reason: 'unavailable' } });
    expect(mocks.strings.size).toBe(0);
  });

  it('reads nothing for a record that is not a version, or a copy that is gone', async () => {
    const version = await keep();
    mocks.hashes.get(VERSIONS)?.set('bad', 'not json');
    expect(await redisVersions.read('u1', 'bad')).toBeNull();
    expect(await redisVersions.read('u1', 'unknown')).toBeNull();
    mocks.strings.set(copyKey(version.id), 'not a copy');
    expect(await redisVersions.read('u1', version.id)).toBeNull();
    mocks.strings.delete(copyKey(version.id));
    expect(await redisVersions.read('u1', version.id)).toBeNull();
    expect(await redisVersions.list('u1')).toEqual([version]);
    expect(mocks.hashes.get(VERSIONS)?.has('bad')).toBe(false);
  });

  it('keeps a copy as pending until its write happened', async () => {
    const kept = await pending();
    expect(kept.pending).toBe(true);
    expect(await redisVersions.read('u1', kept.id)).toMatchObject({ version: kept });
    await redisVersions.confirm('u1', kept);
    const [listed] = (await redisVersions.list('u1')) ?? [];
    expect(listed).not.toHaveProperty('pending');
    expect(listed.id).toBe(kept.id);
  });

  it('lists no copy of a write in progress, so the list holds the count limit', async () => {
    for (let at = 0; at < VERSION_LIMITS.KEPT; at++) {
      vi.advanceTimersByTime(1000);
      await keep(String(at));
    }
    vi.advanceTimersByTime(1000);
    const running = await pending('running');
    const listed = (await redisVersions.list('u1')) ?? [];
    expect(listed).toHaveLength(VERSION_LIMITS.KEPT);
    expect(listed.map((one) => one.id)).not.toContain(running.id);
    expect(await redisVersions.read('u1', running.id)).not.toBeNull();
  });

  it('pushes no older copy out for a write that did not happen', async () => {
    const olds: string[] = [];
    for (let at = 0; at < VERSION_LIMITS.KEPT; at++) {
      vi.advanceTimersByTime(1000);
      olds.push((await keep(String(at))).id);
    }
    vi.advanceTimersByTime(1000);
    const lost = await pending('lost');
    const won = await pending('won');
    const ids = async () => ((await redisVersions.list('u1')) ?? []).map((one) => one.id);
    expect(await ids()).toEqual([...olds].reverse());
    expect(mocks.hashes.get(VERSIONS)?.size).toBe(VERSION_LIMITS.KEPT + 2);

    await redisVersions.confirm('u1', won);
    await redisVersions.drop('u1', lost.id);
    // One write happened, so one copy went: the oldest one.
    expect((await ids()).sort()).toEqual([...olds.slice(1), won.id].sort());
    expect(mocks.strings.size).toBe(VERSION_LIMITS.KEPT);
  });

  it('counts a copy that stayed pending for the limits after some minutes, and keeps it', async () => {
    for (let at = 0; at < VERSION_LIMITS.KEPT; at++) {
      vi.advanceTimersByTime(1000);
      await keep(String(at));
    }
    vi.advanceTimersByTime(1000);
    const stuck = await pending('stuck');
    expect(await redisVersions.list('u1')).toHaveLength(VERSION_LIMITS.KEPT);
    expect(mocks.hashes.get(VERSIONS)?.size).toBe(VERSION_LIMITS.KEPT + 1);

    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    const listed = (await redisVersions.list('u1')) ?? [];
    expect(listed).toHaveLength(VERSION_LIMITS.KEPT);
    expect(listed[0].id).toBe(stuck.id);
    expect(mocks.strings.size).toBe(VERSION_LIMITS.KEPT);
  });

  it('brings back no record that the account deletion removed', async () => {
    const kept = await pending();
    const redis = getRedis();
    if (redis === null) throw new Error('no redis');
    mocks.profiles.delete('users:u1:profile');
    await dropAccountVersions(redis, 'u1');
    await redisVersions.confirm('u1', kept);
    expect(mocks.hashes.get(VERSIONS)?.size ?? 0).toBe(0);
    expect(mocks.strings.size).toBe(0);
  });

  it('drops one copy with its record, and leaves the others', async () => {
    const first = await keep('First');
    vi.advanceTimersByTime(1000);
    const second = await keep('Second');
    await redisVersions.drop('u1', first.id);
    expect(await redisVersions.list('u1')).toEqual([second]);
    expect(await redisVersions.read('u1', first.id)).toBeNull();
    expect(mocks.strings.has(copyKey(first.id))).toBe(false);
    expect(mocks.strings.has(copyKey(second.id))).toBe(true);
  });

  it('says so when the store cannot answer', async () => {
    mocks.redis = false;
    expect(await redisVersions.keep('u1', draft(), envelope())).toMatchObject({
      ok: false,
      error: { reason: 'unavailable' },
    });
    expect(await redisVersions.list('u1')).toBeNull();
    expect(await redisVersions.read('u1', 'x')).toBe('unavailable');
  });
});

describe('dropAccountVersions', () => {
  it('removes the versions and the copies of one account only', async () => {
    await keep('One');
    await keep('Two');
    const other = await redisVersions.keep('u2', draft(), envelope());
    const redis = getRedis();
    if (redis === null || !other.ok) throw new Error('no store');

    await dropAccountVersions(redis, 'u1');

    expect(mocks.hashes.has(VERSIONS)).toBe(false);
    expect([...mocks.strings.keys()]).toEqual([`users:u2:assistant-version:${other.value.id}`]);
    expect(await redisVersions.read('u2', other.value.id)).toMatchObject({ version: other.value });
  });
});
