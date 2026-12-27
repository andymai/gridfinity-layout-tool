/**
 * Community design removal against a real Redis: the endpoint suites only check
 * that the three deletion paths call it.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Redis } from 'ioredis';
import { removeCommunityDesignState, withdrawCommunityDesign } from './communityRemoval.js';
import { cardFromRecord } from './communityRecord.js';
import {
  addRemixCredit,
  writeCommunityCard,
  type CommunityDesignRecord,
} from './communityStore.js';
import {
  COMMUNITY_INDEX_SORTS,
  communityAuthorKey,
  communityChildrenKey,
  communityDesignKey,
  communityIndexKey,
  communityLikedKey,
  communityLikesKey,
  communityPublishedKey,
  communityReportedKey,
  communityReportReasonKey,
  communityReportsKey,
} from './redisKeys.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

// A bare `describe` that never runs reads as a pass; fail loudly in CI instead.
if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const ID = 'remix1234567';
const PARENT = 'parent123456';
const ROOT = 'root12345678';
const OWNER = 'user-1';

function record(lineage: { parentId: string; rootId: string } | null): CommunityDesignRecord {
  return {
    id: ID,
    authorPublicId: 'author-1',
    authorName: 'Jo',
    name: 'Tray',
    description: '',
    category: 'tools',
    techniques: [],
    params: {},
    metrics: { width: 2, depth: 2, height: 2, gridUnitMm: 42 },
    lineage: lineage && {
      ...lineage,
      parentName: 'P',
      parentAuthorName: 'PA',
      rootAuthorName: 'RA',
    },
    thumbnails: [],
    meshUrl: '',
    photos: [],
    featured: false,
    createdAt: 1,
    updatedAt: 1,
    status: 'live',
  };
}

describe.skipIf(!REDIS_TEST_URL)('removeCommunityDesignState (real Redis)', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  async function seed(id: string, fields: Record<string, string> = {}): Promise<void> {
    await redis.hset(communityDesignKey(id), {
      id,
      status: 'live',
      authorPublicId: 'author-1',
      remixes: '0',
      ...fields,
    });
    for (const sort of COMMUNITY_INDEX_SORTS) await redis.zadd(communityIndexKey(sort), 1, id);
  }
  const remixes = (id: string): Promise<string | null> =>
    redis.hget(communityDesignKey(id), 'remixes');

  beforeEach(async () => {
    await redis.flushdb();
    await seed(ID, { parentId: PARENT });
    await seed(PARENT, { remixes: '2' });
    await seed(ROOT, { remixes: '5' });
  });

  it('removes the design and every reference to it, and nothing else', async () => {
    await redis.sadd(communityLikesKey(ID), 'liker-1', 'liker-2');
    await redis.sadd(communityLikedKey('liker-1'), ID, 'other');
    await redis.sadd(communityLikedKey('liker-2'), ID);
    await redis.sadd(communityReportsKey(ID), 'reporter-1');
    await redis.sadd(communityReportedKey('reporter-1'), ID, 'other');
    await redis.hset(communityReportReasonKey(ID), { spam: '1' });
    await redis.sadd(communityChildrenKey(ID), 'child');
    await redis.sadd(communityChildrenKey(PARENT), ID, 'other');
    await redis.sadd(communityAuthorKey('author-1'), ID, 'other');
    await redis.sadd(communityPublishedKey(OWNER), ID, 'other');

    await removeCommunityDesignState(redis, ID, record({ parentId: PARENT, rootId: ROOT }), OWNER);

    for (const key of [
      communityDesignKey(ID),
      communityLikesKey(ID),
      communityReportsKey(ID),
      communityReportReasonKey(ID),
      communityChildrenKey(ID),
      communityLikedKey('liker-2'),
    ]) {
      expect(await redis.exists(key), key).toBe(0);
    }
    for (const key of [
      communityLikedKey('liker-1'),
      communityReportedKey('reporter-1'),
      communityChildrenKey(PARENT),
      communityAuthorKey('author-1'),
      communityPublishedKey(OWNER),
    ]) {
      expect(await redis.smembers(key), key).toEqual(['other']);
    }
    for (const sort of COMMUNITY_INDEX_SORTS) {
      expect((await redis.zrange(communityIndexKey(sort), 0, -1)).sort(), sort).toEqual(
        [PARENT, ROOT].sort()
      );
    }
  });

  it('takes the credit back from the parent and the root, once', async () => {
    const remix = record({ parentId: PARENT, rootId: ROOT });
    await removeCommunityDesignState(redis, ID, remix, OWNER);
    await removeCommunityDesignState(redis, ID, remix, OWNER);

    expect([await remixes(PARENT), await remixes(ROOT)]).toEqual(['1', '4']);
    expect(await redis.zscore(communityIndexKey('remixes'), PARENT)).toBe('1');
  });

  it('credits a root that is also the parent once', async () => {
    await removeCommunityDesignState(redis, ID, record({ parentId: ROOT, rootId: ROOT }), OWNER);
    expect(await remixes(ROOT)).toBe('4');
  });

  it('reads the author and the lineage from the card when the record is gone', async () => {
    await writeCommunityCard(redis, cardFromRecord(record({ parentId: PARENT, rootId: ROOT })));
    await redis.sadd(communityAuthorKey('author-1'), ID);
    await redis.sadd(communityChildrenKey(PARENT), ID);

    await removeCommunityDesignState(redis, ID, null, OWNER);

    expect(await redis.exists(communityAuthorKey('author-1'), communityChildrenKey(PARENT))).toBe(
      0
    );
    expect([await remixes(PARENT), await remixes(ROOT)]).toEqual(['1', '4']);
  });

  it('credits only the parent when the card is older than its root id', async () => {
    await removeCommunityDesignState(redis, ID, null, OWNER);
    expect([await remixes(PARENT), await remixes(ROOT)]).toEqual(['1', '5']);
  });

  it('keeps a hidden parent out of the gallery, and its count at zero or above', async () => {
    await redis.hset(communityDesignKey(PARENT), { status: 'hidden', remixes: '0' });
    await redis.zrem(communityIndexKey('remixes'), PARENT);

    await removeCommunityDesignState(redis, ID, null, OWNER);

    expect(await remixes(PARENT)).toBe('0');
    expect(await redis.zscore(communityIndexKey('remixes'), PARENT)).toBeNull();
  });

  it('brings back no card when a design and the remix of it go together', async () => {
    await Promise.all([
      removeCommunityDesignState(redis, PARENT, null, OWNER),
      removeCommunityDesignState(redis, ID, record({ parentId: PARENT, rootId: PARENT }), OWNER),
    ]);
    expect(await redis.exists(communityDesignKey(PARENT), communityDesignKey(ID))).toBe(0);
  });

  it('gives a published remix to the parent and the root, but not to a design that is gone', async () => {
    await addRemixCredit(redis, PARENT, ROOT);
    await addRemixCredit(redis, 'gone', 'gone');

    expect([await remixes(PARENT), await remixes(ROOT)]).toEqual(['3', '6']);
    expect(await redis.zscore(communityIndexKey('remixes'), ROOT)).toBe('6');
    expect(await redis.exists(communityDesignKey('gone'))).toBe(0);
  });

  it('withdraws a design from every list, and keeps what a removal needs', async () => {
    await writeCommunityCard(redis, cardFromRecord(record(null)));
    for (const sort of COMMUNITY_INDEX_SORTS) {
      await redis.zadd(communityIndexKey(sort), 1, ID, 2, PARENT);
    }
    await redis.sadd(communityPublishedKey(OWNER), ID);

    await withdrawCommunityDesign(redis, ID);

    expect(await redis.hmget(communityDesignKey(ID), 'status', 'name')).toEqual([
      'removed',
      'Tray',
    ]);
    for (const sort of COMMUNITY_INDEX_SORTS) {
      expect(await redis.zscore(communityIndexKey(sort), ID)).toBeNull();
      expect(await redis.zscore(communityIndexKey(sort), PARENT)).toBe('2');
    }
    expect(await redis.sismember(communityPublishedKey(OWNER), ID)).toBe(1);
  });

  it('writes no card for a design that is gone', async () => {
    await removeCommunityDesignState(redis, ID, record(null), OWNER);
    await withdrawCommunityDesign(redis, ID);
    expect(await redis.exists(communityDesignKey(ID))).toBe(0);
  });
});
