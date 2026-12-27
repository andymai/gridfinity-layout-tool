export interface DesignFootprint {
  readonly width: number;
  readonly depth: number;
}

const earlier = new Map<string, readonly DesignFootprint[]>();

const same = (a: DesignFootprint, b: DesignFootprint): boolean =>
  a.width === b.width && a.depth === b.depth;

export function noteFootprint(id: string, was: DesignFootprint, now: DesignFootprint): void {
  if (same(was, now)) return;
  const others = (earlier.get(id) ?? []).filter((footprint) => !same(footprint, was));
  earlier.set(id, [{ width: was.width, depth: was.depth }, ...others]);
}

/**
 * The footprints that a design had since the page loaded, newest first. A bin
 * stores no turn, so one that missed a size of its design shows only here
 * which way it stands: by the footprint that it did stand on.
 */
export function earlierFootprints(id: string): readonly DesignFootprint[] {
  return earlier.get(id) ?? [];
}
