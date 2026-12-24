import { NARROW_PREVIEW_PX } from '@/shared/components/preview/ViewCube/useRoomForViewCube';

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
/** The view's own toolbar has this much at the top, unless it is taller. */
const TOP_PX = 48;

/** What already stands in the view. */
interface Taken {
  readonly atBottom?: readonly ScreenRect[];
  readonly atRight?: readonly ScreenRect[];
  readonly topPx?: number;
}

/**
 * Above it, or below it where the top is taken, always within the view, over what
 * stands at the bottom and left of what stands at the right.
 */
export function placeBeside(
  place: ScreenRect,
  own: Size,
  view: Size,
  { atBottom = [], atRight = [], topPx = TOP_PX }: Taken = {}
): { readonly x: number; readonly y: number } {
  const lowestAt = (x: number): number => {
    const under = atBottom.filter(
      ({ left, right }) => left < x + own.width + EDGE_PX && right > x - EDGE_PX
    );
    return Math.min(view.height, ...under.map(({ top }) => top)) - own.height - EDGE_PX;
  };
  // Clear of the model, in the place of `ToolBar`.
  if (view.width < NARROW_PREVIEW_PX) {
    const centered = (view.width - own.width) / 2;
    return { x: centered, y: lowestAt(centered) };
  }
  const middle = (place.left + place.right - own.width) / 2;
  const x = Math.max(EDGE_PX, Math.min(middle, view.width - own.width - EDGE_PX));
  const heightAt = (left: number): number => {
    const lowest = lowestAt(left);
    const over = place.top - GAP_PX - own.height;
    if (over >= topPx) return Math.min(over, lowest);
    const under = place.bottom + GAP_PX;
    return under <= lowest ? under : Math.min(topPx, lowest);
  };
  const y = heightAt(x);
  const inTheWay = atRight.filter(
    ({ left, right, top, bottom }) =>
      left < x + own.width + EDGE_PX &&
      right > x - EDGE_PX &&
      top < y + own.height + EDGE_PX &&
      bottom > y - EDGE_PX
  );
  if (inTheWay.length === 0) return { x, y };
  const beside = Math.min(...inTheWay.map(({ left }) => left)) - own.width - EDGE_PX;
  if (beside >= EDGE_PX) return { x: beside, y: heightAt(beside) };
  const below = Math.max(...inTheWay.map(({ bottom }) => bottom)) + EDGE_PX;
  const free = [x, EDGE_PX].find((left) => below <= lowestAt(left));
  return free === undefined ? { x, y } : { x: free, y: below };
}
