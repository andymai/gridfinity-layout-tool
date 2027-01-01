import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveDonorCandidates } from '../supporterLink.js';
import { KOFI } from './economy.js';
import { kofiPaymentId, kofiReward, verifiedEmailOf } from './kofiRewards.js';

const gift = (over: Record<string, unknown> = {}) => {
  const payment = { type: 'Donation', amount: '21.00', currency: 'USD', ...over };
  return kofiReward(payment);
};
const monthly = (amount: string) =>
  gift({ type: 'Subscription', is_subscription_payment: true, amount });

describe('what a Ko-fi payment gives', () => {
  it.each([
    ['7', 7],
    ['7.00', 7],
    ['20.99', 7],
    ['21', 30],
    ['41.99', 30],
    ['42.00', 90],
    ['500', 90],
    [' 21.5 ', 30],
  ])('gives the days of the highest gift that %s reaches, and never the sum', (amount, days) => {
    expect(gift({ amount })).toEqual({ kind: 'days', days });
  });

  it.each([
    ['6.99', 3_243_645],
    ['3', 1_306_500],
    ['1.00', 335_500],
    ['0.30', 0],
    ['0.01', 0],
  ])('gives half of a small gift of %s after the fees, and no days', (amount, microUsd) => {
    expect(gift({ amount })).toEqual({ kind: 'gift', microUsd, monthly: false });
  });

  it.each([
    ['3.00', 1_306_500],
    ['5.00', 2_277_500],
    ['10.00', 4_705_000],
    ['25.00', 11_987_500],
    ['42.00', 20_241_000],
  ])('gives half of a monthly payment of %s after the fees, and no days', (amount, microUsd) => {
    expect(monthly(amount)).toEqual({ kind: 'gift', microUsd, monthly: true });
  });

  it('takes either sign of a monthly payment', () => {
    expect(gift({ is_subscription_payment: true })).toMatchObject({ monthly: true });
    expect(gift({ type: 'Subscription' })).toMatchObject({ monthly: true });
    expect(gift({ type: undefined })).toEqual({ kind: 'days', days: 30 });
  });

  it('never gives more allowance for one payment than its limit', () => {
    expect(monthly('999999.99')).toEqual({
      kind: 'gift',
      microUsd: KOFI.maxGiftMicroUsd,
      monthly: true,
    });
  });

  it.each([
    ['a negative amount', { amount: '-21' }],
    ['an amount of zero', { amount: '0.00' }],
    ['an amount with text', { amount: '21abc' }],
    ['an amount with an exponent', { amount: '1e3' }],
    ['an amount with a thousands mark', { amount: '1,000.00' }],
    ['an amount with too many decimals', { amount: '21.000' }],
    ['an amount too long to be one', { amount: '99999999999999999999' }],
    ['NaN', { amount: 'NaN' }],
    ['Infinity', { amount: 'Infinity' }],
    ['an empty amount', { amount: '' }],
    ['an amount that is no text', { amount: 21 }],
    ['no amount', { amount: null }],
    ['another currency', { currency: 'EUR' }],
    ['a currency that is no code', { currency: 'US dollars' }],
    ['a currency that is no text', { currency: 840 }],
    ['no currency', { currency: undefined }],
    ['a shop order', { type: 'Shop Order' }],
    ['a commission', { type: 'Commission' }],
    ['a type that is no text', { type: { $ne: null } }],
  ])('gives nothing for %s', (_name, over) => {
    expect(gift(over)).toBeNull();
  });

  it('reads the currency as the wall does', () => {
    expect(gift({ currency: ' usd ' })).toEqual({ kind: 'days', days: 30 });
  });
});

describe('the id of a Ko-fi payment', () => {
  const id = (over: Record<string, unknown>) => {
    const payment = { message_id: 'm-1', ...over };
    return kofiPaymentId(payment);
  };

  it('follows the transaction, so another delivery of it is the same payment', () => {
    const first = id({ kofi_transaction_id: 'tx-1' });
    expect(first).toMatch(/^kofi-[0-9a-f]{32}$/);
    expect(id({ kofi_transaction_id: 'tx-1', message_id: 'm-2' })).toBe(first);
    expect(id({ kofi_transaction_id: 'tx-2' })).not.toBe(first);
  });

  it('falls back to the message, and holds no text of the sender', () => {
    expect(id({})).toBe(id({ kofi_transaction_id: '' }));
    expect(id({ kofi_transaction_id: 7 })).toBe(id({}));
    expect(id({ kofi_transaction_id: 'x\n'.repeat(5000) })).toMatch(/^kofi-[0-9a-f]{32}$/);
  });
});

describe('the address of an account that a provider verified', () => {
  beforeEach(() => vi.stubEnv('TOKEN_SALT', 'salt'));
  afterEach(() => vi.unstubAllEnvs());

  const EMAIL = 'Buyer@Example.test';
  const profile = (over: Record<string, unknown> = {}): string =>
    JSON.stringify({
      provider: 'github',
      email: EMAIL,
      donorCandidates: deriveDonorCandidates([EMAIL, 'second@example.test']),
      donorCandidatesVerified: true,
      ...over,
    });

  it('is the address of the profile, as the provider wrote it', () => {
    expect(verifiedEmailOf(profile())).toBe(EMAIL);
  });

  it('is the address that an earlier sign-in verified, after one that could not ask', () => {
    expect(verifiedEmailOf(profile({ emailsUnknown: true }))).toBe(EMAIL);
  });

  it.each([
    ['is not in the verified list', { email: 'other@example.test' }],
    ['is in a list with no mark, first, from GitHub', { donorCandidatesVerified: undefined }],
    ['has no list', { donorCandidates: undefined }],
    ['has an empty list', { donorCandidates: [] }],
    ['is no text', { email: 7 }],
    ['is missing', { email: undefined }],
    ['is empty', { email: ' ' }],
  ])('is none when the address %s', (_name, over) => {
    expect(verifiedEmailOf(profile(over))).toBeNull();
  });

  it('is the one address of a Google list with no mark', () => {
    const old = { provider: 'google', donorCandidatesVerified: undefined };
    expect(
      verifiedEmailOf(profile({ ...old, donorCandidates: deriveDonorCandidates([EMAIL]) }))
    ).toBe(EMAIL);
  });

  it('is none without the salt, which is what compares the address with the list', () => {
    const stored = profile();
    vi.stubEnv('TOKEN_SALT', undefined);
    expect(verifiedEmailOf(stored)).toBeNull();
  });

  it.each([null, '', 'no json', 'null', '[]', '"text"'])('is none for the profile %j', (stored) => {
    expect(verifiedEmailOf(stored)).toBeNull();
  });
});
