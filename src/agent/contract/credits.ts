/** The credits that one question uses. Quick has no price, because it is always free. */
export const CREDIT_PRICES = { standard: 1, deep: 2 } as const;

/** The same while the server runs with `AI_ECONOMY=v2`, where a trace has a price of its own. */
export const CREDIT_PRICES_V2 = { trace: 1, standard: 2, deep: 5, deepWithPass: 3 } as const;

/** The bad answers of an account in a UTC month that give their credits back. */
export const CREDITS_BACK_A_MONTH = 3;
