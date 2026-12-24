interface CutPanelPlace {
  readonly panel: string;
  /** For a wrapper around the sliders: they wait where the preview has no room beside them. */
  readonly sliders: string;
}

/** By how many sliders a preview has on its right edge. */
const PLACES: readonly CutPanelPlace[] = [
  { panel: 'right-2', sliders: 'contents' },
  { panel: 'right-2 @min-[328px]:right-20', sliders: 'hidden @min-[328px]:contents' },
  { panel: 'right-2 @min-[384px]:right-34', sliders: 'hidden @min-[384px]:contents' },
  { panel: 'right-2 @min-[440px]:right-48', sliders: 'hidden @min-[440px]:contents' },
];

/**
 * Where the Cut view panel goes, so that it never covers the sliders that move
 * parts. `sliders` says which of a preview's sliders are there, at most three.
 * The preview has to be a CSS container.
 */
export function cutPanelPlace(isMobile: boolean, sliders: readonly boolean[]): CutPanelPlace {
  if (isMobile) return { panel: 'absolute inset-x-2 bottom-2 z-30', sliders: 'hidden' };
  const place = PLACES[sliders.filter(Boolean).length];
  return { ...place, panel: `absolute top-12 z-30 w-60 max-w-[calc(100%-1rem)] ${place.panel}` };
}
