/** The corner that the cube takes: bottom right, over the button that goes with it. */

/** From the right and the bottom edge of the canvas to the middle of the cube, in px. */
export const VIEW_CUBE_MARGIN: [number, number] = [60, 88];

/** A cube of 60 px on its corner. */
const REACH_PX = 52;

/** Below this the parts' sliders and the toolbar need the room. */
const MIN_WINDOW_HEIGHT_PX = 480;

export function hasRoomForViewCube(isMobile: boolean, viewportHeight: number): boolean {
  return !isMobile && viewportHeight >= MIN_WINDOW_HEIGHT_PX;
}

export function isOnViewCube(
  at: { readonly x: number; readonly y: number },
  canvas: { readonly right: number; readonly bottom: number }
): boolean {
  const [fromRight, fromBottom] = VIEW_CUBE_MARGIN;
  return Math.hypot(canvas.right - fromRight - at.x, canvas.bottom - fromBottom - at.y) <= REACH_PX;
}
