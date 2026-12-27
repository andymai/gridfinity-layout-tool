import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';

const { deleteBlob } = vi.hoisted(() => ({
  deleteBlob: vi.fn(async (_path: string) => undefined),
}));
vi.mock('./blobStore.js', () => ({ deleteBlob }));

import {
  endAccountSessions,
  isAccountDeletedMeanwhile,
  markAccountDeletion,
  sessionAccessKey,
  takeBackItem,
} from './accountDeletion';
import { getSessionCookieName } from './cookies';
import {
  accountDeletionKey,
  oauthGrantKey,
  sessionKey,
  userIndexKey,
  userSessionsKey,
} from './redisKeys';

const strings = new Map<string, string>();
const sessions = new Set<string>();
const fake = {
  set: vi.fn(async (key: string, value: string, ..._ttl: unknown[]) => {
    strings.set(key, value);
    return 'OK';
  }),
  exists: vi.fn(async (key: string) => (strings.has(key) ? 1 : 0)),
  smembers: vi.fn(async (key: string) => (key === userSessionsKey('ada') ? [...sessions] : [])),
  hdel: vi.fn(async (_key: string, _field: string) => 1),
  del: vi.fn(async (...keys: string[]) => keys.filter((key) => strings.delete(key)).length),
  srem: vi.fn(
    async (_key: string, ...tokens: string[]) => tokens.filter((one) => sessions.delete(one)).length
  ),
};
const redis = fake as unknown as Redis;

function request(token?: string): VercelRequest {
  const headers = token === undefined ? {} : { cookie: `${getSessionCookieName()}=${token}` };
  return { headers } as unknown as VercelRequest;
}

function signIn(token: string): void {
  strings.set(sessionKey(token), '{}');
  sessions.add(token);
}

beforeEach(() => {
  strings.clear();
  sessions.clear();
  vi.clearAllMocks();
});

describe('endAccountSessions', () => {
  it('ends the listed sessions and the own one', async () => {
    signIn('a');
    signIn('b');
    strings.set(sessionKey('own'), '{}');

    await endAccountSessions(redis, 'ada', 'own');
    expect(strings.size).toBe(0);
    expect(sessions.size).toBe(0);
  });

  it('keeps a session in the list that starts between the two steps', async () => {
    signIn('a');
    fake.del.mockImplementationOnce(async (...keys) => {
      signIn('new');
      return keys.filter((key) => strings.delete(key)).length;
    });

    await endAccountSessions(redis, 'ada', null);
    expect([...sessions]).toEqual(['new']);
    expect(strings.has(sessionKey('new'))).toBe(true);
  });

  it('sends no empty command', async () => {
    await endAccountSessions(redis, 'ada', null);
    expect(fake.del).not.toHaveBeenCalled();
    expect(fake.srem).not.toHaveBeenCalled();
  });
});

describe('isAccountDeletedMeanwhile', () => {
  it('is true once the mark is there and the session is gone', async () => {
    signIn('a');
    const own = { userId: 'ada', key: sessionAccessKey(request('a')) };
    await markAccountDeletion(redis, 'ada');
    expect(await isAccountDeletedMeanwhile(redis, own)).toBe(false);

    await endAccountSessions(redis, 'ada', null);
    expect(await isAccountDeletedMeanwhile(redis, own)).toBe(true);
    expect(
      await isAccountDeletedMeanwhile(redis, { userId: 'ada', key: sessionAccessKey(request()) })
    ).toBe(true);
    expect(
      await isAccountDeletedMeanwhile(redis, { userId: 'bob', key: sessionAccessKey(request('b')) })
    ).toBe(false);
  });

  it('goes by the grant for an assistant, which has no session', async () => {
    const assistant = { userId: 'ada', key: oauthGrantKey('g1') };
    strings.set(oauthGrantKey('g1'), '{}');
    await markAccountDeletion(redis, 'ada');
    expect(await isAccountDeletedMeanwhile(redis, assistant)).toBe(false);

    strings.delete(oauthGrantKey('g1'));
    expect(await isAccountDeletedMeanwhile(redis, assistant)).toBe(true);
  });

  it('asks Redis one time only while no deletion runs', async () => {
    expect(await isAccountDeletedMeanwhile(redis, { userId: 'ada', key: 'gone' })).toBe(false);
    expect(fake.exists).toHaveBeenCalledTimes(1);
    expect(fake.exists).toHaveBeenCalledWith(accountDeletionKey('ada'));
  });
});

describe('takeBackItem', () => {
  const access = { userId: 'ada', key: sessionKey('a') };

  it('removes the item of a deleted account', async () => {
    await markAccountDeletion(redis, 'ada');

    expect(await takeBackItem(redis, access, 'layouts', 'l1')).toBe(true);
    expect(fake.hdel).toHaveBeenCalledWith(userIndexKey('ada', 'layouts'), 'l1');
    expect(deleteBlob).toHaveBeenCalledWith('users/ada/layouts/l1.json');
  });

  it('leaves the item of an account that is there', async () => {
    signIn('a');
    await markAccountDeletion(redis, 'ada');

    expect(await takeBackItem(redis, access, 'layouts', 'l1')).toBe(false);
    expect(fake.hdel).not.toHaveBeenCalled();
    expect(deleteBlob).not.toHaveBeenCalled();
  });
});
