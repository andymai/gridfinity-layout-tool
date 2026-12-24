/** Where a small toolbar goes beside something in the 3D view. */

/** In px of the view. */
export interface ScreenRect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

const GAP_PX = 12;
const EDGE_PX = 8;
/** The view's own toolbar has this much at the top. */
const TOP_PX = 48;
/** In a view narrower than this the toolbar keeps to the bottom, clear of the model. */
const NARROW_PX = 480;

/**
 * Above it, or below it where the top is taken, always within the view and over
 * `atBottom`, what already stands at the bottom of the view.
 */
export function placeBeside(
  place: ScreenRect,
  own: Size,
  view: Size,
  atBottom: readonly ScreenRect[] = []
): { readonly x: number; readonly y: number } {
  const lowestAt = (x: number): number => {
    const under = atBottom.filter(
      ({ left, right }) => left < x + own.width + EDGE_PX && right > x - EDGE_PX
    );
    return Math.min(view.height, ...under.map(({ top }) => top)) - own.height - EDGE_PX;
  };
  if (view.width < NARROW_PX) {
    const centered = (view.width - own.width) / 2;
    return { x: centered, y: lowestAt(centered) };
  }
  const middle = (place.left + place.right - own.width) / 2;
  const x = Math.max(EDGE_PX, Math.min(middle, view.width - own.width - EDGE_PX));
  const lowest = lowestAt(x);
  const over = place.top - GAP_PX - own.height;
  if (over >= TOP_PX) return { x, y: Math.min(over, lowest) };
  const under = place.bottom + GAP_PX;
  return { x, y: under <= lowest ? under : Math.min(TOP_PX, lowest) };
}
