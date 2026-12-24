/** The right edges that clear up to three sliders on the right of a preview. */
const BESIDE_SLIDERS = ['right-2', 'right-20', 'right-34', 'right-48'] as const;

interface CutPanelPlace {
  readonly className: string;
  /** A phone's preview is too low for the panel and the sliders. */
  readonly hidesSliders: boolean;
}

/**
 * Where the Cut view panel goes, so that it never covers the sliders that move
 * parts. `sliders` says which of a preview's sliders are there, at most three.
 */
export function cutPanelPlace(isMobile: boolean, sliders: readonly boolean[]): CutPanelPlace {
  const shown = sliders.filter(Boolean).length;
  return isMobile
    ? { className: 'absolute inset-x-2 bottom-2 z-30', hidesSliders: true }
    : { className: `absolute top-12 z-30 w-60 ${BESIDE_SLIDERS[shown]}`, hidesSliders: false };
}
