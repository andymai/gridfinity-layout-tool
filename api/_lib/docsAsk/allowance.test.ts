import type { VercelRequest } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supporterSchema } from '../agent/index.js';
import type * as Ledger from '../credits/ledger.js';
import type { RoundBudget } from './agent.js';
import {
  allowanceCovers,
  allowancePayer,
  allowanceUsedBody,
  resumedAllowance,
  supporterField,
  supporterStatus,
} from './allowance.js';

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  supporterOf: vi.fn(),
  takeAllowance: vi.fn(),
  spendAllowance: vi.fn(),
  addAllowance: vi.fn(),
  paidRests: vi.fn(),
  passSaleNow: vi.fn(),
  claimKofiRewards: vi.fn(),
}));

vi.mock('../rateLimit.js', () => ({ getRedis: () => ({}) }));
vi.mock('../session.js', () => ({ readOptionalSession: mocks.session }));
vi.mock('./budget.js', () => ({ paidRests: mocks.paidRests }));
vi.mock('../credits/stripe.js', () => ({ passSaleNow: mocks.passSaleNow }));
vi.mock('../credits/kofiRewards.js', () => ({ claimKofiRewards: mocks.claimKofiRewards }));
vi.mock('../credits/ledger.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Ledger>()),
  supporterOf: mocks.supporterOf,
  takeAllowance: mocks.takeAllowance,
  spendAllowance: mocks.spendAllowance,
  addAllowance: mocks.addAllowance,
}));

