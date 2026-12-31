/** `v1` sells credits, and `v2` sells the passes of a Supporter. */
export type Economy = 'v1' | 'v2';

export const economy = (): Economy => (process.env.AI_ECONOMY === 'v2' ? 'v2' : 'v1');

/**
 * What the model calls of a Supporter can cost us, in micro-dollars: a
 * millionth of a dollar, so that the ledger adds whole numbers.
 */
export const ALLOWANCE = {
  /** With each payment for a pass. */
  startMicroUsd: 1_500_000,
  refillADayMicroUsd: 300_000,
  /** Without a gift that raises it. */
  capMicroUsd: 1_500_000,
} as const;
