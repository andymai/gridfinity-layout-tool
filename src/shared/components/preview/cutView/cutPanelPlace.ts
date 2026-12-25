/**
 * A layer over the preview for the panel. In older browsers a
 * container also holds its `position: fixed` children, so nothing that opens over
 * the whole page belongs in one.
 */
export const PREVIEW_SIDE = '@container pointer-events-none absolute inset-0 *:pointer-events-auto';

/** On a phone on its side, the panel reaches down to the bar at the bottom. */
const TWO_PANELS_MIN_HEIGHT_PX = 480;

/** A tool in use and the panel then take turns, as both have a bar or controls to press. */
export const fitsOnePanel = (isMobile: boolean, viewportHeight: number): boolean =>
  isMobile || viewportHeight < TWO_PANELS_MIN_HEIGHT_PX;

/**
 * Where the Cut view panel goes: under the bar at the top right, which is taller
 * where a finger presses it. Goes in {@link PREVIEW_SIDE} or in the preview itself.
 */
export const cutPanelPlace = (isMobile: boolean): string =>
  isMobile
    ? 'absolute inset-x-2 bottom-2 z-30'
    : 'absolute top-12 pointer-coarse:top-17 z-30 w-60 max-w-[calc(100%-1rem)] right-2';
