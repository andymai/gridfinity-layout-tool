import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

// Sub-pixel slack: offsetWidth rounds to integers, so an exact fit can read
// one pixel over and needlessly collapse.
export const FIT_EPSILON = 1;

export interface SegmentMeasurement {
  /** Natural width of each probe cell, in option order. */
  readonly cellWidths: number[];
  /** The group's content width: its client width less horizontal padding. */
  readonly available: number;
  /** The group's computed column gap. */
  readonly gap: number;
  /** The probe, at natural size, is wider than the group. */
  readonly overflows: boolean;
}

export interface SegmentFit<L> {
  readonly groupRef: RefObject<HTMLDivElement | null>;
  readonly probeRef: RefObject<HTMLDivElement | null>;
  readonly layout: L;
}

interface SettledLayout<L> {
  readonly layout: L;
  readonly groupWidth: number;
  readonly cellWidths: readonly number[];
}

function sameWidths(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((width, index) => width === b[index]);
}

/**
 * Measures a segment group against an invisible probe of its options at
 * natural width, and re-runs `fit` whenever either one resizes.
 *
 * The probe must sit inside the group, in a zero-size `overflow-hidden`
 * wrapper, so its width never adds to an ancestor's scrollable overflow.
 */
export function useSegmentFit<L>(
  initial: L,
  fit: (measurement: SegmentMeasurement) => L,
  same: (a: L, b: L) => boolean = Object.is
): SegmentFit<L> {
  const groupRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef(fit);
  const sameRef = useRef(same);
  const [layout, setLayout] = useState<L>(initial);
  const layoutRef = useRef<L>(initial);
  const previousRef = useRef<{ readonly layout: L } | null>(null);
  const settledRef = useRef<SettledLayout<L> | null>(null);

  useLayoutEffect(() => {
    fitRef.current = fit;
    sameRef.current = same;
  });

  const measure = useCallback((afterCommit: boolean) => {
    const root = groupRef.current;
    const probe = probeRef.current;
    if (!root || !probe) return;
    const styles = window.getComputedStyle(root);
    const paddingX =
      (Number.parseFloat(styles.paddingLeft) || 0) + (Number.parseFloat(styles.paddingRight) || 0);
    const groupWidth = root.offsetWidth;
    const overflows = probe.offsetWidth > groupWidth + FIT_EPSILON;
    const cellWidths = Array.from(probe.children, (cell) => (cell as HTMLElement).offsetWidth);
    const next = fitRef.current({
      cellWidths,
      available: root.clientWidth - paddingX,
      gap: Number.parseFloat(styles.columnGap) || 0,
      overflows,
    });

    const current = layoutRef.current;
    const previous = previousRef.current;
    if (afterCommit) previousRef.current = null;
    if (sameRef.current(current, next)) return;

    // In a shrink-to-fit parent the group's width depends on its own layout: a
    // full-width grid takes room from its siblings, so the single line it just
    // replaced seems to fit again. Going back would overflow and loop, so the
    // grid stays until the group or the options change width.
    if (afterCommit && !overflows && previous !== null && sameRef.current(previous.layout, next)) {
      settledRef.current = { layout: current, groupWidth, cellWidths };
      return;
    }
    const settled = settledRef.current;
    if (
      settled !== null &&
      settled.groupWidth === groupWidth &&
      sameWidths(settled.cellWidths, cellWidths) &&
      sameRef.current(settled.layout, current)
    ) {
      return;
    }

    previousRef.current = { layout: current };
    layoutRef.current = next;
    setLayout(next);
  }, []);

  useLayoutEffect(() => {
    measure(true);
  });

  useLayoutEffect(() => {
    const root = groupRef.current;
    const probe = probeRef.current;
    if (!root || !probe) return;
    const observer = new ResizeObserver(() => {
      measure(false);
    });
    observer.observe(root);
    observer.observe(probe);
    return () => observer.disconnect();
  }, [measure]);

  return { groupRef, probeRef, layout };
}
