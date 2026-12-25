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

/** In px from the top of the view to where a control can begin, under the bar there. */
export function topOf(view: HTMLElement): number | undefined {
  const bar = view.querySelector('[data-at-top]')?.getBoundingClientRect();
  return bar?.height ? bar.bottom - view.getBoundingClientRect().top + EDGE_PX : undefined;
}

/** Over a point of the view, or under it where the bar at the top is in the way. */
export function placeAtPoint(
  { x, y }: { readonly x: number; readonly y: number },
  own: Size,
  view: Size,
  topPx = TOP_PX
): { readonly x: number; readonly y: number } {
  const over = y - GAP_PX - own.height;
  const lowest = view.height - own.height - EDGE_PX;
  return {
    x: Math.max(EDGE_PX, Math.min(x - own.width / 2, view.width - own.width - EDGE_PX)),
    y: over >= topPx ? over : Math.min(Math.max(y + GAP_PX, topPx), lowest),
  };
}

interface Taken {
  readonly atBottom?: readonly ScreenRect[];
  readonly atRight?: readonly ScreenRect[];
  readonly topPx?: number;
}

export function placeBeside(
  place: ScreenRect,
  own: Size,
  view: Size,
  { atBottom = [], atRight = [], topPx = TOP_PX }: Taken = {}
): { readonly x: number; readonly y: number } | null {
  const lowestAt = (x: number): number => {
    const under = atBottom.filter(
      ({ left, right }) => left < x + own.width + EDGE_PX && right > x - EDGE_PX
    );
    return Math.min(view.height, ...under.map(({ top }) => top)) - own.height - EDGE_PX;
  };
  // A narrow view has it clear of the model, in the place of `ToolBar`.
  const isNarrow = view.width < NARROW_PREVIEW_PX;
  const middle = ((isNarrow ? view.width : place.left + place.right) - own.width) / 2;
  const x = Math.max(EDGE_PX, Math.min(middle, view.width - own.width - EDGE_PX));
  const heightAt = (left: number): number => {
    const lowest = lowestAt(left);
    if (isNarrow) return lowest;
    const over = place.top - GAP_PX - own.height;
    if (over >= topPx) return Math.min(over, lowest);
    const under = place.bottom + GAP_PX;
    return under <= lowest ? under : Math.min(topPx, lowest);
  };
  const isClear = (spot: { readonly x: number; readonly y: number }): boolean =>
    !atRight.some(
      ({ left, right, top, bottom }) =>
        left < spot.x + own.width + EDGE_PX &&
        right > spot.x - EDGE_PX &&
        top < spot.y + own.height + EDGE_PX &&
        bottom > spot.y - EDGE_PX
    );
  const leftOf = atRight
    .map(({ left }) => left - own.width - EDGE_PX)
    .filter((left) => left >= EDGE_PX)
    .sort((a, b) => b - a);
  const rightOf = atRight
    .map(({ right }) => right + EDGE_PX)
    .filter((left) => left + own.width + EDGE_PX <= view.width)
    .sort((a, b) => a - b);
  const under = atRight.map(({ bottom }) => bottom + EDGE_PX).sort((a, b) => a - b);
  const below = [x, EDGE_PX, ...leftOf, ...rightOf]
    .flatMap((left) => under.map((y) => ({ x: left, y })))
    .filter((spot) => spot.y <= lowestAt(spot.x));
  const spots = [
    ...[x, ...leftOf, ...rightOf].map((left) => ({ x: left, y: heightAt(left) })),
    ...below,
  ];
  return spots.find(isClear) ?? null;
}
