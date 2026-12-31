/** `v1` sells credits, and `v2` sells the passes of a Supporter. */
export type Economy = 'v1' | 'v2';

export const economy = (): Economy => (process.env.AI_ECONOMY === 'v2' ? 'v2' : 'v1');

export const DAY_MS = 24 * 60 * 60 * 1000;

export const MICRO_USD_PER_USD = 1_000_000;

/**
 * What the model calls of a Supporter can cost us, in micro-dollars: a
 * millionth of a dollar, so that the ledger adds whole numbers.
 */
export const ALLOWANCE = {
  /** The bought money after each payment for a pass. */
  startMicroUsd: 1_500_000,
  refillADayMicroUsd: 300_000,
  /** Where the refill of the bought money stops. */
  capMicroUsd: 1_500_000,
  /** The most given money that an account holds: gifts, membership payments and grants by hand. */
  mostMicroUsd: 25_000_000,
} as const;

/**
 * How long a monthly payment makes a Supporter: a month and a few days, so a
 * member stays one between payments. A gift of one time gives no days.
 */
export const GIFT_SUPPORTER_DAYS = 35;

/**
 * What a Ko-fi payment in US dollars gives. Ko-fi names no fee, so the fee
 * counts as 2.9% and 30 cents.
 */
export const KOFI = {
  /**
   * The cents that a one-time gift must reach for the days: the prices of the
   * passes, largest first. Typed by hand, because nothing here reads the Stripe
   * prices: change both together.
   */
  daysForCents: [
    [4200, 90],
    [2100, 30],
    [700, 7],
  ],
  microUsdOfACentAfterFee: 9_710,
  feeMicroUsd: 300_000,
  /** The most allowance for one payment, so that a forged payment gives a bounded amount. */
  maxGiftMicroUsd: ALLOWANCE.mostMicroUsd,
  /** How long a reward waits for an account with its address. */
  waitDays: 365,
} as const;

/**
 * About what one of each costs. The allowance refills all the time, so it is
 * at zero only for a moment: it must hold this much before a call starts.
 */
export const USE_MICRO_USD = { trace: 40_000, standard: 70_000, deep: 200_000 } as const;
export type AllowanceUse = keyof typeof USE_MICRO_USD;

const aboutTens = (use: AllowanceUse): number =>
  10 * Math.round(ALLOWANCE.startMicroUsd / USE_MICRO_USD[use] / 10);

/** About what the allowance of a new pass pays for, as the offer says it. */
export const ALLOWANCE_START = {
  traces: aboutTens('trace'),
  questions: aboutTens('standard'),
} as const;

/** About what the refill of one day pays for. */
export const ALLOWANCE_A_DAY = {
  traces: Math.floor(ALLOWANCE.refillADayMicroUsd / USE_MICRO_USD.trace),
  questions: Math.floor(ALLOWANCE.refillADayMicroUsd / USE_MICRO_USD.standard),
} as const;

/** What `v2` gives everyone. */
export const FREE = { startTraces: 3, tracesADay: 1, standardADay: 5 } as const;
