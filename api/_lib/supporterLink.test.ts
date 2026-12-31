import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { deriveDonorId } from './supporters.js';
import { deriveAuthorPublicId } from './communityIds.js';
import { supportersAuthorsKey } from './redisKeys.js';
import {
  MAX_DONOR_CANDIDATES,
  deriveDonorCandidates,
  accountDonorId,
  isAccountDonor,
  resolveSupporterAuthors,
} from './supporterLink.js';

describe('the wall record of an account', () => {
  it('is a salted hash that no Ko-fi address can make, and none without the salt', () => {
    vi.stubEnv('TOKEN_SALT', 'test-salt');
    const id = accountDonorId('user-1') ?? '';
    expect(id).toMatch(/^acct-[0-9a-f]{27}$/);
    expect(isAccountDonor(id)).toBe(true);
    expect(accountDonorId('user-2')).not.toBe(id);
    expect(isAccountDonor(deriveDonorId('user-1') ?? '')).toBe(false);
    vi.stubEnv('TOKEN_SALT', '');
    expect(accountDonorId('user-1')).toBeNull();
    vi.unstubAllEnvs();
  });
});

/** Just enough Redis for this module: strings with SET NX, sets, and hashes. */
function makeRedisMock() {
  const store = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  const hashes = new Map<string, Map<string, string>>();
  const hashOf = (k: string) => {
    const h = hashes.get(k) ?? new Map<string, string>();
    hashes.set(k, h);
    return h;
  };
  return {
    store,
    sets,
    hashes,
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: string, ...args: string[]) => {
      if (args.includes('NX') && store.has(k)) return null;
      store.set(k, v);
      return 'OK';
    }),
    del: vi.fn(async (...keys: string[]) => {
      let removed = 0;
      for (const k of keys) if (store.delete(k)) removed++;
      return removed;
    }),
    sadd: vi.fn(async (k: string, ...members: string[]) => {
      const s = sets.get(k) ?? new Set<string>();
      let added = 0;
      for (const m of members) {
        if (s.has(m)) continue;
        s.add(m);
        added++;
      }
      sets.set(k, s);
      return added;
    }),
    srem: vi.fn(async (k: string, ...members: string[]) => {
      const s = sets.get(k);
      if (!s) return 0;
      let removed = 0;
      for (const m of members) if (s.delete(m)) removed++;
      return removed;
    }),
    smismember: vi.fn(async (k: string, ...members: string[]) => {
      const s = sets.get(k);
      return members.map((m) => (s?.has(m) ? 1 : 0));
    }),
    hget: vi.fn(async (k: string, f: string) => hashOf(k).get(f) ?? null),
    hset: vi.fn(async (k: string, f: string, v: string) => {
      hashOf(k).set(f, v);
      return 1;
    }),
    hmget: vi.fn(async (k: string, ...fields: string[]) => {
      const h = hashOf(k);
      return fields.map((f) => h.get(f) ?? null);
    }),
  } as unknown as Redis & {
    store: Map<string, string>;
    sets: Map<string, Set<string>>;
    hashes: Map<string, Map<string, string>>;
  };
}

const SALT = 'test-salt';
const originalSalt = process.env.TOKEN_SALT;

let redis: ReturnType<typeof makeRedisMock>;

beforeEach(() => {
  process.env.TOKEN_SALT = SALT;
  redis = makeRedisMock();
});

afterEach(() => {
  if (originalSalt === undefined) delete process.env.TOKEN_SALT;
  else process.env.TOKEN_SALT = originalSalt;
});

describe('deriveDonorCandidates', () => {
  it('derives one id per distinct address', () => {
    const ids = deriveDonorCandidates(['a@example.com', 'b@example.com']);
    expect(ids).toHaveLength(2);
    expect(ids).toContain(deriveDonorId('a@example.com'));
  });

  it('collapses duplicates that differ only by case or whitespace', () => {
    expect(deriveDonorCandidates(['a@example.com', ' A@Example.com '])).toHaveLength(1);
  });

  it('skips blanks and absurdly long addresses', () => {
    expect(deriveDonorCandidates(['', '   ', `${'x'.repeat(400)}@example.com`])).toEqual([]);
  });

  it('caps how many addresses one sign-in may probe', () => {
    const many = Array.from({ length: MAX_DONOR_CANDIDATES + 5 }, (_, i) => `u${i}@example.com`);
    expect(deriveDonorCandidates(many)).toHaveLength(MAX_DONOR_CANDIDATES);
  });

  it('yields nothing without TOKEN_SALT rather than a reversible digest', () => {
    delete process.env.TOKEN_SALT;
    expect(deriveDonorCandidates(['a@example.com'])).toEqual([]);
  });
});

describe('resolveSupporterAuthors', () => {
  it('returns only the badged authors', async () => {
    await redis.sadd(supportersAuthorsKey(), deriveAuthorPublicId('user-1') ?? '');
    const badged = await resolveSupporterAuthors(redis, [
      deriveAuthorPublicId('user-1') ?? '',
      deriveAuthorPublicId('user-2') ?? '',
    ]);
    expect(badged.has(deriveAuthorPublicId('user-1') ?? '')).toBe(true);
    expect(badged.has(deriveAuthorPublicId('user-2') ?? '')).toBe(false);
  });

  it('costs one entry per author, not one per design', async () => {
    await redis.sadd(supportersAuthorsKey(), deriveAuthorPublicId('user-1') ?? '');
    const author = deriveAuthorPublicId('user-1') ?? '';
    const badged = await resolveSupporterAuthors(redis, [author, author, author]);
    expect(badged.size).toBe(1);
  });

  it('makes no Redis call for an empty page', async () => {
    expect((await resolveSupporterAuthors(redis, [])).size).toBe(0);
    expect(redis.smismember).not.toHaveBeenCalled();
  });

  it('degrades to no badges rather than failing the page', async () => {
    vi.mocked(redis.smismember).mockRejectedValueOnce(new Error('redis down'));
    await expect(resolveSupporterAuthors(redis, ['author-1'])).resolves.toEqual(new Set());
  });
});
