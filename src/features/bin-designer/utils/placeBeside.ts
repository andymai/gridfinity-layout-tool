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

/** Above it, or below it where the top is taken, and always within the view. */
export function placeBeside(
  place: ScreenRect,
  own: Size,
  view: Size
): { readonly x: number; readonly y: number } {
  const lowest = view.height - own.height - EDGE_PX;
  if (view.width < NARROW_PX) return { x: (view.width - own.width) / 2, y: lowest };
  const middle = (place.left + place.right - own.width) / 2;
  const x = Math.max(EDGE_PX, Math.min(middle, view.width - own.width - EDGE_PX));
  const over = place.top - GAP_PX - own.height;
  if (over >= TOP_PX) return { x, y: Math.min(over, lowest) };
  const under = place.bottom + GAP_PX;
  return { x, y: under <= lowest ? under : Math.min(TOP_PX, lowest) };
}
