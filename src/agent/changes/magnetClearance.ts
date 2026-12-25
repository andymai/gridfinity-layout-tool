import { splitMagnetHole } from '@/shared/utils/magnetFit';
import { valueAt } from './settingsPatch';

const HOLE_OF: Readonly<Partial<Record<string, string>>> = {
  magnetClearance: 'magnetDiameter',
  'mountMagnets.clearance': 'mountMagnets.diameter',
  'base.magnetClearance': 'base.magnetDiameter',
  'lid.retentionMagnet.clearance': 'lid.retentionMagnet.diameter',
  'base.trayBottom.retentionMagnet.clearance': 'base.trayBottom.retentionMagnet.diameter',
};

const HOLE_PATHS: ReadonlySet<string | undefined> = new Set(Object.values(HOLE_OF));

/** True for a setting that holds the size of a magnet hole, which the panels show as a magnet. */
export const isMagnetHolePath = (path: string): boolean => HOLE_PATHS.has(path);

/**
 * A proposal that names a clearance and not its hole. The hole would stay as it
 * is, so the change would resize the magnet instead of the room around it.
 */
export function loneClearance(
  set: readonly { readonly path: string; readonly value?: unknown }[],
  before: unknown
): { readonly path: string; readonly reason: string } | null {
  const last = new Map(set.map(({ path, value }) => [path, value]));
  for (const [path, value] of last) {
    const holePath = HOLE_OF[path];
    if (holePath === undefined || typeof value !== 'number') continue;
    if (set.some((other) => holePath === other.path || holePath.startsWith(`${other.path}.`))) {
      continue;
    }
    const hole = valueAt(before, holePath);
    const clearance = valueAt(before, path);
    if (typeof hole !== 'number') continue;
    const fit = splitMagnetHole(hole, typeof clearance === 'number' ? clearance : undefined);
    if (fit.clearance === value) continue;
    const next = Math.round((fit.magnet + value) * 100) / 100;
    return {
      path,
      reason: `${holePath} is the hole: the magnet plus its clearance. A new clearance alone does not change the hole, so set ${holePath} in the same change: ${next} for the ${fit.magnet} mm magnet that it holds now. If that is past the limit of the hole, use a smaller clearance.`,
    };
  }
  return null;
}
