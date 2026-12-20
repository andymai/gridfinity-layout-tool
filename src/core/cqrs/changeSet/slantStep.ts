import { STAGING_ID } from '@/core/constants';
import type { Bin, Layout, SlantConfig } from '@/core/types';
import { placedSlant, slantConflicts, slantHeldUprightBy } from '@/shared/utils/placedSlant';
import { insideDrawer } from '@/shared/utils/validationPlacement';

/** Runs the bin's update with this slant in place of the one it asks for, or with none. */
export type SlantRun = (slant: SlantConfig | undefined, layout: Layout) => Layout | null;

const quoted = (bins: readonly Bin[]): string =>
  bins.map((bin) => `"${bin.label.trim() || bin.id}"`).join(', ');

/** Why a bin, as its update leaves it, cannot lean, as the inspector's Slant switch is off for it. */
export function heldUpright(layout: Layout, id: string): string | null {
  const bin = layout.bins.find((other) => other.id === id);
  const held = bin === undefined ? null : slantHeldUprightBy(bin, layout);
  if (held === null) return null;
  return held === 'design'
    ? 'The bin cannot lean: its design keeps every slant off.'
    : 'The bin cannot lean: it extends past the grid, into the drawer margin or as an expanded footprint, and that keeps a bin upright.';
}

/**
 * Why the layout refused the slant that a bin's update asks for, or null when
 * the rest of the update is what it refused. A next call is named only when a
 * run of it passes.
 */
export function slantRefusal(
  layout: Layout,
  id: string,
  slant: SlantConfig,
  run: SlantRun
): string | null {
  const upright = run(undefined, layout);
  const found = upright?.bins.find((bin) => bin.id === id);
  if (upright === null || found === undefined || found.layerId === STAGING_ID) return null;

  // As the placement check does, a conflict that the bin had already is not the refusal.
  const had = slantConflicts(found, placedSlant(found, upright), upright);
  const bin: Bin = { ...found, slant };
  const own = placedSlant(bin, upright);
  const conflicts = slantConflicts(bin, own, upright).filter(
    (one) => !had.some((old) => old.with.id === one.with.id && old.kind === one.kind)
  );
  const onSupport = conflicts.filter((one) => one.kind === 'collision').map((one) => one.with);
  const stacked = conflicts.filter((one) => one.kind === 'stacked').map((one) => one.with);

  const parts = ['The bin has no room for this slant where it is.'];
  if (own?.support && !insideDrawer(own.support, upright).valid) {
    parts.push(`Its end support would stand past the ${slant.side} edge of the drawer.`);
  }
  if (onSupport.length > 0) {
    parts.push(`${quoted(onSupport)} stand on the cells of an end support that the slant needs.`);
  }
  if (stacked.length > 0) {
    parts.push(
      `${quoted(stacked)} on another layer stand over or under the bin or its end support.`
    );
  }
  if (slant.endSupport === true) {
    const { endSupport: _, ...bare } = slant;
    if (run(bare, layout) !== null) {
      parts.push(
        'Without endSupport it fits: leave endSupport out, and the checks then name the open end of the row.'
      );
      return parts.join(' ');
    }
  }
  const blockers = [...onSupport, ...stacked];
  if (blockers.length > 0) {
    const ids = new Set(blockers.map((other) => other.id));
    const cleared: Layout = {
      ...layout,
      bins: layout.bins.map((other) =>
        ids.has(other.id) ? { ...other, layerId: STAGING_ID } : other
      ),
    };
    if (run(slant, cleared) !== null) {
      parts.push(
        `With ${quoted(blockers)} in the stash it fits: stash or move them in an earlier op.`
      );
    }
  }
  return parts.join(' ');
}