const NOW = Date.parse('2027-01-01T00:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const CAP = 1_500_000;
let req = {} as VercelRequest;
/** Bought days only: all of what is left is bought money. */
const withLeft = (allowanceMicroUsd: number, days = 30, capMicroUsd = CAP) => ({
  until: NOW + days * DAY,
  allowanceMicroUsd,
  capMicroUsd,
  boughtUntil: NOW + days * DAY,
  refillRoomMicroUsd: Math.max(0, CAP - allowanceMicroUsd),
});
const NO_HOLD = { given: 0, gift: 0 };

beforeEach(() => {
  req = {} as VercelRequest;
  vi.clearAllMocks();
  vi.stubEnv('AI_ECONOMY', 'v2');
  vi.stubEnv('TOKEN_SALT', 'salt');
  mocks.session.mockResolvedValue({ userId: 'u1' });
  mocks.supporterOf.mockResolvedValue(withLeft(CAP));
  mocks.takeAllowance.mockResolvedValue(NO_HOLD);
  mocks.spendAllowance.mockResolvedValue(0);
  mocks.addAllowance.mockResolvedValue(0);
  mocks.paidRests.mockResolvedValue(false);
  mocks.passSaleNow.mockReturnValue({ onSale: true, reading: null });
  mocks.claimKofiRewards.mockResolvedValue(0);
});
afterEach(() => vi.unstubAllEnvs());

describe('the status of a pass', () => {
  it.each([
    ['nothing of the allowance under 80%', withLeft(300_001), 'trace', undefined],
    ['what is left from 80%', withLeft(300_000), 'trace', [80, 7, '2027-01-01T01:36:00.000Z']],
    ['questions for Ask AI', withLeft(300_000), 'standard', [80, 4, '2027-01-01T04:00:00.000Z']],
    ['the next trace at zero', withLeft(0), 'trace', [100, 0, '2027-01-01T03:12:00.000Z']],
    ['no next one after the end of the pass', withLeft(0, 0.1), 'trace', [100, 0, undefined]],
    ['the share of a raised cap', withLeft(600_000, 30, 4_000_000), 'trace', [85, 15]],
  ] as const)('says %s', (_name, supporter, use, expected) => {
    const status = supporterSchema.parse(supporterStatus(supporter, use, NOW));
    expect(status.until).toBe(new Date(supporter.until).toISOString());
    if (expected === undefined) return expect(status).not.toHaveProperty('allowance');
    const [usedPercent, left, moreAt] = expected;
    expect(status.allowance).toMatchObject({ usedPercent, left });
    if (expected.length === 3) expect(status.allowance?.moreAt).toBe(moreAt);
  });

  it('names a member, and promises a refill only while bought days run', () => {
    const given = { until: NOW + 35 * DAY, allowanceMicroUsd: 100_000, capMicroUsd: CAP };
    const member = { ...given, member: true as const };
    const status = supporterSchema.parse(supporterStatus(member, 'trace', NOW));
    expect(status.member).toBe(true);
    expect(status.allowance).toEqual({ usedPercent: 93, left: 2 });
    const beside = { ...member, boughtUntil: NOW + DAY, refillRoomMicroUsd: CAP };
    expect(supporterStatus(beside, 'trace', NOW).allowance?.moreAt).toBe(
      new Date(NOW + 96 * 60 * 1000).toISOString()
    );
    expect(supporterSchema.parse(supporterStatus(beside, 'trace', NOW)).boughtUntil).toBe(
      new Date(NOW + DAY).toISOString()
    );
    // The bought money is full, so the days bring no more.
    const full = { ...beside, refillRoomMicroUsd: 19_999 };
    expect(supporterStatus(full, 'trace', NOW).allowance).not.toHaveProperty('moreAt');
    expect(supporterStatus(withLeft(100_000, 35), 'trace', NOW)).not.toHaveProperty('member');
  });

  it('names a Supporter with no end, with a time that is always ahead', () => {
    const open = {
      until: Infinity,
      noEnd: true as const,
      allowanceMicroUsd: 100_000,
      capMicroUsd: CAP,
    };
    const status = supporterSchema.parse(supporterStatus(open, 'trace', NOW));
    expect(status.noEnd).toBe(true);
    expect(Date.parse(status.until)).toBeGreaterThan(NOW + 300 * DAY);
    expect(status.allowance).toEqual({ usedPercent: 93, left: 2 });
    expect(supporterStatus(withLeft(100_000), 'trace', NOW)).not.toHaveProperty('noEnd');
  });

  it('covers a call only with enough of it, and while the paid budget is open', async () => {
    const covered = async (left: number) => {
      mocks.supporterOf.mockResolvedValue(withLeft(left));
      return allowanceCovers(req);
    };
    expect(await covered(70_000)).toBe(true);
    // The refill of a few seconds must not start a question.
    expect(await covered(69_999)).toBe(false);
    mocks.paidRests.mockResolvedValue(true);
    expect(await covered(CAP)).toBe(false);
  });

  it('is null with no pass, and absent for v1 or when it cannot be read', async () => {
    mocks.supporterOf.mockResolvedValueOnce(null);
    expect(await supporterField(req, 'trace')).toEqual({ supporter: null, supporterOnSale: true });
    mocks.supporterOf.mockRejectedValueOnce(new Error('redis down'));
    expect(await supporterField(req, 'trace')).toEqual({});
    mocks.supporterOf.mockClear();
    vi.stubEnv('AI_ECONOMY', undefined);
    expect(await supporterField(req, 'trace')).toEqual({});
    expect(await allowancePayer(req)).toBeNull();
    expect(mocks.supporterOf).not.toHaveBeenCalled();
  });

  it('lets a Ko-fi reward that waits land before it reads the time', async () => {
    mocks.supporterOf.mockResolvedValue({ ...withLeft(CAP), kofiAt: NOW - DAY });
    expect(await supporterField(req, 'trace')).toMatchObject({
      supporter: { kofiAt: new Date(NOW - DAY).toISOString() },
    });
    expect(mocks.claimKofiRewards).toHaveBeenCalledWith(expect.anything(), 'u1');
    expect(mocks.claimKofiRewards.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.supporterOf.mock.invocationCallOrder[0]
    );
  });

  it('lets a reward land before it looks for who pays a call, once for a request', async () => {
    expect(await allowancePayer(req)).not.toBeNull();
    expect(mocks.claimKofiRewards).toHaveBeenCalledWith(expect.anything(), 'u1');
    expect(mocks.claimKofiRewards.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.supporterOf.mock.invocationCallOrder[0]
    );
    await supporterField(req, 'standard');
    await allowanceUsedBody(req, 'deep', 'standard');
    expect(mocks.claimKofiRewards).toHaveBeenCalledTimes(1);
    expect(mocks.supporterOf).toHaveBeenCalledTimes(3);
  });

  it('still finds who pays when the reward cannot land', async () => {
    mocks.claimKofiRewards.mockRejectedValue(new Error('redis down'));
    expect(await allowancePayer(req)).not.toBeNull();
  });

  it('still reads the time when the reward cannot land', async () => {
    mocks.claimKofiRewards.mockRejectedValue(new Error('redis down'));
    expect(await supporterField(req, 'trace')).toMatchObject({
      supporter: { until: expect.any(String) },
    });
  });

  it('looks for no reward for a signed-out asker, or while the server sells credits', async () => {
    mocks.session.mockResolvedValue(null);
    await supporterField(req, 'trace');
    mocks.session.mockResolvedValue({ userId: 'u1' });
    vi.stubEnv('AI_ECONOMY', undefined);
    await supporterField(req, 'trace');
    expect(mocks.claimKofiRewards).not.toHaveBeenCalled();
  });

  it('says whether this asker can buy time, whether or not they have some', async () => {
    mocks.passSaleNow.mockReturnValue({ onSale: false, reading: null });
    expect(await supporterField(req, 'trace')).toMatchObject({
      supporter: { until: expect.any(String) },
      supporterOnSale: false,
    });
    expect(mocks.passSaleNow).toHaveBeenLastCalledWith('u1');
    mocks.session.mockResolvedValue(null);
    expect(await supporterField(req, 'trace')).toEqual({ supporter: null, supporterOnSale: false });
    expect(mocks.passSaleNow).toHaveBeenLastCalledWith(null);
  });

  describe('while a price is still read', () => {
    const CONTEXT = Symbol.for('@vercel/request-context');
    const host = globalThis as { [CONTEXT]?: { get: () => unknown } };
    const pending = { onSale: true, reading: new Promise<never>(() => {}) };
    afterEach(() => {
      host[CONTEXT] = undefined;
    });

    it('tells of the Supporter with no host to keep the function, as in a test or a container', async () => {
      mocks.passSaleNow.mockReturnValue(pending);
      expect(await supporterField(req, 'trace')).toMatchObject({
        supporter: { until: expect.any(String) },
        supporterOnSale: true,
      });
    });

    it('tells of the Supporter when the host refuses to keep the function', async () => {
      host[CONTEXT] = {
        get: () => ({
          waitUntil: () => {
            throw new Error('the response has ended');
          },
        }),
      };
      mocks.passSaleNow.mockReturnValue(pending);
      expect(await supporterField(req, 'trace')).toMatchObject({
        supporter: { until: expect.any(String) },
        supporterOnSale: true,
      });
    });
  });
});

describe('the payment from an allowance', () => {
  const charge = vi.fn();
  const base: RoundBudget = {
    reserve: () => Promise.resolve(true),
    charge,
    release: () => Promise.resolve(),
  };

  it('uses the held part first, then the allowance, and gives an unused part back once', async () => {
    const paid = await (await allowancePayer(req))?.take('standard');
    expect(mocks.takeAllowance).toHaveBeenCalledWith({}, 'u1', 70_000);
    const budget = paid?.meter?.(base);
    await budget?.charge(0.05);
    expect(mocks.spendAllowance).not.toHaveBeenCalled();
    await budget?.charge(0.05);
    expect(mocks.spendAllowance).toHaveBeenCalledWith({}, 'u1', 30_000);
    expect(charge.mock.calls).toEqual([[0.05], [0.05]]);
    expect(await paid?.settle('used')).toBe(0);
    expect(mocks.addAllowance.mock.calls).toEqual([[{}, 'u1', 0, NO_HOLD]]);

    const cheap = await (await allowancePayer(req))?.take('trace');
    await cheap?.meter?.(base).charge(0.015);
    await cheap?.settle('failed');
    await cheap?.settle('failed');
    expect(mocks.addAllowance.mock.calls.at(-1)).toEqual([{}, 'u1', 25_000, NO_HOLD]);
    expect(mocks.addAllowance).toHaveBeenCalledTimes(2);
  });

  it('ends a hold on bought money one time, also when the call used all of it', async () => {
    const hold = { given: 0, gift: 0, bought: 70_000, stamp: 3 };
    mocks.takeAllowance.mockResolvedValueOnce(hold);
    const paid = await (await allowancePayer(req))?.take('standard');
    await paid?.meter?.(base).charge(0.07);
    await paid?.settle('used');
    await paid?.settle('used');
    expect(mocks.addAllowance.mock.calls).toEqual([[{}, 'u1', 0, hold]]);
  });

  it('gives the gift its part of a hold back, after what the call cost', async () => {
    const most = { given: 50_000, gift: 50_000 };
    const little = { given: 30_000, gift: 10_000 };
    mocks.takeAllowance.mockResolvedValueOnce(most).mockResolvedValueOnce(little);
    for (const _hold of [most, little]) {
      const paid = await (await allowancePayer(req))?.take('standard');
      await paid?.meter?.(base).charge(0.03);
      await paid?.settle('used');
    }
    expect(mocks.addAllowance.mock.calls).toEqual([
      [{}, 'u1', 40_000, most],
      [{}, 'u1', 40_000, little],
    ]);
  });

  it('ends a hold on the money of a gift one time, also when the call used all of it', async () => {
    const hold = { given: 70_000, gift: 70_000 };
    mocks.takeAllowance.mockResolvedValueOnce(hold);
    const paid = await (await allowancePayer(req))?.take('standard');
    await paid?.meter?.(base).charge(0.07);
    await paid?.settle('used');
    await paid?.settle('used');
    expect(mocks.addAllowance.mock.calls).toEqual([[{}, 'u1', 0, hold]]);
  });

  it('does not fail an answer whose charge could not be written', async () => {
    const paid = await (await allowancePayer(req))?.take('trace');
    mocks.spendAllowance.mockRejectedValueOnce(new Error('redis down'));
    await expect(paid?.meter?.(base).charge(1)).resolves.toBeUndefined();
  });

  it('is not there when the allowance holds too little, or the paid budget rests', async () => {
    mocks.takeAllowance.mockResolvedValueOnce(null);
    expect(await (await allowancePayer(req))?.take('deep')).toBeNull();
    mocks.paidRests.mockResolvedValue(true);
    expect(await (await allowancePayer(req))?.take('deep')).toBeNull();
    expect(mocks.takeAllowance).toHaveBeenCalledTimes(1);
  });

  it('goes on for the account that began it alone, and holds the cost of each request again', async () => {
    const paid = await (await allowancePayer(req))?.take('deep');
    const turn = { id: 't', credits: 0, by: paid?.by ?? '', allowance: true } as const;
    mocks.takeAllowance.mockClear();
    const resumed = await (await resumedAllowance(req, turn))?.take('deep');
    expect(resumed).toMatchObject(turn);
    expect(mocks.takeAllowance).toHaveBeenCalledWith({}, 'u1', 200_000);
    await resumed?.meter?.(base).charge(0.25);
    expect(mocks.spendAllowance).toHaveBeenCalledWith({}, 'u1', 50_000);
    mocks.takeAllowance.mockResolvedValueOnce(null);
    expect(await (await resumedAllowance(req, turn))?.take('deep')).toBeNull();
    mocks.session.mockResolvedValue({ userId: 'u2' });
    expect(await resumedAllowance(req, turn)).toBeNull();
    mocks.session.mockResolvedValue(null);
    expect(await resumedAllowance(req, turn)).toBeNull();
  });

  it('says when it covers the refused call again, in the unit of the endpoint', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    mocks.supporterOf.mockResolvedValue(withLeft(100_000));
    const refusal = await allowanceUsedBody(req, 'deep', 'standard');
    // 100,000 more at 300,000 a day.
    expect(refusal).toMatchObject({ code: 'ALLOWANCE_USED', backAt: '2027-01-01T08:00:00.000Z' });
    expect(supporterSchema.parse(refusal.supporter).allowance).toMatchObject({ left: 1 });
    mocks.supporterOf.mockResolvedValue(null);
    const over = await allowanceUsedBody(req, 'deep', 'standard');
    expect(over).toMatchObject({ code: 'ALLOWANCE_USED', supporter: null });
    expect(over).not.toHaveProperty('backAt');
    vi.useRealTimers();
  });
});
