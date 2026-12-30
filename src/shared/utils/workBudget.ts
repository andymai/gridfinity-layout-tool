/** The work that one call can still do. A count, not a time, so the same call stops on each computer. */
export interface WorkBudget {
  left: number;
}

let open: WorkBudget | null = null;

export const isWorkCounted = (): boolean => open !== null;

/** Counts work against the budget of the run around it. With no budget, as in the app, it does nothing. */
export function spendWork(units: number): void {
  if (open === null) return;
  open.left -= units;
  if (open.left < 0) throw new Error('The work budget is spent.');
}

/** Runs a synchronous step on a budget. Null when the step needs more than what is left. */
export function withinWork<T>(budget: WorkBudget | undefined, step: () => T): T | null {
  if (budget === undefined) return step();
  const outer = open;
  const before = budget.left;
  // A step can catch the error itself, so the budget and not the error tells.
  const isSpent = (): boolean => budget.left < 0 && budget.left !== before;
  open = budget;
  try {
    const made = step();
    return isSpent() ? null : made;
  } catch (error) {
    if (isSpent()) return null;
    throw error;
  } finally {
    open = outer;
  }
}
