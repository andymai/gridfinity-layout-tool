/** How a preview draws its model. One at a time. */
export type ModelLook = 'solid' | 'xray' | 'lines';

export function modelLook(xray: boolean, wireframe: boolean): ModelLook {
  if (wireframe) return 'lines';
  return xray ? 'xray' : 'solid';
}
