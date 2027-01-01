/**
 * `/api/auth/me` runs on each page load and each return to the tab, so what it
 * loads is part of each cold start. The Ko-fi claim needs zod and posthog-node,
 * and only `AI_ECONOMY=v2` runs it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type * as RateLimit from '../_lib/rateLimit.js';

const mocks = vi.hoisted(() => ({ loaded: [] as string[] }));

vi.mock('../_lib/rateLimit.js', async (importOriginal) => ({
  ...(await importOriginal<typeof RateLimit>()),
  checkRateLimit: () => Promise.resolve({ allowed: true }),
  getRedis: () => ({
    get: (key: string) =>
      Promise.resolve(
        key.startsWith('session:')
          ? JSON.stringify({
              userId: 'u1',
              provider: 'google',
              createdAt: Date.now(),
              expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
            })
          : JSON.stringify({ userId: 'u1', provider: 'google', email: 'u1@example.com' })
      ),
    hmget: (_key: string, ...fields: string[]) => Promise.resolve(fields.map(() => null)),
  }),
}));

async function me(): Promise<{ user?: { userId: string; supporter?: unknown } }> {
  const { default: handler } = await import('./me.js');
  let body = {};
  const res = {
    setHeader: () => res,
    status: () => res,
    json: (value: object) => ((body = value), res),
  };
  const req = { method: 'GET', headers: { cookie: 'gflt_session=tok' } };
  await handler(req as unknown as VercelRequest, res as unknown as VercelResponse);
  return body;
}

beforeEach(() => {
  // A new graph and new factories for each test, so each one sees its own loads, alone or in any order.
  vi.resetModules();
  mocks.loaded.length = 0;
  for (const name of ['zod', 'posthog-node']) {
    vi.doMock(name, () => {
      mocks.loaded.push(name);
      return vi.importActual(name);
    });
  }
});
afterEach(() => vi.unstubAllEnvs());

describe('what /api/auth/me loads', () => {
  it('loads neither zod nor posthog-node while the server still sells credits', async () => {
    const { user } = await me();
    expect(user).toMatchObject({ userId: 'u1' });
    expect(user).not.toHaveProperty('supporter');
    expect(mocks.loaded).toEqual([]);
  });

  it('loads them for the Ko-fi claim with AI_ECONOMY=v2', async () => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    expect((await me()).user).toMatchObject({ userId: 'u1', supporter: null });
    expect(mocks.loaded).toEqual(expect.arrayContaining(['zod', 'posthog-node']));
  });
});
