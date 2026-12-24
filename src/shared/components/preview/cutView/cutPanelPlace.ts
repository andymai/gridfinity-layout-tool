interface CutPanelPlace {
  readonly panel: string;
  /** For a wrapper around the sliders: they wait where the preview has no room beside them. */
  readonly sliders: string;
}

/**
 * A layer over the preview for the panel and the sliders. In older browsers a
 * container also holds its `position: fixed` children, so nothing that opens over
 * the whole page belongs in one.
 */
export const PREVIEW_SIDE = '@container pointer-events-none absolute inset-0 *:pointer-events-auto';

/** On a phone on its side, the panel reaches down to the bar at the bottom. */
const TWO_PANELS_MIN_HEIGHT_PX = 480;

/** A tool in use and the panel then take turns, as both have a bar or controls to press. */
export const fitsOnePanel = (isMobile: boolean, viewportHeight: number): boolean =>
  isMobile || viewportHeight < TWO_PANELS_MIN_HEIGHT_PX;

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
 * Both have to be in a CSS container as wide as the preview, such as
 * {@link PREVIEW_SIDE}. `underBar` is for the bar at the top right, which is taller
 * where a finger presses it.
 */
export function cutPanelPlace(
  isMobile: boolean,
  sliders: readonly boolean[],
  underBar = false
): CutPanelPlace {
  if (isMobile) return { panel: 'absolute inset-x-2 bottom-2 z-30', sliders: 'hidden' };
  const place = PLACES[sliders.filter(Boolean).length];
  const top = underBar ? 'top-12 pointer-coarse:top-17' : 'top-12';
  return { ...place, panel: `absolute ${top} z-30 w-60 max-w-[calc(100%-1rem)] ${place.panel}` };
}
