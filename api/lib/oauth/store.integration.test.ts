/**
 * The store against a real Redis: two Lua scripts hold its one-use and limit rules, and a
 * fake cannot run them.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { userOauthGrantsKey, userProfileKey } from '../redisKeys.js';
import {
  ACCESS_TTL_SECONDS,
  CODE_TTL_SECONDS,
  GRANTS_PER_ACCOUNT_MAX,
  REFRESH_TTL_SECONDS,
  createAuthorizationCode,
  exchangeCode,
  hashSecret,
  listGrants,
  readAccessToken,
  refreshTokens,
  revokeAllGrants,
  revokeGrant,
  verifyPkce,
} from './store.js';
import type { AuthorizationRequest, TokenSet } from './store.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const VERIFIER = 'a'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const RESOURCE = 'https://example.test/api/mcp/account';
const REQUEST: AuthorizationRequest = {
  userId: 'user-1',
  clientId: 'https://client.test/metadata.json',
  clientName: 'Test assistant',
  redirectUri: 'https://client.test/callback',
  scopes: ['library:read', 'library:write'],
  resource: RESOURCE,
  codeChallenge: CHALLENGE,
};
const EXCHANGE = {
  clientId: REQUEST.clientId,
  redirectUri: REQUEST.redirectUri,
  codeVerifier: VERIFIER,
};

describe.skipIf(!REDIS_TEST_URL)('the OAuth token store (real Redis)', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
    await redis.set(userProfileKey('user-1'), '{}');
    await redis.set(userProfileKey('user-2'), '{}');
  });

  /** Stands in for a TTL that ran out. */
  async function expireNow(prefix: string): Promise<void> {
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length > 0) await redis.del(...keys);
  }

  async function expectTtl(prefix: string, seconds: number): Promise<void> {
    const [key] = await redis.keys(`${prefix}*`);
    const ttl = await redis.ttl(key);
    expect(ttl).toBeGreaterThan(seconds - 5);
    expect(ttl).toBeLessThanOrEqual(seconds);
  }

  async function connect(request: AuthorizationRequest = REQUEST, now?: number): Promise<TokenSet> {
    const code = await createAuthorizationCode(redis, request);
    const result = await exchangeCode(redis, {
      ...EXCHANGE,
      clientId: request.clientId,
      code,
      now,
    });
    if (!result.ok) throw new Error(result.error);
    return result.tokens;
  }

  describe('verifyPkce', () => {
    it('accepts the verifier behind the challenge, and no other', () => {
      expect(verifyPkce(VERIFIER, CHALLENGE)).toBe(true);
      expect(verifyPkce('b'.repeat(43), CHALLENGE)).toBe(false);
    });

    it('refuses a verifier that is too short or has other characters', () => {
      const short = 'a'.repeat(42);
      expect(verifyPkce(short, createHash('sha256').update(short).digest('base64url'))).toBe(false);
      const odd = `${'a'.repeat(42)}!`;
      expect(verifyPkce(odd, createHash('sha256').update(odd).digest('base64url'))).toBe(false);
    });
  });

  describe('the code exchange', () => {
    it('gives tokens that read back as the account, the client and the scopes', async () => {
      const tokens = await connect();
      expect(tokens.expiresIn).toBe(3600);
      expect(await readAccessToken(redis, tokens.accessToken, RESOURCE)).toMatchObject({
        userId: 'user-1',
        clientId: REQUEST.clientId,
        clientName: REQUEST.clientName,
        scopes: REQUEST.scopes,
      });
    });

    it('keeps no code and no token in Redis, only hashes', async () => {
      const code = await createAuthorizationCode(redis, REQUEST);
      const codeKeys = await redis.keys('oauth:*');
      const stored = JSON.stringify([codeKeys, await redis.mget(...codeKeys)]);
      expect(stored).not.toContain(code);
      expect(stored).toContain(hashSecret(code));
      const result = await exchangeCode(redis, { ...EXCHANGE, code });
      if (!result.ok) throw new Error(result.error);
      const keys = await redis.keys('oauth:*');
      const all = JSON.stringify([keys, await redis.mget(...keys)]);
      expect(all).not.toContain(result.tokens.accessToken);
      expect(all).not.toContain(result.tokens.refreshToken);
    });

    it.each([
      ['a wrong PKCE verifier', { codeVerifier: 'b'.repeat(43) }],
      ['another client', { clientId: 'https://other.test/metadata.json' }],
      ['another redirect URI', { redirectUri: 'https://client.test/other' }],
    ])('refuses %s, and the code does not work after that', async (_name, change) => {
      const code = await createAuthorizationCode(redis, REQUEST);
      expect(await exchangeCode(redis, { ...EXCHANGE, ...change, code })).toEqual({
        ok: false,
        error: 'invalid_grant',
      });
      expect((await exchangeCode(redis, { ...EXCHANGE, code })).ok).toBe(false);
      expect(await listGrants(redis, 'user-1')).toEqual([]);
    });

    it('refuses a code for another resource', async () => {
      const code = await createAuthorizationCode(redis, REQUEST);
      expect(
        await exchangeCode(redis, { ...EXCHANGE, code, resource: 'https://example.test/api/mcp' })
      ).toEqual({ ok: false, error: 'invalid_target' });
    });

    it('refuses a code used twice, and ends the grant of the first use', async () => {
      const code = await createAuthorizationCode(redis, REQUEST);
      const first = await exchangeCode(redis, { ...EXCHANGE, code });
      if (!first.ok) throw new Error(first.error);
      expect(await exchangeCode(redis, { ...EXCHANGE, code })).toEqual({
        ok: false,
        error: 'invalid_grant',
      });
      expect(await readAccessToken(redis, first.tokens.accessToken, RESOURCE)).toBeNull();
      expect(await listGrants(redis, 'user-1')).toEqual([]);
    });

    it('refuses a code that no one made', async () => {
      expect(await exchangeCode(redis, { ...EXCHANGE, code: 'made-up' })).toEqual({
        ok: false,
        error: 'invalid_grant',
      });
    });
  });

  describe('an access token', () => {
    it('does not work for another resource', async () => {
      const tokens = await connect();
      expect(
        await readAccessToken(redis, tokens.accessToken, 'https://example.test/api/mcp')
      ).toBeNull();
    });

    it('stops when its lifetime ends', async () => {
      const tokens = await connect();
      await expireNow('oauth:access:');
      expect(await readAccessToken(redis, tokens.accessToken, RESOURCE)).toBeNull();
    });

    it('is not a refresh token, and a refresh token is not an access token', async () => {
      const tokens = await connect();
      expect(await readAccessToken(redis, tokens.refreshToken, RESOURCE)).toBeNull();
      expect(
        await refreshTokens(redis, { refreshToken: tokens.accessToken, clientId: REQUEST.clientId })
      ).toEqual({ ok: false, error: 'invalid_grant' });
    });
  });

  describe('a refresh', () => {
    it('gives new tokens, and the old refresh token does not work again', async () => {
      const tokens = await connect();
      const next = await refreshTokens(redis, {
        refreshToken: tokens.refreshToken,
        clientId: REQUEST.clientId,
      });
      if (!next.ok) throw new Error(next.error);
      expect(next.tokens.refreshToken).not.toBe(tokens.refreshToken);
      expect(await readAccessToken(redis, next.tokens.accessToken, RESOURCE)).not.toBeNull();
    });

    it('ends the grant when a used refresh token comes again', async () => {
      const tokens = await connect();
      const next = await refreshTokens(redis, {
        refreshToken: tokens.refreshToken,
        clientId: REQUEST.clientId,
      });
      if (!next.ok) throw new Error(next.error);
      expect(
        await refreshTokens(redis, {
          refreshToken: tokens.refreshToken,
          clientId: REQUEST.clientId,
        })
      ).toEqual({ ok: false, error: 'invalid_grant' });
      expect(await readAccessToken(redis, next.tokens.accessToken, RESOURCE)).toBeNull();
      expect(
        (
          await refreshTokens(redis, {
            refreshToken: next.tokens.refreshToken,
            clientId: REQUEST.clientId,
          })
        ).ok
      ).toBe(false);
    });

    it('refuses another client, and the token of the real client still works', async () => {
      const tokens = await connect();
      expect(
        await refreshTokens(redis, {
          refreshToken: tokens.refreshToken,
          clientId: 'https://other.test/m.json',
        })
      ).toEqual({ ok: false, error: 'invalid_grant' });
      expect(
        (
          await refreshTokens(redis, {
            refreshToken: tokens.refreshToken,
            clientId: REQUEST.clientId,
          })
        ).ok
      ).toBe(true);
    });

    it('gives fewer scopes on request, and never more than the token had', async () => {
      const tokens = await connect({ ...REQUEST, scopes: ['library:read'] });
      const refresh = { refreshToken: tokens.refreshToken, clientId: REQUEST.clientId };
      expect(await refreshTokens(redis, { ...refresh, scopes: ['library:write'] })).toEqual({
        ok: false,
        error: 'invalid_scope',
      });
      const same = await refreshTokens(redis, { ...refresh, scopes: ['library:read'] });
      expect(same.ok && same.tokens.scopes).toEqual(['library:read']);
    });

    it('does not give back a scope that an earlier refresh dropped', async () => {
      const tokens = await connect();
      const refresh = { clientId: REQUEST.clientId };
      const narrow = await refreshTokens(redis, {
        ...refresh,
        refreshToken: tokens.refreshToken,
        scopes: ['library:read'],
      });
      if (!narrow.ok) throw new Error(narrow.error);
      expect(
        await refreshTokens(redis, {
          ...refresh,
          refreshToken: narrow.tokens.refreshToken,
          scopes: ['library:write'],
        })
      ).toEqual({ ok: false, error: 'invalid_scope' });
    });
  });

  describe('grants', () => {
    it('lists the grants of one account only, oldest first', async () => {
      await connect({ ...REQUEST, clientName: 'Second' }, 2000);
      await connect({ ...REQUEST, clientName: 'First' }, 1000);
      await connect({ ...REQUEST, userId: 'user-2' }, 1500);
      expect((await listGrants(redis, 'user-1')).map((grant) => grant.clientName)).toEqual([
        'First',
        'Second',
      ]);
    });

    it('revokes a grant, and each of its tokens stops', async () => {
      const tokens = await connect();
      const [grant] = await listGrants(redis, 'user-1');
      expect(await revokeGrant(redis, 'user-2', grant.id)).toBe(false);
      expect(await readAccessToken(redis, tokens.accessToken, RESOURCE)).not.toBeNull();
      expect(await revokeGrant(redis, 'user-1', grant.id)).toBe(true);
      expect(await readAccessToken(redis, tokens.accessToken, RESOURCE)).toBeNull();
      expect(
        (
          await refreshTokens(redis, {
            refreshToken: tokens.refreshToken,
            clientId: REQUEST.clientId,
          })
        ).ok
      ).toBe(false);
    });

    it('removes every grant of an account, and leaves another account alone', async () => {
      const mine = await connect();
      const theirs = await connect({ ...REQUEST, userId: 'user-2' });
      await revokeAllGrants(redis, 'user-1');
      expect(await readAccessToken(redis, mine.accessToken, RESOURCE)).toBeNull();
      expect(await readAccessToken(redis, theirs.accessToken, RESOURCE)).not.toBeNull();
    });

    it('ends the oldest grant when an account has the most that it can hold', async () => {
      const first = await connect(REQUEST, 1);
      for (let n = 2; n <= GRANTS_PER_ACCOUNT_MAX; n++) await connect(REQUEST, n);
      expect(await readAccessToken(redis, first.accessToken, RESOURCE)).not.toBeNull();
      await connect(REQUEST, GRANTS_PER_ACCOUNT_MAX + 1);
      expect(await listGrants(redis, 'user-1')).toHaveLength(GRANTS_PER_ACCOUNT_MAX);
      expect(await readAccessToken(redis, first.accessToken, RESOURCE)).toBeNull();
    });

    it('does not count expired grants against a grant that still works', async () => {
      const first = await connect(REQUEST, 1);
      for (let n = 2; n <= GRANTS_PER_ACCOUNT_MAX; n++) await connect(REQUEST, n);
      const [oldest, ...others] = await listGrants(redis, 'user-1');
      await redis.del(...others.map((grant) => `oauth:grant:${grant.id}`));
      await connect(REQUEST, GRANTS_PER_ACCOUNT_MAX + 1);
      expect(await readAccessToken(redis, first.accessToken, RESOURCE)).not.toBeNull();
      expect((await listGrants(redis, 'user-1')).map((grant) => grant.id)).toContain(oldest.id);
      expect(await redis.zcard(userOauthGrantsKey('user-1'))).toBe(2);
    });

    it('drops a grant that expired from the list', async () => {
      await connect();
      await expireNow('oauth:grant:');
      expect(await listGrants(redis, 'user-1')).toEqual([]);
    });
  });

  describe('lifetimes', () => {
    it('gives a code 60 seconds', async () => {
      await createAuthorizationCode(redis, REQUEST);
      await expectTtl('oauth:code:', CODE_TTL_SECONDS);
    });

    it('gives an access token 1 hour, and each other record of a grant 90 days', async () => {
      await connect();
      await expectTtl('oauth:access:', ACCESS_TTL_SECONDS);
      await expectTtl('oauth:refresh:', REFRESH_TTL_SECONDS);
      await expectTtl('oauth:grant:', REFRESH_TTL_SECONDS);
      await expectTtl(userOauthGrantsKey('user-1'), REFRESH_TTL_SECONDS);
      await expectTtl('oauth:used:', REFRESH_TTL_SECONDS);
    });

    it('renews the grant and its index on a refresh', async () => {
      const tokens = await connect();
      const [grantKey] = await redis.keys('oauth:grant:*');
      await redis.expire(grantKey, 100);
      await redis.expire(userOauthGrantsKey('user-1'), 100);
      await refreshTokens(redis, { refreshToken: tokens.refreshToken, clientId: REQUEST.clientId });
      await expectTtl('oauth:grant:', REFRESH_TTL_SECONDS);
      await expectTtl(userOauthGrantsKey('user-1'), REFRESH_TTL_SECONDS);
    });
  });

  describe('requests that overlap', () => {
    it('lets one of two exchanges of the same code win, and leaves no grant', async () => {
      for (let round = 0; round < 20; round++) {
        const code = await createAuthorizationCode(redis, REQUEST);
        const results = await Promise.all([
          exchangeCode(redis, { ...EXCHANGE, code }),
          exchangeCode(redis, { ...EXCHANGE, code }),
        ]);
        expect(results.filter((result) => result.ok).length).toBeLessThanOrEqual(1);
        expect(await listGrants(redis, 'user-1')).toEqual([]);
        expect(await redis.keys('oauth:grant:*')).toEqual([]);
      }
    });

    it('makes no grant when the replay comes before the first exchange made its grant', async () => {
      let reached: () => void = () => {};
      let release: () => void = () => {};
      const atGrant = new Promise<void>((resolve) => (reached = resolve));
      const gate = new Promise<void>((resolve) => (release = resolve));
      const slow = new Proxy(redis, {
        get(target, prop) {
          const value: unknown = Reflect.get(target, prop, target);
          if (typeof value !== 'function') return value;
          const bound = (value as (...args: unknown[]) => unknown).bind(target);
          if (prop !== 'oauthCreateGrant') return bound;
          return async (...args: unknown[]) => {
            reached();
            await gate;
            return bound(...args);
          };
        },
      });
      const code = await createAuthorizationCode(redis, REQUEST);
      const first = exchangeCode(slow, { ...EXCHANGE, code });
      await atGrant;
      expect((await exchangeCode(redis, { ...EXCHANGE, code })).ok).toBe(false);
      release();
      expect(await first).toEqual({ ok: false, error: 'invalid_grant' });
      expect(await redis.keys('oauth:grant:*')).toEqual([]);
      expect(await listGrants(redis, 'user-1')).toEqual([]);
    });

    it('lets one of two refreshes of the same token win, and ends the grant', async () => {
      const tokens = await connect();
      const refresh = { refreshToken: tokens.refreshToken, clientId: REQUEST.clientId };
      const results = await Promise.all([
        refreshTokens(redis, refresh),
        refreshTokens(redis, refresh),
      ]);
      expect(results.filter((result) => result.ok).length).toBeLessThanOrEqual(1);
      expect(await listGrants(redis, 'user-1')).toEqual([]);
    });

    it('keeps an account at its limit when many exchanges come at one time', async () => {
      for (let n = 1; n < GRANTS_PER_ACCOUNT_MAX; n++) await connect(REQUEST, n);
      const codes = await Promise.all(
        Array.from({ length: 6 }, () => createAuthorizationCode(redis, REQUEST))
      );
      await Promise.all(codes.map((code) => exchangeCode(redis, { ...EXCHANGE, code, now: 1000 })));
      expect(await listGrants(redis, 'user-1')).toHaveLength(GRANTS_PER_ACCOUNT_MAX);
      expect(await redis.keys('oauth:grant:*')).toHaveLength(GRANTS_PER_ACCOUNT_MAX);
    });
  });

  describe('a deleted account', () => {
    it('gets no grant from a code that it made before the deletion', async () => {
      const code = await createAuthorizationCode(redis, REQUEST);
      await redis.del(userProfileKey('user-1'));
      await revokeAllGrants(redis, 'user-1');
      expect(await exchangeCode(redis, { ...EXCHANGE, code })).toEqual({
        ok: false,
        error: 'invalid_grant',
      });
      expect(await redis.keys('oauth:grant:*')).toEqual([]);
      expect(await redis.exists(userOauthGrantsKey('user-1'))).toBe(0);
    });
  });
});
