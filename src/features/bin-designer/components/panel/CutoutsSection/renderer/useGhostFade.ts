import { useEffect, useRef, useState } from 'react';
import type { GhostMarks } from './ghostPocketMarks';

export interface GhostFade {
  /** The marks to draw: the last ones shown, while they fade out. */
  readonly shown: GhostMarks | null;
  readonly opacity: number;
}

/** A motion token in milliseconds, read from the theme, or `fallback`. */
function motionMs(token: string, fallback: number): number {
  if (typeof document === 'undefined') return fallback;
  const value = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** The theme's `--ease-out-quart`. */
const easeOutQuart = (t: number): number => 1 - (1 - t) ** 4;

/**
 * Ghosts fade in when a proposal arrives and out when it goes, over the
 * theme's medium and fast motion; one proposal replacing another swaps at
 * once. With motion reduced they appear and go at once.
 */
export function useGhostFade(marks: GhostMarks | null, reduceMotion: boolean): GhostFade {
  const [last, setLast] = useState(marks);
  if (marks && marks !== last) setLast(marks);
  const [opacity, setOpacity] = useState(0);
  const current = useRef(0);
  const visible = marks !== null;

  useEffect(() => {
    const target = visible ? 1 : 0;
    const from = current.current;
    if (reduceMotion || from === target) {
      // Settles the faded value too, for when motion comes back on mid-proposal.
      current.current = target;
      const frame = requestAnimationFrame(() => setOpacity(target));
      return () => cancelAnimationFrame(frame);
    }
    const duration = visible ? motionMs('--motion-medium', 160) : motionMs('--motion-fast', 120);
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      current.current = from + (target - from) * easeOutQuart(t);
      setOpacity(current.current);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, reduceMotion]);

  if (reduceMotion) return { shown: marks, opacity: visible ? 1 : 0 };
  const shown = marks ?? (opacity > 0 ? last : null);
  return { shown, opacity: shown ? opacity : 0 };
}
