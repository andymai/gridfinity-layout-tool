/** Who pays for a trace. `docs-ask.paid.test.ts` covers the questions, through the endpoint. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest } from '@vercel/node';
import { payerOf } from './paid.js';

const mocks = vi.hoisted(() => ({ holdCredits: vi.fn(), passOf: vi.fn() }));

vi.mock('../credits/ledger.js', () => ({
  HOLD_MS: 900_000,
  holdCredits: mocks.holdCredits,
  passOf: mocks.passOf,
}));
vi.mock('../session.js', () => ({ readOptionalSession: () => Promise.resolve({ userId: 'u1' }) }));
vi.mock('../rateLimit.js', () => ({
  getClientIP: () => '203.0.113.1',
  getRedis: () => ({ get: () => Promise.resolve(null) }),
}));

const req = { headers: {} } as VercelRequest;

/** The credits that a paid trace holds. Null: the maker did not agree to its price. */
async function heldForTrace(credits: number | undefined): Promise<unknown> {
  const payer = await payerOf(req, 'app', { credits, trace: true }, true);
  if (payer === null || payer === 'resting') return payer;
  await payer.take();
  return mocks.holdCredits.mock.calls.at(-1)?.[2];
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('TOKEN_SALT', 'salt');
  mocks.holdCredits.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('a paid trace', () => {
  it.each([undefined, 'v2'])('uses one credit with AI_ECONOMY=%s', async (value) => {
    vi.stubEnv('AI_ECONOMY', value);
    expect(await heldForTrace(1)).toEqual({ id: expect.any(String), credits: 1 });
    expect(await heldForTrace(0)).toBeNull();
    expect(await heldForTrace(undefined)).toBeNull();
    expect(mocks.passOf).not.toHaveBeenCalled();
  });
});
