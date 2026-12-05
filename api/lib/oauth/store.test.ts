import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  GRANTS_PER_ACCOUNT_MAX,
  createAuthorizationCode,
  exchangeCode,
  hashSecret,
  listGrants,
  readAccessToken,
  refreshTokens,
  revokeAllGrants,
  revokeGrant,
  verifyPkce,
} from './store';
import type { AuthorizationRequest, OAuthRedis, TokenSet } from './store';

/** The commands of the store over two maps. `expireNow` stands in for a TTL that ran out. */
function fakeRedis(): OAuthRedis & { keys: () => string[]; expireNow: (prefix: string) => void } {
  const values = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  const redis = {
    get: (key: string) => Promise.resolve(values.get(key) ?? null),
    set: (key: string, value: string) => {
      values.set(key, value);
      return Promise.resolve('OK');
    },
    getdel: (key: string) => {
      const value = values.get(key) ?? null;
      values.delete(key);
      return Promise.resolve(value);
    },
    del: (...keys: string[]) => {
      for (const key of keys) {
        values.delete(key);
        sets.delete(key);
      }
      return Promise.resolve(keys.length);
    },
    sadd: (key: string, member: string) => {
      sets.set(key, (sets.get(key) ?? new Set()).add(member));
      return Promise.resolve(1);
    },
    srem: (key: string, member: string) => Promise.resolve(sets.get(key)?.delete(member) ? 1 : 0),
    smembers: (key: string) => Promise.resolve([...(sets.get(key) ?? [])]),
    expire: () => Promise.resolve(1),
    keys: () => [...values.keys()],
    expireNow: (prefix: string) => {
      for (const key of values.keys()) if (key.startsWith(prefix)) values.delete(key);
    },
  };
  return redis as unknown as ReturnType<typeof fakeRedis>;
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

let redis: ReturnType<typeof fakeRedis>;
beforeEach(() => {
  redis = fakeRedis();
});

async function connect(request: AuthorizationRequest = REQUEST, now?: number): Promise<TokenSet> {
  const code = await createAuthorizationCode(redis, request);
  const result = await exchangeCode(redis, { ...EXCHANGE, clientId: request.clientId, code, now });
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
      scopes: REQUEST.scopes,
    });
  });

  it('keeps no code and no token in Redis, only hashes', async () => {
    const code = await createAuthorizationCode(redis, REQUEST);
    const stored = redis.keys().join(' ');
    expect(stored).not.toContain(code);
    expect(stored).toContain(hashSecret(code));
    const result = await exchangeCode(redis, { ...EXCHANGE, code });
    if (!result.ok) throw new Error(result.error);
    const all = JSON.stringify([
      redis.keys(),
      await Promise.all(redis.keys().map((k) => redis.get(k))),
    ]);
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
    redis.expireNow('oauth:access:');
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
      await refreshTokens(redis, { refreshToken: tokens.refreshToken, clientId: REQUEST.clientId })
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

  it('drops a grant that expired from the list', async () => {
    await connect();
    redis.expireNow('oauth:grant:');
    expect(await listGrants(redis, 'user-1')).toEqual([]);
  });
});
