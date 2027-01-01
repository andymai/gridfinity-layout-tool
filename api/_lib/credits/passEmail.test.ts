import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveDonorCandidates } from '../supporterLink.js';
import { DAY_MS } from './economy.js';
import { emailPassBuyer } from './passEmail.js';

const mocks = vi.hoisted(() => ({ logError: vi.fn(), supporterOf: vi.fn() }));
vi.mock('../logger.js', () => ({ logger: { error: mocks.logError, warn: vi.fn() } }));
vi.mock('./ledger.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  supporterOf: mocks.supporterOf,
}));

const EMAIL = 'maker@example.test';
const SALE = { id: 'pi_1', userId: 'u1' };
// Only the network is a stub, so the real SDK refuses options that it does not take.
const fetchStub =
  vi.fn<
    (url: string, init: { headers: Record<string, string>; body: string }) => Promise<Response>
  >();

const answer = (status: number, body: unknown): Response => Response.json(body, { status });
const redisWith = (profile: string | null, days = 30): Redis =>
  ({
    get: () => Promise.resolve(profile),
    hget: () => Promise.resolve(String(days * DAY_MS)),
  }) as unknown as Redis;

function profile(verified = true): string {
  return JSON.stringify({
    provider: 'google',
    email: EMAIL,
    donorCandidates: deriveDonorCandidates([verified ? EMAIL : 'other@example.test']),
    donorCandidatesVerified: true,
  });
}

function request(at: number): { url: string; headers: Headers; body: Record<string, unknown> } {
  const call = fetchStub.mock.calls[at];
  if (!call) throw new Error(`no request ${at}`);
  const [url, init] = call;
  return {
    url,
    headers: new Headers(init.headers),
    body: JSON.parse(init.body) as Record<string, unknown>,
  };
}

beforeEach(() => {
  vi.stubEnv('TOKEN_SALT', 'test-salt');
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'phc_test');
  vi.stubEnv('POSTHOG_PROJECT_SECRET_API_KEY', 'phs_test');
  vi.stubGlobal('fetch', fetchStub);
  fetchStub.mockReset().mockImplementation(async () => answer(200, { message_id: 'm1' }));
  mocks.logError.mockReset();
  mocks.supporterOf.mockReset().mockResolvedValue({ boughtUntil: Date.UTC(2027, 0, 30, 12) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the email to the buyer of an AI Pass', () => {
  it('goes to the verified address, with the days and the end of the pass', async () => {
    await emailPassBuyer(redisWith(profile()), SALE);

    expect(fetchStub).toHaveBeenCalledOnce();
    const { url, headers, body } = request(0);
    expect(new URL(url).origin).toBe('https://us.posthog.com');
    expect(headers.get('Idempotency-Key')).toBe('pass-active:pi_1');
    expect(headers.get('Authorization')).toBe('Bearer phs_test');
    const sent = JSON.stringify(body);
    expect(sent).toContain(EMAIL);
    expect(sent).toContain('"u1"');
    expect(sent).toContain('pass-active');
    expect(sent).toContain('Gridfinity Layout Tool <hello@mail.gridfinitylayouttool.com>');
    expect(sent).toContain('30 days');
    expect(sent).toContain('January\u00a030,\u00a02027');
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it.each([
    ['the account is gone', () => null, true],
    ['no provider verified the address', () => profile(false), true],
    ['a refund ended the pass first', () => profile(), false],
  ])('is not sent when %s', async (_name, stored, runs) => {
    if (!runs) mocks.supporterOf.mockResolvedValue(null);
    await emailPassBuyer(redisWith(stored()), SALE);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('names one day without a plural', async () => {
    await emailPassBuyer(redisWith(profile(), 1), SALE);
    expect(JSON.stringify(request(0).body)).toContain('+1 day<');
  });

  it('is sent once more with the same key when PostHog is not available', async () => {
    vi.useFakeTimers();
    fetchStub.mockImplementation(async () => answer(503, { code: 'unavailable' }));
    const sending = emailPassBuyer(redisWith(profile()), SALE);
    await vi.runAllTimersAsync();
    await sending;

    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(request(1).headers.get('Idempotency-Key')).toBe('pass-active:pi_1');
    expect(mocks.logError).toHaveBeenCalledOnce();
  });

  it('logs a refusal without the address, and does not throw', async () => {
    fetchStub.mockImplementation(async () =>
      answer(400, { code: 'invalid_recipient', detail: `${EMAIL} is not valid` })
    );
    await expect(emailPassBuyer(redisWith(profile()), SALE)).resolves.toBeUndefined();
    expect(fetchStub).toHaveBeenCalledOnce();
    expect(mocks.logError).toHaveBeenCalledExactlyOnceWith(expect.not.stringContaining(EMAIL), {
      code: 'invalid_recipient',
      status: 400,
      payment: 'pi_1',
    });
  });

  it('logs the missing key', async () => {
    vi.stubEnv('POSTHOG_PROJECT_SECRET_API_KEY', undefined);
    await emailPassBuyer(redisWith(profile()), SALE);
    expect(fetchStub).not.toHaveBeenCalled();
    expect(mocks.logError).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining({ code: 'missing_secret_key' })
    );
  });

  it('does not throw when a read fails, and logs no text of the error', async () => {
    const redis = {
      get: () => Promise.reject(new SyntaxError(`"${EMAIL}" is not valid JSON`)),
    } as unknown as Redis;
    await expect(emailPassBuyer(redis, SALE)).resolves.toBeUndefined();
    expect(mocks.logError).toHaveBeenCalledExactlyOnceWith(expect.not.stringContaining(EMAIL), {
      error: 'SyntaxError',
      payment: 'pi_1',
    });
  });
});
