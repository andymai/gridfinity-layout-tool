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

  useLayoutEffect(() => {
    fitRef.current = fit;
    sameRef.current = same;
  });

  const sync = useCallback(() => {
    const root = groupRef.current;
    const probe = probeRef.current;
    if (!root || !probe) return;
    const styles = window.getComputedStyle(root);
    const paddingX =
      (Number.parseFloat(styles.paddingLeft) || 0) + (Number.parseFloat(styles.paddingRight) || 0);
    const next = fitRef.current({
      cellWidths: Array.from(probe.children, (cell) => (cell as HTMLElement).offsetWidth),
      available: root.clientWidth - paddingX,
      gap: Number.parseFloat(styles.columnGap) || 0,
      overflows: probe.offsetWidth > root.offsetWidth + FIT_EPSILON,
    });
    setLayout((previous) => (sameRef.current(previous, next) ? previous : next));
  }, []);

  useLayoutEffect(sync);

  useLayoutEffect(() => {
    const root = groupRef.current;
    const probe = probeRef.current;
    if (!root || !probe) return;
    const observer = new ResizeObserver(sync);
    observer.observe(root);
    observer.observe(probe);
    return () => observer.disconnect();
  }, [sync]);

  return { groupRef, probeRef, layout };
}
