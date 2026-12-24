import { useLayoutEffect, useRef, useState } from 'react';
import type { RefCallback } from 'react';

/** On the element whose width a bar can use. */
export const BAR_ROOM = 'data-bar-room';
/** On what keeps its width in there, beside the bar. */
export const BAR_NEIGHBOR = 'data-bar-neighbor';

const GAP_PX = 8;

/**
 * Whether a bar has room for its labels. `key` names all that changes their width,
 * such as the language. The bar itself has to take its natural width.
 */
export function useLabelsFit(key: string): readonly [RefCallback<HTMLElement>, boolean] {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [tooWide, setTooWide] = useState<{ readonly key: string; readonly px: number } | null>(
    null
  );
  const fits = tooWide?.key !== key;
  const latest = useRef({ key, tooWide, fits });
  useLayoutEffect(() => {
    latest.current = { key, tooWide, fits };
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
      if (now.fits && bar.offsetWidth > free) setTooWide({ key: now.key, px: bar.offsetWidth });
      else if (now.tooWide && !now.fits && now.tooWide.px <= free) setTooWide(null);
    };
    fit();
    const sizes = new ResizeObserver(fit);
    for (const el of [room, bar, ...neighbors]) sizes.observe(el);
    return () => sizes.disconnect();
  }, [bar, key]);

  return [setBar, fits];
}
