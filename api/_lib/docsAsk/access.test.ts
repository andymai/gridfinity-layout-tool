import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest } from '@vercel/node';
import { doorAccess, staffAccount } from './access.js';

const mocks = vi.hoisted(() => {
  const sessions = new Map<string, string>();
  const redis = { get: (key: string) => Promise.resolve(sessions.get(key) ?? null) };
  return { sessions, redis, getRedis: vi.fn(() => redis as typeof redis | null) };
});

vi.mock('../rateLimit.js', () => ({ getRedis: mocks.getRedis }));

const STAFF = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);

function signIn(token: string, userId: string, expiresAt = Date.now() + 60_000): void {
  mocks.sessions.set(
    `session:${token}`,
    JSON.stringify({ userId, provider: 'github', createdAt: 0, expiresAt })
  );
}

const withCookie = (token?: string): VercelRequest =>
  ({
    headers: token === undefined ? {} : { cookie: `__Host-gflt_session=${token}` },
  }) as unknown as VercelRequest;

describe('doorAccess', () => {
  beforeEach(() => {
    mocks.sessions.clear();
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'staff');
    vi.stubEnv('APP_ASSISTANT_STAFF', ` ${OTHER}x , ${STAFF} `);
    signIn('staff-token', STAFF);
    signIn('other-token', OTHER);
    signIn('old-token', STAFF, Date.now() - 1);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('opens the app door to a listed account only', async () => {
    expect(await doorAccess('app', withCookie('staff-token'))).toBe('staff');
    expect(await doorAccess('app', withCookie('other-token'))).toBe('closed');
    expect(await doorAccess('app', withCookie())).toBe('closed');
  });

  it('turns away a forged or an expired session', async () => {
    expect(await doorAccess('app', withCookie('forged-token'))).toBe('closed');
    expect(await doorAccess('app', withCookie('old-token'))).toBe('closed');
    expect(await doorAccess('app', withCookie('%'))).toBe('closed');
  });

  it('turns everyone away while Redis is down', async () => {
    mocks.getRedis.mockReturnValueOnce(null);
    expect(await doorAccess('app', withCookie('staff-token'))).toBe('closed');
    mocks.getRedis.mockReturnValueOnce({ get: () => Promise.reject(new Error('down')) });
    expect(await doorAccess('app', withCookie('staff-token'))).toBe('closed');
    expect(await doorAccess('app', withCookie('staff-token'))).toBe('staff');
  });

  it('opens to no one with an empty or missing list, or without the key', async () => {
    for (const list of ['', ' , ', ',,', undefined]) {
      vi.stubEnv('APP_ASSISTANT_STAFF', list);
      expect(await doorAccess('app', withCookie('staff-token'))).toBe('closed');
    }
    vi.stubEnv('APP_ASSISTANT_STAFF', STAFF);
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(await doorAccess('app', withCookie('staff-token'))).toBe('closed');
  });

  it('keeps true open to everyone, and every other value off', async () => {
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    expect(await doorAccess('app', withCookie())).toBe('everyone');
    expect(await doorAccess('app', withCookie('staff-token'))).toBe('everyone');
    for (const flag of ['Staff', 'STAFF', 'staff ', '1', '']) {
      vi.stubEnv('APP_ASSISTANT_ENABLED', flag);
      expect(await doorAccess('app', withCookie('staff-token'))).toBe('closed');
    }
  });

  it('gives the docs door no staff mode', async () => {
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'staff');
    expect(await doorAccess('docs', withCookie('staff-token'))).toBe('closed');
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
    expect(await doorAccess('docs', withCookie())).toBe('everyone');
  });
});

describe('staffAccount', () => {
  beforeEach(() => {
    mocks.sessions.clear();
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('APP_ASSISTANT_STAFF', STAFF);
    signIn('staff-token', STAFF);
    signIn('other-token', OTHER);
    signIn('old-token', STAFF, Date.now() - 1);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('names a listed account whether or not staff mode is on', async () => {
    expect(await staffAccount(withCookie('staff-token'))).toBe(true);
    vi.stubEnv('APP_ASSISTANT_ENABLED', '');
    expect(await staffAccount(withCookie('staff-token'))).toBe(true);
  });

  it('paces an unlisted, a signed-out, a forged or an expired asker', async () => {
    expect(await staffAccount(withCookie('other-token'))).toBe(false);
    expect(await staffAccount(withCookie())).toBe(false);
    expect(await staffAccount(withCookie('forged-token'))).toBe(false);
    expect(await staffAccount(withCookie('old-token'))).toBe(false);
  });

  it('paces everyone with an empty list, and while Redis is down', async () => {
    mocks.getRedis.mockReturnValueOnce({ get: () => Promise.reject(new Error('down')) });
    expect(await staffAccount(withCookie('staff-token'))).toBe(false);
    mocks.getRedis.mockReturnValueOnce(null);
    expect(await staffAccount(withCookie('staff-token'))).toBe(false);
    vi.stubEnv('APP_ASSISTANT_STAFF', ' , ');
    expect(await staffAccount(withCookie('staff-token'))).toBe(false);
  });
});
