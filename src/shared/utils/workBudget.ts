import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';

/** The work that one call can still do. A count, not a time, so the same call stops on each computer. */
export interface WorkBudget {
  left: number;
}

let open: WorkBudget | null = null;

/** Whether a budget is open, so a caller can skip a count that nothing reads. */
export const isWorkCounted = (): boolean => open !== null;

/**
 * Counts work against the open budget. With none, as in the app, it does nothing.
 * The throw only unwinds the geometry code: {@link withinWork} makes it a Result.
 */
export function spendWork(units: number): void {
  if (open === null) return;
  open.left -= units;
  if (open.left < 0) throw new Error('The work budget is spent.');
}

const CROSSING_WORK = 500;

/** Counts a boolean operation by the edges whose boxes meet, a ring's own ones included. */
export function spendCrossings(rings: readonly (readonly (readonly [number, number])[])[]): void {
  if (open === null) return;
  const edges = rings.flatMap((ring) =>
    ring.map(([x, y], i) => {
      const [u, v] = ring[(i + 1) % ring.length];
      return [Math.min(x, u), Math.max(x, u), Math.min(y, v), Math.max(y, v)] as const;
    })
  );
  edges.forEach(([minX, maxX, minY, maxY], i) => {
    let near = 0;
    for (let j = i + 1; j < edges.length; j++) {
      const e = edges[j];
      if (e[0] <= maxX && e[1] >= minX && e[2] <= maxY && e[3] >= minY) near += 1;
    }
    spendWork(edges.length - i + near * CROSSING_WORK);
  });
}

/** Runs a synchronous step on a budget, with an error when the step needs more than what is left. */
export function withinWork<T>(
  budget: WorkBudget | undefined,
  step: () => T
): Result<T, 'workSpent'> {
  if (budget === undefined) return ok(step());
  const outer = open;
  const before = budget.left;
  // A step can catch the error itself, so the budget and not the error tells.
  const isSpent = (): boolean => budget.left < 0 && budget.left !== before;
  open = budget;
  try {
    const made = step();
    return isSpent() ? err('workSpent') : ok(made);
  } catch (error) {
    if (isSpent()) return err('workSpent');
    throw error;
  } finally {
    open = outer;
  }
}
