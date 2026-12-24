import { useLayoutEffect, useRef, useState } from 'react';
import type { RefCallback } from 'react';

/** On the element whose width a bar can use. */
export const BAR_ROOM = 'data-bar-room';
/** On what keeps its width in there, beside the bar. */
export const BAR_NEIGHBOR = 'data-bar-neighbor';

const GAP_PX = 8;

const NONE: readonly number[] = [];

/**
 * How many steps a bar takes to fit, up to `steps`: each makes it narrower. `key`
 * names all that changes its width, such as the language. The bar itself has to
 * take its natural width.
 */
export function useBarFit(key: string, steps: number): readonly [RefCallback<HTMLElement>, number] {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  /** How wide it was at each step that did not fit. */
  const [tooWide, setTooWide] = useState({ key, px: NONE });
  const px = tooWide.key === key ? tooWide.px : NONE;
  const step = px.length;
  const latest = useRef({ key, px, steps });
  useLayoutEffect(() => {
    latest.current = { key, px, steps };
  });

  useLayoutEffect(() => {
    const room = bar?.closest<HTMLElement>(`[${BAR_ROOM}]`);
    if (!bar || !room || typeof ResizeObserver === 'undefined') return;
    const neighbors = [...room.querySelectorAll<HTMLElement>(`[${BAR_NEIGHBOR}]`)];
    const fit = (): void => {
      const now = latest.current;
      const taken = neighbors
        .filter((el) => el.offsetWidth > 0)
        .reduce((sum, el) => sum + el.offsetWidth + GAP_PX, 0);
      const free = room.clientWidth - taken;
      const last = now.px.at(-1);
      if (now.px.length < now.steps && bar.offsetWidth > free) {
        setTooWide({ key: now.key, px: [...now.px, bar.offsetWidth] });
      } else if (last !== undefined && last <= free) {
        setTooWide({ key: now.key, px: now.px.slice(0, -1) });
      }
    };
    fit();
    const sizes = new ResizeObserver(fit);
    for (const el of [room, bar, ...neighbors]) sizes.observe(el);
    return () => sizes.disconnect();
    // The next step is taken before the browser draws this one.
  }, [bar, key, step]);

  return [setBar, step];
}

/** Whether a bar has room for its labels. */
export function useLabelsFit(key: string): readonly [RefCallback<HTMLElement>, boolean] {
  const [bar, step] = useBarFit(key, 1);
  return [bar, step === 0];
}
