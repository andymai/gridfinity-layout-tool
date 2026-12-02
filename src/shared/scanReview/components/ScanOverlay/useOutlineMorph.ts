import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SceneShape } from '@/shared/scanTrace';
import { morphAt, planMorph, type MorphRing } from '../../outlineMorph';

const MORPH_MS = 300;

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** The OS setting, or the app's own Reduce motion, which only sets an attribute. */
function motionReduced(): boolean {
  return (
    globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.reduceMotion === 'true'
  );
}

/**
 * The outlines mid-move after the trace on screen changes sides, between the
 * device's and the server's; null while none moves. An edit on one side
 * draws at once.
 */
export function useOutlineMorph(
  shapes: readonly SceneShape[],
  side: string | undefined
): readonly MorphRing[] | null {
  const shown = useRef({ shapes, side });
  const frame = useRef(0);
  const [rings, setRings] = useState<readonly MorphRing[] | null>(null);

  // Before paint, so the new outlines never flash in ahead of the move. A new
  // array of the same side's tools only updates what the next move starts from.
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { shapes, side };
    if (before.side === side || before.side === undefined || side === undefined) return;
    cancelAnimationFrame(frame.current);
    if (before.shapes.length + shapes.length === 0 || motionReduced()) {
      setRings(null);
      return;
    }
    const steps = planMorph(before.shapes, shapes);
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / MORPH_MS;
      if (t >= 1) {
        setRings(null);
        return;
      }
      setRings(morphAt(steps, easeInOut(Math.max(0, t))));
      frame.current = requestAnimationFrame(tick);
    };
    setRings(morphAt(steps, 0));
    frame.current = requestAnimationFrame(tick);
  }, [shapes, side]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  return rings;
}
