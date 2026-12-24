/** The corner that the cube takes: bottom right, over the button that goes with it. */

/** From the right and the bottom edge of the canvas to the middle of the cube, in px. */
export const VIEW_CUBE_MARGIN: [number, number] = [60, 88];

/** A cube of 60 px on its corner. */
const REACH_PX = 52;

/** The room it takes in a view of this size, in px from the top left. */
export const viewCubeRoom = (view: { readonly width: number; readonly height: number }) => ({
  left: view.width - VIEW_CUBE_MARGIN[0] - REACH_PX,
  right: view.width,
  top: view.height - VIEW_CUBE_MARGIN[1] - REACH_PX,
  bottom: view.height,
});

export function isOnViewCube(
  at: { readonly x: number; readonly y: number },
  canvas: { readonly right: number; readonly bottom: number }
): boolean {
  const [fromRight, fromBottom] = VIEW_CUBE_MARGIN;
  return Math.hypot(canvas.right - fromRight - at.x, canvas.bottom - fromBottom - at.y) <= REACH_PX;
}
