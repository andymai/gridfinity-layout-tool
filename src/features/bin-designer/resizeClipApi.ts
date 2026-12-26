import type { BinParams } from './types';

/**
 * How many cutouts a resize from `before` to `after` newly cuts off at the edge.
 * The check loads on first use, so the eager feature barrel does not carry it.
 * Zero when it cannot run: it only words a notice, and the resize stands.
 */
export async function countNewlyClipped(before: BinParams, after: BinParams): Promise<number> {
  const lists = [after.cutouts, after.lid.cutouts, after.raisedShapes];
  if (!lists.some((list) => list && list.length > 0)) return 0;
  try {
    const { newlyClippedCutouts } = await import('./utils/newlyClippedCutouts');
    return newlyClippedCutouts(before, after);
  } catch {
    return 0;
  }
}
