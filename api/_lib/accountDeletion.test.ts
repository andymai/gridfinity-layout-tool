import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';
import {
  endAccountSessions,
  isAccountDeletedMeanwhile,
  markAccountDeletion,
} from './accountDeletion';
import { getSessionCookieName } from './cookies';
import { accountDeletionKey, sessionKey, userSessionsKey } from './redisKeys';

const strings = new Map<string, string>();
const sessions = new Set<string>();
const fake = {
  set: vi.fn(async (key: string, value: string, ..._ttl: unknown[]) => {
    strings.set(key, value);
    return 'OK';
  }),
  exists: vi.fn(async (key: string) => (strings.has(key) ? 1 : 0)),
  smembers: vi.fn(async (key: string) => (key === userSessionsKey('ada') ? [...sessions] : [])),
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
    await markAccountDeletion(redis, 'ada');
    expect(await isAccountDeletedMeanwhile(redis, request('a'), 'ada')).toBe(false);

    await endAccountSessions(redis, 'ada', null);
    expect(await isAccountDeletedMeanwhile(redis, request('a'), 'ada')).toBe(true);
    expect(await isAccountDeletedMeanwhile(redis, request(), 'ada')).toBe(true);
    expect(await isAccountDeletedMeanwhile(redis, request('b'), 'bob')).toBe(false);
  });

  it('asks Redis one time only while no deletion runs', async () => {
    expect(await isAccountDeletedMeanwhile(redis, request('gone'), 'ada')).toBe(false);
    expect(fake.exists).toHaveBeenCalledTimes(1);
    expect(fake.exists).toHaveBeenCalledWith(accountDeletionKey('ada'));
  });
});
