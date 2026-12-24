/** Travel in px up to which a press is a click. A finger rolls further than a mouse. */
const CLICK_TRAVEL_PX = 4;
const TAP_TRAVEL_PX = 12;

export function isDrag(travelPx: number, touch: boolean): boolean {
  return travelPx > (touch ? TAP_TRAVEL_PX : CLICK_TRAVEL_PX);
}

/** Whether a click in the scene is the end of a drag. */
export function endsDrag(e: { readonly delta: number; readonly nativeEvent: object }): boolean {
  const { delta, nativeEvent } = e;
  return isDrag(delta, 'pointerType' in nativeEvent && nativeEvent.pointerType === 'touch');
}
