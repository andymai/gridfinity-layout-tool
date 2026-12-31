import { CREDIT_PRICES, CREDIT_PRICES_V2 } from '../agent/index.js';

/** `v2` sells three products and prices each action by its own cost. */
export type Economy = 'v1' | 'v2';

export const economy = (): Economy => (process.env.AI_ECONOMY === 'v2' ? 'v2' : 'v1');

export type PaidAction = 'trace' | 'standard' | 'deep';

/** The credits that an action uses. `pass`: the account has a pass that runs. */
export function creditPrice(action: PaidAction, pass = false): number {
  if (economy() === 'v2') {
    return CREDIT_PRICES_V2[action === 'deep' && pass ? 'deepWithPass' : action];
  }
  return CREDIT_PRICES[action === 'trace' ? 'standard' : action];
}
