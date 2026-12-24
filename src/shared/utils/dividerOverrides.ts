/** How `dividerOverrides` apply to the dividers between two compartments. */

import type { DividerOverride } from '@/shared/types/bin';

/** Canonical-pair key for an override lookup map. */
export function overrideKey(a: number, b: number): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * How far a leaning divider's foot travels from its top edge, signed like the
 * endpoint offsets. The one statement of this conversion: the wall builder,
 * the viability guard, the rail plan, the offset envelope, the canvas overlay
 * and the panel readout all read it rather than restate it.
 */
export function dividerFootDrift(
  override: { readonly rakeDeg?: number } | undefined,
  dividerHeight: number
): number {
  const rake = override?.rakeDeg ?? 0;
  if (rake === 0 || dividerHeight <= 0) return 0;
  return dividerHeight * Math.tan((rake * Math.PI) / 180);
}

export function hasDividerLean(config: {
  readonly dividerOverrides?: readonly DividerOverride[];
}): boolean {
  return (config.dividerOverrides ?? []).some((o) => (o.rakeDeg ?? 0) !== 0);
}

export function buildOverrideLookup(
  overrides: readonly DividerOverride[] | undefined
): Map<string, DividerOverride> {
  const lookup = new Map<string, DividerOverride>();
  if (!overrides) return lookup;
  for (const o of overrides) {
    lookup.set(overrideKey(o.compartmentA, o.compartmentB), o);
  }
  return lookup;
}

/**
 * Walk a boundary line in single-cell steps and group contiguous cells where
 * `key(i)` returns the SAME non-null string into runs. Each emitted run has
 * a uniform `pairKey`. Used so the override lookup applies to runs that
 * actually correspond to one (compartmentA, compartmentB) pair — a longer
 * fused run that crosses pair changes would silently apply the first pair's
 * override to the entire wall.
 */
export function findPairAwareRuns(
  count: number,
  key: (i: number) => string | null
): Array<{ start: number; end: number; pairKey: string }> {
  const runs: Array<{ start: number; end: number; pairKey: string }> = [];
  let open: { start: number; key: string } | null = null;
  for (let i = 0; i < count; i++) {
    const k = key(i);
    if (k === null) {
      if (open !== null) {
        runs.push({ start: open.start, end: i, pairKey: open.key });
        open = null;
      }
    } else if (open === null) {
      open = { start: i, key: k };
    } else if (k !== open.key) {
      runs.push({ start: open.start, end: i, pairKey: open.key });
      open = { start: i, key: k };
    }
  }
  if (open !== null) {
    runs.push({ start: open.start, end: count, pairKey: open.key });
  }
  return runs;
}
