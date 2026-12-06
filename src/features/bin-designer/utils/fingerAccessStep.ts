import type { Cutout } from '../types';
import { canNestDeeper, insertGroupAt, parentGroups, withGroupChain } from './cutoutHierarchy';

/**
 * The list with a finger cut beside `pocketId`, bound to the pocket in a new
 * arrange-only container so the two move, align and arrange as one. A
 * container leaves every boolean op as it was, which a boolean group would
 * not. The binding is skipped, and the cut added loose, when the pocket's
 * ancestry is already as deep as a chain can go. Null when the pocket is gone.
 */
export function withFingerCut(
  cutouts: readonly Cutout[],
  pocketId: string,
  finger: Cutout,
  containerId: string
): Cutout[] | null {
  const pocket = cutouts.find((c) => c.id === pocketId);
  if (!pocket) return null;
  const chain = parentGroups(pocket);
  const placed = withGroupChain(finger, chain, false);
  const unit = new Set(
    pocket.groupId === null
      ? [pocket.id]
      : cutouts.filter((c) => c.groupId === pocket.groupId).map((c) => c.id)
  );
  unit.add(placed.id);
  const next = [...cutouts, placed];
  if (!canNestDeeper(next.filter((c) => unit.has(c.id)))) return next;
  return next.map((c) => (unit.has(c.id) ? insertGroupAt(c, containerId, chain.length) : c));
}
